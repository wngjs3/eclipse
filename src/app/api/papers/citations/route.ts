import type { NextRequest } from "next/server";
import { refreshCitations } from "@/lib/reader/citations";
import { assertLocal } from "@/lib/reader/local-only";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Citation counts for the library; each call refreshes a few stale ones. */
export async function GET(request: NextRequest) {
  const denied = assertLocal(request);
  if (denied) return denied;
  return Response.json(await refreshCitations());
}
