"use client";

import "./globals.css";
import { ErrorScreen } from "@/components/reader/ErrorScreen";

/** For errors outside the page itself (the root layout): replaces the whole document. */
export default function GlobalError({ error }: { error: unknown }) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="flex min-h-full flex-col">
        <title>Eclipse</title>
        <ErrorScreen error={error} />
      </body>
    </html>
  );
}
