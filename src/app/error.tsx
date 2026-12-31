"use client";

import { ErrorScreen } from "@/components/reader/ErrorScreen";

export default function PageError({ error }: { error: unknown }) {
  return <ErrorScreen error={error} />;
}
