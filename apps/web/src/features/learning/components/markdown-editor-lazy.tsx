'use client';

import dynamic from 'next/dynamic';

/**
 * Tiptap muharriri og'ir (~200 KB) — u faqat ustoz tahrirlash oynasini ochganda
 * yuklanadi, talaba sahifalarining JS hajmiga qo'shilmaydi.
 */
export const MarkdownEditor = dynamic(() => import('./markdown-editor').then((m) => m.MarkdownEditor), {
  ssr: false,
  loading: () => <div className="h-48 w-full animate-pulse rounded-md border border-border bg-muted/50" aria-busy="true" />,
});
