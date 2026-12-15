import { BookOpenCheck, ChartNoAxesCombined, ChevronRight, Flag, History } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { AppState, DictationWord, LessonSummary, QuestionCarryover } from "../../../shared/types.ts";
import { lessonOrder } from "../../../shared/domain/catalog.ts";
import type { MissedWrongCharCorrection } from "../../../shared/domain/reviews.ts";
import {
  canSupplementReview,
  isMasteredChar,
  isMasteredQuestion,
  isQuestionCarryoverActive,
  reviewCorrectionWindowMs,
} from "../../../shared/domain/reviewPolicy.ts";
import { WordIssuesPanel } from "../../components/WordIssues";
import { lessonLabel } from "../../lib/lessonPresentation";
import { localDateKey } from "../../lib/dates";
import { MistakeNotebook } from "./MistakeNotebook";
import { PracticeRecords } from "./PracticeRecords";
import { QuestionMasteryPanel } from "./QuestionMasteryPanel";
import { ReviewCorrectionPage } from "./ReviewCorrectionPage";
import { WeakCharactersPanel } from "./WeakCharactersPanel";

const sections = [
  { id: "progress", label: "学习进度", icon: ChartNoAxesCombined },
  { id: "mistakes", label: "错题本", icon: BookOpenCheck },
  { id: "records", label: "默写记录", icon: History },
  { id: "issues", label: "词库问题", icon: Flag },
] as const;

export interface ParentViewProps {
  lessons: LessonSummary[];
  onSetIssueResolved: (id: string, resolved: boolean) => void;
  onSupplementReviewMistakes: (logId: string, corrections: MissedWrongCharCorrection[]) => Promise<number>;
  questions: DictationWord[];
  reviewCarryover: Record<string, QuestionCarryover>;
  selectedLesson: LessonSummary;
  state: AppState;
  wordById: Map<string, DictationWord>;
}

