import { apiClient } from '@/shared/lib/api-client';

export interface Localized {
  uz: string;
  ru: string;
  en: string;
}

export interface LandingTeacher {
  id?: string;
  name: string;
  photoKey: string | null;
  photoUrl?: string | null;
  role: Localized;
  bio: Localized;
}

interface Envelope<T> {
  data: T;
}

export const landingTeachersApi = {
  async list(): Promise<LandingTeacher[]> {
    const { data } = await apiClient.get<Envelope<LandingTeacher[]>>('/settings/landing-teachers');
    return data.data;
  },
  async save(teachers: LandingTeacher[]): Promise<LandingTeacher[]> {
    const body = teachers.map(({ id, name, photoKey, role, bio }) => ({ id, name, photoKey, role, bio }));
    const { data } = await apiClient.put<Envelope<LandingTeacher[]>>('/settings/landing-teachers', { teachers: body });
    return data.data;
  },
  async uploadPhoto(file: File): Promise<{ photoKey: string; photoUrl: string }> {
    const form = new FormData();
    form.append('file', file);
    const { data } = await apiClient.post<Envelope<{ photoKey: string; photoUrl: string }>>(
      '/settings/landing-teachers/photo',
      form,
      { headers: { 'Content-Type': 'multipart/form-data' } },
    );
    return data.data;
  },
};
