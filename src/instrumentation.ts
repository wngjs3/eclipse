/** Runs once when the server starts: remembers which build it serves (see `isStale` in lib/reader/version.ts). */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { buildId } = await import("@/lib/reader/build-id");
  process.env.ECLIPSE_SERVING_BUILD = await buildId();
}
