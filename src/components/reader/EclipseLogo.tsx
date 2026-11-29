import { cn } from "@/lib/utils";

/** Eclipse mark: a dark disc crossing a glowing one. */
export function EclipseMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-6", className)} aria-hidden>
      <defs>
        <radialGradient id="eclipse-corona" cx="50%" cy="50%" r="50%">
          <stop offset="55%" stopColor="#f5b942" />
          <stop offset="100%" stopColor="#f5b942" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="16" cy="16" r="15" fill="url(#eclipse-corona)" />
      <circle cx="16" cy="16" r="10" fill="#fbbf24" />
      <circle cx="19.5" cy="13.5" r="10" fill="#1e1b4b" />
    </svg>
  );
}

export function EclipseLogo({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2", className)}>
      <EclipseMark />
      <span className="text-[17px] font-bold tracking-tight text-[#1e1b4b]">Eclipse</span>
    </span>
  );
}
