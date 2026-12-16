import { BookOpenCheck } from "lucide-react";
import { useMemo, useState } from "react";
import type { AppState, DictationWord, LessonSummary, QuestionCarryover } from "../../../shared/types.ts";
import { isVocabularyLesson, lessonOrder } from "../../../shared/domain/catalog.ts";
import { hasQuestionAttempt, isMasteredChar, isQuestionCarryoverActive, questionLearningState } from "../../../shared/domain/reviewPolicy.ts";
import { lessonLabel } from "../../lib/lessonPresentation";

const labels = {
  mastered: "整题已掌握",
  pending: "已练待巩固",
  unreviewed: "整题未默",
  future: "后续课",
};
const statuses = Object.keys(labels) as Array<keyof typeof labels>;
const bookKey = ({ grade, unit }: LessonSummary) => `${grade}-${unit}`;
const gradeNames = ["", "一", "二", "三", "四", "五", "六"];
const previewSize = 6;
const pageSize = 48;

export function MarkedQuestionText({ text, targets, wrongChars }: {
  text: string;
  targets: readonly string[];
  wrongChars?: ReadonlySet<string>;
}) {
  return Array.from(text).map((char, index) => (
    <span
      className={[targets.includes(char) && "target-character", wrongChars?.has(char) && "wrong-character"].filter(Boolean).join(" ")}
      key={index}
    >{char}</span>
  ));
}

