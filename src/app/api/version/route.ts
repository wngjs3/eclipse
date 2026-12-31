import type { NextRequest } from "next/server";
import { assertLocal } from "@/lib/reader/local-only";
import { isStale, versionInfo } from "@/lib/reader/version";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Is a newer Eclipse on GitHub? (`?refresh=1` checks again right away.)
 * `?local=1`: only the state of this server, without asking GitHub (for bin/eclipse.mjs).
 */
export async function GET(request: NextRequest) {
  const denied = assertLocal(request);
  if (denied) return denied;
  if (request.nextUrl.searchParams.has("local"))
    return Response.json({ stale: await isStale(), canSelfUpdate: process.env.ECLIPSE_SUPERVISED === "1" });
  return Response.json(await versionInfo(request.nextUrl.searchParams.has("refresh")));
}

/** Update now: the `eclipse` command that started this server pulls, rebuilds and restarts it. */
export async function POST(request: NextRequest) {
  const denied = assertLocal(request);
  if (denied) return denied;
  if (process.env.ECLIPSE_SUPERVISED !== "1")
    return Response.json({ error: "터미널에서 `eclipse update`를 실행해 주세요." }, { status: 409 });
  // Exit code 75 asks bin/eclipse.mjs to update and start the new version.
  setTimeout(() => process.exit(75), 300);
  return Response.json({ ok: true });
}
