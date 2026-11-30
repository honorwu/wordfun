import assert from "node:assert/strict";
import { getLessons, requireCatalogDatabase } from "../server/db.mjs";
import { hanLength } from "../shared/domain/characters.ts";
import {
  applyReviewResult, charReviewKey, generateCurrentLessonPractice, generateScreeningPractice,
  getScreeningTargetChars, fullDictationCharsForWord, lessonOrder,
} from "../shared/domain/index.ts";
import { getScreeningQuestions } from "../shared/domain/practice.ts";
const catalogDb = requireCatalogDatabase();

try {
  const lessons = getLessons(catalogDb);
  const regularLessons = lessons.filter((lesson) => lesson.lessonKind !== "classical_poetry");
  const duplicatePrompts = [];
  const coverageErrors = [];
  const textbookErrors = [];
  const qualityErrors = [];
  const promptKey = (word) => `${word.text}\u0000${word.pinyin}`;
  let sourceCardCount = 0;
  let mergedCardCount = 0;

  for (const lesson of regularLessons) {
    const state = {
      progress: { grade: lesson.grade, lessonId: lesson.id },
      wordStats: {},
      charStats: {},
      logs: [],
    };
    const items = generateCurrentLessonPractice(lessons, state);
    const textbookWords = lesson.textbookWords ?? [];
    const textbookPrompts = new Set(textbookWords.map(promptKey));
    const textbookChars = new Set(textbookWords.flatMap(fullDictationCharsForWord));
    const uncoveredChars = new Set(lesson.words.flatMap((word) => word.chars).filter((char) => !textbookChars.has(char)));
    sourceCardCount += textbookWords.length + uncoveredChars.size;
    mergedCardCount += items.length;

    const seenPrompts = new Set();
    const supplements = [];
    for (const item of items) {
      if (hanLength(item.word.text) === 1 && !item.word.textbookHint) {
        coverageErrors.push(`${lesson.title}：单字 ${item.word.text} 缺少教材提示`);
      }
      const key = promptKey(item.word);
      if (seenPrompts.has(key)) {
        duplicatePrompts.push(`${lesson.title}：${item.word.text}`);
      }
      seenPrompts.add(key);

      // 词库质量红线检查：一/不原调、结构助词地、损坏标点、叠词拦腰挖空
      const chars = Array.from(item.word.text).filter((char) => /\p{Script=Han}/u.test(char));
      const syllables = item.word.pinyin.trim().split(/\s+/u).filter(Boolean);
      if (chars.length !== syllables.length) {
        qualityErrors.push(`${lesson.title}：${item.word.text} 拼音音节数不符（${item.word.pinyin}）`);
      } else {
        chars.forEach((char, idx) => {
          if (char === "一" && /^(yí|yì)$/u.test(syllables[idx])) {
            qualityErrors.push(`${lesson.title}：${item.word.text} 的“一”未标原调（${item.word.pinyin}）`);
          }
          if (char === "不" && syllables[idx] === "bú") {
            qualityErrors.push(`${lesson.title}：${item.word.text} 的“不”未标原调（${item.word.pinyin}）`);
          }
          if (char === "地" && idx === chars.length - 1 && chars.length >= 3 && syllables[idx] === "dì") {
            qualityErrors.push(`${lesson.title}：${item.word.text} 状语“地”误标为 dì`);
          }
        });
      }
      const hint = item.word.textbookHint ?? "";
      if (/、、|，，|。。/u.test(hint)) {
        qualityErrors.push(`${lesson.title}：${item.word.text} 语境包含损坏标点（${hint}）`);
      }
      if (chars.length >= 2) {
        const first = chars[0];
        const last = chars.at(-1);
        if ((hint.includes(`${first}〔　〕`) && !hint.includes(`${first}一〔　〕`) && !hint.includes(`滑〔　〕`)) || hint.includes(`〔　〕${last}`)) {
          qualityErrors.push(`${lesson.title}：${item.word.text} 疑似叠词拦腰挖空（${hint}）`);
        }
      }

      if (textbookPrompts.has(key)) {
        const missingTargets = fullDictationCharsForWord(item.word).filter((char) => !item.word.chars.includes(char));
        if (missingTargets.length > 0) textbookErrors.push(`${lesson.title}：${item.word.text} 未默写整词`);
      } else if (item.word.chars.some((char) => textbookChars.has(char))) {
        coverageErrors.push(`${lesson.title}：补充题重复覆盖词语表生字 ${item.word.text}`);
      } else {
        supplements.push(item.word);
      }
    }

    for (const shortWord of supplements) {
      for (const longWord of supplements) {
        if (shortWord === longWord || shortWord.text.length >= longWord.text.length) continue;
        const pos = longWord.text.indexOf(shortWord.text);
        if (pos < 0) continue;
        const sSyls = shortWord.pinyin.split(/\s+/u);
        const lSyls = longWord.pinyin.split(/\s+/u);
        if (sSyls.every((syl, idx) => lSyls[pos + idx] === syl)) {
          qualityErrors.push(`${lesson.title}：同课补充题包含重叠 ${shortWord.text} ⊂ ${longWord.text}`);
        }
      }
    }

    const missingWords = textbookWords.filter((word) => !seenPrompts.has(promptKey(word)));
    if (missingWords.length > 0) textbookErrors.push(`${lesson.title}：遗漏词语表 ${missingWords.map((word) => word.text).join("、")}`);
    const expectedOrder = [...textbookPrompts];
    const actualOrder = items.slice(0, expectedOrder.length).map((item) => promptKey(item.word));
    if (actualOrder.some((key, index) => key !== expectedOrder[index])) textbookErrors.push(`${lesson.title}：词语表未按课本顺序排在前面`);

    const expectedChars = new Set([...textbookChars, ...lesson.words.flatMap((word) => word.chars)]);
    const actualCharCounts = new Map();
    for (const char of items.flatMap((item) => item.word.chars)) {
      actualCharCounts.set(char, (actualCharCounts.get(char) ?? 0) + 1);
    }
    const missingChars = [...expectedChars].filter((char) => !actualCharCounts.has(char));
    const repeatedChars = [...actualCharCounts].filter(([char, count]) => uncoveredChars.has(char) && count !== 1).map(([char]) => char);
    if (missingChars.length > 0 || repeatedChars.length > 0) {
      coverageErrors.push(`${lesson.title}：缺少 ${missingChars.join("、") || "无"}；重复 ${repeatedChars.join("、") || "无"}`);
    }
  }

  if (duplicatePrompts.length > 0 || coverageErrors.length > 0 || textbookErrors.length > 0 || qualityErrors.length > 0) {
    throw new Error([...duplicatePrompts, ...coverageErrors, ...textbookErrors, ...qualityErrors].slice(0, 20).join("\n"));
  }

  const cricketLesson = lessons.find((lesson) => lesson.grade === 4 && lesson.unit === 1 && lesson.number === 10);
  assert.equal(cricketLesson?.title, "蟋蟀的住宅");
  const state = { progress: { grade: 4, lessonId: cricketLesson.id }, wordStats: {}, charStats: {}, logs: [] };
  const items = generateCurrentLessonPractice(lessons, state);
  assert.equal(items.length, 23);
  assert.deepEqual(new Set(items.find(({ word }) => word.text === "蟋蟀").word.chars), new Set(["蟋", "蟀"]));
  assert.deepEqual(items.slice(0, 10).map((item) => item.word.text), ["住宅", "选择", "住址", "大厅", "柔弱", "平坦", "光滑", "修理", "重要", "增长"]);
  const masteredState = {
    ...state,
    wordStats: Object.fromEntries(items.map(({ word }) => [word.id, { attempts: 1, mistakes: 0, streak: 1 }])),
  };
  assert.deepEqual(generateCurrentLessonPractice(lessons, masteredState).slice(0, 10).map((item) => item.word.text), items.slice(0, 10).map((item) => item.word.text));
  assert.equal(generateCurrentLessonPractice(lessons, masteredState).length, items.length);

  const flatItem = items.find((item) => item.word.text === "平坦");
  assert.deepEqual(flatItem.word.chars, ["平", "坦"]);
  const reviewed = applyReviewResult(state, [flatItem], new Set([charReviewKey(flatItem.word.id, "坦")]));
  assert.equal(reviewed.wordStats[flatItem.word.id].mistakes, 1);
  assert.equal(reviewed.charStats.平.mistakes, 0);
  assert.equal(reviewed.charStats.坦.mistakes, 1);

  const nextLesson = lessons.find((lesson) => lesson.grade === 4 && lesson.unit === 1 && lesson.number === 11);
  assert.ok(nextLesson);
  const historyState = { ...state, progress: { grade: 4, lessonId: nextLesson.id } };
  const historyChars = getScreeningTargetChars(lessons, historyState.progress);
  for (const char of ["柔", "弱", "平", "坦", "光", "滑"]) assert.ok(historyChars.includes(char));
  const selectiveHistoryState = {
    ...historyState,
    wordStats: Object.fromEntries(getScreeningQuestions(lessons, historyState.progress)
      .filter(({ id }) => id !== flatItem.word.id)
      .map(({ id }) => [id, { attempts: 1, mistakes: 0, streak: 1 }])),
  };
  const selectiveHistory = generateScreeningPractice(lessons, selectiveHistoryState, 20);
  assert.deepEqual(selectiveHistory.map(({ word }) => word), [flatItem.word]);
  assert.ok(selectiveHistory.every(({ historyGroup }) => historyGroup === "recent" || historyGroup === "basic"));
  const recentMistakeState = { ...selectiveHistoryState, wordStats: { ...selectiveHistoryState.wordStats, ...reviewed.wordStats } };
  assert.deepEqual(generateScreeningPractice(lessons, recentMistakeState, 20), []);
  const dueAt = new Date(Date.now() - 8 * 86400000).toISOString();
  recentMistakeState.wordStats[flatItem.word.id] = {
    ...reviewed.wordStats[flatItem.word.id], lastReviewedAt: dueAt, lastMistakeAt: dueAt,
  };
  assert.deepEqual(generateScreeningPractice(lessons, recentMistakeState, 20).map(({ word, historyGroup }) => [word, historyGroup]), [
    [flatItem.word, "mistake"],
  ]);
  assert.ok(generateScreeningPractice(lessons, historyState, 20).every((item) => lessonOrder(lessons.find((lesson) => lesson.id === item.word.lessonId)) < lessonOrder(nextLesson)));

  const singleTextbookWord = { id: "single-textbook", text: "光", pinyin: "guāng", chars: ["光"], grade: 4, lessonId: "single-lesson", lessonTitle: "单字词", category: "一类" };
  const singleLesson = {
    id: "single-lesson", grade: 4, unit: 1, number: 1, title: "单字词",
    words: [{ ...singleTextbookWord, id: "single-character" }],
    textbookWords: [singleTextbookWord],
    dictationWords: [singleTextbookWord],
  };
  assert.deepEqual(generateCurrentLessonPractice([singleLesson], { ...state, progress: { grade: 4, lessonId: singleLesson.id } }).map((item) => item.word.text), ["光"]);

  console.log(
    JSON.stringify(
      {
        lessonsAudited: regularLessons.length,
        sourceCardCount,
        mergedCardCount,
        removedDuplicateCards: sourceCardCount - mergedCardCount,
        duplicatePrompts: 0,
        characterCoverageErrors: 0,
        textbookCoverageErrors: 0,
        qualityRedlineErrors: 0,
        cricketLessonPrompts: items.length,
      },
      null,
      2,
    ),
  );
} finally {
  catalogDb.close();
}
