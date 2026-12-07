import { randomUUID } from "node:crypto";
import { lstat, realpath, rm } from "node:fs/promises";
import path from "node:path";

export interface DeleteResult { path: string; deleted: boolean; error?: string }
export interface DeleteSnapshot {
  id: string;
  status: "running" | "complete";
  total: number;
  completed: number;
  results: DeleteResult[];
}

function inside(root: string, target: string) {
  const relative = path.relative(root, target);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

export async function removeNodeModules(root: string, target: string) {
  // Check the resolved target before any recursive removal, including linked parents.
  if (path.basename(target) !== "node_modules" || !inside(root, target)) throw new Error("Invalid deletion target");
  const info = await lstat(target);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("Target must be a real node_modules directory");
  const [resolvedRoot, resolvedTarget] = await Promise.all([realpath(root), realpath(target)]);
  if (!inside(resolvedRoot, resolvedTarget)) throw new Error("Target is outside the scan root");
  await rm(resolvedTarget, { recursive: true, maxRetries: 2, retryDelay: 100 });
}

export class DeleteService {
  private job?: DeleteSnapshot;
  private remove: typeof removeNodeModules;
  constructor(remove = removeNodeModules) { this.remove = remove; }

  get(id: string): DeleteSnapshot | undefined {
    return this.job?.id === id ? { ...this.job, results: [...this.job.results] } : undefined;
  }

  start(root: string, input: unknown, onComplete: () => void = () => {}): DeleteSnapshot {
    if (this.job?.status === "running") throw new Error("A deletion is already running. Wait for it to finish.");
    if (!Array.isArray(input) || !input.length || input.length > 1000 ||
      !input.every((p) => typeof p === "string" && path.isAbsolute(p))) throw new Error("Provide 1–1000 absolute folder paths");
    root = path.resolve(root);
    const unique = new Map<string, string>();
    for (const inputPath of input as string[]) {
      const resolved = path.resolve(inputPath);
      unique.set(process.platform === "win32" ? resolved.toLowerCase() : resolved, resolved);
    }
    const paths = [...unique.values()];
    if (paths.some((p) => path.basename(p) !== "node_modules" || !inside(root, p))) throw new Error("Only node_modules folders inside the scan root can be deleted");
    // Parent/child targets must not be removed concurrently.
    if (paths.some((p, i) => paths.some((other, j) => i !== j && inside(p, other)))) throw new Error("Overlapping folders cannot be deleted in one batch");
    const job: DeleteSnapshot = { id: randomUUID(), status: "running", total: paths.length, completed: 0, results: [] };
    this.job = job;
    void this.run(root, paths, job, onComplete);
    return this.get(job.id)!;
  }

  private async run(root: string, paths: string[], job: DeleteSnapshot, onComplete: () => void) {
    let next = 0;
    const worker = async () => {
      while (next < paths.length) {
        const target = paths[next++];
        try {
          await this.remove(root, target);
          job.results.push({ path: target, deleted: true });
        } catch (error) {
          job.results.push({ path: target, deleted: false, error: error instanceof Error ? error.message : "Deletion failed" });
        }
        job.completed++;
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, paths.length) }, worker));
    try { onComplete(); } finally { job.status = "complete"; }
  }
}

const globalDelete = globalThis as typeof globalThis & { nodeModulesDelete?: DeleteService };
export const deleteService = globalDelete.nodeModulesDelete ??= new DeleteService();
