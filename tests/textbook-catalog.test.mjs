import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { defaultCatalogDatabasePath, getLessons } from "../server/db.mjs";
import { createCatalogService } from "../server/services/catalog.mjs";
import { isClassicalLesson } from "../shared/domain/catalog.ts";
import { buildBookCharacterIndex, characterMastery, groupCharacterMastery, learnedTextbookChars } from "../shared/domain/characterMastery.ts";
import { hanChars } from "../shared/domain/characters.ts";
import { generateCurrentLessonPractice, generatePoetryPractice, getScreeningQuestions, getScreeningTargetChars } from "../shared/domain/practice.ts";
import { createRoundTextMask, maskedRoundHints } from "../server/services/hintMask.mjs";
import { speechTextForWord } from "../src/features/practice/spokenText.ts";

test("新词库仅包含五册材料，课次、册末词和可用提示完整对应", () => {
  const db = new DatabaseSync(defaultCatalogDatabasePath, { readOnly: true });
  try {
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all();
    assert.deepEqual(tables.map(({ name }) => name), ["catalog_meta", "lesson_characters", "lessons", "questions", "source_files"]);
    const books = db.prepare(`SELECT grade, term, COUNT(*) AS count FROM questions q
      JOIN lessons l ON l.id = q.lesson_id WHERE q.kind = 'textbook' GROUP BY grade, term ORDER BY grade, term`).all();
    assert.deepEqual(books.map((row) => [row.grade, row.term, row.count]), [
      [2, 1, 229], [2, 2, 297], [3, 1, 272], [3, 2, 271], [4, 1, 220],
    ]);
    assert.equal(db.prepare("SELECT COUNT(DISTINCT grade || '-' || term) AS count FROM lessons").get().count, 5);
    const context = db.prepare("SELECT COUNT(*) AS total, COUNT(hint_text) AS ready FROM questions WHERE kind = 'textbook'").get();
    assert.equal(context.total, 1289);
    assert.equal(context.ready, 1289);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM questions WHERE kind != 'poem' AND hint_text IS NULL").get().count, 0);
    const supplement = db.prepare(`SELECT q.text AS word, q.pinyin, q.hint_text, q.target_chars, q.source_file, q.source_row, q.source_details
      FROM questions q JOIN lessons l ON l.id = q.lesson_id
      WHERE q.kind = 'supplement' AND l.title = ? AND EXISTS (SELECT 1 FROM json_each(q.target_chars) WHERE value = ?)`);
    const fortress = supplement.get("长城", "垒");
    assert.equal(fortress.word, "堡垒");
    assert.equal(fortress.pinyin, "bǎo lěi");
    assert.match(fortress.hint_text, /是屯兵的〔　〕/u);
    const screen = supplement.get("夜间飞行的秘密", "屏");
    assert.equal(screen.word, "荧光屏");
    assert.equal(screen.pinyin, "yíng guāng píng");
    assert.match(screen.hint_text, /雷达.*〔　〕上/u);
    const mix = supplement.get("肥皂泡", "和");
    assert.equal(mix.word, "和弄");
    assert.equal(mix.pinyin, "huò nòng");
    const health = supplement.get("难忘的泼水节", "健");
    assert.equal(health.word, "健康");
    assert.deepEqual(JSON.parse(health.target_chars), ["健", "康"]);
    assert.match(health.source_file, /难忘的泼水节/);
    assert.equal(health.source_row, JSON.parse(health.source_details).source_rows[0]);
    const targets = db.prepare("SELECT SUM(json_array_length(target_chars)) AS n FROM questions WHERE kind = 'supplement'").get();
    assert.equal(targets.n, 1590);
    assert.equal(db.prepare("SELECT unit_index FROM lessons WHERE title = ?").get("一匹出色的马").unit_index, 2);
    assert.ok(db.prepare("SELECT 1 FROM lessons WHERE title = ?").get("曹冲称象"));
    assert.equal(db.prepare("PRAGMA foreign_key_check").get(), undefined);
    const catalog = createCatalogService(db);
    const lesson = catalog.summaries().find((row) => row.title === "小蝌蚪找妈妈");
    const { items, masks } = catalog.practice({ grade: lesson.grade, lessonId: lesson.id }, {});
    assert.equal(items[0].word.text, "看见");
    assert.match(items[0].word.textbookHint, /〔　〕/u);
    const teach = items.find(({ word }) => word.text === "教").word;
    assert.equal(teach.id, `${lesson.id}-char-教`);
    assert.equal(teach.pinyin, "jiāo");
    assert.equal(teach.textbookHint, "他们看见鲤鱼妈妈在〔　〕小鲤鱼捕食，就迎上去，问：“鲤鱼阿姨，我们的妈妈在哪里？”");
    assert.match(masks.hints[items[0].word.id], /在 jiāo 小鲤鱼/u);
    const seasons = catalog.summaries().find((row) => row.title === "田家四季歌");
    const fourSeasons = catalog.practice({ grade: seasons.grade, lessonId: seasons.id }, {}).items.find(({ word }) => word.text === "四季").word;
    assert.equal(fourSeasons.textbookHint, "春、夏、秋、冬是一年的〔　〕。");
    const reviewedContext = db.prepare("SELECT source_details FROM questions WHERE id = ?").get(fourSeasons.id);
    assert.equal(JSON.parse(reviewedContext.source_details).hint_source.kind, "据教材编写");
    const fogLesson = catalog.summaries().find((row) => row.title === "雾在哪里");
    const fogItems = catalog.practice({ grade: fogLesson.grade, lessonId: fogLesson.id }, {}).items;
    assert.ok(fogItems.every(({ word }) => word.text !== "雾把海岸" && word.id !== `${fogLesson.id}-char-雾`));
    const fog = fogItems.find(({ word }) => word.text === "雾").word;
    assert.equal(fog.pinyin, "wù");
    assert.deepEqual(fog.chars, ["雾"]);
    assert.equal(fog.textbookHint, "从前有一片〔　〕，他是个淘气的孩子。");
    const book = buildBookCharacterIndex(getLessons(db)).find((entry) => entry.grade === 2 && entry.term === 1);
    assert.ok(book.characters.见.includes("看见"));
  } finally { db.close(); }
});

