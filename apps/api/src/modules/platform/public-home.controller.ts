import { Controller, Get } from '@nestjs/common';

import { PrismaService } from '../../infra/prisma.service';
import { Public } from '../auth/actor';
import { STUDENT_LESSON_WHERE } from '../lessons/lesson-access.service';
import { LandingTeachersService, type TeacherDto } from './landing-teachers.service';

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const CACHE_MS = 60_000;

export interface PublicHomeDto {
  stats: { lessons: number; videos: number; materials: number; interactive: number; quizzes: number };
  /** Nashr etilgan mavzular tartib bo'yicha (n — 1 dan). */
  lessons: Array<{ n: number; title: string; video: boolean }>;
  /** Admin to'ldiradigan o'qituvchilar (bo'sh bo'lsa bo'lim ko'rinmaydi). */
  teachers: Array<Omit<TeacherDto, 'photoKey'>>;
}

/**
 * Ochiq bosh sahifa (mehmonlar) uchun: faqat nashr etilgan mavzular nomlari va
 * umumiy sonlar. Foydalanuvchilar haqida hech narsa qaytarmaydi.
 */
@Controller('public')
@Public()
export class PublicHomeController {
  private cache: { at: number; data: Omit<PublicHomeDto, 'teachers'> } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly teachers: LandingTeachersService,
  ) {}

  @Get('home')
  async home(): Promise<PublicHomeDto> {
    // o'qituvchilar keshlanmaydi — admin saqlagani darhol ko'rinadi
    const teachers = (await this.teachers.list()).map(({ photoKey: _k, ...t }) => t);
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return { ...this.cache.data, teachers };

    const lessons = await this.prisma.lesson.findMany({
      where: STUDENT_LESSON_WHERE,
      orderBy: { orderIndex: 'asc' },
      select: {
        orderIndex: true,
        titleUz: true,
        materials: { select: { mimeType: true } },
        quizzes: { where: { isPublished: true }, select: { id: true } },
      },
    });

    const all = lessons.flatMap((l) => l.materials);
    const stats = {
      lessons: lessons.length,
      videos: all.filter((m) => m.mimeType.startsWith('video/')).length,
      interactive: all.filter((m) => m.mimeType === 'text/html').length,
      materials: all.filter((m) => m.mimeType === DOCX_MIME || m.mimeType === 'application/pdf').length,
      quizzes: lessons.reduce((n, l) => n + l.quizzes.length, 0),
    };
    // Raqam — mavzuning umumiy tartibi (sayt bo'ylab "N-mavzu" bilan bir xil).
    const out: PublicHomeDto['lessons'] = lessons.map((l) => ({
      n: l.orderIndex + 1,
      title: l.titleUz,
      video: l.materials.some((m) => m.mimeType.startsWith('video/')),
    }));

    const data = { stats, lessons: out };
    this.cache = { at: Date.now(), data };
    return { ...data, teachers };
  }
}
