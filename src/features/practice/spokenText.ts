import type { DictationWord } from "../../../shared/types.ts";

// 浏览器朗读的是文字。同音字让易读错的题词带上词库指定的读音。
const homophones = new Map([
  ["教 jiāo", "浇"],
  ["场 cháng", "常"],
  ["粘 zhān", "沾"],
  ["都 dū", "督"],
  ["铺成 pū chéng", "扑成"],
  ["盛 chéng", "成"],
  ["扎 zā", "匝"],
  ["结 jiē", "接"],
  ["一泡 yī pāo", "一抛"],
  ["圈 juàn", "绢"],
  ["哗 huā", "花"],
  ["倒 dào", "到"],
  ["撒 sǎ", "洒"],
  ["待 dāi", "呆"],
  ["压 yà", "讶"],
  ["还 huán", "环"],
  ["爪 zhǎo", "找"],
  ["乘 shèng", "圣"],
  ["劲 jìng", "静"],
  ["卷 juǎn", "捲"],
  ["吁 yū", "迂"],
  ["露 lòu", "陋"],
]);

// 需要上下文才能读准的字，使用题目原句中的短语。
const contextualPhrases = new Map([
  ["喷 pèn", ["喷香"]],
  ["哇 wa", ["游哇游", "飘哇飘哇"]],
  ["哪 na", ["大得很哪"]],
]);

export function speechTextForWord({ text, pinyin, textbookHint }: Pick<DictationWord, "text" | "pinyin" | "textbookHint">) {
  const key = `${text} ${pinyin}`;
  const phrases = contextualPhrases.get(key);
  if (phrases && textbookHint) {
    const context = textbookHint.replaceAll("〔　〕", text);
    return phrases.find((phrase) => context.includes(phrase)) ?? text;
  }
  return homophones.get(key) ?? text;
}
