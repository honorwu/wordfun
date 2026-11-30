import { hanChars } from "./materials.mjs";

const selectTextbookSupplement = (reviewed, generated) => {
  if (!reviewed) return generated;
  if (!generated || reviewed.replaces || reviewed.word !== reviewed.char) return reviewed;
  return generated.word !== generated.char || (reviewed.kind !== "课文原句" && generated.kind === "课文原句")
    ? generated : reviewed;
};

const hanSubstrSamePinyin = (shortPrompt, longPrompt) => {
  const shortChars = hanChars(shortPrompt.word);
  const longChars = hanChars(longPrompt.word);
  if (shortChars.length === 0 || shortChars.length >= longChars.length) return false;
  const shortStr = shortChars.join("");
  const longStr = longChars.join("");
  const pos = longStr.indexOf(shortStr);
  if (pos < 0) return false;
  const shortSyls = shortPrompt.pinyin.trim().split(/\s+/u);
  const longSyls = longPrompt.pinyin.trim().split(/\s+/u);
  if (shortSyls.length !== shortChars.length || longSyls.length !== longChars.length) return false;
  return shortSyls.every((syl, idx) => longSyls[pos + idx] === syl);
};

export const compileSupplementWords = (lesson, reviewedPrompts) => {
  const reviewed = new Map(reviewedPrompts.map((entry) => [entry.char, entry]));
  const generated = new Map(lesson.supplementPrompts.map((entry) => [entry.char, entry]));
  const covered = new Set(lesson.words.flatMap((entry) => hanChars(entry.text)));
  const ordered = [...lesson.chars].sort((left, right) => left.order - right.order || (left.char > right.char) - (left.char < right.char));
  const wordsByPrompt = new Map();
  for (const { char } of ordered) {
    if (covered.has(char)) continue;
    covered.add(char);
    const chosen = selectTextbookSupplement(reviewed.get(char), generated.get(char));
    if (!chosen || (chosen.word === char && !chosen.hint)) {
      throw new Error(`《${lesson.title}》的补充题缺少教材语境：${char}`);
    }
    const key = `${chosen.word}\u0000${chosen.pinyin}`;
    const existing = wordsByPrompt.get(key);
    if (!existing) {
      wordsByPrompt.set(key, { prompt: chosen, targets: [char] });
      continue;
    }
    existing.targets.push(char);
    if (!existing.prompt.hint && chosen.hint) existing.prompt = chosen;
  }

  // 同课内若某补充题是另一较长补充题的同音子串（如“反动 ⊂ 反动派”、“撒 ⊂ 播撒”），
  // 由较长词吸收其目标字，避免同一课重复默写重叠词。
  const entries = [...wordsByPrompt.values()];
  const absorbed = new Set();
  for (const entry of entries) {
    const container = entries.find((candidate) => candidate !== entry && !absorbed.has(candidate) && hanSubstrSamePinyin(entry.prompt, candidate.prompt));
    if (!container) continue;
    for (const target of entry.targets) {
      if (!container.targets.includes(target)) container.targets.push(target);
    }
    absorbed.add(entry);
  }
  return entries.filter((entry) => !absorbed.has(entry));
};
