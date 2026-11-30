import path from "node:path";
import { defaultCatalogDatabasePath, defaultLearningDatabasePath } from "../server/config.mjs";
import { openLearningDatabase, requireCatalogDatabase } from "../server/db/connection.mjs";
import { migrateLearningCatalogIds } from "../server/db/migrations.mjs";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const positional = args.filter((arg) => !arg.startsWith("--"));
const learningPath = positional[0] ? path.resolve(positional[0]) : defaultLearningDatabasePath;
const catalogPath = positional[1] ? path.resolve(positional[1]) : defaultCatalogDatabasePath;

const catalogDb = requireCatalogDatabase(catalogPath);
const learningDb = openLearningDatabase(learningPath);
try {
  const result = migrateLearningCatalogIds(learningDb, catalogDb, { dryRun });
  console.log(JSON.stringify({
    learningPath,
    catalogPath,
    dryRun: result.dryRun,
    migratedWordStats: result.migratedWordStats,
    migratedCarryover: result.migratedCarryover,
    cleanedCarryover: result.cleanedCarryover,
    wordStats: result.details.wordStats.map(({ studentId, fromWordId, toWordId, toWordText, stat }) => ({
      studentId, fromWordId, toWordId, toWordText, attempts: stat.attempts, mistakes: stat.mistakes, streak: stat.streak,
    })),
    carryover: result.details.carryover,
  }, null, 2));
} finally {
  learningDb.close();
  catalogDb.close();
}
