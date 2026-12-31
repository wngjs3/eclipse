import type { NextRequest } from "next/server";
import { cancelLogin, connectState, logout, sendLoginCode, startLogin } from "@/lib/reader/connect";
import { assertLocal } from "@/lib/reader/local-only";
import type { Provider } from "@/lib/reader/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Claude Code / Codex connection status, available models, and running sign-in sessions. */
export async function GET(request: NextRequest) {
  const denied = assertLocal(request);
  if (denied) return denied;
  const fresh = request.nextUrl.searchParams.get("fresh") === "1";
  return Response.json(await connectState(fresh));
}

/** { provider, action: "login" | "login-device" | "code" | "cancel" | "logout", code? } */
export async function POST(request: NextRequest) {
  const denied = assertLocal(request);
  if (denied) return denied;
  let body: { provider?: Provider; action?: string; code?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "invalid JSON" }, { status: 400 });
  }
  const p = body.provider;
  if (p !== "claude" && p !== "codex") return Response.json({ error: "provider must be claude or codex" }, { status: 400 });

  switch (body.action) {
    case "login":
      await startLogin(p, "browser");
      break;
    case "login-device":
      await startLogin(p, "device");
      break;
    case "code":
      if (!body.code?.trim() || body.code.length > 4000) return Response.json({ error: "code required" }, { status: 400 });
      if (!sendLoginCode(p, body.code)) return Response.json({ error: "no sign-in in progress" }, { status: 409 });
      break;
    case "cancel":
      cancelLogin(p);
      break;
    case "logout":
      await logout(p);
      break;
    default:
      return Response.json({ error: "unknown action" }, { status: 400 });
  }
  return Response.json(await connectState(true));
}
