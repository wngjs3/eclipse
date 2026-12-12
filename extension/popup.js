import { looksLikePaper } from "./shared.js";

const $ = (id) => document.getElementById(id);

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const status = await chrome.runtime.sendMessage({ type: "status" });

  $("server").value = status.server;
  $("auto-open").checked = status.autoOpenScope === "always";
  $("status").textContent = status.up ? "실행 중" : "꺼져 있음";
  $("status").className = `status ${status.up ? "up" : "down"}`;
  $("offline").hidden = status.up;

  const url = tab?.url ?? "";
  // The page's script knows about a PDF shown inside the page (IEEE, ACM…) or the PDF itself.
  const found = tab?.id != null ? await chrome.tabs.sendMessage(tab.id, { type: "page-pdf" }).catch(() => null) : null;
  const isPaper = !!found || looksLikePaper(url);
  $("page-title").textContent = tab?.title || url || "열린 페이지 없음";
  $("page-hint").textContent = isPaper
    ? "이 페이지의 PDF를 라이브러리에 저장하고 리더로 엽니다."
    : "PDF나 arXiv 페이지에서 사용할 수 있어요. 페이지 속 PDF 링크는 마우스 오른쪽 버튼 → \"Eclipse에서 열기\".";
  $("open").disabled = !status.up || !url || url.startsWith(status.server) || !/^(https?|file):/.test(url);
  $("page").classList.toggle("muted", !isPaper);

  $("open").addEventListener("click", async () => {
    $("open").disabled = true;
    $("open").textContent = "가져오는 중…";
    // Through the page when it found a PDF (it can download behind a login), else from here.
    const r = found
      ? await chrome.tabs.sendMessage(tab.id, { type: "page-pdf", open: true }).catch(() => null)
      : await chrome.runtime.sendMessage({ type: "import", url, tabId: tab.id });
    if (r?.ok) {
      window.close();
    } else {
      $("message").hidden = false;
      $("message").textContent = r?.error ?? "가져오지 못했어요.";
      $("open").disabled = false;
      $("open").textContent = "다시 시도";
    }
  });

  $("library").addEventListener("click", async () => {
    const { server } = await chrome.storage.local.get({ server: status.server });
    await chrome.tabs.create({ url: server });
    window.close();
  });

  $("auto-open").addEventListener("change", (e) => {
    chrome.storage.local.set({ autoOpen: e.target.checked });
    if (!e.target.checked) chrome.storage.session.set({ autoOpenSession: false });
  });
  const { showButton } = await chrome.storage.local.get({ showButton: true });
  $("show-button").checked = showButton;
  $("show-button").addEventListener("change", (e) =>
    chrome.storage.local.set(e.target.checked ? { showButton: true, hiddenSites: [] } : { showButton: false }),
  );
  $("server").addEventListener("change", (e) => {
    const v = e.target.value.trim().replace(/\/+$/, "") || "http://127.0.0.1:3000";
    chrome.storage.local.set({ server: v });
  });
}

init();
