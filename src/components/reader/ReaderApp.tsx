"use client";

import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Languages,
  Library,
  Loader2,
  MessageSquare,
  Minus,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  ScanSearch,
  Sparkles,
  StickyNote,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import "pdfjs-dist/web/pdf_viewer.css";
import { cn } from "@/lib/utils";
import type { ExplanationEntry, Highlight, HighlightColor, PaperMeta, Reference, ReferenceList } from "@/lib/reader/types";
import { matchReferences } from "@/lib/reader/references";
import { AnswerCard, type CardState } from "./AnswerCard";
import { CitationCard } from "./CitationCard";
import { HIGHLIGHT_COLORS, highlightAt, rectsFromRange, type PageRects } from "./highlights";
import { EclipseMark } from "./EclipseLogo";
import { api, streamAi } from "./client-api";
import { PdfPage, type PageSize, type Rect } from "./PdfPage";
import { ProviderControls } from "./ProviderControls";
import { engineFor, SettingsProvider, themeProps, useSettings } from "./settings";
import { PageSideTab, TranslationPane, usePageTranslations } from "./PageTranslation";
import { PANEL_TABS, SidePanel, type PanelTab } from "./SidePanel";
import { useChat, useSummary } from "./usePanelState";
import "./reader.css";

const ZOOMS = [0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const PAGE_GAP = 16;

export function ReaderApp({ id }: { id: string }) {
  return (
    <SettingsProvider>
      <Reader id={id} />
    </SettingsProvider>
  );
}

interface SelectionPopup {
  text: string;
  page: number;
  top: number;
  left: number;
  ranges: PageRects[];
}

interface CitePopover {
  refs: Reference[];
  context: string;
  top: number;
  left: number;
}

interface HighlightPopover {
  id: string;
  top: number;
  left: number;
  focusNote: boolean;
}

function Reader({ id }: { id: string }) {
  const { settings, update } = useSettings();
  const [paper, setPaper] = useState<PaperMeta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [sizes, setSizes] = useState<PageSize[]>([]);
  const [scale, setScale] = useState(1.25);
  const [fitDone, setFitDone] = useState(false);
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState<string | null>(null); // null = show current page
  const [visible, setVisible] = useState<Set<number>>(new Set([1, 2]));
  const [textReady, setTextReady] = useState(false);
  const [extracting, setExtracting] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [tab, setTab] = useState<PanelTab>("summary");
  const [capture, setCapture] = useState(false);
  const [popup, setPopup] = useState<SelectionPopup | null>(null);
  const [cards, setCards] = useState<CardState[]>([]);
  const [history, setHistory] = useState<ExplanationEntry[]>([]);
  const [chatSeed, setChatSeed] = useState<string | null>(null);
  const [translateMode, setTranslateMode] = useState(false);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [hlPopover, setHlPopover] = useState<HighlightPopover | null>(null);
  const [references, setReferences] = useState<ReferenceList | null>(null);
  const [refSummaries, setRefSummaries] = useState<Record<string, string>>({});
  const [citePopover, setCitePopover] = useState<CitePopover | null>(null);
  const highlightsRef = useRef<Highlight[]>([]);
  // Long-running work lives here (not in tabs) so it continues while switching tabs.
  const summaryState = useSummary(id, settings, textReady);
  const chatState = useChat(id, settings);
  const tr = usePageTranslations(id, settings);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const pageEls = useRef(new Map<number, HTMLDivElement>());
  const aborts = useRef(new Map<string, AbortController>());
  const restoredRef = useRef(false);

  // Load paper metadata, the PDF, page sizes; extract text once and save it locally.
  useEffect(() => {
    let cancelled = false;
    let doc: PDFDocumentProxy | null = null;
    let task: { destroy: () => Promise<void> } | null = null;
    (async () => {
      try {
        const meta = await api.getPaper(id);
        if (cancelled) return;
        setPaper(meta);
        setPage(meta.lastPage || 1);
        void api.updatePaper(id, { lastOpenedAt: new Date().toISOString() });
        api.getData.explanations(id).then((h) => !cancelled && setHistory(h)).catch(() => undefined);
        api
          .getDoc<Highlight[]>(id, "highlights")
          .then((h) => {
            if (cancelled || !h) return;
            highlightsRef.current = h;
            setHighlights(h);
          })
          .catch(() => undefined);
        api
          .getDoc<Record<string, string>>(id, "refsummaries")
          .then((m) => !cancelled && m && setRefSummaries(m))
          .catch(() => undefined);

        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
        const loading = pdfjs.getDocument({ url: api.pdfUrl(id) });
        task = loading;
        doc = await loading.promise;
        if (cancelled) return;
        const s: PageSize[] = [];
        for (let i = 1; i <= doc.numPages; i++) {
          const vp = (await doc.getPage(i)).getViewport({ scale: 1 });
          s.push({ width: vp.width, height: vp.height });
        }
        if (cancelled) return;
        setPdf(doc);
        setSizes(s);

        if (meta.hasText) {
          setTextReady(true);
        } else {
          const texts: string[] = [];
          for (let i = 1; i <= doc.numPages; i++) {
            setExtracting(`텍스트 추출 ${i}/${doc.numPages}`);
            const tc = await (await doc.getPage(i)).getTextContent();
            let t = "";
            for (const item of tc.items) {
              if ("str" in item) t += item.str + (item.hasEOL ? "\n" : "");
            }
            texts.push(t.replace(/[ \t]+\n/g, "\n").trim());
          }
          if (cancelled) return;
          await api.putData(id, "text", texts);
          const info = (await doc.getMetadata().catch(() => null))?.info as { Title?: string } | undefined;
          const pdfTitle = info?.Title?.trim();
          const patch: Partial<PaperMeta> = { pages: doc.numPages };
          if (pdfTitle && pdfTitle.length > 5 && !/^(untitled|microsoft word)/i.test(pdfTitle)) patch.title = pdfTitle;
          const updated = await api.updatePaper(id, patch).catch(() => null);
          if (updated && !cancelled) setPaper(updated);
          if (texts.every((t) => !t)) setError("이 PDF에서 텍스트를 찾지 못했어요(스캔본일 수 있음). 그림 설명 기능만 사용할 수 있어요.");
          setExtracting(null);
          setTextReady(true);
        }
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
      void task?.destroy();
    };
  }, [id]);

  // Reference list (parsed on the server from the extracted text).
  useEffect(() => {
    if (!textReady) return;
    api.references(id).then(setReferences).catch(() => setReferences({ style: "none", items: [] }));
  }, [textReady, id]);

  // Fit width on first load.
  useEffect(() => {
    if (fitDone || sizes.length === 0 || !scrollRef.current) return;
    const avail = scrollRef.current.clientWidth - 64;
    const fit = Math.max(0.5, Math.min(2, avail / sizes[0].width));
    setScale(Math.round(fit * 100) / 100);
    setFitDone(true);
  }, [sizes, fitDone]);

  const clearChatSeed = useCallback(() => setChatSeed(null), []);

  // History is mirrored in a ref so saves happen outside state updaters (which may run twice in dev).
  const historyRef = useRef<ExplanationEntry[]>([]);
  useEffect(() => {
    historyRef.current = history;
  }, [history]);
  const saveHighlights = (next: Highlight[]) => {
    highlightsRef.current = next;
    setHighlights(next);
    void api.putDoc(id, "highlights", next).catch(() => undefined);
  };
  const updateHighlight = (hid: string, patch: Partial<Highlight>) =>
    saveHighlights(highlightsRef.current.map((h) => (h.id === hid ? { ...h, ...patch } : h)));
  const deleteHighlight = (hid: string) => {
    saveHighlights(highlightsRef.current.filter((h) => h.id !== hid));
    setHlPopover(null);
  };
  const saveRefSummary = (key: string, text: string) =>
    setRefSummaries((m) => {
      const next = { ...m, [key]: text };
      queueMicrotask(() => void api.putDoc(id, "refsummaries", next).catch(() => undefined));
      return next;
    });

  const saveHistory = (next: ExplanationEntry[]) => {
    historyRef.current = next;
    setHistory(next);
    void api.putData(id, "explanations", next).catch(() => undefined);
  };

  const registerEl = useCallback((n: number, el: HTMLDivElement | null) => {
    if (el) pageEls.current.set(n, el);
    else pageEls.current.delete(n);
  }, []);

  // Track which pages are near the viewport (render them) and the current page.
  useEffect(() => {
    const root = scrollRef.current;
    if (!root || sizes.length === 0) return;
    const near = new IntersectionObserver(
      (entries) => {
        setVisible((prev) => {
          const next = new Set(prev);
          for (const e of entries) {
            const n = Number((e.target as HTMLElement).dataset.page);
            if (e.isIntersecting) next.add(n);
          }
          return next;
        });
      },
      { root, rootMargin: "800px 0px" },
    );
    pageEls.current.forEach((el) => near.observe(el));
    return () => near.disconnect();
  }, [sizes, scale]);

  const onScroll = useCallback(() => {
    const root = scrollRef.current;
    if (!root) return;
    const mid = root.scrollTop + root.clientHeight * 0.35;
    let current = 1;
    pageEls.current.forEach((el, n) => {
      if (el.offsetTop <= mid) current = Math.max(current, n);
    });
    setPage((p) => (p === current ? p : current));
  }, []);

  useEffect(() => {
    if (!restoredRef.current) return;
    const t = setTimeout(() => void api.updatePaper(id, { lastPage: page }).catch(() => undefined), 800);
    return () => clearTimeout(t);
  }, [page, id]);

  const jump = useCallback((n: number, smooth = true) => {
    const el = pageEls.current.get(n);
    if (el && scrollRef.current) scrollRef.current.scrollTo({ top: el.offsetTop - 12, behavior: smooth ? "smooth" : "auto" });
  }, []);

  // Restore last read page once pages are laid out.
  useEffect(() => {
    if (restoredRef.current || !fitDone || !paper) return;
    restoredRef.current = true;
    if (paper.lastPage > 1) requestAnimationFrame(() => jump(paper.lastPage, false));
  }, [fitDone, paper, jump]);

  /** Fit pages to the width; in translation mode, page and translation share it. */
  const fitScale = (twoColumns: boolean) => {
    if (!scrollRef.current || sizes.length === 0) return scale;
    const avail = scrollRef.current.clientWidth - 48 - (twoColumns ? 16 + 76 : 64);
    const fit = (twoColumns ? avail / 2 : avail) / sizes[0].width;
    return Math.round(Math.max(0.5, Math.min(2, fit)) * 100) / 100;
  };
  const scaleBeforeTranslate = useRef<number | null>(null);
  const toggleTranslateMode = (on: boolean, translatePage?: number) => {
    const current = page;
    if (on && !translateMode) scaleBeforeTranslate.current = scale;
    setTranslateMode(on);
    if (on) setPanelOpen(false);
    setCards([]);
    setPopup(null);
    requestAnimationFrame(() => {
      // Entering: fit page + translation side by side. Leaving: go back to the previous zoom.
      setScale(on ? fitScale(true) : (scaleBeforeTranslate.current ?? fitScale(false)));
      requestAnimationFrame(() => jump(current, false));
    });
    if (translatePage && !tr.saved[translatePage] && !tr.busy.has(translatePage)) void tr.translate(translatePage);
  };

  // Keep the current page in view when zooming.
  const zoomTo = (next: number) => {
    const current = page;
    setScale(next);
    setCards([]);
    setPopup(null);
    requestAnimationFrame(() => jump(current, false));
  };
  const zoomStep = (dir: 1 | -1) => {
    const i = ZOOMS.findIndex((z) => z >= scale - 0.001);
    const idx = dir > 0 ? (ZOOMS[i] > scale + 0.001 ? i : i + 1) : i - 1;
    zoomTo(ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, idx))] ?? scale);
  };

  // Click: highlight or citation under the pointer. Drag: selection popup.
  const onMouseUp = (e: React.MouseEvent) => {
    if (capture) return;
    const { clientX, clientY } = e;
    const target = e.target as HTMLElement;
    setTimeout(() => {
      const sel = window.getSelection();
      const text = sel?.toString().replace(/\s+/g, " ").trim() ?? "";
      const c = contentRef.current;
      if (!c) return;
      const cr = c.getBoundingClientRect();
      if (!sel || sel.rangeCount === 0 || text.length < 2) {
        setPopup(null);
        if (target.closest("[data-popup],[data-popover]")) return;
        const pageEl = target.closest<HTMLElement>(".reader-page");
        if (!pageEl) return;
        const pb = pageEl.getBoundingClientRect();
        const pageNo = Number(pageEl.dataset.page);
        const hit = highlightAt(highlightsRef.current, pageNo, (clientX - pb.left) / pb.width, (clientY - pb.top) / pb.height);
        const cite = citationAt(clientX, clientY);
        if (cite && references?.items.length) {
          const refs = matchReferences(references.items, cite.snippet);
          if (refs.length) {
            setHlPopover(null);
            setCitePopover({
              refs,
              context: cite.context,
              top: clientY - cr.top + 14,
              left: Math.max(8, Math.min(cr.width - 436, clientX - cr.left - 200)),
            });
            return;
          }
        }
        if (hit) {
          setCitePopover(null);
          setHlPopover({ id: hit.id, top: clientY - cr.top + 12, left: Math.max(8, Math.min(cr.width - 300, clientX - cr.left - 140)), focusNote: false });
        }
        return;
      }
      const range = sel.getRangeAt(0);
      const node = range.commonAncestorContainer;
      const pageEl = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>(".reader-page");
      if (!pageEl) return setPopup(null);
      const r = range.getBoundingClientRect();
      setCitePopover(null);
      setHlPopover(null);
      setPopup({
        text: text.slice(0, 4000),
        page: Number(pageEl.dataset.page),
        top: r.top - cr.top - 44,
        left: Math.max(8, Math.min(cr.width - 430, r.left - cr.left + r.width / 2 - 215)),
        ranges: rectsFromRange(range, pageEls.current),
      });
    }, 0);
  };

  const addHighlight = (color: HighlightColor, withNote = false) => {
    if (!popup) return;
    const created: Highlight[] = popup.ranges
      .filter((pr) => pr.rects.length)
      .map((pr) => ({
        id: crypto.randomUUID(),
        page: pr.page,
        color,
        text: pr.text,
        rects: pr.rects,
        note: "",
        createdAt: new Date().toISOString(),
      }));
    if (!created.length) return;
    saveHighlights([...highlightsRef.current, ...created]);
    window.getSelection()?.removeAllRanges();
    if (withNote) setHlPopover({ id: created[0].id, top: popup.top + 88, left: popup.left + 60, focusNote: true });
    setPopup(null);
  };

  const placeCard = (top: number, left: number) => {
    const w = contentRef.current?.clientWidth ?? 800;
    return { top: Math.max(8, top), left: Math.max(8, Math.min(w - 396, left)) };
  };

  const runCard = async (
    kind: CardState["kind"],
    pageNo: number,
    quote: string,
    pos: { top: number; left: number },
    image?: string,
  ) => {
    const cardId = crypto.randomUUID();
    const ac = new AbortController();
    aborts.current.set(cardId, ac);
    setCards((cs) => [...cs.slice(-2), { id: cardId, kind, page: pageNo, quote, image, answer: "", loading: true, ...placeCard(pos.top, pos.left) }]);
    const patch = (p: Partial<CardState>) => setCards((cs) => cs.map((c) => (c.id === cardId ? { ...c, ...p } : c)));
    try {
      const full = await streamAi(
        {
          ...engineFor(settings),
          task: kind === "figure" ? "figure" : kind,
          paperId: id,
          page: pageNo,
          text: quote,
          image,
          lang: settings.lang,
        },
        (t) => patch({ answer: t }),
        ac.signal,
      );
      patch({ loading: false });
      if (!full.includes("[오류]") && full.trim()) {
        const entry: ExplanationEntry = {
          id: cardId,
          kind,
          page: pageNo,
          quote,
          answer: full,
          provider: settings.provider,
          createdAt: new Date().toISOString(),
        };
        saveHistory([entry, ...historyRef.current].slice(0, 500));
      }
    } catch (e) {
      patch({ loading: false, error: ac.signal.aborted ? "중지됨" : (e as Error).message });
    } finally {
      aborts.current.delete(cardId);
    }
  };

  const actOnSelection = (kind: "explain" | "translate") => {
    if (!popup) return;
    const { text, page: p, top, left } = popup;
    setPopup(null);
    window.getSelection()?.removeAllRanges();
    void runCard(kind, p, text, { top: top + 90, left });
  };

  const onCapture = (pageNo: number, dataUrl: string, rect: Rect) => {
    setCapture(false);
    const el = pageEls.current.get(pageNo);
    if (!el || !contentRef.current) return;
    const top = el.offsetTop + rect.y + rect.h + 8;
    const left = el.offsetLeft + rect.x;
    void runCard("figure", pageNo, "", { top, left }, dataUrl);
  };

  const deleteHistory = (hid: string) => saveHistory(historyRef.current.filter((x) => x.id !== hid));

  const highlightsByPage = useMemo(() => {
    const m = new Map<number, Highlight[]>();
    for (const h of highlights) m.set(h.page, [...(m.get(h.page) ?? []), h]);
    return m;
  }, [highlights]);

  const jumpToHighlight = (h: Highlight) => {
    const el = pageEls.current.get(h.page);
    if (!el || !scrollRef.current) return;
    const y = el.offsetTop + (h.rects[0]?.y ?? 0) * el.offsetHeight - 120;
    scrollRef.current.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
    setHlPopover(null);
  };

  const numPages = sizes.length;
  const totalHeight = useMemo(
    () => sizes.reduce((a, s) => a + Math.floor(s.height * scale) + PAGE_GAP, PAGE_GAP),
    [sizes, scale],
  );

  return (
    <div {...themeProps(settings)} className="reader-root flex h-dvh flex-col bg-[#eef0f3]">
      {/* Toolbar */}
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-gray-200 bg-white px-3">
        <Link href="/" className="flex items-center gap-2 rounded-lg px-2 py-1 text-gray-700 hover:bg-gray-100" title="라이브러리로">
          <EclipseMark className="size-5" />
          <Library className="size-4 md:hidden" />
          <span className="text-sm font-semibold max-md:hidden">라이브러리</span>
        </Link>
        <div className="h-5 w-px bg-gray-200" />
        <h1 className="min-w-0 flex-1 truncate text-sm font-medium text-gray-800" title={paper?.title}>
          {paper?.title ?? "불러오는 중…"}
        </h1>

        <div className="flex items-center gap-1 rounded-lg border border-gray-200 px-1 text-xs">
          <button type="button" aria-label="축소" onClick={() => zoomStep(-1)} className="rounded p-1 hover:bg-gray-100">
            <Minus className="size-3.5" />
          </button>
          <span className="w-11 text-center tabular-nums">{Math.round(scale * 100)}%</span>
          <button type="button" aria-label="확대" onClick={() => zoomStep(1)} className="rounded p-1 hover:bg-gray-100">
            <Plus className="size-3.5" />
          </button>
        </div>
        <form
          className="flex items-center gap-1 rounded-lg border border-gray-200 px-1 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            const n = Math.max(1, Math.min(numPages, Number(pageInput) || page));
            setPageInput(null);
            jump(n);
          }}
        >
          <button type="button" aria-label="이전 페이지" onClick={() => jump(Math.max(1, page - 1))} className="rounded p-1 hover:bg-gray-100">
            <ChevronLeft className="size-3.5" />
          </button>
          <input
            value={pageInput ?? String(page)}
            onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ""))}
            onBlur={() => setPageInput(null)}
            className="w-8 bg-transparent text-center tabular-nums outline-none"
            aria-label="페이지"
          />
          <span className="text-gray-400">/ {numPages || "–"}</span>
          <button type="button" aria-label="다음 페이지" onClick={() => jump(Math.min(numPages, page + 1))} className="rounded p-1 hover:bg-gray-100">
            <ChevronRight className="size-3.5" />
          </button>
        </form>

        <button
          type="button"
          onClick={() => {
            setCapture((v) => !v);
            setPopup(null);
          }}
          className={cn(
            "flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium",
            capture ? "bg-violet-600 text-white" : "text-gray-700 hover:bg-gray-100",
          )}
          title="그림·표·수식 영역을 드래그해서 설명 받기"
        >
          <ScanSearch className="size-4" />
          <span className="max-md:hidden">{capture ? "영역을 드래그하세요" : "그림 설명"}</span>
        </button>
        <button
          type="button"
          disabled={!textReady}
          onClick={() => toggleTranslateMode(!translateMode)}
          className={cn(
            "flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium disabled:opacity-40",
            translateMode ? "bg-violet-600 text-white" : "text-gray-700 hover:bg-gray-100",
          )}
          title="페이지 옆에 번역을 나란히 보기"
        >
          <Languages className="size-4" />
          <span className="max-md:hidden">페이지 번역</span>
        </button>
        <div className="h-5 w-px bg-gray-200" />
        <ProviderControls />
        <button
          type="button"
          aria-label={panelOpen ? "패널 닫기" : "패널 열기"}
          onClick={() => setPanelOpen((v) => !v)}
          className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100"
        >
          {panelOpen ? <PanelRightClose className="size-4" /> : <PanelRightOpen className="size-4" />}
        </button>
      </header>

      <div className={cn("flex min-h-0 flex-1", settings.panelPosition === "bottom" && panelOpen && "flex-col")}>
        {/* Pages */}
        <div ref={scrollRef} onScroll={onScroll} className={cn("relative min-w-0 flex-1 overflow-auto", capture && "reader-capture")}>
          {capture && (
            <div className="sticky top-3 z-20 mx-auto w-fit rounded-full bg-gray-900/85 px-4 py-1.5 text-xs text-white">
              그림·표·수식 영역을 드래그하세요 · Esc로 취소
            </div>
          )}
          {error && <div className="m-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
          {!pdf ? (
            !error && (
              <div className="flex h-full items-center justify-center gap-2 text-sm text-gray-500">
                <Loader2 className="size-4 animate-spin" /> PDF 불러오는 중…
              </div>
            )
          ) : (
            <div
              ref={contentRef}
              className="relative mx-auto flex min-w-fit flex-col items-center px-6"
              style={{ minHeight: totalHeight, paddingTop: PAGE_GAP, gap: PAGE_GAP, paddingBottom: PAGE_GAP }}
              onMouseUp={onMouseUp}
              onMouseDown={(e) => {
                if (!(e.target as HTMLElement).closest("[data-popup]")) setPopup(null);
              }}
            >
              {sizes.map((s, i) => (
                <div key={i + 1} className="flex items-start gap-4">
                <PdfPage
                  key={i + 1}
                  pdf={pdf}
                  pageNumber={i + 1}
                  size={s}
                  scale={scale}
                  visible={visible.has(i + 1)}
                  captureMode={capture}
                  highlights={highlightsByPage.get(i + 1) ?? NO_HIGHLIGHTS}
                  activeHighlight={hlPopover?.id ?? null}
                  onCapture={onCapture}
                  registerEl={registerEl}
                  aside={
                    !translateMode && textReady ? (
                      <PageSideTab
                        batch={tr.batch}
                        onTranslatePage={() => toggleTranslateMode(true, i + 1)}
                        onTranslateAll={() => {
                          toggleTranslateMode(true);
                          void tr.translateAll(sizes.length, i + 1);
                        }}
                      />
                    ) : null
                  }
                />
                {translateMode && (
                  <TranslationPane
                    page={i + 1}
                    numPages={sizes.length}
                    width={Math.floor(s.width * scale)}
                    height={Math.floor(s.height * scale)}
                    text={tr.live[i + 1] ?? tr.saved[i + 1]}
                    busy={tr.busy.has(i + 1)}
                    error={tr.errors[i + 1]}
                    batch={tr.batch}
                    fontSize={settings.separateTranslationSize ? settings.translationFontSize : settings.fontSize}
                    onTranslate={() => void tr.translate(i + 1)}
                    onTranslateAll={() => void tr.translateAll(sizes.length, i + 1)}
                    onStopAll={tr.stopAll}
                    onFontSize={(n) => update(settings.separateTranslationSize ? { translationFontSize: n } : { fontSize: n })}
                    onClose={() => toggleTranslateMode(false)}
                  />
                )}
                </div>
              ))}
              {popup && (
                <div
                  data-popup
                  className="absolute z-30 flex items-center gap-0.5 rounded-xl border border-gray-200 bg-white p-1 text-xs shadow-lg"
                  style={{ top: popup.top, left: popup.left }}
                >
                  <div className="flex items-center gap-1 px-1.5" role="group" aria-label="하이라이트">
                    {(Object.keys(HIGHLIGHT_COLORS) as HighlightColor[]).map((col) => (
                      <button
                        key={col}
                        type="button"
                        title={`${HIGHLIGHT_COLORS[col].label} 하이라이트`}
                        aria-label={`${HIGHLIGHT_COLORS[col].label} 하이라이트`}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => addHighlight(col)}
                        className="size-4 rounded-full ring-1 ring-black/10 transition-transform hover:scale-125"
                        style={{ background: HIGHLIGHT_COLORS[col].dot }}
                      />
                    ))}
                  </div>
                  <PopupButton icon={StickyNote} label="메모" onClick={() => addHighlight("yellow", true)} />
                  <span className="mx-0.5 h-4 w-px bg-gray-200" />
                  <PopupButton icon={Sparkles} label="설명" onClick={() => actOnSelection("explain")} />
                  <PopupButton icon={Languages} label="번역" onClick={() => actOnSelection("translate")} />
                  <PopupButton
                    icon={MessageSquare}
                    label="질문하기"
                    onClick={() => {
                      setChatSeed(popup.text);
                      setPanelOpen(true);
                      setTab("chat");
                      setPopup(null);
                    }}
                  />
                  <PopupButton
                    icon={Copy}
                    label="복사"
                    onClick={() => {
                      void navigator.clipboard.writeText(popup.text);
                      setPopup(null);
                    }}
                  />
                </div>
              )}
              {cards.map((c) => (
                <AnswerCard
                  key={c.id}
                  card={c}
                  onStop={() => aborts.current.get(c.id)?.abort()}
                  onClose={() => {
                    aborts.current.get(c.id)?.abort();
                    setCards((cs) => cs.filter((x) => x.id !== c.id));
                  }}
                />
              ))}
              {citePopover && (
                <div
                  data-popover
                  className="absolute z-40 max-h-[70vh] w-[420px] max-w-[calc(100vw-32px)] space-y-2 overflow-y-auto rounded-2xl border border-gray-200 bg-[#f7f7f9] p-2 shadow-[0_16px_48px_-12px_rgba(0,0,0,0.35)]"
                  style={{ top: citePopover.top, left: citePopover.left }}
                  onMouseDown={(e) => e.stopPropagation()}
                  onMouseUp={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center px-1 text-xs text-gray-500">
                    인용된 논문 {citePopover.refs.length}편
                    <button type="button" aria-label="닫기" onClick={() => setCitePopover(null)} className="ml-auto rounded p-1 hover:bg-gray-200">
                      <X className="size-3.5" />
                    </button>
                  </div>
                  {citePopover.refs.map((r, i) => (
                    <CitationCard
                      key={`${r.label}-${i}`}
                      paperId={id}
                      reference={r}
                      context={citePopover.context}
                      summary={refSummaries[r.arxivId ?? r.doi ?? r.title ?? r.text.slice(0, 80)]}
                      onSummary={saveRefSummary}
                      defaultOpen={citePopover.refs.length <= 2 || i === 0}
                    />
                  ))}
                </div>
              )}
              {hlPopover && (
                <HighlightEditor
                  highlight={highlights.find((x) => x.id === hlPopover.id) ?? null}
                  top={hlPopover.top}
                  left={hlPopover.left}
                  focusNote={hlPopover.focusNote}
                  onUpdate={updateHighlight}
                  onDelete={deleteHighlight}
                  onClose={() => setHlPopover(null)}
                />
              )}
            </div>
          )}
          {extracting && (
            <div className="fixed bottom-4 left-4 z-40 flex items-center gap-2 rounded-full bg-gray-900/85 px-3 py-1.5 text-xs text-white">
              <Loader2 className="size-3.5 animate-spin" /> {extracting}
            </div>
          )}
        </div>

        {/* Right panel or its icon rail */}
        {panelOpen ? (
          <SidePanel
            paperId={id}
            tab={tab}
            onTab={setTab}
            page={page}
            numPages={numPages}
            textReady={textReady}
            history={history}
            onDeleteHistory={deleteHistory}
            onJump={(n) => jump(n)}
            chatSeed={chatSeed}
            onChatSeedUsed={clearChatSeed}
            summaryState={summaryState}
            chatState={chatState}
            highlights={highlights}
            onUpdateHighlight={updateHighlight}
            onDeleteHighlight={deleteHighlight}
            onJumpHighlight={(h) => jumpToHighlight(h)}
            references={references}
            refSummaries={refSummaries}
            onRefSummary={saveRefSummary}
            position={settings.panelPosition}
            onTogglePosition={() => update({ panelPosition: settings.panelPosition === "right" ? "bottom" : "right" })}
          />
        ) : (
          <nav className="flex w-12 shrink-0 flex-col items-center gap-1 border-l border-gray-200 bg-white py-2">
            {PANEL_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                title={t.label}
                aria-label={t.label}
                onClick={() => {
                  setTab(t.id);
                  setPanelOpen(true);
                }}
                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
              >
                <t.icon className="size-4" />
              </button>
            ))}
          </nav>
        )}
      </div>
      <EscapeHandler
        onEscape={() => {
          if (capture) return setCapture(false);
          setPopup(null);
          setCitePopover(null);
          setHlPopover(null);
        }}
      />
    </div>
  );
}

