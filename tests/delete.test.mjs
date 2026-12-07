import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, writeFile, rm, access, symlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { DeleteService, removeNodeModules } from "../lib/delete.ts";

async function finish(service, id) {
  const deadline = Date.now() + 10_000;
  while (service.get(id).status === "running") {
    assert.ok(Date.now() < deadline);
    await delay(5);
  }
  return service.get(id);
}

test("global worker limit, shared busy guard, progress and individual failures", async () => {
  const root = path.resolve("test-delete-root");
  let active = 0, maxActive = 0, completedCallback = 0;
  const service = new DeleteService(async (_root, target) => {
    active++; maxActive = Math.max(maxActive, active);
    await delay(target.includes("project-0") ? 10 : 40);
    active--;
    if (target.includes("project-2")) throw new Error("Locked folder");
  });
  const paths = Array.from({ length: 8 }, (_, i) => path.join(root, `project-${i}`, "node_modules"));
  const job = service.start(root, [...paths, paths[0]], () => completedCallback++);
  assert.equal(job.total, 8);
  assert.throws(() => service.start(root, paths), /already running/);
  await delay(20);
  assert.ok(service.get(job.id).completed > 0);
  assert.ok(service.get(job.id).completed < 8);
  const result = await finish(service, job.id);
  assert.equal(maxActive, 3);
  assert.equal(result.completed, 8);
  assert.equal(result.results.filter((r) => r.deleted).length, 7);
  assert.equal(result.results.find((r) => !r.deleted).error, "Locked folder");
  assert.equal(completedCallback, 1);
});

test("rejects invalid, outside-root and overlapping targets before scheduling", () => {
  const root = path.resolve("test-delete-root");
  const service = new DeleteService(async () => assert.fail("Must not delete"));
  for (const paths of [[], null, ["relative/node_modules"], [root], [path.join(root, "src")], [path.resolve("outside/node_modules")],
    [path.join(root, "node_modules"), path.join(root, "node_modules/a/node_modules")]]) {
    assert.throws(() => service.start(root, paths));
  }
});

test("removes only disposable fixture dependencies and preserves sibling files", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "cleaner-delete-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const paths = Array.from({ length: 6 }, (_, i) => path.join(root, `project-${i}`, "node_modules"));
  for (const target of paths) {
    await mkdir(path.join(target, "dependency"), { recursive: true });
    await writeFile(path.join(target, "dependency/index.js"), "fixture");
    await writeFile(path.join(target, "../keep.txt"), "keep");
  }
  const service = new DeleteService();
  const result = await finish(service, service.start(root, paths).id);
  assert.ok(result.results.every((r) => r.deleted));
  for (const target of paths) {
    await assert.rejects(access(target));
    await access(path.join(target, "../keep.txt"));
  }
});

test("rejects junction targets and parents escaping the allowed root", async (t) => {
  const fixture = await mkdtemp(path.join(os.tmpdir(), "cleaner-delete-links-"));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  const root = path.join(fixture, "allowed");
  const outside = path.join(fixture, "outside");
  await mkdir(root);
  await mkdir(path.join(outside, "node_modules"), { recursive: true });
  const kind = process.platform === "win32" ? "junction" : "dir";
  await symlink(outside, path.join(root, "linked"), kind);
  await symlink(path.join(outside, "node_modules"), path.join(root, "node_modules"), kind);
  await assert.rejects(removeNodeModules(root, path.join(root, "node_modules")), /real node_modules/);
  await assert.rejects(removeNodeModules(root, path.join(root, "linked/node_modules")), /outside/);
  await access(path.join(outside, "node_modules"));
});
