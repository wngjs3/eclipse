"use client";

/*
 * Smooth text selection across pdf.js text layers, adapted from pdf.js's TextLayerBuilder
 * (pdfjs-dist/web/pdf_viewer.mjs, v6.5), Copyright Mozilla Foundation, Apache License 2.0.
 *
 * While the mouse is down, a full-size ".endOfContent" element sits behind the text so a drag
 * through gaps between lines keeps extending the selection instead of jumping to the end of
 * the page; on older Chromium it is also moved next to the selection's moving end.
 */

const layers = new Map<HTMLElement, HTMLElement>();
let listening: AbortController | null = null;

function reset(end: HTMLElement, layer: HTMLElement) {
  layer.append(end);
  end.style.width = "";
  end.style.height = "";
  end.style.userSelect = "";
  layer.classList.remove("selecting");
}

function listen() {
  if (listening) return;
  listening = new AbortController();
  const { signal } = listening;
  let pointerDown = false;
  let modern: boolean | undefined;
  let prevRange: Range | undefined;

  document.addEventListener("pointerdown", () => (pointerDown = true), { signal });
  document.addEventListener(
    "pointerup",
    () => {
      pointerDown = false;
      layers.forEach(reset);
    },
    { signal },
  );
  window.addEventListener(
    "blur",
    () => {
      pointerDown = false;
      layers.forEach(reset);
    },
    { signal },
  );
  document.addEventListener("keyup", () => !pointerDown && layers.forEach(reset), { signal });
  document.addEventListener(
    "selectionchange",
    () => {
      const selection = document.getSelection();
      if (!selection || selection.rangeCount === 0) {
        layers.forEach(reset);
        return;
      }
      const active = new Set<HTMLElement>();
      for (let i = 0; i < selection.rangeCount; i++) {
        const range = selection.getRangeAt(i);
        if (range.collapsed && !pointerDown) continue;
        for (const layer of layers.keys()) if (!active.has(layer) && range.intersectsNode(layer)) active.add(layer);
      }
      for (const [layer, end] of layers) {
        if (active.has(layer)) layer.classList.add("selecting");
        else reset(end, layer);
      }
      if (modern === undefined) {
        // Firefox and Chromium ≥ 148 handle this natively; older Chromium needs the end element moved.
        const first = layers.keys().next().value;
        const firefox = !!first && getComputedStyle(first).getPropertyValue("-moz-user-select") === "none";
        const chrome = /\bChrome\/(\d+)\b/.exec(navigator.userAgent)?.[1];
        modern = firefox || (!!chrome && Number(chrome) >= 148);
      }
      if (modern) return;
      const range = selection.getRangeAt(0);
      const modifyStart =
        !!prevRange &&
        (range.compareBoundaryPoints(Range.END_TO_END, prevRange) === 0 ||
          range.compareBoundaryPoints(Range.START_TO_END, prevRange) === 0);
      let anchor: Node = modifyStart ? range.startContainer : range.endContainer;
      if (anchor.nodeType === Node.TEXT_NODE && anchor.parentNode) anchor = anchor.parentNode;
      if (!modifyStart && range.endOffset === 0) {
        do {
          while (!anchor.previousSibling && anchor.parentNode) anchor = anchor.parentNode;
          if (!anchor.previousSibling) break;
          anchor = anchor.previousSibling;
        } while (!anchor.childNodes.length);
      }
      const parent = anchor.parentElement?.closest<HTMLElement>(".textLayer");
      const end = parent ? layers.get(parent) : undefined;
      if (parent && end && anchor.parentElement) {
        end.style.width = parent.style.width;
        end.style.height = parent.style.height;
        end.style.userSelect = "text";
        anchor.parentElement.insertBefore(end, modifyStart ? anchor : anchor.nextSibling);
      }
      prevRange = range.cloneRange();
    },
    { signal },
  );
}

/** Call after pdf.js has rendered a text layer into `layer`; returns a cleanup function. */
export function attachSelection(layer: HTMLElement): () => void {
  const end = document.createElement("div");
  end.className = "endOfContent";
  layer.append(end);
  const onDown = () => layer.classList.add("selecting");
  layer.addEventListener("mousedown", onDown);
  layers.set(layer, end);
  listen();
  return () => {
    layer.removeEventListener("mousedown", onDown);
    end.remove();
    layers.delete(layer);
    if (layers.size === 0) {
      listening?.abort();
      listening = null;
    }
  };
}