test("重建词库时按课文语境注音，区分同字的不同读法和轻声", () => {
  const db = new DatabaseSync(defaultCatalogDatabasePath, { readOnly: true });
  try {
    const questions = createCatalogService(db).questions();
    for (const [lessonTitle, text, pinyin] of [
      ["小蝌蚪找妈妈", "哇", "wa"],
      ["植物妈妈有办法", "得不到", "dé bù dào"],
      ["田家四季歌", "场", "cháng"],
      ["妈妈睡了", "粘", "zhān"],
      ["黄山奇石", "都", "dū"],
      ["难忘的泼水节", "铺成", "pū chéng"],
      ["难忘的泼水节", "盛", "chéng"],
      ["狐假虎威", "一转", "yī zhuàn"],
      ["中国美食", "炸酱面", "zhá jiàng miàn"],
      ["枫树上的喜鹊", "教", "jiāo"],
      ["我是一只小虫子", "一泡", "yī pāo"],
      ["画杨桃", "教诲", "jiào huì"],
      ["雷雨", "哗", "huā"],
      ["大象的耳朵", "扇子", "shàn zi"],
      ["青蛙卖泥塘", "倒", "dào"],
      ["搭船的鸟", "啦", "la"],
      ["一个粗瓷大碗", "还", "huán"],
      ["赵州桥", "爪", "zhǎo"],
      ["纸的发明", "不便", "bù biàn"],
      ["火烧云", "模糊", "mó hu"],
      ["慢性子裁缝和急性子顾客", "卷", "juǎn"],
      ["慢性子裁缝和急性子顾客", "夹起", "jiā qǐ"],
      ["慢性子裁缝和急性子顾客", "裁缝", "cái feng"],
      ["漏", "旋风", "xuàn fēng"],
      ["枣核", "涨得", "zhàng de"],
      ["语文园地八", "呕吐", "ǒu tù"],
      ["牛和鹅", "吁", "yū"],
      ["一只窝囊的大老虎", "露", "lòu"],
      ["曹冲称象", "多重", "duō zhòng"],
      ["葡萄沟", "钉着", "dìng zhe"],
      ["陀螺", "钉上", "dìng shàng"],
      ["雷锋叔叔，你在哪里", "背着", "bēi zhe"],
      ["不懂就要问", "挨打", "ái dǎ"],
      ["语文园地二", "挨揍", "ái zòu"],
      ["铺满金色巴掌的水泥道", "铺到", "pū dào"],
      ["卖火柴的小女孩", "卷", "juǎn"],
      ["方帽子店", "一溜烟", "yī liù yān"],
      ["方帽子店", "玻璃", "bō li"],
      ["观潮", "风号浪吼", "fēng háo làng hǒu"],
      ["我要的是葫芦", "慢慢地", "màn màn de"],
      ["大象的耳朵", "慢慢地", "màn màn de"],
      ["语文园地四", "毽子", "jiàn zi"],
      ["语文园地八", "钩子", "gōu zi"],
      ["语文园地八", "铲子", "chǎn zi"],
      ["那一定会很好", "锯子", "jù zi"],
      ["那一定会很好", "斧子", "fǔ zi"],
      ["一个粗瓷大碗", "缸子", "gāng zi"],
      ["语文园地七", "骆驼", "luò tuo"],
      ["玲玲的画", "并不", "bìng bù"],
      ["千人糕", "的确", "dí què"],
      ["秦兵马俑", "身着", "shēn zhuó"],
      ["坐井观天", "哪", "na"],
    ]) {
      assert.equal(questions.find((word) => word.lessonTitle === lessonTitle && word.text === text)?.pinyin, pinyin, `${lessonTitle} · ${text}`);
    }
    // 确认已修正假词与损坏语境
    for (const badWord of ["省三", "滚倒", "把握住", "手握着", "只闻", "南昌售", "它的"]) {
      assert.equal(questions.find((word) => word.text === badWord), undefined, `不应残留错切词：${badWord}`);
    }
    assert.equal(questions.find((word) => word.lessonTitle === "富饶的西沙群岛" && word.text === "海南省")?.pinyin, "hǎi nán shěng");
    assert.equal(questions.find((word) => word.lessonTitle === "父亲、树林和鸟" && word.text === "闻到")?.pinyin, "wén dào");
    assert.equal(questions.find((word) => word.lessonTitle === "青蛙卖泥塘" && word.text === "缺")?.pinyin, "quē");
    assert.equal(questions.find((word) => word.lessonTitle === "风娃娃" && word.text === "摇摇摆摆")?.pinyin, "yáo yáo bǎi bǎi");
    assert.equal(questions.find((word) => word.lessonTitle === "我是一只小虫子" && word.text === "摇摇晃晃")?.pinyin, "yáo yáo huàng huàng");
    assert.equal(questions.find((word) => word.lessonTitle === "秋天的雨" && word.text === "一枚枚")?.pinyin, "yī méi méi");
    assert.equal(questions.find((word) => word.lessonTitle === "枫树上的喜鹊" && word.text === "便是")?.textbookHint, "我知道，这〔　〕拼音字母 a、o、e。");
    assert.match(questions.find((word) => word.lessonTitle === "一只窝囊的大老虎" && word.text === "亏得")?.textbookHint ?? "", /个小窟窿/u);
    assert.match(questions.find((word) => word.lessonTitle === "大自然的声音" && word.text === "叽叽喳喳")?.textbookHint ?? "", /听听树上〔　〕的鸟叫/u);
    assert.equal(questions.find((word) => word.lessonTitle === "大自然的声音" && word.text === "叽叽喳喳")?.pinyin, "jī jī zhā zhā");
    assert.match(questions.find((word) => word.lessonTitle === "大自然的声音" && word.text === "虫鸣")?.textbookHint ?? "", /^走在公园里，听听树上叽叽喳喳的鸟叫/u);
    // 同课补充题不应存在同音包含重叠（如 反动 ⊂ 反动派、撒 ⊂ 播撒）
    const supplementsByLesson = Map.groupBy(questions.filter((word) => word.textbookExcerpt), (word) => word.lessonId);
    for (const [, list] of supplementsByLesson) {
      for (const shortWord of list) {
        for (const longWord of list) {
          if (shortWord === longWord || shortWord.text.length >= longWord.text.length) continue;
          const pos = longWord.text.indexOf(shortWord.text);
          if (pos < 0) continue;
          const sSyls = shortWord.pinyin.split(/\s+/u);
          const lSyls = longWord.pinyin.split(/\s+/u);
          const sameSound = sSyls.every((syl, idx) => lSyls[pos + idx] === syl);
          assert.equal(sameSound, false, `同课补充题包含重叠：${shortWord.lessonTitle} · ${shortWord.text} ⊂ ${longWord.text}`);
        }
      }
    }
    // 全库字词题“一/不”统一标原调，不出现悬空变调
    for (const word of questions) {
      if (word.poem) continue;
      const chars = hanChars(word.text);
      const syllables = word.pinyin.trim().split(/\s+/u);
      chars.forEach((char, idx) => {
        if (char === "一") assert.doesNotMatch(syllables[idx], /^(yí|yì)$/u, `${word.lessonTitle} · ${word.text}`);
        if (char === "不") assert.notEqual(syllables[idx], "bú", `${word.lessonTitle} · ${word.text}`);
      });
    }
    for (const [title, text, pinyin] of [
      ["敕勒歌", "天似穹庐，笼盖四野。", "tiān sì qióng lú lǒng gài sì yě"],
      ["敕勒歌", "风吹草低见牛羊。", "fēng chuī cǎo dī xiàn niú yáng"],
      ["夜书所见", "知有儿童挑促织，", "zhī yǒu ér tóng tiǎo cù zhī"],
      ["早发白帝城", "千里江陵一日还。", "qiān lǐ jiāng líng yí rì huán"],
      ["九月九日忆山东兄弟", "独在异乡为异客，", "dú zài yì xiāng wéi yì kè"],
      ["暮江吟", "一道残阳铺水中，", "yí dào cán yáng pū shuǐ zhōng"],
      ["题西林壁", "只缘身在此山中。", "zhǐ yuán shēn zài cǐ shān zhōng"],
      ["出塞", "但使龙城飞将在，", "dàn shǐ lóng chéng fēi jiàng zài"],
      ["出塞", "不教胡马度阴山。", "bù jiāo hú mǎ dù yīn shān"],
      ["夏日绝句", "死亦为鬼雄。", "sǐ yì wéi guǐ xióng"],
      ["凉州词", "欲饮琵琶马上催。", "yù yǐn pí pá mǎ shàng cuī"],
      ["雪梅", "梅雪争春未肯降，", "méi xuě zhēng chūn wèi kěn xiáng"],
      ["忆江南", "江南好，风景旧曾谙。", "jiāng nán hǎo fēng jǐng jiù céng ān"],
      ["滁州西涧", "野渡无人舟自横。", "yě dù wú rén zhōu zì héng"],
      ["大林寺桃花", "长恨春归无觅处，", "cháng hèn chūn guī wú mì chù"],
      ["司马光", "群儿戏于庭，一儿登瓮，足跌没水中。", "qún ér xì yú tíng yì ér dēng wèng zú diē mò shuǐ zhōng"],
      ["守株待兔", "兔不可复得，而身为宋国笑。", "tù bù kě fù dé ér shēn wéi sòng guó xiào"],
      ["精卫填海", "女娃游于东海，溺而不返，故为精卫，常衔西山之木石，以堙于东海。", "nǚ wá yóu yú dōng hǎi nì ér bù fǎn gù wéi jīng wèi cháng xián xī shān zhī mù shí yǐ yīn yú dōng hǎi"],
      ["王戎不取道旁李", "人问之，答曰：“树在道边而多子，此必苦李。”", "rén wèn zhī dá yuē shù zài dào biān ér duō zǐ cǐ bì kǔ lǐ"],
    ]) {
      const poem = questions.find((word) => word.poem?.title === title).poem;
      assert.equal(poem.lines.find((line) => line.text === text)?.pinyin, pinyin, title);
    }
    assert.equal(questions.find((word) => word.poem?.title === "晓出净慈寺送林子方").poem.titlePinyin, "xiǎo chū jìng cí sì sòng lín zǐ fāng");
    // 四篇古文均为 classical_prose 全文默写，不拆词语题
    const proseLessons = getLessons(db).filter((lesson) => lesson.lessonKind === "classical_prose");
    assert.deepEqual(proseLessons.map((lesson) => lesson.title), ["司马光", "守株待兔", "精卫填海", "王戎不取道旁李"]);
    for (const lesson of proseLessons) {
      assert.equal(lesson.directDictation, true);
      assert.equal(lesson.dictationWords.length, 1);
      assert.equal(lesson.dictationWords[0].poem?.kind, "prose");
      assert.equal(lesson.dictationWords[0].poem?.author, undefined);
      assert.equal(lesson.dictationWords[0].poem?.dynasty, undefined);
    }
  } finally { db.close(); }
});

