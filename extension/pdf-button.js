// Floating "Eclipse로 열기" button on PDFs shown in Chrome's built-in viewer.
// Runs on every page but exits immediately unless the document itself is a PDF.
(() => {
  if (document.contentType !== "application/pdf" || window.top !== window || window.__eclipseButton) return;
  window.__eclipseButton = true;

  const DEFAULTS = { showButton: true, hiddenSites: [], autoOpen: false, server: "http://127.0.0.1:3000" };

  // After the extension is reloaded or updated, scripts already running in open tabs lose their
  // connection to it (chrome.runtime disappears). Detect that instead of throwing.
  const connected = () => {
    try {
      return !!globalThis.chrome?.runtime?.id;
    } catch {
      return false;
    }
  };
  const send = async (message) => {
    if (!connected()) return { ok: false, stale: true };
    try {
      return await chrome.runtime.sendMessage(message);
    } catch (e) {
      const text = String(e?.message ?? e);
      return /context invalidated|receiving end does not exist/i.test(text) ? { ok: false, stale: true } : { ok: false, error: text };
    }
  };
  const site = location.protocol === "file:" ? "file" : location.hostname;

  chrome.storage.local.get(DEFAULTS, async (s) => {
    const sess = await chrome.storage.session?.get({ autoOpenSession: false }).catch(() => ({})) ?? {};
    if (s.autoOpen || sess.autoOpenSession) {
      // Covers PDFs whose URL doesn't end in .pdf (e.g. arxiv.org/pdf/2510.14513v3).
      void send({ type: "import", url: location.href, replaceTab: true, auto: true });
      return;
    }
    if (!s.showButton || s.hiddenSites.includes(site)) return;
    mount();
  });

  function mount() {
    const host = document.createElement("div");
    host.style.cssText = "all:initial;position:fixed;left:24px;bottom:24px;z-index:2147483647;";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        :host { all: initial; }
        * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", system-ui, sans-serif; }
        .pill { display: flex; align-items: stretch; height: 48px; background: #fff; color: #111827; border-radius: 16px;
          box-shadow: 0 8px 30px rgba(0,0,0,.28), 0 0 0 1px rgba(0,0,0,.06); overflow: visible; position: relative;
          animation: in .25s ease-out; }
        @keyframes in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
        button { all: unset; cursor: pointer; display: flex; align-items: center; }
        .open { gap: 10px; padding: 0 14px 0 12px; font-size: 15px; font-weight: 700; letter-spacing: -0.2px; border-radius: 16px 0 0 16px; }
        .open:hover, .more:hover, .close:hover { background: #f4f4f5; }
        .open[disabled] { cursor: progress; opacity: .7; }
        .more { padding: 0 12px; color: #6b7280; font-size: 18px; letter-spacing: 1px; }
        .sep { width: 1px; background: #e5e7eb; margin: 0; }
        .close { padding: 0 14px; color: #6b7280; border-radius: 0 16px 16px 0; }
        svg { display: block; }
        .menu { position: absolute; bottom: 56px; left: 0; min-width: 260px; background: #fff; border-radius: 12px; padding: 6px;
          box-shadow: 0 10px 30px rgba(0,0,0,.25), 0 0 0 1px rgba(0,0,0,.06); display: none; }
        .menu.on { display: block; }
        .item { display: block; width: 100%; padding: 9px 12px; font-size: 13px; border-radius: 8px; color: #111827; }
        .item:hover { background: #f4f4f5; }
        .msg { position: absolute; bottom: 56px; left: 0; width: 320px; background: #fff1f2; color: #9f1239; font-size: 12px;
          line-height: 1.5; padding: 10px 12px; border-radius: 12px; box-shadow: 0 10px 30px rgba(0,0,0,.2); display: none; }
        .msg.on { display: block; }
        .msg .reload { margin-left: 4px; padding: 2px 8px; border: 0; border-radius: 6px; background: #9f1239; color: #fff; font: inherit; font-weight: 600; cursor: pointer; }
      </style>
      <div class="pill" role="group" aria-label="Eclipse">
        <button class="open" title="이 PDF를 Eclipse 리더로 열기">
          <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
            <defs><radialGradient id="c" cx="50%" cy="50%" r="50%"><stop offset="55%" stop-color="#f5b942"/><stop offset="100%" stop-color="#f5b942" stop-opacity="0"/></radialGradient></defs>
            <circle cx="16" cy="16" r="15" fill="url(#c)"/><circle cx="16" cy="16" r="10" fill="#fbbf24"/><circle cx="19.5" cy="13.5" r="10" fill="#1e1b4b"/>
          </svg>
          <span class="label">Eclipse로 열기</span>
        </button>
        <button class="more" title="더보기" aria-label="더보기">···</button>
        <div class="sep"></div>
        <button class="close" title="닫기" aria-label="닫기">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
        </button>
        <div class="menu" role="menu">
          <button class="item" data-act="auto" role="menuitem">PDF를 열면 항상 Eclipse에서 열기</button>
          <button class="item" data-act="hide-site" role="menuitem">이 사이트에서는 버튼 숨기기</button>
          <button class="item" data-act="hide-all" role="menuitem">이 버튼 다시 보지 않기</button>
        </div>
        <div class="msg" role="alert"></div>
      </div>`;
    document.documentElement.appendChild(host);

    const $ = (sel) => root.querySelector(sel);
    const menu = $(".menu");
    const msg = $(".msg");
    const open = $(".open");
    const label = $(".label");

    open.addEventListener("click", async () => {
      open.setAttribute("disabled", "");
      label.textContent = "가져오는 중…";
      msg.classList.remove("on");
      menu.classList.remove("on");
      const r = await send({ type: "import", url: location.href });
      open.removeAttribute("disabled");
      if (r?.stale) {
        label.textContent = "Eclipse로 열기";
        msg.textContent = "Eclipse 확장이 새 버전으로 바뀌었어요. 이 탭을 새로고침하면 다시 쓸 수 있어요. ";
        const reload = document.createElement("button");
        reload.textContent = "새로고침";
        reload.className = "reload";
        reload.addEventListener("click", () => location.reload());
        msg.append(reload);
        msg.classList.add("on");
      } else if (r?.ok) {
        label.textContent = "Eclipse에서 열었어요";
        setTimeout(() => (label.textContent = "Eclipse로 열기"), 2500);
      } else {
        label.textContent = "Eclipse로 열기";
        msg.textContent = r?.error ?? "가져오지 못했어요.";
        msg.classList.add("on");
      }
    });
    $(".more").addEventListener("click", () => {
      msg.classList.remove("on");
      menu.classList.toggle("on");
    });
    $(".close").addEventListener("click", () => host.remove());
    menu.addEventListener("click", (e) => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (!act) return;
      if (!connected()) {
        location.reload();
        return;
      }
      chrome.storage.local.get(DEFAULTS, (s) => {
        if (act === "auto") chrome.storage.local.set({ autoOpen: true }, () => open.click());
        if (act === "hide-site") chrome.storage.local.set({ hiddenSites: [...new Set([...s.hiddenSites, site])] });
        if (act === "hide-all") chrome.storage.local.set({ showButton: false });
        if (act !== "auto") host.remove();
        menu.classList.remove("on");
      });
    });
    document.addEventListener("keydown", (e) => e.key === "Escape" && menu.classList.remove("on"));
  }
})();
