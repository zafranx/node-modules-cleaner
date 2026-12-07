import os from "node:os";
import path from "node:path";
import { deleteService } from "@/lib/delete";
import { scanService } from "@/lib/scan";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

export async function POST(req: Request) {
  let body;
  try { body = await req.json(); } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400, headers });
  }
  try {
    const root = path.resolve(process.env.SCAN_ROOT || path.join(os.homedir(), "Desktop"));
    const job = deleteService.start(root, body?.paths, () => scanService.invalidate());
    return Response.json(job, { status: 202, headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to start deletion";
    return Response.json({ error: message }, { status: message.includes("already running") ? 409 : 400, headers });
  }
}

export async function GET(req: Request) {
  const job = deleteService.get(new URL(req.url).searchParams.get("id") || "");
  if (!job) return Response.json({ error: "Deletion job not found. Rescan to check remaining folders." }, { status: 404, headers });
  return Response.json(job, { headers });
}
