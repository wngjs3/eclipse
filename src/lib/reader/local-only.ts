import "server-only";
import type { NextRequest } from "next/server";

/** ID of the bundled Eclipse Chrome extension (fixed by the `key` in extension/manifest.json). */
export const EXTENSION_ID = "lmmaiepmpgaikodfehcnfdehgbnkhcmp";

const allowedExtensionOrigins = new Set(
  [EXTENSION_ID, ...(process.env.ECLIPSE_EXTENSION_IDS ?? "").split(",")]
    .map((id) => id.trim())
    .filter(Boolean)
    .map((id) => `chrome-extension://${id}`),
);

/**
 * Eclipse runs CLIs with your own Claude/ChatGPT login, so its API only answers requests
 * addressed to this machine, from its own pages or the Eclipse extension.
 * Set ECLIPSE_ALLOW_REMOTE=1 to opt out.
 */
export function assertLocal(request: NextRequest): Response | null {
  if (process.env.ECLIPSE_ALLOW_REMOTE === "1") return null;
  const host = (request.headers.get("host") ?? "").replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
  const local = host === "localhost" || host === "127.0.0.1" || host === "::1";
  const origin = request.headers.get("origin");
  let originOk = true;
  if (origin && allowedExtensionOrigins.has(origin)) {
    originOk = true;
  } else if (origin) {
    try {
      const h = new URL(origin).hostname.replace(/^\[|\]$/g, "");
      originOk = h === "localhost" || h === "127.0.0.1" || h === "::1";
    } catch {
      originOk = false;
    }
  }
  if (local && originOk) return null;
  return Response.json({ error: "Eclipse only accepts requests from localhost." }, { status: 403 });
}