test("遮字按当前语境和教材版本取音，播音按题目拼音区分同形字", () => {
  const round = [{ text: "教", lessonId: "另一课", pinyin: "jiào" }];
  const mask = createRoundTextMask(round);
  assert.equal(mask("老师教小鲤鱼捕食，教师认真示范。", "当课"), "老师 jiāo 小鲤鱼捕食，jiào 师认真示范。");
  const versionA = { text: "暖和", pinyin: "nuǎn huo", lessonId: "版本甲" };
  const versionB = { text: "暖和", pinyin: "nuǎn hé", lessonId: "版本乙" };
  const versionedMask = createRoundTextMask([versionA], new Map([[versionB.lessonId, [versionB]]]));
  assert.equal(versionedMask("屋里暖和多了。", versionA.lessonId), "屋里 nuǎn huo 多了。");
  assert.equal(versionedMask("屋里暖和多了。", versionB.lessonId), "屋里 nuǎn hé 多了。");
  const digitMask = createRoundTextMask([{ text: "年", pinyin: "nián", lessonId: "课次" }]);
  assert.equal(digitMask("1947年1月12日，1961年的泼水节！", "课次"), "1947 nián 1月12日，1961 nián 的泼水节！");

  assert.equal(speechTextForWord({ text: "教", pinyin: "jiāo" }), "浇");
  assert.equal(speechTextForWord({ text: "教", pinyin: "jiào" }), "教");
  assert.equal(speechTextForWord({ text: "圈", pinyin: "juàn" }), "绢");
  assert.equal(speechTextForWord({ text: "圈", pinyin: "quān" }), "圈");
  assert.equal(speechTextForWord({ text: "盛", pinyin: "chéng" }), "成");
  assert.equal(speechTextForWord({ text: "倒", pinyin: "dào" }), "到");
  assert.equal(speechTextForWord({ text: "喷", pinyin: "pèn", textbookHint: "〔　〕香的烤鹅" }), "喷香");
  assert.equal(speechTextForWord({ text: "哇", pinyin: "wa", textbookHint: "小蝌蚪游〔　〕游。" }), "游哇游");
  assert.equal(speechTextForWord({ text: "哇", pinyin: "wa", textbookHint: "红叶飘〔　〕飘〔　〕。" }), "飘哇飘哇");
  assert.equal(speechTextForWord({ text: "哪", pinyin: "na", textbookHint: "天无边无际，大得很〔　〕！”" }), "大得很哪");
  assert.equal(speechTextForWord({ text: "和弄", pinyin: "huò nòng" }), "货弄");
  assert.equal(speechTextForWord({ text: "旋风", pinyin: "xuàn fēng" }), "炫风");
  assert.equal(speechTextForWord({ text: "抹布", pinyin: "mā bù" }), "妈布");
  assert.equal(speechTextForWord({ text: "啦", pinyin: "la", textbookHint: "天下着雨，雨点打在船篷上，沙〔　〕沙〔　〕地响。" }), "沙啦沙啦");
  assert.equal(speechTextForWord({ text: "哩", pinyin: "li", textbookHint: "管他狼〔　〕，管他虎〔　〕，我什么都不怕，就怕漏！”" }), "管他狼哩");
  assert.equal(speechTextForWord({ text: "萎", pinyin: "wěi" }), "伟");
  assert.equal(speechTextForWord({ text: "绿漆", pinyin: "lǜ qī" }), "律七");
});

