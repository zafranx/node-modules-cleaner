import { readdir } from "node:fs/promises";
import path from "node:path";

const SKIP = new Set([".git", ".next", ".turbo", ".cache", ".parcel-cache", ".yarn", ".pnpm-store"]);
const CONCURRENCY = 32;
const CACHE_MS = 30_000;

export interface ScanSnapshot {
  status: "running" | "complete" | "error";
  results: string[];
  directoriesScanned: number;
  skippedDirectories: number;
  durationMs: number;
  error?: string;
}

interface Job extends ScanSnapshot {
  root: string;
  startedAt: number;
  completedAt: number;
  cancelled: boolean;
}

// Separate from Next.js so traversal and caching can be tested against real fixtures.
export class ScanService {
  private job?: Job;

  invalidate() {
    if (this.job) this.job.cancelled = true;
    this.job = undefined;
  }

  get(root: string, refresh = false): ScanSnapshot {
    root = path.resolve(root);
    let job = this.job;
    if (!job || job.root !== root || (job.status !== "running" &&
      (refresh || Date.now() - job.completedAt >= CACHE_MS))) {
      this.invalidate();
      job = {
        root, startedAt: Date.now(), completedAt: 0, cancelled: false,
        status: "running", results: [], directoriesScanned: 0,
        skippedDirectories: 0, durationMs: 0,
      };
      this.job = job;
      void this.run(job);
    }
    return {
      status: job.status, results: [...job.results],
      directoriesScanned: job.directoriesScanned,
      skippedDirectories: job.skippedDirectories,
      durationMs: (job.completedAt || Date.now()) - job.startedAt,
      ...(job.error ? { error: job.error } : {}),
    };
  }

  private async run(job: Job) {
    let pending = [job.root];
    try {
      while (pending.length && !job.cancelled) {
        // Only 32 reads can be in flight, regardless of directory tree size.
        const batch = pending.splice(Math.max(0, pending.length - CONCURRENCY));
        const discovered = await Promise.all(batch.map(async (directory) => {
          const children: string[] = [];
          try {
            const entries = await readdir(directory, { withFileTypes: true });
            job.directoriesScanned++;
            for (const entry of entries) {
              // Never follow symlinks/junctions: avoids cycles and scanning linked drives.
              if (entry.isSymbolicLink() || !entry.isDirectory()) continue;
              const fullPath = path.join(directory, entry.name);
              if (entry.name === "node_modules") job.results.push(fullPath);
              else if (!SKIP.has(entry.name)) children.push(fullPath);
            }
          } catch (error) {
            if (directory === job.root) throw error;
            // A disappearing or unreadable subdirectory must not discard other results.
            job.skippedDirectories++;
          }
          return children;
        }));
        for (const children of discovered) {
          for (const child of children) pending.push(child);
        }
      }
      job.results.sort();
      job.status = "complete";
    } catch {
      job.status = "error";
      job.error = "Unable to read the scan root. Check SCAN_ROOT and folder permissions.";
    } finally {
      pending = [];
      job.completedAt = Date.now();
    }
  }
}

// Preserve single-flight scans across development route recompiles.
const globalScan = globalThis as typeof globalThis & { nodeModulesScan?: ScanService };
export const scanService = globalScan.nodeModulesScan ??= new ScanService();
