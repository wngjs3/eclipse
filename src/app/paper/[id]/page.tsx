import type { Metadata } from "next";
import { ReaderLoader } from "./ReaderLoader";

export const metadata: Metadata = { title: "리더" };

export default async function PaperPage({ params }: PageProps<"/paper/[id]">) {
  const { id } = await params;
  return <ReaderLoader id={id} />;
}
