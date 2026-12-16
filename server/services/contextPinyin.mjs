import { pinyin } from "pinyin-pro";

const han = /\p{Script=Han}/u;

// 教材注音和按原句审阅的读音。带上语境，以免给同一个字的其他用法换音。
const reviewedPhrases = Object.entries({
  教小鲤鱼: ["教", "jiāo"],
  喜鹊阿姨教道: ["教", "jiāo"],
  教喜鹊弟弟: ["教", "jiāo"],
  教他们做游戏: ["教", "jiāo"],
  教他们学: ["教", "jiāo"],
  教她叠花篮: ["教", "jiāo"],
  游哇游: ["哇", "wa"],
  脑袋: ["袋", "dai"],
  就得告别: ["得", "děi"],
  稻上场: ["场", "cháng"],
  粘在: ["粘", "zhān"],
  粘住: ["粘", "zhān"],
  天都峰: ["都", "dū"],
  金鸡叫天都: ["都", "dū"],
  大得很哪: ["大得很哪", "dà de hěn na"],
  寒号鸟: ["号", "háo"],
  冷得像冰窖: ["得", "de"],
  铺上了鲜红: ["铺", "pū"],
  凤凰花铺成: ["铺", "pū"],
  盛满清水: ["盛", "chéng"],
  盛放蚕茧: ["盛", "chéng"],
  骨碌碌一转: ["一转", "yí zhuàn"],
  扎了一只风筝: ["扎", "zā"],
  吹得无影无踪: ["得", "de"],
  "啊，通往": ["啊", "à"],
  炸酱面: ["炸", "zhá"],
  结一个苹果般的太阳: ["结", "jiē"],
  一泡尿: ["一泡", "yī pāo"],
  倒不如: ["倒", "dào"],
  "哗，哗，哗": ["哗，哗，哗", "huā huā huā"],
  耳朵一扇: ["扇", "shān"],
  打打滚倒挺舒服: ["倒", "dào"],
  待不住: ["待", "dāi"],
  蚂蚁待在: ["待", "dāi"],
  让人待在: ["待", "dāi"],
  猜得出: ["得", "de"],
  挑促织: ["挑", "tiǎo"],
  沙啦沙啦: ["沙啦沙啦", "shā la shā la"],
  飘哇飘哇: ["飘哇飘哇", "piāo wa piāo wa"],
  往哪里还: ["还", "huán"],
  请你还到: ["还", "huán"],
  病号灶盛来: ["盛", "chéng"],
  赵一曼: ["一", "yī"],
  朝辞白帝: ["朝", "zhāo"],
  千里江陵一日还: ["还", "huán"],
  朝鲜: ["鲜", "xiǎn"],
  前爪相互抵着: ["爪", "zhǎo"],
  一乘轿子: ["一乘", "yí shèng"],
  那乘轿子: ["乘", "shèng"],
  劲吹: ["劲", "jìng"],
  扇得好: ["扇得", "shān de"],
  扇得太急: ["扇得", "shān de"],
  一模一样: ["模", "mú"],
  裁缝: ["缝", "feng"],
  夹起布料: ["夹", "jiā"],
  一卷布料: ["卷", "juǎn"],
  头发打成卷: ["卷", "juǎn"],
  "哩，": ["哩", "li"],
  "哩！": ["哩", "li"],
  旋风: ["旋", "xuàn"],
  涨得通红: ["涨得", "zhàng de"],
  涨得大大的: ["涨得", "zhàng de"],
  呕吐: ["吐", "tù"],
  未肯降: ["降", "xiáng"],
  琵琶马上催: ["琶", "pá"],
  长征人未还: ["还", "huán"],
  龙城飞将: ["将", "jiàng"],
  不教胡马度阴山: ["不教", "bù jiāo"],
  生当作人杰: ["当", "dāng"],
  死亦为鬼雄: ["为", "wéi"],
  嫦娥应悔: ["应", "yīng"],
  肝脏: ["脏", "zàng"],
  谢谢你啦: ["啦", "la"],
  身着短甲: ["着", "zhuó"],
  战车千乘: ["乘", "shèng"],
  吁哩哩哩: ["吁", "yū"],
  露过面: ["露", "lòu"],
  露露脸: ["露露", "lòu lòu"],
  手脚都不露: ["露", "lòu"],
  脸还是露不成: ["露", "lòu"],
  啊呜: ["啊", "ā"],
  唉声叹气: ["唉", "āi"],
  亏得眼睛: ["得", "de"],
  葡萄架: ["萄", "tao"],
  紫葡萄: ["萄", "tao"],
  舒服: ["服", "fu"],
  屁股: ["股", "gu"],
  哀号: ["号", "háo"],
  风号浪吼: ["号", "háo"],
  簸箕: ["簸箕", "bò ji"],
  和弄: ["和", "huò"],
  颤巍巍: ["颤巍巍", "chàn wēi wēi"],
  颠得: ["得", "de"],
  有多重: ["重", "zhòng"],
  里面钉着: ["钉", "dìng"],
  钉上一枚铁钉: ["钉上", "dìng shàng"],
  背着年迈: ["背", "bēi"],
  挨打: ["挨", "ái"],
  挨揍: ["挨", "ái"],
  一直铺到: ["铺", "pū"],
  一溜烟: ["一溜烟", "yī liù yān"],
  只闻到: ["只", "zhǐ"],
  慢慢地: ["地", "de"],
  自言自语地说: ["地", "de"],
  寂寞地躺: ["地", "de"],
  镇定地站: ["地", "de"],
  浩浩荡荡地飞: ["地", "de"],
  快长啊: ["长", "zhǎng"],
  毽子: ["子", "zi"],
  钩子: ["子", "zi"],
  铲子: ["子", "zi"],
  锯子: ["子", "zi"],
  斧子: ["子", "zi"],
  缸子: ["子", "zi"],
  骆驼: ["驼", "tuo"],
  斧头: ["头", "tou"],
  笼盖四野: ["笼", "lǒng"],
  风吹草低见牛羊: ["见", "xiàn"],
  林子方: ["子", "zǐ"],
  独在异乡为异客: ["为", "wéi"],
  一道残阳铺水中: ["铺", "pū"],
  只缘身在此山中: ["只", "zhǐ"],
  足跌没水中: ["没", "mò"],
  而身为宋国笑: ["为", "wéi"],
  故为精卫: ["为", "wéi"],
  叽叽喳喳: ["叽叽喳喳", "jī jī zhā zhā"],
}).map(([phrase, [word, reading]]) => ({
  phrase,
  wordStart: phrase.indexOf(word),
  offsets: Array.from(word).flatMap((char, index) => han.test(char) ? [index] : []),
  syllables: reading.split(" "),
}));

