import { getLessons } from "../db/catalog.mjs";
import { isClassicalLesson } from "../../shared/domain/catalog.ts";
import {
  generateCurrentLessonPractice, generatePoetryPractice, generateScreeningPractice, getScreeningQuestions,
} from "../../shared/domain/practice.ts";
import { historyQuestionStatus, historyRoundWordLimit } from "../../shared/domain/reviewPolicy.ts";
import { buildPracticeMasks } from "./hintMask.mjs";

const summarizeLesson = ({ words, textbookWords, dictationWords, classicalTexts, ...summary }) => summary;

// 词库在服务端复用；另一连接更新词库时丢弃缓存，学习状态始终使用本次请求的数据。
export const createCatalogService = (db) => {
  let snapshot;
  let version;
  const catalog = () => {
    const nextVersion = db.prepare("PRAGMA data_version").get().data_version;
    if (!snapshot || version !== nextVersion) {
      const lessons = getLessons(db);
      const questions = lessons.flatMap((lesson) => lesson.dictationWords);
      snapshot = {
        lessons,
        summaries: lessons.map(summarizeLesson),
        questions,
        questionMap: new Map(questions.map((question) => [question.id, question])),
        wordsByLesson: new Map(lessons.map(({ id, dictationWords }) => [id, dictationWords])),
        historyQuestions: new Map(),
      };
      version = nextVersion;
    }
    return snapshot;
  };
  return {
    summaries: () => catalog().summaries,
    questions: () => catalog().questions,
    questionMap: () => catalog().questionMap,
    practice: (progress, wordStats = {}, mode = "lesson", carryover = {}) => {
      const { lessons, historyQuestions, wordsByLesson } = catalog();
      const lesson = lessons.find((item) => item.id === progress?.lessonId);
      if (!lesson) throw Object.assign(new Error("所选课次不存在，请刷新后重新选择"), { statusCode: 404 });
      if (mode !== "lesson" && mode !== "history") throw Object.assign(new Error("复习方式不正确"), { statusCode: 400 });
      const state = { progress: { grade: lesson.grade, lessonId: lesson.id }, charStats: {}, wordStats, logs: [], wordIssues: [] };
      if (!historyQuestions.has(lesson.id)) historyQuestions.set(lesson.id, getScreeningQuestions(lessons, state.progress));
      const now = Date.now();
      const previousStatuses = historyQuestions.get(lesson.id).map((word) => {
        const stat = wordStats[word.id];
        return historyQuestionStatus(stat, carryover[word.id], now);
      });
      const items = mode === "history" ? generateScreeningPractice(lessons, state, historyRoundWordLimit, { carryover, now })
        : isClassicalLesson(lesson) ? generatePoetryPractice(lesson) : generateCurrentLessonPractice(lessons, state);
      const termLessons = catalog().summaries.filter((entry) => entry.grade === lesson.grade && entry.unit === lesson.unit);
      return {
        lesson: { ...summarizeLesson(lesson), ...(mode === "lesson" && lesson.classicalTexts?.length ? { classicalTexts: lesson.classicalTexts } : {}) },
        mode,
        items,
        masks: buildPracticeMasks(items, termLessons, wordsByLesson),
        stats: {
          historyTotal: previousStatuses.length,
          historyReviewed: previousStatuses.filter((status) => status === "mastered").length,
          historyUnreviewed: previousStatuses.filter((status) => status === "unreviewed").length,
          pendingMistakes: previousStatuses.filter((status) => status === "due" || status === "waiting").length,
          waitingReview: previousStatuses.filter((status) => status === "waiting").length,
        },
      };
    },
  };
};
