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
  一泡尿: ["一泡", "yì pāo"],
  倒不如: ["倒", "dào"],
  "哗，哗，哗": ["哗，哗，哗", "huā huā huā"],
  耳朵一扇: ["扇", "shān"],
  滚倒挺舒服: ["倒", "dào"],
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
  裁缝: ["缝", "féng"],
  夹起布料: ["夹", "jiā"],
  一卷布料: ["卷", "juǎn"],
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
  生当作人杰: ["当", "dāng"],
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
  簸箕: ["簸箕", "bò ji"],
  和弄: ["和", "huò"],
  颤巍巍: ["颤巍巍", "chàn wēi wēi"],
  颠得: ["得", "de"],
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
