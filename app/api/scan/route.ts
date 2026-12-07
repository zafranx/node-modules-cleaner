import os from "node:os";
import path from "node:path";
import { scanService } from "@/lib/scan";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const root = path.resolve(process.env.SCAN_ROOT || path.join(os.homedir(), "Desktop"));
  const refresh = new URL(request.url).searchParams.get("refresh") === "1";
  const snapshot = scanService.get(root, refresh);
  return Response.json(snapshot, {
    status: snapshot.status === "running" ? 202 : snapshot.status === "error" ? 500 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}