export function QuestionMasteryPanel({ charStats, questions, lessons, progress, reviewCarryover, wordStats, wrongCharsById }: {
  charStats: AppState["charStats"];
  questions: DictationWord[];
  lessons: LessonSummary[];
  progress: LessonSummary;
  reviewCarryover: Record<string, QuestionCarryover>;
  wordStats: AppState["wordStats"];
  wrongCharsById: ReadonlyMap<string, ReadonlySet<string>>;
}) {
  const [selectedBook, setSelectedBook] = useState("all");
  const [selectedStatus, setSelectedStatus] = useState<keyof typeof labels>();
  const [visibleQuestionCount, setVisibleQuestionCount] = useState(previewSize);
  const { books, groups, allTargets, learnedTargets, attemptedTargets, attemptedTotal } = useMemo(() => {
    const lessonsById = new Map(lessons.map((lesson) => [lesson.id, lesson]));
    const bookMap = new Map<string, LessonSummary>();
    const grouped: Record<keyof typeof labels, Array<{ question: DictationWord; lesson: LessonSummary; carried?: boolean }>> = {
      mastered: [], pending: [], unreviewed: [], future: [],
    };
    const allTargetSet = new Set<string>();
    const learnedTargetSet = new Set<string>();
    const attemptedTargetSet = new Set<string>();
    let attemptedCount = 0;
    const progressOrder = lessonOrder(progress);
    for (const question of questions) {
      const lesson = lessonsById.get(question.lessonId);
      if (!lesson || !isVocabularyLesson(lesson)) continue;
      const book = bookKey(lesson);
      bookMap.set(book, lesson);
      if (selectedBook !== "all" && selectedBook !== book) continue;

      for (const char of question.chars) allTargetSet.add(char);
      if (lessonOrder(lesson) > progressOrder) {
        grouped.future.push({ question, lesson });
        continue;
      }

      const stat = wordStats[question.id];
      const carryover = reviewCarryover[question.id];
      const carried = isQuestionCarryoverActive(stat, carryover);
      const attempted = hasQuestionAttempt(stat) || carried;
      if (attempted) attemptedCount++;
      for (const char of question.chars) {
        learnedTargetSet.add(char);
        if (attempted) attemptedTargetSet.add(char);
      }
      const group = questionLearningState(stat, carryover);
      grouped[group].push({ question, lesson, carried });
    }
    return {
      books: bookMap,
      groups: grouped,
      allTargets: allTargetSet,
      learnedTargets: learnedTargetSet,
      attemptedTargets: attemptedTargetSet,
      attemptedTotal: attemptedCount,
    };
  }, [lessons, questions, progress, selectedBook, wordStats, reviewCarryover]);

  const masteredCharTotal = useMemo(() => [...learnedTargets].filter((char) => isMasteredChar(charStats[char])).length, [learnedTargets, charStats]);
  if (!books.size) return null;
  const masteredTotal = groups.mastered.length;
  const learnedTotal = masteredTotal + groups.pending.length + groups.unreviewed.length;
  const masteryPercent = masteredTotal === learnedTotal ? 100 : Math.min(99.9, Math.round(masteredTotal / learnedTotal * 1000) / 10);
  const status = selectedStatus ?? statuses.find((key) => groups[key].length > 0) ?? "unreviewed";
  const visibleQuestions = groups[status].slice(0, visibleQuestionCount);

  return (
    <section className="panel wide question-mastery-panel">
      <div className="mastery-heading">
        <div>
          <div className="panel-heading"><BookOpenCheck size={20} aria-hidden="true" /><h2>字词掌握进度</h2></div>
          <p>统计到当前课（含本课）。首次写对或错题连对 2 次即算掌握；刚写错的题会按自然日 2 / 5 / 10 天阶梯间隔复练。考察字按字去重，古诗文按整篇另计。</p>
        </div>
        <label>教材范围
          <select value={selectedBook} onChange={(event) => {
            setSelectedBook(event.target.value);
            setVisibleQuestionCount(previewSize);
          }}>
            <option value="all">全部教材</option>
            {[...books.entries()].sort(([, left], [, right]) => lessonOrder(left) - lessonOrder(right)).map(([key, book]) => (
              <option key={key} value={key}>{gradeNames[book.grade]}年级{book.unit === 1 ? "上" : "下"}册</option>
            ))}
          </select>
        </label>
      </div>
      <dl className="mastery-summary">
        {[
          { label: "已掌握整题", value: masteredTotal, total: learnedTotal, unit: "题",
            note: learnedTotal ? `占已学字词题的 ${masteryPercent}%` : "当前范围暂无已学题" },
          { label: "已掌握考察字", value: masteredCharTotal, total: learnedTargets.size, unit: "字",
            note: `所选教材共 ${allTargets.size} 个考察字` },
          { label: "已练题覆盖的字", value: attemptedTargets.size, total: learnedTargets.size, unit: "字",
            note: `来自 ${attemptedTotal} 道已练题` },
        ].map(({ label, value, total, unit, note }) => (
          <div className="mastery-metric" key={label}>
            <dt>{label}</dt>
            <dd className="mastery-metric-value"><strong>{value}</strong> / {total} {unit}</dd>
            <dd className="mastery-metric-bar"><progress aria-hidden="true" value={value} max={Math.max(1, total)} /></dd>
            <dd className="mastery-metric-note">{note}</dd>
          </div>
        ))}
      </dl>
      <h3 className="mastery-list-heading">按状态查看题目</h3>
      <div className="mastery-statuses" role="group" aria-label="题目掌握状态">
        {statuses.map((key) => (
          <button key={key} type="button" aria-pressed={status === key} onClick={() => {
            setSelectedStatus(key);
            setVisibleQuestionCount(previewSize);
          }}>{labels[key]} <strong>{groups[key].length}</strong></button>
        ))}
      </div>
      {visibleQuestions.length ? (
        <>
          <p className="muted">下划线标出考察字，红字标出有记录的错字。</p>
          <ul className="mastery-question-list" aria-label={labels[status]}>
            {visibleQuestions.map(({ question, lesson, carried }) => {
              const wrongChars = wrongCharsById.get(question.id);
              return (
                <li key={question.id} className="mastery-question-item">
                  <strong aria-label={`${question.text}，考察字 ${question.chars.join("、")}${wrongChars?.size ? `，曾错字 ${[...wrongChars].join("、")}` : ""}`}>
                    <MarkedQuestionText text={question.text} targets={question.chars} wrongChars={wrongChars} />
                  </strong>
                  <small>{lessonLabel(lesson)}{carried && " · 历史错字复练"}</small>
                </li>
              );
            })}
          </ul>
          {visibleQuestions.length < groups[status].length && (
            <button className="show-more-logs" type="button" onClick={() => setVisibleQuestionCount((current) => current + pageSize)}>
              显示更多 · 已显示 {visibleQuestions.length} / {groups[status].length} 题
            </button>
          )}
        </>
      ) : <p className="muted">所选范围没有这类题目。</p>}
    </section>
  );
}
