import type { NextRequest } from "next/server";
import { assertLocal } from "@/lib/reader/local-only";
import { changeFolder, cleanFolder, listFolders } from "@/lib/reader/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = assertLocal(request);
  if (denied) return denied;
  return Response.json(await listFolders());
}

/** { action: "create" | "rename" | "delete", path, to? } → the folder list. */
export async function POST(request: NextRequest) {
  const denied = assertLocal(request);
  if (denied) return denied;
  try {
    const body = (await request.json()) as { action?: string; path?: string; to?: string };
    const from = cleanFolder(body.path);
    if (!from) throw new Error("folder path required");
    if (body.action !== "create" && body.action !== "rename" && body.action !== "delete") throw new Error("unknown action");
    const to = body.action === "rename" ? cleanFolder(body.to) : null;
    if (body.action === "rename" && !to) throw new Error("new folder path required");
    return Response.json(await changeFolder(body.action, from, to));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
