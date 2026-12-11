import type { CreateLessonInput, LessonDto, UpdateLessonInput } from '@eco/shared';

import { apiClient } from '@/shared/lib/api-client';

interface Envelope<T> {
  data: T;
}

/**
 * Ekologiya fani — bitta fan: mavzular (darslar) yagona tartiblangan
 * ro'yxat. Kurs va bo'lim tushunchalari yo'q.
 */
export const learningApi = {
  // Mavzular
  async listLessons(): Promise<LessonDto[]> {
    const { data } = await apiClient.get<Envelope<LessonDto[]>>('/lessons');
    return data.data;
  },

  async lessonById(id: string): Promise<LessonDto> {
    const { data } = await apiClient.get<Envelope<LessonDto>>(`/lessons/${id}`);
    return data.data;
  },

  async createLesson(input: CreateLessonInput): Promise<LessonDto> {
    const { data } = await apiClient.post<Envelope<LessonDto>>('/lessons', input);
    return data.data;
  },

  async updateLesson(id: string, input: UpdateLessonInput): Promise<LessonDto> {
    const { data } = await apiClient.patch<Envelope<LessonDto>>(`/lessons/${id}`, input);
    return data.data;
  },

  async removeLesson(id: string): Promise<void> {
    await apiClient.delete(`/lessons/${id}`);
  },
};