test("当课和历史用拼音遮住语境中的本轮答案字，保留 SQLite 保存的原提示", () => {
  const db = new DatabaseSync(defaultCatalogDatabasePath, { readOnly: true });
  try {
    const catalog = createCatalogService(db);
    const lessons = catalog.summaries();
    const lessonIndex = lessons.findIndex((lesson) => lesson.title === "小蝌蚪找妈妈");
    const current = lessons[lessonIndex];
    const next = lessons[lessonIndex + 1];
    const currentItems = catalog.practice({ grade: current.grade, lessonId: current.id }, {}).items;
    const eyes = currentItems.find(({ word }) => word.text === "眼睛").word;
    const head = currentItems.find(({ word }) => word.text === "头顶").word;
    const stored = db.prepare("SELECT hint_text FROM questions WHERE id = ?").get(eyes.id).hint_text;
    const storedHead = db.prepare("SELECT hint_text FROM questions WHERE id = ?").get(head.id).hint_text;
    assert.equal(stored, "你们的妈妈头顶上有两只大〔　〕");
    assert.equal(storedHead, "你们的妈妈〔　〕上有两只大眼睛");

    const maskedCurrent = maskedRoundHints(currentItems);
    assert.equal(maskedCurrent.get(eyes.id), "你们的妈妈 tóu dǐng shàng 有 liǎng 只大〔　〕");
    assert.equal(maskedCurrent.get(head.id), "你们的妈妈〔　〕shàng 有 liǎng 只大 yǎn jing");
    assert.equal(eyes.textbookHint, stored);
    assert.equal(head.textbookHint, storedHead);

    const progress = { grade: next.grade, lessonId: next.id };
    const mastered = Object.fromEntries(getScreeningQuestions(getLessons(db), progress)
      .filter(({ id }) => id !== eyes.id && id !== head.id)
      .map(({ id }) => [id, { attempts: 1, mistakes: 0, streak: 1 }]));
    const pair = catalog.practice(progress, mastered, "history").items;
    assert.deepEqual(new Map(pair.map(({ word }) => [word.id, word.textbookHint])), new Map([[eyes.id, stored], [head.id, storedHead]]));
    assert.deepEqual(maskedRoundHints(pair), new Map([
      [eyes.id, "你们的妈妈 tóu dǐng 上有两只大〔　〕"],
      [head.id, "你们的妈妈〔　〕上有两只大 yǎn jing"],
    ]));
    assert.ok(pair.every(({ historyGroup }) => historyGroup === "recent" || historyGroup === "basic"));

    const single = catalog.practice(progress, { ...mastered, [head.id]: { attempts: 1, mistakes: 0, streak: 1 } }, "history").items;
    assert.deepEqual(single.map(({ word }) => [word.id, word.textbookHint]), [[eyes.id, stored]]);
    assert.equal(maskedRoundHints(single).size, 0);
    assert.equal(db.prepare("SELECT hint_text FROM questions WHERE id = ?").get(eyes.id).hint_text, stored);
  } finally { db.close(); }
});

