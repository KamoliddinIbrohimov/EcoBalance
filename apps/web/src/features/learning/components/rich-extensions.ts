import Image from '@tiptap/extension-image';
import { TableKit } from '@tiptap/extension-table';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';

/**
 * Ma'ruza muharriri kengaytmalari. Faqat talaba sahifasidagi ko'rsatkich
 * (features/assistant/markdown.tsx) tushunadigan elementlar yoqilgan: sarlavha,
 * qalin/kursiv, ro'yxat, jadval, havola, rasm. Natija markdown bo'lib saqlanadi.
 */
export function richExtensions(placeholder?: string) {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4] },
      code: false,
      codeBlock: false,
      blockquote: false,
      strike: false,
      underline: false,
      horizontalRule: false,
      link: { openOnClick: false, autolink: true, protocols: ['http', 'https'] },
    }),
    Image.configure({ inline: false, allowBase64: false }),
    TableKit.configure({ table: { resizable: false } }),
    Placeholder.configure({ placeholder: placeholder ?? '' }),
    Markdown.configure({ markedOptions: { gfm: true, breaks: true } }),
  ];
}

/**
 * Muharrirdagi matnni saqlanadigan markdownga aylantiradi. Talaba sahifasidagi
 * ko'rsatkich backslash-escape'ni bilmaydi, oddiy qator ko'chishini esa
 * ko'chish sifatida ko'rsatadi — shunga moslab tozalanadi.
 */
export function editorMarkdown(editor: { getMarkdown: () => string }): string {
  return editor
    .getMarkdown()
    .replace(/ {2,}\n/g, '\n')
    .replace(/\\\n/g, '\n')
    .replace(/\\([\\`*_{}[\]()#+\-.!>~])/g, '$1')
    // «A) To'g'ri» kabi variantlar harfli ro'yxat bo'lib o'qiladi — asl ko'rinishi qaytariladi.
    .replace(/^( *)([A-Za-z])\. /gm, '$1$2) ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
