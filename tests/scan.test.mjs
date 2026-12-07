import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, writeFile, rm, symlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { ScanService } from "../lib/scan.ts";

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "cleaner-scan-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

async function complete(service, root) {
  const deadline = Date.now() + 15_000;
  let result;
  do {
    result = service.get(root);
    if (result.status !== "running") return result;
    assert.ok(Date.now() < deadline, "scan should finish within 15 seconds");
    await delay(5);
  } while (true);
}

test("finds monorepo dependencies, prunes generated folders and ignores files and junctions", async (t) => {
  const root = await fixture(t);
  for (const relative of ["node_modules/nested/node_modules", "packages/a/node_modules", ".next/node_modules", ".git/node_modules", "file-project"]) {
    await mkdir(path.join(root, relative), { recursive: true });
  }
  await writeFile(path.join(root, "file-project/node_modules"), "not a directory");
  await symlink(root, path.join(root, "loop"), process.platform === "win32" ? "junction" : "dir");
  const result = await complete(new ScanService(), root);
  assert.equal(result.status, "complete");
  assert.deepEqual(result.results, [path.join(root, "node_modules"), path.join(root, "packages/a/node_modules")].sort());
  assert.equal(result.directoriesScanned, 4);
});

test("shares an in-flight scan, caches results, refreshes and invalidates", async (t) => {
  const root = await fixture(t);
  const service = new ScanService();
  const started = service.get(root);
  assert.equal(started.status, "running");
  for (let i = 0; i < 50; i++) assert.equal(service.get(root, true).status, "running");
  await complete(service, root);
  await mkdir(path.join(root, "node_modules"));
  assert.deepEqual(service.get(root).results, []);
  service.get(root, true);
  assert.deepEqual((await complete(service, root)).results, [path.join(root, "node_modules")]);
  await rm(path.join(root, "node_modules"), { recursive: true });
  service.invalidate();
  assert.deepEqual((await complete(service, root)).results, []);
});

test("reports unreadable root as an error instead of an empty success", async (t) => {
  const root = await fixture(t);
  const result = await complete(new ScanService(), path.join(root, "missing"));
  assert.equal(result.status, "error");
  assert.match(result.error, /scan root/);
});

test("large tree stays responsive and finds every dependency folder", async (t) => {
  const root = await fixture(t);
  for (let batch = 0; batch < 10; batch++) {
    await Promise.all(Array.from({ length: 50 }, async (_, index) => {
      const project = path.join(root, `project-${batch * 50 + index}`);
      await mkdir(path.join(project, "node_modules/dependency/node_modules"), { recursive: true });
      await mkdir(path.join(project, "src"));
      await Promise.all(Array.from({ length: 10 }, (_, file) => writeFile(path.join(project, "src", `${file}.js`), "")));
    }));
  }
  const service = new ScanService();
  let heartbeats = 0;
  const timer = setInterval(() => heartbeats++, 1);
  const start = performance.now();
  const result = await complete(service, root);
  clearInterval(timer);
  assert.equal(result.results.length, 500);
  assert.equal(result.directoriesScanned, 1001);
  assert.ok(heartbeats > 0, "event loop must remain responsive while scanning");
  t.diagnostic(`500 projects, 5,000 files: ${(performance.now() - start).toFixed(1)}ms; ${heartbeats} event-loop heartbeats`);
});