test("重叠和反复出现的题词都转成拼音，保留原挖空、标点和空白", () => {
  const item = (text, pinyin, textbookHint, lessonId = "other-lesson") => ({
    word: { id: text, text, pinyin, textbookHint, lessonId },
    score: 0,
    reasons: [],
  });
  const hint = "看山河流向远方，　山河流  经村边。云掠过云彩，𠮷，哈哈哈。山坡和河边。山〔　〕河，另一处〔　〕。";
  const items = [
    item("纸鸢", "zhǐ yuān", hint, "current-lesson"),
    item("山河", "shān hé"),
    item("河流", "hé liú"),
    item("云", "yún", "天上飘着一朵〔　〕。"),
    item("𠮷", "jí"),
    item("哈哈", "hā hā"),
  ];

  assert.deepEqual(maskedRoundHints(items), new Map([
    ["纸鸢", "看 shān hé liú 向远方，　shān hé liú  经村边。yún 掠过 yún 彩，jí，hā hā hā。shān 坡和 hé 边。shān〔　〕hé，另一处〔　〕。"],
  ]));
  assert.equal(items[0].word.textbookHint, hint);
});

test("跨课题目共用遮字范围，散落字按语境读音，整词沿用题目读音", () => {
  const words = [
    { id: "great-wall", lessonId: "great-wall-lesson", text: "长城", pinyin: "cháng chéng" },
    { id: "schoolbag", lessonId: "another-lesson", text: "书包", pinyin: "shū bāo", textbookHint: "长大后，我背着〔　〕去长城。" },
  ];
  const mask = createRoundTextMask(words);
  assert.match(mask("长大以后的书包", "another-lesson"), /^zhǎng 大以后的 shū bāo$/u);
  assert.equal(maskedRoundHints(words.map((word) => ({ word, score: 0, reasons: [] }))).get("schoolbag"),
    "zhǎng 大后，我背着〔　〕去 cháng chéng。");
  assert.equal(words[1].textbookHint, "长大后，我背着〔　〕去长城。");
});