export function readContextPinyin(text) {
  const reviewed = new Map();
  for (const { phrase, wordStart, offsets, syllables } of reviewedPhrases) {
    for (let found = text.indexOf(phrase); found >= 0; found = text.indexOf(phrase, found + 1)) {
      const start = Array.from(text.slice(0, found + wordStart)).length;
      offsets.forEach((offset, index) => reviewed.set(start + offset, syllables[index]));
    }
  }
  return { reviewed, automatic: pinyin(text, { type: "array", nonZh: "spaced", v: false }) };
}

export function readTextPinyin(text) {
  const { reviewed, automatic } = readContextPinyin(text);
  return Array.from(text).flatMap((char, index) => han.test(char) ? [reviewed.get(index) ?? automatic[index]] : []);
}

// 小学语文词语注音统一对“一、不”标原调（读变调），保留轻声（如“来不及 lái bu jí”）。
export function normalizeDictationPinyin(word, syllables) {
  const chars = Array.from(word).filter((char) => han.test(char));
  if (chars.length !== syllables.length) return syllables;
  return syllables.map((syllable, index) => {
    const char = chars[index];
    if (char === "一" && (syllable === "yí" || syllable === "yì")) return "yī";
    if (char === "不" && syllable === "bú") return "bù";
    return syllable;
  });
}
