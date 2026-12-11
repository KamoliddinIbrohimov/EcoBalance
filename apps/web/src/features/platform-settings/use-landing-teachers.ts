'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { type LandingTeacher, landingTeachersApi } from './landing-teachers-api';

const KEY = ['platform-settings', 'landing-teachers'] as const;

export function useLandingTeachers(enabled = true) {
  return useQuery({ queryKey: KEY, queryFn: () => landingTeachersApi.list(), enabled });
}

export function useSaveLandingTeachers() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (teachers: LandingTeacher[]) => landingTeachersApi.save(teachers),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  });
}
