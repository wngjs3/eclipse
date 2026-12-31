import { readFile } from "node:fs/promises";
import path from "node:path";

/** ID of the build on disk ("" in development). */
export async function buildId(): Promise<string> {
  if (process.env.NODE_ENV !== "production") return "";
  return (await readFile(path.join(process.cwd(), ".next", "BUILD_ID"), "utf8").catch(() => "")).trim();
}
