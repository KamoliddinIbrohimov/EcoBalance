import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { CreateLessonInput, LessonDto, UpdateLessonInput } from '@eco/shared';

import { AuditService } from '../../infra/audit.service';
import { PrismaService, isUniqueViolation } from '../../infra/prisma.service';
import { StorageService } from '../../infra/storage.service';
import { type Actor, type ClientInfo, isStudent } from '../auth/actor';
import { LessonAccess, STUDENT_LESSON_WHERE } from './lesson-access.service';
import { LESSON_SELECT, type LessonRow, stripLessonBody, toLessonDto } from './lesson.mappers';

const LESSON_NOT_FOUND = 'Dars topilmadi';
const orderTaken = (orderIndex: number) => `#${orderIndex} tartibli mavzu allaqachon mavjud`;

@Injectable()
export class LessonsService {
  private readonly logger = new Logger(LessonsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: LessonAccess,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Barcha mavzular tartib bo'yicha. O'qituvchiga — hammasi (arxivlanganlar
   * ham); talabaga faqat ko'rinadiganlari, release ochilmaganlarining mazmuni
   * kesilgan holda (sarlavha ko'rinadi).
   */
  async list(actor: Actor): Promise<LessonDto[]> {
    const student = isStudent(actor);
    if (student && !(await this.access.studentHasAccess(actor))) return [];
    const rows = await this.prisma.lesson.findMany({
      where: student ? STUDENT_LESSON_WHERE : {},
      select: LESSON_SELECT,
      orderBy: { orderIndex: 'asc' },
    });
    if (!student) return rows.map(toLessonDto);
    const releases = await this.access.releasesFor(actor.id);
    return rows.map((r) => (releases.isOpen(r) ? toLessonDto(r) : stripLessonBody(toLessonDto(r))));
  }

  async byId(id: string, actor: Actor): Promise<LessonDto> {
    const row = await this.prisma.lesson.findUnique({ where: { id }, select: LESSON_SELECT });
    if (!row || !(await this.access.canView(row, actor))) throw new NotFoundException(LESSON_NOT_FOUND);
    if (!(await this.access.isLessonOpenFor(actor, row))) throw new NotFoundException('Dars hali ochilmagan');
    return toLessonDto(row);
  }

  async create(input: CreateLessonInput, actor: Actor, client: ClientInfo): Promise<LessonDto> {
    const orderIndex = input.orderIndex ?? (await this.nextOrder());
    await this.assertOrderFree(orderIndex);

    const row = await this.withOrderConflict(orderIndex, () =>
      this.prisma.lesson.create({
        data: {
          orderIndex,
          titleUz: input.titleUz.trim(),
          objectiveUz: input.objectiveUz?.trim() ?? null,
          equipmentUz: input.equipmentUz?.trim() ?? null,
          theoryUz: input.theoryUz?.trim() ?? null,
          procedureUz: input.procedureUz,
          isPublished: input.isPublished,
          estimatedMinutes: input.estimatedMinutes ?? null,
        },
        select: LESSON_SELECT,
      }),
    );
    await this.audit.record({ userId: actor.id, action: 'CREATE', subjectType: 'Lesson', subjectId: row.id, ...client });
    await this.notifyStudents(row);
    return toLessonDto(row);
  }

  async update(id: string, input: UpdateLessonInput, actor: Actor, client: ClientInfo): Promise<LessonDto> {
    const existing = await this.prisma.lesson.findUnique({ where: { id }, select: { orderIndex: true } });
    if (!existing) throw new NotFoundException(LESSON_NOT_FOUND);
    if (input.orderIndex !== undefined && input.orderIndex !== existing.orderIndex) {
      await this.assertOrderFree(input.orderIndex, id);
    }
    const trimOrNull = (v: string | null | undefined) => (v === undefined ? undefined : (v?.trim() ?? null));

    const row = await this.withOrderConflict(input.orderIndex ?? existing.orderIndex, () =>
      this.prisma.lesson.update({
        where: { id },
        data: {
          orderIndex: input.orderIndex,
          titleUz: input.titleUz?.trim(),
          objectiveUz: trimOrNull(input.objectiveUz),
          equipmentUz: trimOrNull(input.equipmentUz),
          theoryUz: trimOrNull(input.theoryUz),
          procedureUz: input.procedureUz,
          isPublished: input.isPublished,
          estimatedMinutes: input.estimatedMinutes,
        },
        select: LESSON_SELECT,
      }),
    );
    await this.audit.record({ userId: actor.id, action: 'UPDATE', subjectType: 'Lesson', subjectId: id, changes: input, ...client });
    return toLessonDto(row);
  }

  /**
   * Standart — arxivlash (progress saqlanadi, talabadan yashiriladi).
   * `hard` — to'liq o'chirish (materiallar fayllari bilan).
   */
  async remove(id: string, hard: boolean, actor: Actor, client: ClientInfo) {
    const existing = await this.prisma.lesson.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new NotFoundException(LESSON_NOT_FOUND);
    if (!hard) {
      await this.prisma.lesson.update({ where: { id }, data: { archivedAt: new Date(), isPublished: false } });
      await this.audit.record({ userId: actor.id, action: 'UPDATE', subjectType: 'Lesson', subjectId: id, changes: { archived: true }, ...client });
      return { ok: true, archived: true };
    }
    const materials = await this.prisma.lessonMaterial.findMany({ where: { lessonId: id }, select: { storageKey: true } });
    await this.prisma.lesson.delete({ where: { id } });
    await Promise.all(materials.map((m) => this.storage.remove(m.storageKey)));
    await this.audit.record({ userId: actor.id, action: 'DELETE', subjectType: 'Lesson', subjectId: id, ...client });
    return { ok: true };
  }

  /** Oxirgi tartib + 1 (arxivlanganlar ham joy egallaydi). */
  async nextOrder(): Promise<number> {
    const max = await this.prisma.lesson.aggregate({ _max: { orderIndex: true } });
    return (max._max.orderIndex ?? -1) + 1;
  }

  private async assertOrderFree(orderIndex: number, exceptId?: string) {
    const clash = await this.prisma.lesson.findFirst({
      where: { orderIndex, NOT: exceptId ? { id: exceptId } : undefined },
      select: { id: true },
    });
    if (clash) throw new ConflictException(orderTaken(orderIndex));
  }

  private async withOrderConflict<T>(orderIndex: number, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (isUniqueViolation(err)) throw new ConflictException(orderTaken(orderIndex));
      throw err;
    }
  }

  /**
   * Ko'rinadigan mavzu qo'shilsa — barcha faol guruhlar talabalariga
   * bildirishnoma. Xato mavzu yaratishni yiqitmaydi.
   */
  private async notifyStudents(lesson: LessonRow) {
    if (!lesson.isPublished) return;
    try {
      const members = await this.prisma.groupMember.findMany({
        where: { group: { isActive: true } },
        select: { studentId: true },
      });
      if (members.length === 0) return;
      await this.prisma.notification.createMany({
        data: members.map((m) => ({
          userId: m.studentId,
          type: 'LESSON_CREATED',
          titleUz: 'Yangi mavzu qo‘shildi',
          bodyUz: `${lesson.orderIndex + 1}-mavzu: ${lesson.titleUz}`.slice(0, 8000),
          data: { lessonId: lesson.id },
        })),
      });
    } catch (err) {
      this.logger.error({ err, lessonId: lesson.id }, 'Mavzu bildirishnomasi yuborilmadi');
    }
  }
}
