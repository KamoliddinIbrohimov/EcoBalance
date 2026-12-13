import { z } from 'zod';

import { paginationQuerySchema } from './pagination';

export const AI_MESSAGE_ROLE = {
  USER: 'USER',
  ASSISTANT: 'ASSISTANT',
} as const;
export type AiMessageRole = (typeof AI_MESSAGE_ROLE)[keyof typeof AI_MESSAGE_ROLE];

export const CHATBOT_MESSAGE_MAX = 4000;
export const CHATBOT_TITLE_MAX = 255;

/** Biriktirilgan fayl (yordamchi oynasidan, 2 MB gacha). */
export const AI_FILE_MAX_BYTES = 2 * 1024 * 1024;
export const AI_FILES_PER_MESSAGE = 3;
export const aiFileSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  mime: z.string(),
  size: z.number().int().nonnegative(),
  /** Vaqtinchalik ko'rish havolasi (javobda beriladi). */
  url: z.string().optional(),
});
export type AiFileDto = z.infer<typeof aiFileSchema>;
/** Yordam oynasida qabul qilinadigan fayl turlari; AI faqat rasm va PDF o'qiydi. */
export const AI_READABLE_MIME = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf'] as const;
export const CHAT_FILE_MIME = [
  ...AI_READABLE_MIME,
  'text/plain',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
] as const;

export const aiMessageSchema = z.object({
  id: z.string().uuid(),
  conversationId: z.string().uuid(),
  role: z.nativeEnum(AI_MESSAGE_ROLE),
  content: z.string(),
  files: z.array(aiFileSchema),
  createdAt: z.string().datetime(),
});
export type AiMessageDto = z.infer<typeof aiMessageSchema>;

export const aiConversationSummarySchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  messageCount: z.number().int().nonnegative(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type AiConversationSummaryDto = z.infer<typeof aiConversationSummarySchema>;

export const aiConversationDetailSchema = aiConversationSummarySchema.extend({
  messages: z.array(aiMessageSchema),
});
export type AiConversationDetailDto = z.infer<typeof aiConversationDetailSchema>;

export const createConversationSchema = z.object({
  title: z.string().min(1).max(CHATBOT_TITLE_MAX).optional(),
});
export type CreateConversationInput = z.infer<typeof createConversationSchema>;

export const sendMessageSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, 'Xabar bo‘sh bo‘lmasligi kerak')
    .max(CHATBOT_MESSAGE_MAX, `Xabar ${CHATBOT_MESSAGE_MAX} belgidan oshmasligi kerak`),
});
export type SendMessageInput = z.infer<typeof sendMessageSchema>;

export const conversationQuerySchema = paginationQuerySchema;
export type ConversationQuery = z.infer<typeof conversationQuerySchema>;

export const sendMessageResponseSchema = z.object({
  conversation: aiConversationSummarySchema,
  userMessage: aiMessageSchema,
  assistantMessage: aiMessageSchema,
});
export type SendMessageResponse = z.infer<typeof sendMessageResponseSchema>;

/** Oqimli (SSE) savol: suhbat bo'lmasa yangisi ochiladi; dars sahifasidan yozilsa — lessonId. */
export const streamMessageSchema = z
  .object({
    content: z.string().trim().max(CHATBOT_MESSAGE_MAX, `Xabar ${CHATBOT_MESSAGE_MAX} belgidan oshmasligi kerak`).default(''),
    conversationId: z.string().uuid().optional(),
    lessonId: z.string().uuid().nullish(),
    fileIds: z.array(z.string().uuid()).max(AI_FILES_PER_MESSAGE).default([]),
  })
  .refine((v) => v.content.length > 0 || v.fileIds.length > 0, {
    message: 'Xabar bo‘sh bo‘lmasligi kerak',
    path: ['content'],
  });
export type StreamMessageInput = z.infer<typeof streamMessageSchema>;

/** SSE hodisalari. */
export type AiStreamEvent =
  | { t: 'meta'; conversationId: string; userMessageId: string }
  | { t: 'delta'; text: string }
  | { t: 'done' }
  | { t: 'error'; message: string };

export interface AiStatusDto {
  /** AI kaliti ulanganmi. */
  enabled: boolean;
  /** Talaba test yechyapti — AI vaqtincha yopiq. */
  inTest: boolean;
  remaining: number;
  limit: number;
}

export interface AiDockDto {
  conversationId: string | null;
  messages: AiMessageDto[];
}

export const testLockSchema = z.object({
  quizId: z.string().uuid(),
  /** true — talaba javob belgilay boshladi: sahifadan chiqsa ham qulf topshirilguncha qoladi. */
  started: z.boolean().default(false),
});
export type TestLockInput = z.infer<typeof testLockSchema>;

/* ---------------- «Ustozga savol» ---------------- */

export const QUESTION_BODY_MAX = 3000;

export const askQuestionSchema = z
  .object({
    body: z.string().trim().max(QUESTION_BODY_MAX, `Savol ${QUESTION_BODY_MAX} belgidan oshmasligi kerak`).default(''),
    lessonId: z.string().uuid().nullish(),
    fileIds: z.array(z.string().uuid()).max(AI_FILES_PER_MESSAGE).default([]),
  })
  .refine((v) => v.body.length >= 3 || v.fileIds.length > 0, {
    message: 'Savolni yozing (kamida 3 belgi) yoki fayl biriktiring',
    path: ['body'],
  });
export type AskQuestionInput = z.infer<typeof askQuestionSchema>;

export const replyQuestionSchema = z.object({
  reply: z.string().trim().min(1, 'Javob bo‘sh bo‘lmasligi kerak').max(QUESTION_BODY_MAX),
});
export type ReplyQuestionInput = z.infer<typeof replyQuestionSchema>;

/** Ustoz talabaga o'zi yozadi (savolsiz xabar) — talabaning «Ustozga savol» chatida chiqadi. */
export const teacherMessageSchema = z.object({
  studentId: z.string().uuid(),
  text: z.string().trim().min(1, 'Xabar bo‘sh bo‘lmasligi kerak').max(QUESTION_BODY_MAX),
});
export type TeacherMessageInput = z.infer<typeof teacherMessageSchema>;

export interface ChatStudentDto {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  group: string | null;
}

export const inboxQuerySchema = z.object({
  status: z.enum(['open', 'answered', 'all']).default('open'),
});
export type InboxQuery = z.infer<typeof inboxQuerySchema>;

export interface QuestionLessonRef {
  id: string;
  orderIndex: number;
  titleUz: string;
}

/** Talabaning o'z savoli. */
export interface MyQuestionDto {
  id: string;
  body: string;
  files: AiFileDto[];
  lesson: QuestionLessonRef | null;
  reply: string | null;
  repliedAt: string | null;
  /** Ustoz o'qidi (✓✓). */
  read: boolean;
  createdAt: string;
}

export interface MyQuestionsDto {
  items: MyQuestionDto[];
  /** Talaba hali ko'rmagan ustoz javoblari. */
  unread: number;
}

/** Talabaning guruh ustozi (onlayn holati bilan). */
export interface TeacherStatusDto {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  online: boolean;
  lastSeenAt: string | null;
}

/** Ustoz qutisidagi savol. */
export interface InboxQuestionDto extends Omit<MyQuestionDto, 'read'> {
  student: { id: string; fullName: string; avatarUrl: string | null; group: string | null };
  readAt: string | null;
}

export interface InboxDto {
  items: InboxQuestionDto[];
  /** Javob berilmagan savollar (menyu belgisi uchun). */
  open: number;
}
