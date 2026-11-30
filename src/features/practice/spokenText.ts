import type { DictationWord } from "../../../shared/types.ts";

// 浏览器朗读的是文字。同音字让易读错的题词带上词库指定的读音。
const homophones = new Map([
  ["教 jiāo", "浇"],
  ["场 cháng", "常"],
  ["粘 zhān", "沾"],
  ["都 dū", "督"],
  ["铺成 pū chéng", "扑成"],
  ["铺到 pū dào", "扑到"],
  ["盛 chéng", "成"],
  ["扎 zā", "匝"],
  ["结 jiē", "接"],
  ["一泡 yī pāo", "一抛"],
  ["一转 yī zhuàn", "一赚"],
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
  // 常见多音单字与双字词防 TTS 误读
  ["薄 báo", "雹"],
  ["挨 āi", "哀"],
  ["闷 mēn", "焖"],
  ["差 chà", "岔"],
  ["缝 fèng", "凤"],
  ["干 gān", "肝"],
  ["称 chēng", "撑"],
  ["削 xiāo", "消"],
  ["处 chù", "触"],
  ["朝 cháo", "潮"],
  ["折 zhé", "哲"],
  ["驮 tuó", "驼"],
  ["和弄 huò nòng", "货弄"],
  ["旋风 xuàn fēng", "炫风"],
  ["抹布 mā bù", "妈布"],
  ["夹起 jiā qǐ", "加起"],
  ["涨得 zhàng de", "账的"],
  ["颠得 diān de", "癫的"],
  ["吹得 chuī de", "吹的"],
  ["冷得 lěng de", "冷的"],
  ["亏得 kuī de", "亏的"],
  ["猜得出 cāi de chū", "猜的出"],
  ["呕吐 ǒu tù", "偶兔"],
  ["朝鲜 cháo xiǎn", "潮显"],
  ["理发 lǐ fà", "理法"],
  ["答应 dā ying", "搭应"],
  ["暖和 nuǎn huo", "暖货"],
  ["嚷嚷 rāng rang", "囔囔"],
  ["好客 hào kè", "号客"],
  ["水分 shuǐ fèn", "水份"],
  ["空地 kòng dì", "控地"],
  ["空隙 kòng xì", "控细"],
  ["匀称 yún chèn", "云衬"],
  ["不禁 bù jīn", "不斤"],
  ["天分 tiān fèn", "天份"],
  ["挨打 ái dǎ", "癌打"],
  ["挨揍 ái zòu", "癌揍"],
  ["背着 bēi zhe", "杯着"],
  ["钉着 dìng zhe", "定着"],
  ["钉上 dìng shàng", "定上"],
  ["风号浪吼 fēng háo làng hǒu", "风豪浪吼"],
  ["萎 wěi", "伟"],
  ["绿漆 lǜ qī", "律七"],
]);

// 需要上下文才能读准的字，使用题目原句中的短语。
const contextualPhrases = new Map([
  ["喷 pèn", ["喷香"]],
  ["哇 wa", ["游哇游", "飘哇飘哇"]],
  ["哪 na", ["大得很哪"]],
  ["啦 la", ["沙啦沙啦", "谢谢你啦"]],
  ["哩 li", ["管他狼哩", "下不了决心哩"]],
  ["哄 hǒng", ["哄我午睡"]],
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
