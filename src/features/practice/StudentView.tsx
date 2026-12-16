import { BookOpen, Check, ChevronRight, ClipboardCheck, History, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { DictationWord, Grade, LessonSummary, PracticeItem, PracticeLesson, PracticeMasks, PracticeStats, WordIssue, WordIssueKind } from "../../../shared/types.ts";
import type { PracticeMode, PracticePhase, CorrectionItem } from "./types";
import { historyMistakeCooldownSteps, historyRoundWordLimit, isClassicalLesson } from "../../../shared/domain/index.ts";
import { findWordIssue } from "../../../shared/domain/wordIssues.ts";
import { gradeNames } from "../../data/metadata";
import { termLabel, lessonNumberLabel, shortBookLabel, availableGrades } from "../../lib/lessonPresentation";
import { CorrectionView } from "./CorrectionView";
import { PoetryCard } from "./PoetryCard";
import { DictationCard } from "./DictationCard";
import { ReviewCards } from "./ReviewCards";
import { useSpeechPlayback } from "./useSpeechPlayback";
import { idleSpeechPlayback } from "./types";

export interface StudentViewProps {
  loading: boolean;
  loadError: string;
  waitingForSave: boolean;
  onRetry: () => void;
  correctionItems: CorrectionItem[];
  items: PracticeItem[];
  masks?: PracticeMasks;
  lastResult: { total: number; wrongQuestions: number; wrongChars: number; conqueredMistakes: number };
  lesson: PracticeLesson;
  lessons: LessonSummary[];
  mode: PracticeMode;
  onFinish: () => void;
  onFinishCorrection: () => void;
  onRestart: () => void;
  onSave: () => void;
  onSelectLesson: (lesson: LessonSummary) => void;
  onSelectMode: (mode: PracticeMode) => void;
  onToggleWrong: (wordId: string, char: string) => void;
  onToggleIssue: (word: DictationWord, kind: WordIssueKind) => void;
  phase: PracticePhase;
  stats: PracticeStats & { todayCount: number; streakDays: number };
  wrongCharKeys: Set<string>;
  wordIssues: WordIssue[];
}

export function StudentView({
  loading,
  loadError,
  waitingForSave,
  onRetry,
  correctionItems,
  items,
  masks,
  lastResult,
  lesson,
  lessons,
  mode,
  onFinish,
  onFinishCorrection,
  onRestart,
  onSave,
  onSelectLesson,
  onSelectMode,
  onToggleWrong,
  onToggleIssue,
  phase,
  stats,
  wrongCharKeys,
  wordIssues,
}: StudentViewProps) {
  const [finishArmed, setFinishArmed] = useState(false);
  const [activeItemIndex, setActiveItemIndex] = useState(0);
  const [speechRate, setSpeechRate] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem("ziqu-speech-rate"));
      return saved === 0.72 || saved === 0.85 || saved === 1 ? saved : 0.85;
    } catch { return 0.85; }
  });
  const [autoAdvance, setAutoAdvance] = useState<boolean>(() => {
    try { return window.localStorage.getItem("ziqu-auto-advance") === "1"; } catch { return false; }
  });
  const historyCounts = { mistake: 0, recent: 0, basic: 0 };
  for (const { historyGroup } of items) {
    if (historyGroup) historyCounts[historyGroup]++;
  }
  const safeActiveItemIndex = Math.max(0, Math.min(activeItemIndex, Math.max(0, items.length - 1)));
  const lessonIsClassical = isClassicalLesson(lesson);
  const lessonIsProse = lesson.lessonKind === "classical_prose";
  const isPoetryMode = mode === "lesson" && lessonIsClassical;
  const isProseMode = mode === "lesson" && lessonIsProse;
  const { speechPlayback, speechError, clearSpeechError, stopPlayback, startDoublePlayback } = useSpeechPlayback({
    items, isPoetryMode, phase, onActivate: setActiveItemIndex, rate: speechRate, autoAdvance,
  });
  const updateSpeechRate = (nextRate: number) => {
    setSpeechRate(nextRate);
    try { window.localStorage.setItem("ziqu-speech-rate", String(nextRate)); } catch { /* ignore */ }
  };
  const toggleAutoAdvance = () => {
    setAutoAdvance((current) => {
      const next = !current;
      try { window.localStorage.setItem("ziqu-auto-advance", next ? "1" : "0"); } catch { /* ignore */ }
      return next;
    });
  };
  const grades = availableGrades(lessons);
  const terms = Array.from(new Set(lessons.filter((item) => item.grade === lesson.grade).map((item) => item.unit))).sort();
  const bookLabelsByLesson = useMemo(() => new Map(lessons.map((item) => [item.id, shortBookLabel(item)])), [lessons]);
  const activeMasks = phase === "dictating" && items.length ? masks : undefined;
  const maskedHints = useMemo(() => new Map(Object.entries(activeMasks?.hints ?? {})), [activeMasks]);
  const awaitingRound = loading || Boolean(loadError);
  const lessonChoices = useMemo(() => lessons
    .filter((entry) => entry.grade === lesson.grade && entry.unit === lesson.unit)
    .map((entry) => {
      const pendingLabel = entry.lessonKind === "classical_poetry"
        ? "古诗默写"
        : entry.lessonKind === "classical_prose"
          ? "古文默写"
          : `第${entry.number}课`;
      const maskedTitle = activeMasks?.lessonTitles[entry.id] ?? entry.title;
      const label = awaitingRound ? pendingLabel : lessonNumberLabel(entry, maskedTitle);
      return { id: entry.id, label };
    }), [lessons, lesson.grade, lesson.unit, awaitingRound, activeMasks]);
  const displayedLessonLabel = lessonChoices.find((entry) => entry.id === lesson.id)?.label ?? "当前课次";
  const questions = useMemo(() => items.map(({ word, reasons, mistakeReview }, index) => {
    const bookLabel = bookLabelsByLesson.get(word.lessonId);
    const title = activeMasks?.itemTitles[word.id] ?? word.lessonTitle;
    return {
      word,
      lessonSource: bookLabel ? `${bookLabel} · ${title}` : title,
      textbookExcerpt: reasons.includes("课文取词"),
      mistakeReview,
      poem: isPoetryMode ? word.poem ?? lesson.classicalTexts?.[index] : undefined,
    };
  }), [items, bookLabelsByLesson, activeMasks, isPoetryMode, lesson.classicalTexts]);

  const pickFirstLesson = (grade: Grade, term?: number) => {
    const first = lessons.find((item) => item.grade === grade && (term ? item.unit === term : true));
    if (first) onSelectLesson(first);
  };

  useEffect(() => {
    stopPlayback();
    clearSpeechError();
    setActiveItemIndex(0);
    setFinishArmed(false);
  }, [items, lesson.id, mode, stopPlayback, clearSpeechError]);

  useEffect(() => {
    if (phase !== "dictating") {
      stopPlayback();
      return;
    }
    setActiveItemIndex(0);
  }, [phase, stopPlayback]);

  useEffect(() => {
    if (!finishArmed) return;
    const timeout = window.setTimeout(() => setFinishArmed(false), 4000);
    return () => window.clearTimeout(timeout);
  }, [finishArmed]);

  const activateItem = (nextIndex: number) => {
    const clampedIndex = Math.max(0, Math.min(items.length - 1, nextIndex));
    if (clampedIndex !== safeActiveItemIndex) stopPlayback();
    setActiveItemIndex(clampedIndex);
  };

  const moveActiveItem = (direction: -1 | 1) => {
    const nextIndex = Math.max(0, Math.min(items.length - 1, safeActiveItemIndex + direction));
    if (nextIndex === safeActiveItemIndex) return;
    stopPlayback();
    setActiveItemIndex(nextIndex);
    window.requestAnimationFrame(() => {
      document.querySelector(`[data-item-index="${nextIndex}"]`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  };

  const confirmFinish = () => {
    if (!finishArmed) {
      setFinishArmed(true);
      return;
    }
    stopPlayback();
    setFinishArmed(false);
    setActiveItemIndex(0);
    onFinish();
  };

  useEffect(() => {
    if (phase !== "dictating" || isPoetryMode || items.length === 0) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, select, textarea, [contenteditable='true']")) return;

      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        if (target?.closest("button, a")) target.blur();
        moveActiveItem(event.key === "ArrowLeft" ? -1 : 1);
        return;
      }
      if (target?.closest("button, a")) return;

      if (event.code === "Space") {
        if (event.repeat) return;
        event.preventDefault();
        void startDoublePlayback(safeActiveItemIndex);
        return;
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isPoetryMode, items.length, phase, safeActiveItemIndex, startDoublePlayback]);

  if (phase === "correcting") {
    return (
      <CorrectionView
        items={correctionItems}
        onFinish={onFinishCorrection}
      />
    );
  }

  if (phase === "done") {
    return (
      <section className="student-main">
        <div className="result-card">
          <span className="result-spark"><Sparkles size={34} /></span>
          <p className="eyebrow">默写完成</p>
          <h1>{lastResult.wrongQuestions === 0 ? "全对通关，太棒了！" : "订正完成，继续加油"}</h1>
          <p>
            这次完成了 <strong>{lastResult.total}</strong> 道题，
            {lastResult.wrongQuestions === 0 ? "没有标记错字。" : <>共 <strong>{lastResult.wrongQuestions}</strong> 道错题，涉及 <strong>{lastResult.wrongChars}</strong> 个错字。</>}
          </p>
          <ul className="result-highlights" aria-label="本轮收获">
            {lastResult.conqueredMistakes > 0 && (
              <li className="is-highlight">消灭 <strong>{lastResult.conqueredMistakes}</strong> 道老错题</li>
            )}
            {stats.streakDays > 0 && (
              <li>已连续打卡 <strong>{stats.streakDays}</strong> 天</li>
            )}
            <li>今日累计 <strong>{stats.todayCount}</strong> 题</li>
          </ul>
          <button className="primary-button large" type="button" onClick={onRestart}>
            {mode === "history" ? "开始下一轮" : "再默写一次"}<ChevronRight size={20} />
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className={`student-main practice-mode-${mode}`}>
      <div className="lesson-banner">
        <div className="lesson-context">
          <p>当前课次 <strong>{gradeNames[lesson.grade]}{termLabel(lesson.unit)}</strong></p>
          <div className="today-pill">今天已默写 <strong>{stats.todayCount}</strong> 项</div>
        </div>
        <h1>{displayedLessonLabel}</h1>
        <div className="student-lesson-picker" aria-label="选择当前课次">
          <label>
            <span>年级</span>
            <select value={lesson.grade} onChange={(event) => pickFirstLesson(Number(event.target.value) as Grade)}>
              {grades.map((grade) => <option key={grade} value={grade}>{gradeNames[grade]}</option>)}
            </select>
          </label>
          <label>
            <span>册别</span>
            <select value={lesson.unit} onChange={(event) => pickFirstLesson(lesson.grade, Number(event.target.value))}>
              {terms.map((term) => <option key={term} value={term}>{termLabel(term)}</option>)}
            </select>
          </label>
          <label className="student-lesson-field">
            <span>课次</span>
            <select value={lesson.id} onChange={(event) => {
              const nextLesson = lessons.find((item) => item.id === event.target.value);
              if (nextLesson) onSelectLesson(nextLesson);
            }}>
              {lessonChoices.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="practice-tabs" role="group" aria-label="复习方式">
        <button className="lesson-mode" aria-pressed={mode === "lesson"} type="button" onClick={() => onSelectMode("lesson")}>
          <span className="practice-tab-icon"><BookOpen size={18} aria-hidden="true" /></span>
          <span className="practice-tab-label"><strong>当课复习</strong><small>{lessonIsProse ? "本课古文全文" : lessonIsClassical ? "本课古诗全文" : "本课词语和生字"}</small></span>
          {mode === "lesson" && <Check className="practice-tab-check" size={16} aria-hidden="true" />}
        </button>
        <button className="history-mode" aria-pressed={mode === "history"} type="button" onClick={() => onSelectMode("history")}>
          <span className="practice-tab-icon"><History size={18} aria-hidden="true" /></span>
          <span className="practice-tab-label"><strong>历史复习</strong><small>每轮最多 {historyRoundWordLimit} 题</small></span>
          {mode === "history" && <Check className="practice-tab-check" size={16} aria-hidden="true" />}
        </button>
      </div>

      {mode === "history" && !loading && !loadError ? (
        <div className="history-progress">
          <div className="history-progress-label"><span>本课前整题已掌握</span><strong>{stats.historyReviewed} / {stats.historyTotal} 题</strong></div>
          <progress className="progress-track" value={stats.historyReviewed} max={Math.max(1, stats.historyTotal)} aria-label="本课之前的题目掌握进度" />
          <ul className="history-progress-details">
            <li>到期错题 <strong>{stats.pendingMistakes - stats.waitingReview}</strong></li>
            <li>等待复测 <strong>{stats.waitingReview}</strong></li>
            <li>整题未默 <strong>{stats.historyUnreviewed}</strong></li>
          </ul>
        </div>
      ) : null}

      {loading || loadError ? (
        <div className="empty-card" role="status">
          <h2>{waitingForSave
            ? loadError ? "学习记录保存失败" : "正在保存学习记录"
            : loadError ? "题目加载失败" : "正在加载题目"}</h2>
          {loadError ? (
            <>
              <p>{loadError}</p>
              <button className="primary-button" type="button" onClick={onRetry}>{waitingForSave ? "重试保存" : "重新加载"}</button>
            </>
          ) : null}
        </div>
      ) : items.length === 0 ? (
        <div className="empty-card">
          <Check size={34} />
          <h2>{mode === "history" ? stats.waitingReview > 0 ? "错题正在等待复测" : stats.historyTotal > 0 ? "本轮暂时没有复习题" : "前面还没有可复习的课" : isPoetryMode ? (isProseMode ? "这一课还没有古文正文" : "这一课还没有古诗正文") : "这一课还没有可默写的词语"}</h2>
          <p>{mode === "history" ? stats.waitingReview > 0 ? `错题会按 ${historyMistakeCooldownSteps.join(" / ")} 天阶梯间隔自动安排复练。` : stats.historyTotal > 0 ? "前面课次暂无到期错题或还未完整默写的题，可以继续学习新课。" : "选到后续课次后，就可以复习之前的题目。" : isPoetryMode ? (isProseMode ? "请让家长检查本课的古文内容。" : "请让家长检查本课的古诗内容。") : "请选择其他课次。"}</p>
          {mode === "history" && stats.historyTotal > 0 ? (
            <button className="primary-button" type="button" onClick={onRestart}>重新出题</button>
          ) : null}
        </div>
      ) : (
        <>
          <div className="practice-heading">
            <div className="practice-heading-row">
              <h2>{phase === "reviewing" ? "点选写错的字" : isPoetryMode ? `${isProseMode ? "古文" : "古诗"}默写 · ${items.length} 篇` : `本轮默写 · ${items.length} 题`}</h2>
              <span className="phase-badge" aria-live="polite">
                {phase === "reviewing" ? "自己批改" : isPoetryMode ? "正在默写" : `第 ${safeActiveItemIndex + 1} / ${items.length} 题`}
              </span>
            </div>
            {phase === "dictating" && (
              <div className="practice-details">
                <p>{isPoetryMode ? "按题目拼音默写整篇" : mode === "history" ? (
                  <>
                    到期错题 {historyCounts.mistake} 题 · 近课未默 {historyCounts.recent} 题 · 基础题 {historyCounts.basic} 题<br />
                    近课和基础题只选还未完整默写的题。错题按自然日 2 / 5 / 10 天阶梯复练，连对 2 次即掌握。
                  </>
                ) : "听词语，写下每个字和拼音"}</p>
                {!isPoetryMode && (
                  <div className="speech-controls" aria-label="播音与快捷操作">
                    <div className="speech-rate-group" role="group" aria-label="播音语速">
                      <span>语速</span>
                      {([[0.72, "慢"], [0.85, "适中"], [1, "正常"]] as const).map(([value, label]) => (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={speechRate === value}
                          onClick={(event) => {
                            event.currentTarget.blur();
                            updateSpeechRate(value);
                          }}
                        >{label}</button>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="auto-advance-toggle"
                      aria-pressed={autoAdvance}
                      onClick={(event) => {
                        event.currentTarget.blur();
                        toggleAutoAdvance();
                      }}
                    >
                      {autoAdvance ? "顺序连播：开" : "顺序连播：关"}
                    </button>
                    <div className="keyboard-guide" aria-label="键盘快捷操作">
                      <span><kbd>←</kbd><kbd>→</kbd> 切换题目</span>
                      <span><kbd>空格</kbd> 播放 / 停止</span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {phase === "reviewing" && !isPoetryMode ? (
            <p className="word-issue-guide">发现组词不合适或读音不准？在题卡下方标记，家长之后会统一核对。题目问题与写错的字分别标记。</p>
          ) : null}

          {phase === "dictating" && !isPoetryMode && speechError ? (
            <p className="word-issue-guide" role="alert">{speechError}</p>
          ) : null}

          {phase === "dictating" && !isPoetryMode && items.some((item) => item.word.textbookHint) ? (
            <p className="muted sentence-guide">
              默写<span className="textbook-hint-blank">（　）</span>里的词语。{maskedHints.size > 0 && "句中本轮要默写的字用拼音显示。"}
            </p>
          ) : null}

          {phase === "reviewing" ? (
            <ReviewCards
              questions={questions.map((question) => ({
                ...question,
                issue: findWordIssue(wordIssues, question.word),
                onToggleIssue: (kind) => onToggleIssue(question.word, kind),
              }))}
              marks={{ selectedKeys: wrongCharKeys, onToggle: onToggleWrong }}
            />
          ) : (
            <div className={`dictation-grid ${isPoetryMode ? "poetry-grid" : ""}`}>
              {questions.map((question, index) => question.poem ? (
                <PoetryCard index={index} key={question.word.id} poem={question.poem} wordId={question.word.id} />
              ) : (
                <DictationCard
                  index={index}
                  key={question.word.id}
                  question={question}
                  dictation={{
                    active: index === safeActiveItemIndex,
                    maskedHint: maskedHints.get(question.word.id),
                    onActivate: () => activateItem(index),
                    onTogglePlayback: () => void startDoublePlayback(index),
                    playback: speechPlayback.index === index ? speechPlayback : idleSpeechPlayback,
                  }}
                />
              ))}
            </div>
          )}

          <div className="sticky-actions">
            <div>
              {phase === "dictating" ? (
                <>
                  <strong>{finishArmed ? "确认要结束默写吗？" : isPoetryMode ? (isProseMode ? "题目和全文都写好了吗？" : "题目、朝代、作者和全文都写好了吗？") : "所有题目都写好了吗？"}</strong>
                  <span>{finishArmed ? "请再次点击橙色按钮；4 秒后自动取消" : "结束后显示完整答案"}</span>
                </>
              ) : (
                <><strong>已标记 {wrongCharKeys.size} 个错字</strong><span>检查全部题目，只需点选写错的字</span></>
              )}
            </div>
            <div className="action-buttons">
              {phase === "dictating" ? (
                <button className={`primary-button ${finishArmed ? "finish-confirm" : ""}`} type="button" onClick={confirmFinish}>
                  <ClipboardCheck size={19} />{finishArmed ? "确认结束并看答案" : "结束默写"}
                </button>
              ) : (
                <button className="primary-button" type="button" onClick={onSave}><Check size={19} />完成批改</button>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
