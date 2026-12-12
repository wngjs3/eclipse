// Eclipse extension service worker.
// Sends the current PDF (or a PDF link) to the local Eclipse app and opens it in the reader.

import { looksLikePaper } from "./shared.js";

const DEFAULT_SERVER = "http://127.0.0.1:3000";

// "Only while reading now" auto-open lives in session storage (cleared when Chrome quits).
chrome.storage.session.setAccessLevel?.({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" });

async function settings() {
  const s = await chrome.storage.local.get({ server: DEFAULT_SERVER, autoOpen: false });
  const sess = await chrome.storage.session.get({ autoOpenSession: false }).catch(() => ({ autoOpenSession: false }));
  return {
    server: String(s.server || DEFAULT_SERVER).replace(/\/+$/, ""),
    autoOpen: !!s.autoOpen || !!sess.autoOpenSession,
    autoOpenScope: s.autoOpen ? "always" : sess.autoOpenSession ? "session" : "off",
  };
}

async function serverUp(server) {
  try {
    const r = await fetch(`${server}/api/papers`, { cache: "no-store" });
    return r.ok;
  } catch {
    return false;
  }
}

function fileNameFor(url, res) {
  const cd = res?.headers.get("content-disposition") ?? "";
  const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd);
  if (m) return decodeURIComponent(m[1]);
  try {
    const last = decodeURIComponent(new URL(url).pathname.split("/").pop() || "paper");
    return /\.pdf$/i.test(last) ? last : `${last}.pdf`;
  } catch {
    return "paper.pdf";
  }
}

/** Downloads the PDF in the browser (keeps the user's cookies for sites behind a login). */
async function fetchPdfHere(url) {
  if (/(^|\.)arxiv\.org\/abs\//.test(url)) return null; // let the app resolve abs → pdf
  try {
    const res = await fetch(url, { credentials: "include" });
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    const head = new Uint8Array(buf.slice(0, 5));
    if (String.fromCharCode(...head) !== "%PDF-") return null;
    return { blob: new Blob([buf], { type: "application/pdf" }), name: fileNameFor(url, res) };
  } catch {
    return null;
  }
}

async function readError(res) {
  try {
    return (await res.json()).error ?? `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

/**
 * Imports `url` into Eclipse and opens it. Reuses an existing paper with the same source.
 * Returns { ok, id?, error? }.
 */
export async function importToEclipse(url, { tabId, replaceTab = false, data = null, name = null } = {}) {
  const { server } = await settings();
  if (!(await serverUp(server))) {
    return { ok: false, error: `Eclipse 앱이 꺼져 있어요. 터미널에서 eclipse 를 실행해 주세요 (늘 켜 두려면 eclipse autostart on). (${server})` };
  }

  let res;
  // Bytes downloaded by the page itself (sites behind a login or a bot check), else fetch them here.
  const pdf = data ? { blob: new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: "application/pdf" }), name: name || fileNameFor(url, null) } : await fetchPdfHere(url);
  if (pdf) {
    const form = new FormData();
    form.append("file", pdf.blob, pdf.name);
    form.append("source", url);
    res = await fetch(`${server}/api/papers`, { method: "POST", body: form });
  } else if (url.startsWith("file:")) {
    return {
      ok: false,
      error: '내 컴퓨터의 PDF를 열려면 chrome://extensions 에서 Eclipse의 "파일 URL에 대한 액세스 허용"을 켜 주세요. 또는 Eclipse 라이브러리에 PDF를 끌어다 놓으세요.',
    };
  } else {
    res = await fetch(`${server}/api/papers`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url }),
    });
  }
  if (!res.ok) return { ok: false, error: `가져오지 못했어요: ${await readError(res)}` };
  const meta = await res.json();
  const target = `${server}/paper/${meta.id}`;
  if (replaceTab && tabId != null) await chrome.tabs.update(tabId, { url: target });
  else await chrome.tabs.create({ url: target, index: tabId != null ? (await chrome.tabs.get(tabId)).index + 1 : undefined });
  return { ok: true, id: meta.id };
}

function notify(message) {
  chrome.notifications.create({ type: "basic", iconUrl: "icons/128.png", title: "Eclipse", message });
}

// ----- context menus -----

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: "eclipse-link", title: "Eclipse에서 열기", contexts: ["link"] });
    chrome.contextMenus.create({ id: "eclipse-page", title: "이 PDF를 Eclipse에서 열기", contexts: ["page", "frame"] });
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const url = info.menuItemId === "eclipse-link" ? info.linkUrl : info.frameUrl || info.pageUrl || tab?.url;
  if (!url) return;
  const r = await importToEclipse(url, { tabId: tab?.id });
  if (!r.ok) notify(r.error);
});

// ----- popup messages -----

const pdfFrames = new Map(); // tabId -> URL of a PDF frame shown in that tab's page

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "import") {
    // From the popup the tab is passed in; from the in-PDF button it is the sender's tab.
    const tabId = msg.tabId ?? _sender?.tab?.id;
    if (msg.auto) {
      // Auto-open from the in-PDF script; skip if onUpdated already handled this tab/URL.
      if (handled.get(tabId) === msg.url) return false;
      handled.set(tabId, msg.url);
    }
    importToEclipse(msg.url, { tabId, replaceTab: !!msg.replaceTab, data: msg.data ?? null, name: msg.name ?? null }).then(sendResponse);
    return true;
  }
  if (msg?.type === "pdf-frame") {
    // A PDF frame filling a page (IEEE, ACM…): the page's own script shows the button. The page may not
    // be listening yet, so it is also kept for the page to ask for ("pdf-frame-query").
    const tabId = _sender?.tab?.id;
    if (tabId != null) {
      pdfFrames.set(tabId, msg.url);
      chrome.tabs.sendMessage(tabId, { type: "show-pdf-button", url: msg.url }, { frameId: 0 }).catch(() => undefined);
    }
    return false;
  }
  if (msg?.type === "pdf-frame-query") {
    sendResponse(pdfFrames.get(_sender?.tab?.id) ?? null);
    return false;
  }
  if (msg?.type === "status") {
    settings().then(async (s) => sendResponse({ ...s, up: await serverUp(s.server) }));
    return true;
  }
  return false;
});

// ----- optional: open PDFs in Eclipse automatically -----

const handled = new Map(); // tabId -> url, avoids loops while a tab redirects

chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (change.status !== "loading" || !tab.url) return;
  pdfFrames.delete(tabId); // a new page: its PDF frames report again
  const { autoOpen, server } = await settings();
  if (!autoOpen || tab.url.startsWith(server) || !looksLikePaper(tab.url)) return;
  if (handled.get(tabId) === tab.url) return;
  handled.set(tabId, tab.url);
  const r = await importToEclipse(tab.url, { tabId, replaceTab: true });
  if (!r.ok) notify(r.error);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  handled.delete(tabId);
  pdfFrames.delete(tabId);
});

// ----- settings from the Eclipse app (Settings → 기본 설정) -----

chrome.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
  // Only the local Eclipse app is allowed (also enforced by externally_connectable).
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(sender.url ?? "")) return false;
  if (msg?.type === "get-settings") {
    Promise.all([settings(), chrome.storage.local.get({ showButton: true })]).then(([s, b]) =>
      sendResponse({ installed: true, version: chrome.runtime.getManifest().version, autoOpenScope: s.autoOpenScope, showButton: b.showButton }),
    );
    return true;
  }
  if (msg?.type === "set-auto-open") {
    const scope = msg.scope; // "off" | "session" | "always"
    Promise.all([
      chrome.storage.local.set({ autoOpen: scope === "always" }),
      chrome.storage.session.set({ autoOpenSession: scope === "session" }),
    ]).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg?.type === "set-show-button") {
    chrome.storage.local.set(msg.value ? { showButton: true, hiddenSites: [] } : { showButton: false }).then(() => sendResponse({ ok: true }));
    return true;
  }
  return false;
});
