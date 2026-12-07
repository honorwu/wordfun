import assert from "node:assert/strict";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createAppServer } from "../server/index.mjs";
import { defaultCatalogDatabasePath, learningSchemaSql } from "../server/db.mjs";
import { createStrokeService, isSingleHanChar } from "../server/services/strokes.mjs";

test("笔顺服务可读取常用汉字矢量笔画并拒绝非法查询", () => {
  const strokes = createStrokeService();

  assert.equal(isSingleHanChar("汉"), true);
  assert.equal(isSingleHanChar("汉字"), false);
  assert.equal(isSingleHanChar("a"), false);
  assert.equal(isSingleHanChar("../package"), false);

  const han = strokes.getStrokeData("汉");
  assert.ok(han);
  assert.equal(han.strokes.length, 5);
  assert.equal(han.medians.length, 5);
  assert.strictEqual(strokes.getStrokeData("汉"), han, "同字重复查询应命中内存缓存");

  assert.equal(strokes.getStrokeData("曈"), null, "数据集中未收录的生僻字应返回 null");

  for (const invalid of ["", "汉字", "abc", "..", "/etc/passwd"]) {
    assert.throws(
      () => strokes.getStrokeData(invalid),
      (error) => error && typeof error === "object" && error.statusCode === 400,
    );
  }
});

test("GET /api/strokes/:char 返回本地笔顺数据及正确状态码", async () => {
  const catalogDb = new DatabaseSync(defaultCatalogDatabasePath, { readOnly: true });
  const learningDb = new DatabaseSync(":memory:");
  learningDb.exec(learningSchemaSql);
  const server = createAppServer({ catalogDb, learningDb, accessToken: "" });

  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    const okResponse = await fetch(`${baseUrl}/api/strokes/${encodeURIComponent("晨")}`);
    assert.equal(okResponse.status, 200);
    assert.match(okResponse.headers.get("cache-control") ?? "", /immutable/);
    const chen = await okResponse.json();
    assert.equal(chen.strokes.length, 11);
    assert.equal(chen.medians.length, 11);

    const missingResponse = await fetch(`${baseUrl}/api/strokes/${encodeURIComponent("曈")}`);
    assert.equal(missingResponse.status, 404);

    const invalidResponse = await fetch(`${baseUrl}/api/strokes/${encodeURIComponent("晨露")}`);
    assert.equal(invalidResponse.status, 400);
  } finally {
    server.close();
    learningDb.close();
    catalogDb.close();
  }
});
