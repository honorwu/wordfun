import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const singleHanPattern = /^[\u3400-\u9fff\uf900-\ufaff]$/;

const defaultStrokeDataDir = () => path.dirname(require.resolve("hanzi-writer-data/package.json"));

export const isSingleHanChar = (value) => typeof value === "string" && singleHanPattern.test(value);

export const createStrokeService = ({ dataDir = defaultStrokeDataDir() } = {}) => {
  const rootDir = path.resolve(dataDir);
  const cache = new Map();

  return {
    getStrokeData(char) {
      if (!isSingleHanChar(char)) {
        throw Object.assign(new Error("仅支持查询单个汉字的笔顺"), { statusCode: 400 });
      }
      if (cache.has(char)) return cache.get(char);

      const filePath = path.resolve(rootDir, `${char}.json`);
      if (!filePath.startsWith(rootDir + path.sep)) {
        throw Object.assign(new Error("非法的笔顺查询路径"), { statusCode: 400 });
      }

      try {
        const parsed = JSON.parse(readFileSync(filePath, "utf8"));
        if (!Array.isArray(parsed?.strokes) || !Array.isArray(parsed?.medians)) {
          cache.set(char, null);
          return null;
        }
        const data = {
          strokes: parsed.strokes,
          medians: parsed.medians,
          ...(Array.isArray(parsed.radStrokes) ? { radStrokes: parsed.radStrokes } : {}),
        };
        cache.set(char, data);
        return data;
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
          cache.set(char, null);
          return null;
        }
        throw error;
      }
    },
  };
};
