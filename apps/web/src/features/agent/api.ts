import { apiClient } from '@/shared/lib/api-client';

export interface AgentAction {
  tool: string;
  ok: boolean;
  summary: string;
  href?: string;
  credentials?: Array<{ name: string; login: string; password: string }>;
  credentialsCount?: number;
}

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  tokens: number;
  actions: AgentAction[];
  documents: string[];
  createdAt: string;
}

export interface AgentDocument {
  name: string;
  text: string;
  images: number;
  truncated: boolean;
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
  async run(input: { message: string; conversationId: string | null; documents?: Array<{ name: string; text: string }> }) {
    const { data } = await apiClient.post<
      Env<{ conversationId: string; reply: string; actions: AgentAction[]; tokens: number }>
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
