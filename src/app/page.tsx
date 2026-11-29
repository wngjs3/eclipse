import type { Metadata } from "next";
import { LibraryApp } from "@/components/reader/LibraryApp";

export const metadata: Metadata = { title: "라이브러리" };

export default function LibraryPage() {
  return <LibraryApp />;
}
