"use client";

import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import "katex/dist/katex.min.css";
import { cn } from "@/lib/utils";

/** "(p. 4)", "p.4", "pp. 3–5" → links to the page (only outside code spans and math). */
function linkPages(md: string): string {
  return md
    .split(/(`[^`]*`|\$\$[\s\S]*?\$\$|\$[^$\n]*\$)/)
    .map((part, i) =>
      i % 2 === 1 ? part : part.replace(/\b(pp?\.)\s?(\d{1,4})(?:\s?[–-]\s?(\d{1,4}))?\b/g, (m, _p, a: string) => `[${m}](#eclipse-page-${a})`),
    )
    .join("");
}

export function Markdown({ children, className, onPage }: { children: string; className?: string; onPage?: (page: number) => void }) {
  return (
    <div className={cn("reader-md", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={
          onPage
            ? {
                a: ({ href, children: c }) => {
                  const m = /^#eclipse-page-(\d+)$/.exec(href ?? "");
                  if (!m)
                    return (
                      <a href={href} target="_blank" rel="noreferrer">
                        {c}
                      </a>
                    );
                  return (
                    <button type="button" data-page-link={m[1]} onClick={() => onPage(Number(m[1]))} className="font-medium text-violet-700 hover:underline">
                      {c}
                    </button>
                  );
                },
              }
            : undefined
        }
      >
        {onPage ? linkPages(children) : children}
      </ReactMarkdown>
    </div>
  );
}

const inlineComponents = { p: ({ children }: { children?: React.ReactNode }) => <>{children}</> };

/** A sentence of Markdown (with math) rendered inline, without a wrapping paragraph. */
export function InlineMarkdown({ children }: { children: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]} components={inlineComponents}>
      {children}
    </ReactMarkdown>
  );
}
