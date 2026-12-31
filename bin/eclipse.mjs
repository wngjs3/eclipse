#!/usr/bin/env node
// `eclipse` — start Eclipse from anywhere and open it in the browser.
//
//   eclipse            start (installs/builds the first time, then opens the browser)
//   eclipse update     get the latest version from GitHub (git pull) and rebuild
//   eclipse dev        start in development mode (for editing the code)
//   eclipse autostart on|off   run in the background from login (restarted if it stops)
//   eclipse --port 3001   use another port
//   eclipse --no-open     don't open the browser
//
// Install the command once, in the eclipse folder:  npm link

import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const words = args.filter((a, i) => !a.startsWith("-") && !/^\d+$/.test(a) && args[i - 1] !== "--port");
const cmd = words[0] ?? "start";
const portArg = args.indexOf("--port");
const PORT = portArg >= 0 ? Number(args[portArg + 1]) : Number(process.env.PORT) || 3000;
const OPEN = !args.includes("--no-open");
const URL_ = `http://127.0.0.1:${PORT}`;
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const nextBin = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");
const say = (m) => console.log(`\x1b[35m◐ Eclipse\x1b[0m ${m}`);

// Node version (Tailwind needs 22.12+).
const recent = (v) => {
  const [maj, min] = v.split(".").map(Number);
  return maj > 22 || (maj === 22 && min >= 12);
};
if (!recent(process.versions.node)) {
  // The first `node` on PATH can be an old one while a newer one is installed too (Homebrew, nvm, the
  // nodejs.org installer): run with the newest of them instead.
  const exe = process.platform === "win32" ? "node.exe" : "node";
  const home = os.homedir();
  const nvm = path.join(home, ".nvm", "versions", "node");
  const dirs = [
    ...(process.env.PATH ?? "").split(path.delimiter),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    path.join(home, ".volta", "bin"),
    ...(existsSync(nvm) ? readdirSync(nvm).map((v) => path.join(nvm, v, "bin")) : []),
  ];
  let best = null;
  if (!process.env.ECLIPSE_NODE_SWITCHED) {
    for (const dir of new Set(dirs.filter(Boolean))) {
      const file = path.join(dir, exe);
      if (!existsSync(file)) continue;
      let v = "";
      try {
        v = execFileSync(file, ["-p", "process.versions.node"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
      } catch {
        continue;
      }
      const newer = (a, b) => a.split(".").map(Number).reduce((r, n, i) => r || n - (b.split(".").map(Number)[i] ?? 0), 0) > 0;
      if (recent(v) && (!best || newer(v, best.v))) best = { file, v };
    }
  }
  if (best) {
    console.log(`\x1b[35m◐ Eclipse\x1b[0m PATH의 node가 v${process.versions.node}라서 ${best.file} (v${best.v})로 실행해요.`);
    // npm and the server started from here use that Node too.
    const env = {
      ...process.env,
      ECLIPSE_NODE_SWITCHED: "1",
      PATH: [path.dirname(best.file), process.env.PATH].filter(Boolean).join(path.delimiter),
    };
    const r = spawnSync(best.file, [fileURLToPath(import.meta.url), ...process.argv.slice(2)], { stdio: "inherit", env });
    process.exit(r.status ?? 1);
  }
  console.error(`✖ Eclipse에는 Node.js 22.12 이상이 필요해요. 지금 버전: v${process.versions.node}  (https://nodejs.org 에서 LTS 설치)`);
  process.exit(1);
}

/**
 * This Node by the path that survives an upgrade: Homebrew's real path has the version in it
 * (…/Cellar/node/26.1.0/bin/node) and is gone after `brew upgrade`, while /opt/homebrew/bin/node stays.
 */
const NODE = (() => {
  if (!process.execPath.includes("/Cellar/")) return process.execPath;
  for (const dir of ["/opt/homebrew/bin", "/usr/local/bin", ...(process.env.PATH ?? "").split(path.delimiter)]) {
    const file = path.join(dir, "node");
    try {
      if (dir && !file.includes("/Cellar/") && realpathSync(file) === realpathSync(process.execPath)) return file;
    } catch {
      /* not there */
    }
  }
  return process.execPath;
})();

// npm is a .cmd script on Windows, which needs a shell.
const run = (file, argv) => execFileSync(file, argv, { cwd: ROOT, stdio: "inherit", shell: process.platform === "win32" && file === npm });
const git = (argv) => {
  try {
    return execFileSync("git", argv, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
};

function openBrowser(url) {
  if (!OPEN) return;
  const [file, argv] =
    process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  try {
    spawn(file, argv, { stdio: "ignore", detached: true }).unref();
  } catch {
    /* no browser launcher: the URL is printed below */
  }
}

/** Is Eclipse already answering on this port? */
async function running() {
  try {
    const r = await fetch(`${URL_}/api/papers`, { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch {
    return false;
  }
}

/**
 * The running server's state: { stale, canSelfUpdate }. An update replaces the built files under a running
 * server, which then can't serve its pages any more ("stale"). Versions that don't say count as stale.
 */
async function serverState() {
  try {
    const r = await fetch(`${URL_}/api/version?local=1`, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) return null;
    const v = await r.json();
    return { stale: v.stale !== false, canSelfUpdate: !!v.canSelfUpdate };
  } catch {
    return null;
  }
}

/** Ask the running Eclipse to restart (the `eclipse` process behind it starts the current version). */
async function restartRunning() {
  say("켜져 있는 Eclipse를 새 버전으로 다시 시작하는 중…");
  const asked = await fetch(`${URL_}/api/version`, { method: "POST", signal: AbortSignal.timeout(5000) }).catch(() => null);
  if (!asked?.ok) return false;
  for (const until = Date.now() + 180_000; Date.now() < until; ) {
    await new Promise((r) => setTimeout(r, 1000));
    if ((await running()) && (await serverState())?.stale === false) return true;
  }
  return false;
}

const RESTART_BY_HAND = "켜져 있는 Eclipse를 다시 시작하지 못했어요. 그 터미널에서 Ctrl+C로 끄고 `eclipse`를 다시 실행해 주세요. (자동 실행을 쓰면: eclipse autostart on)";

async function waitUntilUp(child) {
  for (let i = 0; i < 240; i++) {
    if (child.exitCode !== null) return false;
    if (await running()) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

function installIfNeeded() {
  const lock = path.join(ROOT, "package-lock.json");
  const stamp = path.join(ROOT, "node_modules", ".eclipse-lock");
  const want = existsSync(lock) ? readFileSync(lock, "utf8").length + ":" + git(["log", "-1", "--format=%H", "--", "package-lock.json"]) : "";
  if (!(existsSync(path.join(ROOT, "node_modules", "next")) && existsSync(stamp) && readFileSync(stamp, "utf8") === want)) {
    say("필요한 파일을 설치하는 중이에요 (처음 한 번, 1~2분)…");
    // `npm ci` installs exactly what package-lock.json lists and never rewrites it; a rewritten lockfile
    // is a local change that would block the next `git pull`.
    try {
      run(npm, ["ci", "--no-audit", "--no-fund"]);
    } catch {
      run(npm, ["install", "--no-audit", "--no-fund"]);
      if (git(["status", "--porcelain", "--", "package-lock.json"])) git(["checkout", "--", "package-lock.json"]);
    }
    writeFileSync(stamp, want);
  }
  // pdf.js worker, decoders (scanned PDFs), fonts and character maps → public/pdfjs/
  run(NODE, [path.join(ROOT, "scripts", "copy-pdf-worker.mjs")]);
}

/** Production build, redone only when the code changed since the last build. */
function buildIfNeeded() {
  const stamp = path.join(ROOT, ".next", "eclipse-build");
  const version = git(["rev-parse", "HEAD"]) + (git(["status", "--porcelain", "--", "src", "public", "package.json"]) ? ":dirty" : "");
  if (existsSync(path.join(ROOT, ".next", "BUILD_ID")) && existsSync(stamp) && readFileSync(stamp, "utf8") === version && version) return;
  say("앱을 준비하는 중이에요 (업데이트 후 처음 한 번, 1분 정도)…");
  run(NODE, [nextBin, "build"]);
  writeFileSync(stamp, version);
}

/** Pull the latest version from GitHub and rebuild. Throws when a step fails. */
function update() {
  if (!existsSync(path.join(ROOT, ".git"))) throw new Error("git으로 받은 폴더가 아니에요. https://github.com/wngjs3/eclipse 에서 새로 받아 주세요.");
  // npm rewrites package-lock.json on install (another npm version, the `eclipse` command entry). It is a
  // generated file, so local changes to it must never block an update.
  if (git(["status", "--porcelain", "--", "package-lock.json"])) run("git", ["checkout", "--", "package-lock.json"]);
  const changed = git(["status", "--porcelain", "--untracked-files=no"]);
  if (changed)
    throw new Error(
      `이 폴더에서 바뀐 파일이 있어서 업데이트를 멈췄어요:\n${changed}\n고친 적이 없다면 되돌리고 다시 해 주세요:  git -C "${ROOT}" checkout -- .  &&  eclipse update`,
    );
  run("git", ["pull", "--ff-only"]);
  installIfNeeded();
  buildIfNeeded();
}

const UPDATE_EXIT = 75; // the app asks for "update and restart" by exiting with this code

function launch(dev) {
  return spawn(NODE, [nextBin, dev ? "dev" : "start", "-H", "127.0.0.1", "-p", String(PORT)], {
    cwd: ROOT,
    stdio: ["ignore", dev ? "inherit" : "ignore", "inherit"],
    // Lets the app offer a one-click update (it exits with UPDATE_EXIT and this process does the rest).
    env: {
      ...process.env,
      ...(dev ? {} : { ECLIPSE_SUPERVISED: "1" }),
      // Behind an HTTP(S) proxy, let Node's fetch (paper lookups, DOI, arXiv) use it too.
      ...((process.env.HTTPS_PROXY || process.env.https_proxy) && !process.env.NODE_USE_ENV_PROXY ? { NODE_USE_ENV_PROXY: "1" } : {}),
    },
  });
}

async function start(dev) {
  if (await running()) {
    const state = await serverState();
    if (state?.stale && state.canSelfUpdate && !(await restartRunning())) {
      console.error(`✖ ${RESTART_BY_HAND}`);
      process.exit(1);
    }
    say(`이미 실행 중이에요 → ${URL_}`);
    openBrowser(URL_);
    return;
  }
  installIfNeeded();
  if (!dev) buildIfNeeded();
  say(dev ? "개발 모드로 시작해요…" : "시작하는 중…");
  let child = launch(dev);
  let stopping = false;
  const stop = () => {
    stopping = true;
    child.kill("SIGTERM");
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  if (await waitUntilUp(child)) {
    say(`준비됐어요 → \x1b[1m${URL_}\x1b[0m   (끄려면 Ctrl+C)`);
    say(`논문과 기록 저장 위치: ${process.env.ECLIPSE_LIBRARY_DIR ?? path.join(os.homedir(), "Eclipse")}`);
    openBrowser(URL_);
  } else if (child.exitCode !== null) {
    console.error("✖ 서버가 시작되지 않았어요. 위 오류 메시지를 확인해 주세요.");
    process.exit(1);
  }
  const onExit = async (code) => {
    if (code !== UPDATE_EXIT || stopping) return process.exit(code ?? 0);
    // "Update now" from the app: update, then start the new version (or the old one again if it failed).
    const from = git(["rev-parse", "HEAD"]);
    const status = path.join(ROOT, ".eclipse-update.json");
    say("업데이트하는 중이에요 (1~2분)…");
    try {
      update();
      writeFileSync(status, JSON.stringify({ ok: true, at: new Date().toISOString(), from, to: git(["rev-parse", "HEAD"]) }));
      say("업데이트 완료! 새 버전으로 다시 시작해요…");
    } catch (e) {
      writeFileSync(status, JSON.stringify({ ok: false, error: String(e?.message ?? e).slice(0, 500), at: new Date().toISOString(), from }));
      console.error("✖ 업데이트하지 못했어요. 이전 버전으로 다시 시작해요.");
    }
    child = launch(dev);
    child.on("exit", onExit);
    if (await waitUntilUp(child)) say(`준비됐어요 → \x1b[1m${URL_}\x1b[0m`);
  };
  child.on("exit", onExit);
}


// ---------- background service (eclipse autostart on|off) ----------

const LABEL = "com.eclipse.reader";
const LIBRARY = process.env.ECLIPSE_LIBRARY_DIR ?? path.join(os.homedir(), "Eclipse");
const LOG = path.join(LIBRARY, "eclipse.log");
const quiet = (file, argv) => {
  try {
    execFileSync(file, argv, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};
const xml = (v) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function serviceFiles() {
  const home = os.homedir();
  if (process.platform === "darwin") return path.join(home, "Library", "LaunchAgents", `${LABEL}.plist`);
  if (process.platform === "win32")
    return path.join(process.env.APPDATA ?? path.join(home, "AppData", "Roaming"), "Microsoft", "Windows", "Start Menu", "Programs", "Startup", "Eclipse.vbs");
  return path.join(process.env.XDG_CONFIG_HOME ?? path.join(home, ".config"), "systemd", "user", "eclipse.service");
}

async function autostart(mode) {
  const file = serviceFiles();
  // The service starts this script with the same Node, and the PATH of this terminal so it finds `claude` / `codex`.
  const argv = [NODE, path.join(ROOT, "bin", "eclipse.mjs"), "--no-open", ...(PORT !== 3000 ? ["--port", String(PORT)] : [])];
  const PATH = process.env.PATH ?? "";
  const uid = process.getuid?.() ?? 0;

  if (mode === "off") {
    if (process.platform === "darwin") quiet("launchctl", ["bootout", `gui/${uid}/${LABEL}`]);
    else if (process.platform === "linux") quiet("systemctl", ["--user", "disable", "--now", "eclipse.service"]);
    if (existsSync(file)) unlinkSync(file);
    say(process.platform === "win32" ? "자동 실행을 껐어요. 지금 켜져 있는 Eclipse는 다음에 컴퓨터를 끌 때까지 남아 있어요." : "자동 실행을 끄고 백그라운드 Eclipse를 멈췄어요.");
    return;
  }
  if (mode !== "on") {
    say(existsSync(file) ? `자동 실행이 켜져 있어요 (${file})` : "자동 실행이 꺼져 있어요. 켜려면: eclipse autostart on");
    say((await running()) ? `지금 실행 중 → ${URL_}` : "지금은 실행 중이 아니에요.");
    return;
  }

  // Prepare once here, so the first background start doesn't spend minutes installing and building.
  installIfNeeded();
  buildIfNeeded();
  mkdirSync(LIBRARY, { recursive: true });
  mkdirSync(path.dirname(file), { recursive: true });
  if (process.platform === "darwin") {
    writeFileSync(
      file,
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${argv.map((a) => `    <string>${xml(a)}</string>`).join("\n")}
  </array>
  <key>WorkingDirectory</key><string>${xml(ROOT)}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>${xml(PATH)}</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>StandardOutPath</key><string>${xml(LOG)}</string>
  <key>StandardErrorPath</key><string>${xml(LOG)}</string>
</dict>
</plist>
`,
    );
    quiet("launchctl", ["bootout", `gui/${uid}/${LABEL}`]);
    if (!quiet("launchctl", ["bootstrap", `gui/${uid}`, file])) quiet("launchctl", ["load", "-w", file]);
  } else if (process.platform === "win32") {
    // Windows: a script in the Startup folder runs Eclipse hidden at sign-in.
    const line = argv.map((a) => `""${a}""`).join(" ");
    writeFileSync(file, `CreateObject("WScript.Shell").Run "${line}", 0, False\r\n`);
    if (!(await running())) spawn("wscript", [file], { detached: true, stdio: "ignore" }).unref();
  } else {
    const q = (a) => `"${a.replace(/(["\\])/g, "\\$1")}"`;
    writeFileSync(
      file,
      `[Unit]
Description=Eclipse paper reader

[Service]
ExecStart=${argv.map(q).join(" ")}
WorkingDirectory=${ROOT}
Environment=${q(`PATH=${PATH}`)}
Restart=always
RestartSec=30
StandardOutput=append:${LOG}
StandardError=append:${LOG}

[Install]
WantedBy=default.target
`,
    );
    quiet("systemctl", ["--user", "daemon-reload"]);
    if (!quiet("systemctl", ["--user", "enable", "--now", "eclipse.service"])) {
      console.error("✖ systemd 사용자 서비스를 켜지 못했어요. `systemctl --user status eclipse` 로 확인해 주세요.");
      process.exit(1);
    }
  }
  say("자동 실행을 켰어요. 이제 컴퓨터를 켜고 로그인하면 Eclipse가 뒤에서 늘 켜져 있어요.");
  say(`주소: ${URL_}  (북마크해 두면 편해요) · 기록: ${LOG}`);
  if (await running()) say("지금 터미널에서 켠 Eclipse는 그대로 써도 되고, 꺼도 백그라운드가 이어받아요 (30초 안에).");
}

if (cmd === "autostart") {
  await autostart(words[1]);
} else if (cmd === "update") {
  say("최신 버전을 받는 중…");
  try {
    update();
  } catch (e) {
    console.error(`✖ ${e.message}`);
    process.exit(1);
  }
  const state = (await running()) ? await serverState() : null;
  if (!state) say("업데이트 완료! `eclipse` 로 실행하세요.");
  else if (!state.stale) say(`업데이트 완료! 이미 최신 버전으로 실행 중이에요 → ${URL_}`);
  else if (state.canSelfUpdate && (await restartRunning())) say(`업데이트 완료! 새 버전으로 다시 켰어요 → ${URL_}`);
  else say(`업데이트 완료! ${RESTART_BY_HAND}`);
} else if (cmd === "start" || cmd === "dev") {
  await start(cmd === "dev");
} else {
  console.log(`사용법:
  eclipse              실행하고 브라우저 열기
  eclipse update       최신 버전 받기 (git pull) 후 다시 준비
  eclipse dev          개발 모드로 실행 (코드 수정용)
  eclipse autostart on   로그인하면 백그라운드에서 늘 켜 두기 (off: 끄기)
  eclipse --port 3001  다른 포트 사용 (크롬 확장 설정의 "Eclipse 주소"도 바꿔 주세요)
  eclipse --no-open    브라우저 자동 열기 끄기`);
}
