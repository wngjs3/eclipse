"use client";

import dynamic from "next/dynamic";

// pdf.js needs the browser (canvas, workers), so the reader renders client-side only.
const ReaderApp = dynamic(() => import("@/components/reader/ReaderApp").then((m) => m.ReaderApp), {
  ssr: false,
  loading: () => <div className="flex h-dvh items-center justify-center text-sm text-gray-500">리더 불러오는 중…</div>,
});

export function ReaderLoader({ id }: { id: string }) {
  // A fresh reader per paper, so nothing from the previous paper carries over.
  return <ReaderApp key={id} id={id} />;
}