test("缺少拼音的答案字仍隐藏，原挖空和标点保留", () => {
  const mask = createRoundTextMask([{ id: "rare", lessonId: "lesson", text: "𠮷", pinyin: "" }]);
  const shown = mask("见〔　〕𠮷，未见。", "lesson");
  assert.ok(!shown.includes("𠮷"));
  assert.match(shown, /^见〔　〕.*，未见。$/u);
});

test("牛和鹅的语境遮住所有本轮答案字，保留原挖空", () => {
  const db = new DatabaseSync(defaultCatalogDatabasePath, { readOnly: true });
  try {
    const lessons = getLessons(db);
    const lesson = lessons.find(({ grade, unit, title }) => grade === 4 && unit === 1 && title === "牛和鹅");
    const items = generateCurrentLessonPractice(lessons, { progress: { lessonId: lesson.id } });
    const words = items.map(({ word }) => word);
    const byText = new Map(words.map((word) => [word.text, word]));
    const hints = maskedRoundHints(items);
    const answerChars = new Set(words.flatMap(({ text }) => hanChars(text)));
    const goose = byText.get("大白鹅");
    assert.deepEqual(goose.chars, ["鹅"]);
    assert.equal(createRoundTextMask(words)(lesson.title, lesson.id), "牛和 é");
    const gooseContexts = words.filter(({ textbookHint }) => textbookHint.includes("鹅"));
    assert.deepEqual(gooseContexts.map(({ text }) => text), ["助威", "纷纷", "竖起", "竟", "胸", "握住", "酒瓶"]);
    assert.ok(gooseContexts.every(({ id }) => !hints.get(id).includes("鹅")));
    assert.match(hints.get(byText.get("竖起").id), /〔　〕tóu 来/u);
    assert.match(hints.get(byText.get("酒瓶").id), /〔　〕zi 一样/u);
    for (const [question, chars] of [
      ["助威", "鹅大"], ["故意", "子"], ["虽然", "可"], ["竖起", "鹅头到子大"],
    ]) {
      const { id, textbookHint } = byText.get(question);
      for (const char of chars) {
        assert.ok(textbookHint.includes(char), `${question}的原语境应包含${char}`);
        assert.ok(!hints.get(id).includes(char), `${question}的默写提示应遮住${char}`);
      }
    }
    for (const { id, text, textbookHint } of words) {
      const shown = hints.get(id) ?? textbookHint;
      assert.deepEqual(hanChars(shown).filter((char) => answerChars.has(char)), [], text);
      assert.equal(shown.split("〔　〕").length, textbookHint.split("〔　〕").length, text);
    }
  } finally { db.close(); }
});

test("全词库各课的标题和语境不显示本轮答案字，古诗包含诗题、朝代和作者", () => {
  const db = new DatabaseSync(defaultCatalogDatabasePath, { readOnly: true });
  try {
    const lessons = getLessons(db);
    for (const lesson of lessons) {
      const items = isClassicalLesson(lesson)
        ? generatePoetryPractice(lesson)
        : generateCurrentLessonPractice(lessons, { progress: { lessonId: lesson.id } });
      const words = items.map(({ word }) => word);
      const answerChars = new Set(words.flatMap(({ text }) => hanChars(text)));
      const mask = createRoundTextMask(words);
      const assertMasked = (text, description) =>
        assert.deepEqual(hanChars(text).filter((char) => answerChars.has(char)), [], description);
      assertMasked(mask(lesson.title, lesson.id), lesson.title);
      for (const poem of lesson.classicalTexts ?? []) {
        assertMasked(mask(poem.title, lesson.id), poem.title);
        const byline = [poem.dynasty, poem.author].filter(Boolean).join(" · ");
        assert.deepEqual(hanChars(mask(byline, lesson.id)), [], byline);
      }
      for (const { word } of items) {
        if (word.textbookHint) assertMasked(mask(word.textbookHint, word.lessonId), word.text);
      }
    }
  } finally { db.close(); }
});

