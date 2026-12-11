export const ROLE = {
  TEACHER: 'TEACHER',
  STUDENT: 'STUDENT',
} as const;

export type Role = (typeof ROLE)[keyof typeof ROLE];

export const ROLE_LABELS_UZ: Record<Role, string> = {
  TEACHER: 'O‘qituvchi',
  STUDENT: 'O‘quvchi',
};

/** Dashboard panel accent. Ikkala rol ham yashil. */
export const ROLE_PANEL_THEME: Record<Role, 'green' | 'blue'> = {
  TEACHER: 'green',
  STUDENT: 'green',
};