export function ParentView({
  lessons,
  onSetIssueResolved,
  onSupplementReviewMistakes,
  questions,
  reviewCarryover,
  selectedLesson,
  state,
  wordById,
}: ParentViewProps) {
  const [section, setSection] = useState<typeof sections[number]["id"]>("progress");
  const [activeReviewId, setActiveReviewId] = useState<string | null>(null);
  const [correctionNow, setCorrectionNow] = useState(Date.now);
  const activeReview = useMemo(() => state.logs.find((log) => log.id === activeReviewId), [state.logs, activeReviewId]);
  const lessonsById = useMemo(() => new Map(lessons.map((lesson) => [lesson.id, lesson])), [lessons]);
  const questionsById = useMemo(() => new Map(questions.map((question) => [question.id, question])), [questions]);
  const wrongCharsById = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const log of state.logs) {
      const snapshots = new Map((log.reviewedItems ?? []).map((item) => [item.wordId, item.wordText]));
      for (const { wordId, char } of log.wrongChars ?? []) {
        const question = questionsById.get(wordId);
        const snapshot = snapshots.get(wordId);
        if (!question?.text.includes(char) || (snapshot && snapshot !== question.text)) continue;
        const wrongChars = map.get(wordId) ?? new Set<string>();
        wrongChars.add(char);
        map.set(wordId, wrongChars);
      }
    }
    return map;
  }, [state.logs, questionsById]);

  const activityByDate = useMemo(() => state.logs.reduce<Map<string, number>>((result, log) => {
    const key = localDateKey(new Date(log.date));
    result.set(key, (result.get(key) ?? 0) + log.wordIds.length);
    return result;
  }, new Map()), [state.logs]);

  const scoredQuestions = useMemo(() => questions.flatMap((question) => {
    const stat = state.wordStats[question.id];
    const lesson = lessonsById.get(question.lessonId);
    return stat && lesson ? [{ question, lesson, stat }] : [];
  }), [questions, state.wordStats, lessonsById]);

  const carriedQuestions = useMemo(() => questions.flatMap((question) => {
    const lesson = lessonsById.get(question.lessonId);
    return lesson && isQuestionCarryoverActive(state.wordStats[question.id], reviewCarryover[question.id])
      ? [{ question, lesson }]
      : [];
  }), [questions, lessonsById, state.wordStats, reviewCarryover]);

  const overview = useMemo(() => {
    const today = new Date();
    const todayKey = localDateKey(today);
    const weekStartKey = localDateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6));
    const todayPracticeCount = activityByDate.get(todayKey) ?? 0;
    const totalPracticeCount = Array.from(activityByDate.values()).reduce((sum, count) => sum + count, 0);
    const recentCheckinDays = Array.from(activityByDate.keys()).filter((day) => day >= weekStartKey && day <= todayKey).length;
    const totalQuestionAttempts = scoredQuestions.reduce((total, { stat }) => total + stat.attempts, 0);
    const totalQuestionMistakes = scoredQuestions.reduce((total, { stat }) => total + stat.mistakes, 0);
    const accuracy = totalQuestionAttempts > 0
      ? Math.max(0, Math.round(((totalQuestionAttempts - totalQuestionMistakes) / totalQuestionAttempts) * 100))
      : null;

    const courseOrder = lessonOrder(selectedLesson);
    const pendingMistakeIds = new Set(
      scoredQuestions
        .filter(({ lesson, stat }) => stat.mistakes > 0 && !isMasteredQuestion(stat) && lessonOrder(lesson) <= courseOrder)
        .map(({ question }) => question.id),
    );
    for (const { question, lesson } of carriedQuestions) {
      if (lessonOrder(lesson) <= courseOrder) pendingMistakeIds.add(question.id);
    }
    const pendingWeakCharCount = Object.values(state.charStats)
      .filter((stat) => stat.mistakes > 0 && !isMasteredChar(stat)).length;
    const pendingIssueCount = state.wordIssues.filter((issue) => !issue.resolvedAt).length;

    return {
      todayPracticeCount,
      totalPracticeCount,
      recentCheckinDays,
      totalQuestionAttempts,
      accuracy,
      pendingMistakeCount: pendingMistakeIds.size,
      pendingWeakCharCount,
      pendingIssueCount,
    };
  }, [activityByDate, scoredQuestions, carriedQuestions, selectedLesson, state.charStats, state.wordIssues]);

  useEffect(() => {
    if (section !== "records") return;
    const refreshCorrectionTime = () => setCorrectionNow(Date.now());
    let nextDeadline = Number.POSITIVE_INFINITY;
    for (const log of state.logs) {
      if (!canSupplementReview(log, correctionNow)) continue;
      const deadline = Date.parse(log.date) + reviewCorrectionWindowMs;
      nextDeadline = Math.min(nextDeadline, deadline);
    }
    const timeout = Number.isFinite(nextDeadline)
      ? window.setTimeout(refreshCorrectionTime, Math.max(0, nextDeadline - Date.now() + 1))
      : undefined;
    document.addEventListener("visibilitychange", refreshCorrectionTime);
    window.addEventListener("focus", refreshCorrectionTime);
    return () => {
      if (timeout !== undefined) window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", refreshCorrectionTime);
      window.removeEventListener("focus", refreshCorrectionTime);
    };
  }, [correctionNow, section, state.logs]);

  const openSection = (nextSection: typeof sections[number]["id"]) => {
    if (nextSection === "records") setCorrectionNow(Date.now());
    setSection(nextSection);
  };

  return (
    <>
      {activeReview && (
        <ReviewCorrectionPage
          key={activeReview.id}
          correctionNow={correctionNow}
          lessons={lessons}
          log={activeReview}
          onBack={() => {
            setCorrectionNow(Date.now());
            setActiveReviewId(null);
            window.requestAnimationFrame(() => {
              const focusTarget = document.getElementById(`review-open-${activeReview.id}`)
                ?? document.getElementById("practice-records-heading");
              focusTarget?.focus();
            });
          }}
          onSupplementReviewMistakes={onSupplementReviewMistakes}
          wordById={wordById}
        />
      )}
      <section className="parent-main" hidden={Boolean(activeReview)}>
        <div className="parent-title">
          <h1>家长看板</h1>
          <div className="current-course"><span>当前课次</span><strong>{lessonLabel(selectedLesson)}</strong></div>
        </div>
        <nav className="parent-nav" aria-label="家长看板分区">
          {sections.map(({ id, label, icon: Icon }) => {
            const badgeCount = id === "mistakes"
              ? overview.pendingMistakeCount
              : id === "issues"
                ? overview.pendingIssueCount
                : 0;
            return (
              <button type="button" key={id} aria-current={section === id ? "page" : undefined} onClick={() => openSection(id)}>
                <Icon size={17} aria-hidden="true" />
                <span>{label}</span>
                {badgeCount > 0 ? (
                  <span className={`parent-nav-badge ${id === "issues" ? "is-alert" : ""}`}>{badgeCount}</span>
                ) : null}
              </button>
            );
          })}
        </nav>

        {section === "progress" && (
          <div className="parent-progress-grid">
            <div className="parent-overview-grid" aria-label="学习概览">
              <button
                type="button"
                className="panel overview-card is-link"
                onClick={() => openSection("records")}
              >
                <span className="overview-card-label">今日默写<ChevronRight size={15} aria-hidden="true" /></span>
                <strong className="overview-card-value">{overview.todayPracticeCount}<small>题次</small></strong>
                <span className="overview-card-note">
                  {overview.todayPracticeCount > 0 ? "今日已打卡" : "今日未默写"} · 近 7 天打卡 {overview.recentCheckinDays} 天
                </span>
              </button>
              <button
                type="button"
                className="panel overview-card is-link"
                onClick={() => openSection("records")}
              >
                <span className="overview-card-label">累计打卡<ChevronRight size={15} aria-hidden="true" /></span>
                <strong className="overview-card-value">{activityByDate.size}<small>天</small></strong>
                <span className="overview-card-note">累计默写 {overview.totalPracticeCount} 题次 · 查看日历</span>
              </button>
              <div className="panel overview-card" title={`当前题库共 ${overview.totalQuestionAttempts} 次整题判定`}>
                <span className="overview-card-label">整题正确率</span>
                <strong className="overview-card-value">{overview.accuracy === null ? "—" : `${overview.accuracy}%`}</strong>
                <span className="overview-card-note">
                  {overview.totalQuestionAttempts > 0 ? `当前题库共 ${overview.totalQuestionAttempts} 次判定` : "还没有整题批改记录"}
                </span>
              </div>
              <button
                type="button"
                className={`panel overview-card is-link ${overview.pendingMistakeCount > 0 ? "is-attention" : ""}`}
                onClick={() => openSection("mistakes")}
              >
                <span className="overview-card-label">待巩固错题<ChevronRight size={15} aria-hidden="true" /></span>
                <strong className="overview-card-value">{overview.pendingMistakeCount}<small>题</small></strong>
                <span className="overview-card-note">
                  {overview.pendingWeakCharCount > 0 ? `高频易错字 ${overview.pendingWeakCharCount} 个` : "当前进度暂无待巩固错字"}
                </span>
              </button>
            </div>
            <QuestionMasteryPanel
              charStats={state.charStats}
              lessons={lessons}
              progress={selectedLesson}
              questions={questions}
              reviewCarryover={reviewCarryover}
              wordStats={state.wordStats}
              wrongCharsById={wrongCharsById}
            />
          </div>
        )}
        {section === "mistakes" && (
          <>
            <WeakCharactersPanel
              charStats={state.charStats}
              lessons={lessons}
              questions={questions}
              selectedLesson={selectedLesson}
              wrongCharsById={wrongCharsById}
            />
            <MistakeNotebook
              carriedQuestions={carriedQuestions}
              scoredQuestions={scoredQuestions}
              selectedLesson={selectedLesson}
              wrongCharsById={wrongCharsById}
            />
          </>
        )}
        {section === "records" && (
          <PracticeRecords
            logs={state.logs}
            activityByDate={activityByDate}
            recentCheckinDays={overview.recentCheckinDays}
            correctionNow={correctionNow}
            lessons={lessons}
            wordById={wordById}
            onOpenReview={(id) => {
              setCorrectionNow(Date.now());
              setActiveReviewId(id);
              window.scrollTo({ top: 0, behavior: "auto" });
            }}
          />
        )}
        {section === "issues" && <WordIssuesPanel issues={state.wordIssues} onSetResolved={onSetIssueResolved} />}
      </section>
    </>
  );
}