test("历史同卷出现同形异音的题词，语境优先使用本课读音", () => {
  const db = new DatabaseSync(defaultCatalogDatabasePath, { readOnly: true });
  try {
    const catalog = createCatalogService(db);
    const lessons = catalog.summaries();
    const selected = lessons.find((lesson) => lesson.title === "铺满金色巴掌的水泥道");
    const progress = { grade: selected.grade, lessonId: selected.id };
    const previous = getScreeningQuestions(getLessons(db), progress);
    const mark = previous.find(({ lessonTitle, text }) => lessonTitle === "不懂就要问" && text === "圈");
    const pen = previous.find(({ lessonTitle, text }) => lessonTitle === "寓言二则" && text === "圈");
    const plug = previous.find(({ lessonTitle, text }) => lessonTitle === "寓言二则" && text === "堵上");
    assert.equal(mark.pinyin, "quān");
    assert.equal(pen.pinyin, "juàn");
    const selectedIds = new Set([mark.id, pen.id, plug.id]);
    const mastered = Object.fromEntries(previous
      .filter(({ id }) => !selectedIds.has(id))
      .map(({ id }) => [id, { attempts: 1, mistakes: 0, streak: 1 }]));
    const { items } = catalog.practice(progress, mastered, "history");
    assert.deepEqual(new Set(items.map(({ word }) => word.id)), selectedIds);

    const expectedHint = "他赶紧〔　〕那个窟窿，把羊 juàn 修得结结实实的。";
    assert.equal(maskedRoundHints(items).get(plug.id), expectedHint);
    assert.equal(maskedRoundHints([...items].reverse()).get(plug.id), expectedHint);
    assert.equal(plug.textbookHint, "他赶紧〔　〕那个窟窿，把羊圈修得结结实实的。");

    const { masks } = catalog.practice(progress, { ...mastered, [pen.id]: { attempts: 1, mistakes: 0, streak: 1 } }, "history");
    assert.equal(masks.hints[plug.id], expectedHint);
  } finally { db.close(); }
});

test("当课和历史复习读取同一已审阅的补充题，错题按题等待复习间隔", () => {
  const db = new DatabaseSync(defaultCatalogDatabasePath, { readOnly: true });
  try {
    const catalog = createCatalogService(db);
    const lessons = catalog.summaries();
    const lesson = lessons.find((entry) => entry.title === "朱德的扁担");
    const current = catalog.practice({ grade: lesson.grade, lessonId: lesson.id }, {});
    const names = current.items.filter(({ word }) => word.text === "朱德");
    assert.equal(names.length, 1);
    assert.deepEqual(new Set(names[0].word.chars), new Set(["朱", "德"]));
    assert.match(names[0].word.textbookHint, /〔　〕同志/u);
    const garden = lessons.find((entry) => entry.grade === 2 && entry.unit === 1 && entry.title === "语文园地八");
    const snake = catalog.practice({ grade: garden.grade, lessonId: garden.id }, {}).items.find(({ word }) => word.text === "蛇");
    assert.match(snake.word.textbookHint, /猩猩.*〔　〕.*白鹤/u);

    const next = lessons[lessons.indexOf(lesson) + 1];
    const progress = { grade: next.grade, lessonId: next.id };
    const pastQuestions = getScreeningQuestions(getLessons(db), progress);
    const mastered = Object.fromEntries(pastQuestions.map(({ id }) => [id, { attempts: 1, mistakes: 0, streak: 1 }]));
    const questionId = names[0].word.id;
    const recentlyMissed = { attempts: 1, mistakes: 1, streak: 0, lastReviewedAt: new Date().toISOString() };
    const cooling = catalog.practice(progress, { ...mastered, [questionId]: recentlyMissed }, "history");
    assert.equal(cooling.stats.waitingReview, 1);
    assert.deepEqual(cooling.items, []);
    const due = { ...recentlyMissed, lastReviewedAt: new Date(Date.now() - 6 * 86400000).toISOString() };
    const history = catalog.practice(progress, { ...mastered, [questionId]: due }, "history");
    assert.equal(history.items.length, 1);
    const [mistake] = history.items;
    assert.equal(mistake.historyGroup, "mistake");
    assert.deepEqual(mistake.word, names[0].word);
    assert.match(mistake.word.textbookHint, /〔　〕同志/u);
  } finally { db.close(); }
});

