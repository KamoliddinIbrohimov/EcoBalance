import { apiClient } from '@/shared/lib/api-client';

export interface AgentAction {
  tool: string;
  ok: boolean;
  summary: string;
  href?: string;
  credentials?: Array<{ name: string; login: string; password: string }>;
  credentialsCount?: number;
}

/** Ustoz tasdig'ini kutayotgan amal: qisqa mazmun va ochib ko'rsatiladigan tafsilot. */
export interface AgentPending {
  summary: string;
  details?: string[];
}

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  tokens: number;
  actions: AgentAction[];
  documents: string[];
  /** Ustoz yuborgan rasmlar (chatda rasm bo'lib ko'rinadi). */
  images?: Array<{ name: string; url: string }>;
  /** Ustoz yuborgan hujjatlar (PDF, Word…) — Telegramdagidek ochiladigan kartochka. */
  files?: Array<{ name: string; url: string; size: number; mime: string }>;
  /** Ustoz tasdig'ini kutayotgan amallar. */
  pending?: AgentPending[];
  createdAt: string;
}

export interface AgentDocument {
  name: string;
  /** document — matn (Word, Excel, CSV, txt); image — skrinshot. */
  kind: 'document' | 'image';
  text: string;
  images: number;
  truncated: boolean;
  imageId?: string;
  fileId?: string;
  size?: number;
  mime?: string;
}

export interface AgentUsage {
  scope: 'platform' | 'teacher';
  totals: Record<'today' | 'week' | 'month' | 'all', { tokens: number; requests: number }>;
  days: Array<{ date: string; tokens: number; requests: number }>;
  byKind: Array<{ kind: string; tokens: number; requests: number }>;
  byRole: Array<{ role: string; tokens: number; requests: number }>;
  topUsers: Array<{ id: string; name: string; tokens: number; requests: number }>;
}

type Env<T> = { data: T };

export const agentApi = {
  async latest() {
    const { data } = await apiClient.get<Env<{ conversationId: string | null; messages: AgentMessage[] }>>('/agent');
    return data.data;
  },
  async run(input: {
    message: string;
    conversationId: string | null;
    documents?: Array<{ name: string; text: string; fileId?: string; size?: number; mime?: string }>;
    images?: Array<{ name: string; id: string }>;
  }) {
    const { data } = await apiClient.post<
      Env<{ conversationId: string; reply: string; actions: AgentAction[]; tokens: number; pending: AgentPending[] }>
    >('/agent', input, { timeout: 330_000 });
    return data.data;
  },
  async file(file: File) {
    const fd = new FormData();
    fd.append('file', file);
    const { data } = await apiClient.post<Env<AgentDocument>>('/agent/files', fd, { timeout: 120_000 });
    return data.data;
  },
  async usage() {
    const { data } = await apiClient.get<Env<AgentUsage>>('/agent/usage');
    return data.data;
  },
};
