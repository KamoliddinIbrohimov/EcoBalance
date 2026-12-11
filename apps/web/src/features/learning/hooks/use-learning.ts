'use client';

import type { CreateLessonInput, UpdateLessonInput } from '@eco/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { learningApi } from '../api/learning-api';

export const LESSONS_KEY = ['learning', 'lessons'] as const;

// ---- Mavzular ----

/** Barcha mavzular tartib bo'yicha (o'qituvchiga — arxivdagilar ham, talabaga — ko'rinadiganlari). */
export function useLessons(enabled = true) {
  return useQuery({
    queryKey: [...LESSONS_KEY, 'list'],
    queryFn: () => learningApi.listLessons(),
    enabled,
  });
}

export function useLesson(id: string | undefined) {
  return useQuery({
    queryKey: [...LESSONS_KEY, 'detail', id],
    queryFn: () => learningApi.lessonById(id!),
    enabled: !!id,
  });
}

export function useCreateLesson() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateLessonInput) => learningApi.createLesson(input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: LESSONS_KEY });
    },
  });
}

export function useUpdateLesson() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateLessonInput }) =>
      learningApi.updateLesson(id, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: LESSONS_KEY });
    },
  });
}

export function useRemoveLesson() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => learningApi.removeLesson(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: LESSONS_KEY });
    },
  });
}
