"use client";

import { X } from "lucide-react";
import { createPortal } from "react-dom";

const GROUPS: { title: string; items: [string, string][] }[] = [
  {
    title: "보기",
    items: [
      ["두 손가락 핀치 / Ctrl·⌘ + 휠", "확대·축소"],
      ["Ctrl·⌘ + / −", "확대 / 축소"],
      ["Ctrl·⌘ 0", "너비에 맞춤"],
      ["← / →", "이전 / 다음 페이지"],
      ["Shift + Home / End", "첫 / 마지막 페이지"],
      ["Ctrl·⌘ F", "본문 검색"],
    ],
  },
  {
    title: "문장을 선택한 뒤",
    items: [
      ["1 2 3 4 5", "노랑·초록·파랑·분홍·보라 하이라이트"],
      ["H", "마지막에 쓴 색으로 하이라이트"],
      ["M", "하이라이트 + 메모"],
      ["T", "번역"],
      ["E", "설명"],
      ["마우스 오른쪽 버튼", "Eclipse 메뉴"],
    ],
  },
  {
    title: "필기",
    items: [
      ["P", "필기 모드 켜기 / 끄기"],
      ["Ctrl·⌘ Z / Shift+Z", "실행 취소 / 다시 실행"],
    ],
  },
  { title: "기타", items: [["Esc", "팝업·모드 닫기"], ["?", "이 도움말"]] },
];

export function ShortcutHelp({ onClose }: { onClose: () => void }) {
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/30 p-4" onMouseDown={onClose}>
      <div role="dialog" aria-label="단축키" className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center">
          <h2 className="text-lg font-bold">단축키</h2>
          <button type="button" aria-label="닫기" onClick={onClose} className="ml-auto rounded-lg p-1.5 text-gray-400 hover:bg-gray-100">
            <X className="size-4" />
          </button>
        </div>
        <div className="space-y-5">
          {GROUPS.map((g) => (
            <div key={g.title}>
              <h3 className="mb-2 text-xs font-semibold text-gray-400">{g.title}</h3>
              <dl className="space-y-1.5 text-sm">
                {g.items.map(([k, v]) => (
                  <div key={k} className="flex items-center gap-3">
                    <dt>
                      <kbd className="rounded-md border border-gray-200 bg-gray-50 px-2 py-0.5 font-sans text-xs text-gray-700">{k}</kbd>
                    </dt>
                    <dd className="ml-auto text-gray-600">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
