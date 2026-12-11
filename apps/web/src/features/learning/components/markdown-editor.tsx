'use client';

import type { Editor } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import {
  Bold,
  Columns3,
  Eye,
  Heading,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Pencil,
  Redo2,
  Rows3,
  Table,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { Markdown } from '@/features/assistant/markdown';
import { editorMarkdown, richExtensions } from '@/features/learning/components/rich-extensions';
import { apiClient, type ApiError } from '@/shared/lib/api-client';
import { cn } from '@/shared/lib/cn';

interface Props {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  placeholder?: string;
  /** Rasm yuklash tugmasi (nazariya uchun). */
  images?: boolean;
}

const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif';
const IMAGE_MAX = 5 * 1024 * 1024;

const firstImage = (files: FileList | null | undefined) => [...(files ?? [])].find((f) => f.type.startsWith('image/'));

/**
 * Word kabi muharrir: ustoz sarlavha, qalin matn, ro'yxat, jadval va rasmlarni
 * tayyor ko'rinishda ko'radi — hech qanday belgi yodlash shart emas. Ichida matn
 * markdown bo'lib saqlanadi, talaba sahifasi uni o'zgarishsiz ko'rsatadi.
 */
export function MarkdownEditor({ id, value, onChange, rows = 12, placeholder, images }: Props) {
  const file = useRef<HTMLInputElement>(null);
  const emitted = useRef(value);
  const uploadRef = useRef<(f: File) => void>(() => undefined);
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    extensions: richExtensions(placeholder),
    content: value,
    contentType: 'markdown',
    editorProps: {
      attributes: {
        ...(id ? { id } : {}),
        class: 'chat-md lesson-md min-h-full px-4 py-3 text-foreground focus:outline-none',
      },
      handlePaste: (_view, event) => {
        const img = images ? firstImage(event.clipboardData?.files) : undefined;
        if (!img) return false;
        event.preventDefault();
        uploadRef.current(img);
        return true;
      },
      handleDrop: (_view, event) => {
        const img = images ? firstImage((event as DragEvent).dataTransfer?.files) : undefined;
        if (!img) return false;
        event.preventDefault();
        uploadRef.current(img);
        return true;
      },
    },
    onUpdate: ({ editor: ed }) => {
      const md = editorMarkdown(ed as unknown as { getMarkdown: () => string });
      emitted.current = md;
      onChange(md);
    },
  });

  // Tashqaridan kelgan qiymat (boshqa darsni ochish, forma tozalanishi) — muharrirga yuklanadi.
  useEffect(() => {
    if (!editor || value === emitted.current) return;
    emitted.current = value;
    editor.commands.setContent(value, { contentType: 'markdown', emitUpdate: false } as never);
  }, [editor, value]);

  const upload = async (f: File) => {
    setErr(null);
    if (f.size > IMAGE_MAX) {
      setErr('Rasm 5 MB dan katta bo‘lmasin');
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', f);
      const { data } = await apiClient.post<{ data: { url: string } }>('/lessons/images', fd);
      const alt = f.name.replace(/\.[^.]+$/, '').replace(/[[\]()]/g, '');
      editor?.chain().focus().setImage({ src: data.data.url, alt }).run();
    } catch (e) {
      setErr((e as ApiError).message ?? 'Rasm yuklanmadi');
    } finally {
      setUploading(false);
    }
  };
  uploadRef.current = (f) => void upload(f);

  const setLink = () => {
    if (!editor) return;
    const prev = (editor.getAttributes('link').href as string | undefined) ?? 'https://';
    const url = window.prompt('Havola manzili (bo‘sh qoldirsangiz — havola olib tashlanadi):', prev);
    if (url === null) return;
    const chain = editor.chain().focus().extendMarkRange('link');
    if (!url.trim() || url.trim() === 'https://') chain.unsetLink().run();
    else chain.setLink({ href: url.trim() }).run();
  };

  const write = tab === 'write';
  const inTable = !!editor?.isActive('table');

  return (
    <div className="overflow-hidden rounded-lg border border-input bg-background shadow-sm">
      <div className="flex flex-wrap items-center gap-0.5 border-b border-border/60 bg-muted/40 px-1.5 py-1">
        <Tool ed={editor} title="Orqaga (Ctrl+Z)" disabled={!write || !editor?.can().undo()} run={(e) => e.chain().focus().undo().run()}>
          <Undo2 className="h-3.5 w-3.5" />
        </Tool>
        <Tool ed={editor} title="Qaytarish (Ctrl+Y)" disabled={!write || !editor?.can().redo()} run={(e) => e.chain().focus().redo().run()}>
          <Redo2 className="h-3.5 w-3.5" />
        </Tool>
        <Sep />
        <Tool
          ed={editor}
          title="Bo‘lim sarlavhasi"
          disabled={!write}
          active={editor?.isActive('heading')}
          run={(e) => e.chain().focus().toggleHeading({ level: 3 }).run()}
        >
          <Heading className="h-3.5 w-3.5" /> Sarlavha
        </Tool>
        <Tool ed={editor} title="Qalin (Ctrl+B)" disabled={!write} active={editor?.isActive('bold')} run={(e) => e.chain().focus().toggleBold().run()}>
          <Bold className="h-3.5 w-3.5" />
        </Tool>
        <Tool ed={editor} title="Kursiv (Ctrl+I)" disabled={!write} active={editor?.isActive('italic')} run={(e) => e.chain().focus().toggleItalic().run()}>
          <Italic className="h-3.5 w-3.5" />
        </Tool>
        <Tool ed={editor} title="Ro‘yxat" disabled={!write} active={editor?.isActive('bulletList')} run={(e) => e.chain().focus().toggleBulletList().run()}>
          <List className="h-3.5 w-3.5" />
        </Tool>
        <Tool
          ed={editor}
          title="Raqamli ro‘yxat"
          disabled={!write}
          active={editor?.isActive('orderedList')}
          run={(e) => e.chain().focus().toggleOrderedList().run()}
        >
          <ListOrdered className="h-3.5 w-3.5" />
        </Tool>
        <Tool ed={editor} title="Havola" disabled={!write} active={editor?.isActive('link')} run={setLink}>
          <Link2 className="h-3.5 w-3.5" />
        </Tool>
        {inTable ? (
          <>
            <Sep />
            <Tool ed={editor} title="Pastga qator qo‘shish" disabled={!write} run={(e) => e.chain().focus().addRowAfter().run()}>
              <Rows3 className="h-3.5 w-3.5" /> Qator
            </Tool>
            <Tool ed={editor} title="O‘ngga ustun qo‘shish" disabled={!write} run={(e) => e.chain().focus().addColumnAfter().run()}>
              <Columns3 className="h-3.5 w-3.5" /> Ustun
            </Tool>
            <Tool ed={editor} title="Shu qatorni o‘chirish" disabled={!write} run={(e) => e.chain().focus().deleteRow().run()}>
              <Rows3 className="h-3.5 w-3.5 text-destructive" />
            </Tool>
            <Tool ed={editor} title="Jadvalni butunlay o‘chirish" disabled={!write} run={(e) => e.chain().focus().deleteTable().run()}>
              <Trash2 className="h-3.5 w-3.5 text-destructive" />
            </Tool>
          </>
        ) : (
          <Tool
            ed={editor}
            title="Jadval qo‘shish"
            disabled={!write}
            run={(e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
          >
            <Table className="h-3.5 w-3.5" />
          </Tool>
        )}
        {images ? (
          <>
            <Sep />
            <button
              type="button"
              className={TOOL}
              title="Rasm qo‘yish (JPG, PNG, WEBP, 5 MB gacha)"
              onClick={() => file.current?.click()}
              disabled={!write || uploading}
            >
              {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />} Rasm
            </button>
            <input
              ref={file}
              type="file"
              accept={IMAGE_ACCEPT}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void upload(f);
              }}
            />
          </>
        ) : null}
        <div className="ml-auto flex rounded-md bg-background p-0.5">
          <button
            type="button"
            onClick={() => setTab('write')}
            className={cn('inline-flex items-center gap-1 rounded px-2 py-1 text-xs', write && 'bg-primary text-primary-foreground')}
          >
            <Pencil className="h-3 w-3" /> Tahrirlash
          </button>
          <button
            type="button"
            onClick={() => setTab('preview')}
            className={cn('inline-flex items-center gap-1 rounded px-2 py-1 text-xs', !write && 'bg-primary text-primary-foreground')}
          >
            <Eye className="h-3 w-3" /> Talaba ko‘rinishi
          </button>
        </div>
      </div>
      <div
        className={cn('rich-editor eco-scroll max-h-[60vh] cursor-text overflow-y-auto', !write && 'hidden')}
        style={{ minHeight: `${Math.max(rows, 4) * 1.6}rem` }}
        onClick={(e) => {
          if (e.target === e.currentTarget) editor?.commands.focus('end');
        }}
      >
        <EditorContent editor={editor} className="h-full" />
      </div>
      {!write ? (
        <div className="eco-scroll max-h-[60vh] min-h-40 overflow-y-auto px-4 py-3">
          {value.trim() ? (
            <Markdown source={value} className="chat-md lesson-md text-foreground" />
          ) : (
            <p className="text-sm text-muted-foreground">Matn hali yozilmagan.</p>
          )}
        </div>
      ) : null}
      {err ? <p className="border-t border-border/60 px-3 py-1.5 text-xs font-medium text-destructive">{err}</p> : null}
      {write ? (
        <p className="border-t border-border/60 px-3 py-1.5 text-[11px] text-muted-foreground">
          Word’dan nusxa olib qo‘yish mumkin — sarlavha, qalin matn va ro‘yxatlar saqlanadi.
          {images ? ' Rasmni tugma orqali, Ctrl+V yoki sudrab tashlab qo‘shing.' : ''}
        </p>
      ) : null}
    </div>
  );
}

const TOOL =
  'inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs hover:bg-secondary disabled:pointer-events-none disabled:opacity-40';

function Tool({
  ed,
  title,
  disabled,
  active,
  run,
  children,
}: {
  ed: Editor | null;
  title: string;
  disabled?: boolean;
  active?: boolean;
  run: (ed: Editor) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active ?? undefined}
      className={cn(TOOL, active && 'bg-primary/15 text-primary')}
      disabled={!ed || disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => ed && run(ed)}
    >
      {children}
    </button>
  );
}

const Sep = () => <span className="mx-0.5 h-5 w-px bg-border" aria-hidden />;
