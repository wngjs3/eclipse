import type { NextRequest } from "next/server";
import { assertLocal } from "@/lib/reader/local-only";
import { assertId, readPdf } from "@/lib/reader/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, ctx: RouteContext<"/api/papers/[id]/pdf">) {
  const denied = assertLocal(request);
  if (denied) return denied;
  const { id } = await ctx.params;
  try {
    assertId(id);
    const pdf = await readPdf(id);
    return new Response(new Uint8Array(pdf), {
      headers: {
        "content-type": "application/pdf",
        "content-length": String(pdf.length),
        "cache-control": "private, max-age=3600",
      },
    });
  } catch {
    return Response.json({ error: "not found" }, { status: 404 });
  }
}