test("根据原有计分证据区分四类字，不把零次作答算成掌握", () => {
  const outcome = (attempts, mistakes) => characterMastery({ attempts, mistakes, streak: 0 });
  assert.equal(characterMastery(), "unreviewed");
  assert.equal(outcome(0, 0), "unreviewed");
  assert.equal(outcome(1, 0), "mastered");
  assert.equal(outcome(2, 1), "pending");
  assert.equal(outcome(3, 1), "corrected");
});

test("四上语文园地六优先考词语表，再用拉萨、哈尼等教材原词", () => {
  const db = new DatabaseSync(defaultCatalogDatabasePath, { readOnly: true });
  try {
    const catalog = createCatalogService(db);
    const lessons = catalog.summaries();
    const garden = lessons.find((item) => item.grade === 4 && item.unit === 1 && item.title === "语文园地六");
    const progress = { grade: garden.grade, lessonId: garden.id };
    const current = catalog.practice(progress, {});
    assert.deepEqual(current.items.slice(0, 3).map(({ word }) => word.text), ["陵寝", "景观", "丝绸"]);
    const byText = new Map(current.items.map(({ word }) => [word.text, word]));
    assert.deepEqual(new Set(byText.keys()), new Set(["陵寝", "景观", "丝绸", "拉萨", "大昭寺", "都江堰", "哈尼", "长廊"]));
    assert.equal(byText.get("拉萨").pinyin, "lā sà");
    assert.match(byText.get("拉萨").textbookHint, /〔　〕布达拉宫/u);
    assert.match(byText.get("长廊").textbookHint, /这条〔　〕有七百多米长/u);
    assert.ok(current.items.slice(3).every(({ word }) => word.textbookHint?.includes("〔　〕")));

    const next = lessons[lessons.indexOf(garden) + 1];
    const historyProgress = { grade: next.grade, lessonId: next.id };
    const questions = getScreeningQuestions(getLessons(db), historyProgress).filter(({ id }) => id !== byText.get("拉萨").id);
    const mastered = Object.fromEntries(questions.map(({ id }) => [id, { attempts: 1, mistakes: 0, streak: 1 }]));
    const { items } = catalog.practice(historyProgress, mastered, "history");
    assert.deepEqual(items.map(({ word }) => word), [byText.get("拉萨")]);
    assert.match(items[0].word.textbookHint, /〔　〕布达拉宫/u);
    assert.ok(items.every(({ historyGroup }) => historyGroup === "recent" || historyGroup === "basic"));
  } finally { db.close(); }
});

test("家长看板跨册去重，按字首次出现的课次区分已学未测和后续生字", () => {
  const lesson = (id, grade, unit, number, chars) => ({
    id, grade, unit, number, title: id, words: chars.map((char) => ({ chars: [char] })),
  });
  const previous = lesson("previous", 2, 1, 1, ["山", "河"]);
  const current = lesson("current", 4, 1, 1, ["湖", "海"]);
  const future = lesson("future", 4, 1, 2, ["山", "峰"]);
  const books = buildBookCharacterIndex([future, previous, current]);
  const charStats = {
    山: { attempts: 1, mistakes: 0, streak: 1 },
    河: { attempts: 1, mistakes: 1, streak: 0 },
    海: { attempts: 3, mistakes: 1, streak: 2 },
    峰: { attempts: 1, mistakes: 1, streak: 0 },
  };
  const all = groupCharacterMastery(books, current, charStats).groups;
  assert.deepEqual(all, { mastered: ["山"], corrected: ["海"], pending: ["河"], unreviewed: ["湖"], future: ["峰"] });
  const fourth = groupCharacterMastery(books, current, charStats, books.find((entry) => entry.grade === 4)).groups;
  assert.deepEqual(fourth, { ...all, pending: [] });
});

test("教材库里的已学字等于当课和历史可考的字词目标之并集，不混入古诗全文", () => {
  const db = new DatabaseSync(defaultCatalogDatabasePath, { readOnly: true });
  try {
    const catalog = createCatalogService(db);
    const lessons = getLessons(db);
    const books = buildBookCharacterIndex(lessons);
    for (const lesson of [
      lessons[0],
      lessons.find((row) => row.title === "颐和园"),
      lessons.find((row) => row.lessonKind === "classical_poetry"),
      lessons.find((row) => row.lessonKind === "classical_prose"),
    ]) {
      const progress = { grade: lesson.grade, lessonId: lesson.id };
      const currentChars = isClassicalLesson(lesson) ? [] : catalog.practice(progress, {}).items.flatMap((item) => item.word.chars);
      const historyChars = getScreeningTargetChars(lessons, progress);
      assert.deepEqual(learnedTextbookChars(books, lesson), new Set([...historyChars, ...currentChars]), lesson.title);
    }
  } finally { db.close(); }
});