function PopupButton({ icon: Icon, label, onClick }: { icon: typeof Sparkles; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="flex items-center gap-1 rounded-lg px-2 py-1.5 font-medium text-gray-700 hover:bg-violet-50 hover:text-violet-700"
    >
      <Icon className="size-3.5" />
      {label}
    </button>
  );
}

function EscapeHandler({ onEscape }: { onEscape: () => void }) {
  const ref = useRef(onEscape);
  useEffect(() => {
    ref.current = onEscape;
  });
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && ref.current();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  return null;
}

const NO_HIGHLIGHTS: Highlight[] = [];

function HighlightEditor({
  highlight: h,
  top,
  left,
  focusNote,
  onUpdate,
  onDelete,
  onClose,
}: {
  highlight: Highlight | null;
  top: number;
  left: number;
  focusNote: boolean;
  onUpdate: (id: string, patch: Partial<Highlight>) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  if (!h) return null;
  return (
    <div
      data-popover
      className="absolute z-40 w-[300px] rounded-xl border border-gray-200 bg-white p-3 shadow-lg"
      style={{ top, left }}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
    >
      <div className="mb-2 flex items-center gap-1.5">
        {(Object.keys(HIGHLIGHT_COLORS) as HighlightColor[]).map((col) => (
          <button
            key={col}
            type="button"
            aria-label={`${HIGHLIGHT_COLORS[col].label}로 변경`}
            onClick={() => onUpdate(h.id, { color: col })}
            className={cn("size-5 rounded-full ring-1 ring-black/10", h.color === col && "ring-2 ring-gray-800 ring-offset-1")}
            style={{ background: HIGHLIGHT_COLORS[col].dot }}
          />
        ))}
        <button
          type="button"
          onClick={() => onDelete(h.id)}
          className="ml-auto rounded-md px-2 py-1 text-xs text-gray-500 hover:bg-red-50 hover:text-red-600"
        >
          삭제
        </button>
        <button type="button" aria-label="닫기" onClick={onClose} className="rounded p-1 text-gray-500 hover:bg-gray-100">
          <X className="size-3.5" />
        </button>
      </div>
      <textarea
        key={h.id}
        autoFocus={focusNote}
        defaultValue={h.note}
        onBlur={(e) => e.target.value !== h.note && onUpdate(h.id, { note: e.target.value })}
        placeholder="메모를 남겨 보세요"
        rows={3}
        className="w-full resize-none rounded-lg border border-gray-200 px-2.5 py-2 text-[13px] outline-none focus:border-violet-400"
      />
    </div>
  );
}

/**
 * The citation marker under the pointer ("[3]", "[2, 5–7]", "(Smith et al., 2020)"), looking at the
 * clicked text-layer span and its neighbours because pdf.js often splits a marker across spans.
 */
function citationAt(x: number, y: number): { snippet: string; context: string } | null {
  const span = document
    .elementsFromPoint(x, y)
    .find((el): el is HTMLElement => el instanceof HTMLElement && el.parentElement?.classList.contains("textLayer") === true);
  if (!span) return null;
  const sibs = Array.from(span.parentElement!.children) as HTMLElement[];
  const i = sibs.indexOf(span);
  const before = sibs.slice(Math.max(0, i - 2), i).map((s) => s.textContent ?? "").join("");
  const cur = span.textContent ?? "";
  const after = sibs.slice(i + 1, i + 3).map((s) => s.textContent ?? "").join("");
  const text = before + cur + after;
  const from = before.length;
  const to = from + cur.length;
  const groups = [...text.matchAll(/\[[\d,\s–\-]+\]|\([^()]*\b(?:19|20)\d{2}[a-z]?[^()]*\)/g)];
  // Character under the pointer, so only a click on the marker itself counts (pdf.js puts a whole line in one span).
  const offset = caretOffset(x, y, span);
  const at = offset == null ? null : from + offset;
  const hit =
    at == null
      ? null
      : (groups.find((g) => g.index! <= at && at <= g.index! + g[0].length) ?? null);
  if (!hit || hit.index! + hit[0].length <= from || hit.index! >= to + 1) return null;
  const ctx = sibs
    .slice(Math.max(0, i - 8), i + 8)
    .map((s) => s.textContent ?? "")
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  return { snippet: hit[0], context: ctx.slice(0, 600) };
}

function caretOffset(x: number, y: number, span: HTMLElement): number | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  let node: Node | null = null;
  let offset = 0;
  const pos = doc.caretPositionFromPoint?.(x, y);
  if (pos) {
    node = pos.offsetNode;
    offset = pos.offset;
  } else {
    const r = doc.caretRangeFromPoint?.(x, y);
    if (r) {
      node = r.startContainer;
      offset = r.startOffset;
    }
  }
  if (!node || !span.contains(node)) return null;
  return offset;
}
