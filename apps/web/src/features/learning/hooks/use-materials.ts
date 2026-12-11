'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { materialsApi } from '../api/materials-api';

export const MATERIALS_KEY = ['learning', 'materials'] as const;

/** Barcha ko'rinadigan mavzu materiallari (bitta so'rov — sahifalar lessonId bo'yicha filtrlaydi). */
export function useMaterials(enabled = true) {
  return useQuery({
    queryKey: [...MATERIALS_KEY, 'all'],
    queryFn: () => materialsApi.list(),
    enabled,
  });
}

export function useUploadMaterial() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ file, lessonId }: { file: File; lessonId: string }) => materialsApi.upload(lessonId, file),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: MATERIALS_KEY });
    },
  });
}

export function useRemoveMaterial() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => materialsApi.remove(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: MATERIALS_KEY });
    },
  });
}
