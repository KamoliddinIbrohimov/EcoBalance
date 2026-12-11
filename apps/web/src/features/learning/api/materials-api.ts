import axios from 'axios';

import type { LessonMaterialDto } from '@eco/shared';

import { apiClient } from '@/shared/lib/api-client';

export type { LessonMaterialDto } from '@eco/shared';

interface Envelope<T> {
  data: T;
}

export const materialsApi = {
  /** Barcha ko'rinadigan materiallar yoki bitta mavzuniki (lessonId). */
  async list(lessonId?: string): Promise<LessonMaterialDto[]> {
    const { data } = await apiClient.get<Envelope<LessonMaterialDto[]>>('/materials', {
      params: lessonId ? { lessonId } : undefined,
    });
    return data.data;
  },

  async upload(lessonId: string, file: File): Promise<LessonMaterialDto> {
    const fd = new FormData();
    fd.append('file', file);
    // MUHIM: Content-Type header'ni **o'rnatmaslik** kerak — brauzer o'zi
    // multipart boundary bilan to'g'ri header qo'yadi. Aks holda backend
    // request body'ni pars qila olmaydi.
    const { data } = await apiClient.post<Envelope<LessonMaterialDto>>(`/lessons/${lessonId}/materials`, fd);
    return data.data;
  },

  async remove(id: string): Promise<void> {
    await apiClient.delete(`/materials/${id}`);
  },

  /** Qisqa muddatli (5 daqiqa) imzolangan URL — video pleer uchun. */
  async signedUrl(id: string): Promise<string> {
    const { data } = await apiClient.get<Envelope<{ url: string; fileName: string }>>(
      `/materials/${id}/download`,
    );
    return data.data.url;
  },

  async download(id: string): Promise<void> {
    const { data } = await apiClient.get<Envelope<{ url: string; fileName: string }>>(
      `/materials/${id}/download`,
    );
    // MinIO signed URL — force the browser to hit the file directly.
    const a = document.createElement('a');
    a.href = data.data.url;
    a.download = data.data.fileName;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  },
};

// re-export for typing
export type { AxiosRequestConfig } from 'axios';
export { axios };
