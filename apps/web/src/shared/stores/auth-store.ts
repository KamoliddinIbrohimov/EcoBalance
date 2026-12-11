import type { Role } from '@eco/shared';
import { create } from 'zustand';

export interface AuthUser {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  avatarUrl: string | null;
  locale: string;
  roles: Role[];
  permissions: string[];
  organization: { id: string; nameUz: string; type: string; code: string } | null;
  mustChangePassword?: boolean;
}

interface AuthState {
  accessToken: string | null;
  expiresAt: number | null;
  user: AuthUser | null;
  hydrated: boolean;

  setAccessToken: (token: string, expiresIn: number) => void;
  setUser: (user: AuthUser | null) => void;
  hydrate: () => void;
  clear: () => void;

  hasRole: (role: Role) => boolean;
  hasPermission: (perm: string) => boolean;
}

function checks(user: AuthUser | null): Pick<AuthState, 'hasRole' | 'hasPermission'> {
  return {
    hasRole: (role) => user?.roles.includes(role) ?? false,
    hasPermission: (perm) => user?.permissions.includes(perm) ?? false,
  };
}

export const useAuthStore = create<AuthState>((set) => ({
  accessToken: null,
  expiresAt: null,
  user: null,
  hydrated: false,

  setAccessToken: (token, expiresIn) =>
    set({ accessToken: token, expiresAt: Date.now() + expiresIn * 1000 }),

  // Tekshiruv funksiyalari foydalanuvchi bilan birga yangilanadi: `useAuthStore((s) => s.hasPermission)`
  // ga obuna bo'lgan sahifalar foydalanuvchi yuklanganda darhol qayta chiziladi.
  setUser: (user) => set({ user, ...checks(user) }),

  hydrate: () => set({ hydrated: true }),

  clear: () => set({ accessToken: null, expiresAt: null, user: null, ...checks(null) }),

  ...checks(null),
}));
