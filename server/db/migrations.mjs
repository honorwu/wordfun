import { isMasteredQuestion, isPendingQuestionMistake } from "../../shared/domain/reviewPolicy.ts";
import { allRows, runTransaction } from "./query.mjs";

const legacySupplementIdPattern = /^(.+)-char-(\p{Script=Han})$/u;

const toWordStat = (row) => ({
  attempts: row.attempts,
  mistakes: row.mistakes,
  streak: row.streak,
  lastReviewedAt: row.last_reviewed_at || undefined,
  lastMistakeAt: row.last_mistake_at || undefined,
});

const buildTargetIndex = (catalogDb) => {
  const activeQuestionIds = new Set();
  const questionByLessonChar = new Map();
  const questions = allRows(
    catalogDb,
    "SELECT id, lesson_id, kind, text, target_chars FROM questions WHERE kind != 'poem'",
  );
  for (const row of questions) {
    activeQuestionIds.add(row.id);
    if (row.kind !== "supplement") continue;
    for (const char of JSON.parse(row.target_chars)) {
      const key = `${row.lesson_id}\u0000${char}`;
      const list = questionByLessonChar.get(key) ?? [];
      list.push(row);
      questionByLessonChar.set(key, list);
    }
  }
  return { activeQuestionIds, questionByLessonChar };
};

const resolveReplacement = (wordId, activeQuestionIds, questionByLessonChar) => {
  if (activeQuestionIds.has(wordId)) return null;
  const match = wordId.match(legacySupplementIdPattern);
  if (!match) return null;
  const [, lessonId, char] = match;
  const matches = questionByLessonChar.get(`${lessonId}\u0000${char}`) ?? [];
  return matches.length === 1 ? matches[0] : null;
};

/**
 * 规划并返回所有需要迁移的待巩固错题与历史错字承接记录（不修改数据库）。
 * 规则：
 * 1. 仅处理新词库已移除、且可唯一映射到同课新补充题的旧补充题 ID；
 * 2. 仅迁移待巩固的错题 word_stats（mistakes > 0 且未掌握），绝不把已掌握的旧词误判到扩展后的新词或新多音字考点上；
 * 3. 若新题 ID 已有 word_stats，绝不覆盖，仅清理旧 ID 上已失效的 review_carryover；
 * 4. 完整保留 review_logs / char_stats / word_issues 历史原始记录。
 */
export const planLearningCatalogMigration = (learningDb, catalogDb) => {
  const { activeQuestionIds, questionByLessonChar } = buildTargetIndex(catalogDb);
  const wordStatsRows = allRows(
    learningDb,
    "SELECT student_id, word_id, attempts, mistakes, streak, last_reviewed_at, last_mistake_at FROM word_stats",
  );
  const carryoverRows = allRows(
    learningDb,
    "SELECT student_id, word_id, baseline_attempts, available_at FROM review_carryover",
  );

  const statsByStudentWord = new Map(wordStatsRows.map((row) => [`${row.student_id}\u0000${row.word_id}`, row]));
  const carryoverByStudentWord = new Map(carryoverRows.map((row) => [`${row.student_id}\u0000${row.word_id}`, row]));
  const plannedWordStats = [];
  const plannedTargets = new Map();

  for (const row of wordStatsRows) {
    const replacement = resolveReplacement(row.word_id, activeQuestionIds, questionByLessonChar);
    if (!replacement) continue;
    const stat = toWordStat(row);
    if (!isPendingQuestionMistake(stat)) continue;
    const targetKey = `${row.student_id}\u0000${replacement.id}`;
    if (statsByStudentWord.has(targetKey) || plannedTargets.has(targetKey)) continue;
    plannedTargets.set(targetKey, row);
    plannedWordStats.push({
      studentId: row.student_id,
      fromWordId: row.word_id,
      toWordId: replacement.id,
      toWordText: replacement.text,
      stat: row,
    });
  }

  const plannedCarryover = [];
  const plannedCarryoverTargets = new Set();
  for (const row of carryoverRows) {
    const replacement = resolveReplacement(row.word_id, activeQuestionIds, questionByLessonChar);
    if (!replacement) continue;
    const targetKey = `${row.student_id}\u0000${replacement.id}`;
    const existingTargetStat = statsByStudentWord.get(targetKey);
    const migratedTargetStat = plannedTargets.get(targetKey);
    const effectiveTargetStat = existingTargetStat ?? migratedTargetStat;
    const targetAlreadyMastered = effectiveTargetStat ? isMasteredQuestion(toWordStat(effectiveTargetStat)) : false;
    const targetHasPendingOrCarryover = Boolean(
      (existingTargetStat && isPendingQuestionMistake(toWordStat(existingTargetStat)))
      || carryoverByStudentWord.has(targetKey)
      || plannedCarryoverTargets.has(targetKey),
    );

    if (targetAlreadyMastered || targetHasPendingOrCarryover) {
      plannedCarryover.push({
        action: "cleanup",
        studentId: row.student_id,
        fromWordId: row.word_id,
        toWordId: replacement.id,
        toWordText: replacement.text,
      });
      continue;
    }

    plannedCarryoverTargets.add(targetKey);
    plannedCarryover.push({
      action: "migrate",
      studentId: row.student_id,
      fromWordId: row.word_id,
      toWordId: replacement.id,
      toWordText: replacement.text,
      baselineAttempts: effectiveTargetStat ? effectiveTargetStat.attempts : row.baseline_attempts,
      availableAt: row.available_at || null,
    });
  }

  return { wordStats: plannedWordStats, carryover: plannedCarryover };
};

export const migrateLearningCatalogIds = (learningDb, catalogDb, { dryRun = false } = {}) => {
  const plan = planLearningCatalogMigration(learningDb, catalogDb);
  const summary = {
    migratedWordStats: plan.wordStats.length,
    migratedCarryover: plan.carryover.filter((item) => item.action === "migrate").length,
    cleanedCarryover: plan.carryover.filter((item) => item.action === "cleanup").length,
    dryRun,
    details: plan,
  };
  if (dryRun || (plan.wordStats.length === 0 && plan.carryover.length === 0)) {
    return summary;
  }

  runTransaction(learningDb, () => {
    const insertWordStat = learningDb.prepare(
      `INSERT OR IGNORE INTO word_stats (student_id, word_id, attempts, mistakes, streak, last_reviewed_at, last_mistake_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const deleteWordStat = learningDb.prepare(
      "DELETE FROM word_stats WHERE student_id = ? AND word_id = ?",
    );
    for (const item of plan.wordStats) {
      const { stat } = item;
      const inserted = insertWordStat.run(
        item.studentId,
        item.toWordId,
        stat.attempts,
        stat.mistakes,
        stat.streak,
        stat.last_reviewed_at || null,
        stat.last_mistake_at || null,
      );
      if (inserted.changes > 0) {
        deleteWordStat.run(item.studentId, item.fromWordId);
      }
    }

    const insertCarryover = learningDb.prepare(
      `INSERT OR IGNORE INTO review_carryover (student_id, word_id, baseline_attempts, available_at)
       VALUES (?, ?, ?, ?)`,
    );
    const deleteCarryover = learningDb.prepare(
      "DELETE FROM review_carryover WHERE student_id = ? AND word_id = ?",
    );
    for (const item of plan.carryover) {
      if (item.action === "migrate") {
        insertCarryover.run(item.studentId, item.toWordId, item.baselineAttempts, item.availableAt);
      }
      deleteCarryover.run(item.studentId, item.fromWordId);
    }
  });

  return summary;
};
