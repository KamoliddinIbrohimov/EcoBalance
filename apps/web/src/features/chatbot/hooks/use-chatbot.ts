'use client';

import type { ConversationQuery, CreateConversationInput } from '@eco/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import { chatbotApi } from '../api/chatbot-api';

const CHATBOT_KEY = ['chatbot'] as const;
const CONVERSATIONS_KEY = [...CHATBOT_KEY, 'conversations'] as const;

export function useConversations(query: Partial<ConversationQuery> = {}) {
  return useQuery({
    queryKey: [...CONVERSATIONS_KEY, 'list', query],
    queryFn: () => chatbotApi.listConversations(query),
    placeholderData: (previous) => previous,
  });
}

export function useConversation(id: string | null | undefined) {
  return useQuery({
    queryKey: [...CONVERSATIONS_KEY, 'detail', id],
    queryFn: () => chatbotApi.getConversation(id!),
    enabled: !!id,
  });
}

export function useCreateConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateConversationInput = {}) => chatbotApi.createConversation(input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
    },
  });
}

export function useRemoveConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => chatbotApi.removeConversation(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
    },
  });
}

/** Oqimli javob tugagach suhbat ro'yxati va tafsilotini serverdan qayta oladi. */
export function useRefreshConversations() {
  const qc = useQueryClient();
  return useCallback(
    (conversationId?: string | null) =>
      Promise.all([
        qc.invalidateQueries({ queryKey: [...CONVERSATIONS_KEY, 'list'] }),
        conversationId
          ? qc.invalidateQueries({ queryKey: [...CONVERSATIONS_KEY, 'detail', conversationId] })
          : Promise.resolve(),
      ]),
    [qc],
  );
}
