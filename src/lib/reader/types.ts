// Shared types for the local paper reader.

export type Provider = "claude" | "codex";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";
export const EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];

export type AiTask = "explain" | "translate" | "translate-page" | "summary" | "chat" | "figure";

export interface PaperMeta {
  id: string;
  title: string;
  fileName: string;
  source: string | null; // original URL, if imported from the web
  pages: number;
  addedAt: string;
  lastOpenedAt: string | null;
  lastPage: number;
  hasText: boolean;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  createdAt: string;
}

export interface ExplanationEntry {
  id: string;
  kind: "explain" | "translate" | "figure";
  page: number;
  quote: string; // selected text, or "" for a figure
  answer: string;
  provider: Provider;
  createdAt: string;
}

export interface AiRequest {
  provider: Provider;
  model?: string;
  effort?: Effort;
  task: AiTask;
  paperId: string;
  page?: number; // 1-based
  text?: string; // selection
  question?: string; // chat
  history?: { role: "user" | "assistant"; content: string }[];
  image?: string; // data:image/png;base64,...
  lang?: string; // target language, e.g. "한국어"
}

export interface ModelOption {
  id: string;
  label: string;
  description: string;
  efforts: Effort[];
  defaultEffort: Effort | null;
}

export interface ProviderStatus {
  installed: boolean;
  version: string | null;
  loggedIn: boolean;
  detail: string | null; // e.g. "ChatGPT 계정", "Claude 구독"
}

export interface LoginSession {
  provider: Provider;
  running: boolean;
  urls: string[];
  deviceCode: string | null;
  waitingForCode: boolean;
  output: string;
  exitCode: number | null;
  startedAt: string;
}

export interface ConnectState {
  claude: ProviderStatus;
  codex: ProviderStatus;
  models: Record<Provider, ModelOption[]>;
  sessions: Partial<Record<Provider, LoginSession>>;
}
