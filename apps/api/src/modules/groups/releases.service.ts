import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { GroupLessonRelease, Prisma } from '@prisma/client';
import type { GroupLessonReleaseDto, UpsertReleaseInput } from '@eco/shared';

import { PrismaService } from '../../infra/prisma.service';
import type { Actor } from '../auth/actor';
import { GroupAccess } from './group-access.service';
import { assertOpenBeforeClose } from './release-policy';

function toDto(r: GroupLessonRelease): GroupLessonReleaseDto {
  return {
    id: r.id,
    groupId: r.groupId,
    lessonId: r.lessonId,
    opensAt: r.opensAt?.toISOString() ?? null,
    closesAt: r.closesAt?.toISOString() ?? null,
    status: r.status,
  };
}

/**
 * Guruh uchun mavzu ochilishi. Release yo'q — mavzu ochiq (standart oqim);
 * qoidalar `release-policy.ts`da.
 */
@Injectable()
export class ReleasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: GroupAccess,
  ) {}

  async list(groupId: string, actor: Actor) {
    await this.access.owned(groupId, actor);
    const rows = await this.prisma.groupLessonRelease.findMany({ where: { groupId }, orderBy: { createdAt: 'asc' } });
    return rows.map(toDto);
  }

  /** Bir mavzu uchun bitta yozuv — mavjud bo'lsa yangilanadi. */
  async upsert(groupId: string, input: UpsertReleaseInput, actor: Actor) {
    await this.access.owned(groupId, actor);
    const window = { opensAt: input.opensAt ?? null, closesAt: input.closesAt ?? null };
    assertOpenBeforeClose(window);
    if (input.status === 'SCHEDULED' && !window.opensAt) {
      throw new BadRequestException('SCHEDULED uchun opensAt majburiy');
    }
    const lesson = await this.prisma.lesson.findUnique({ where: { id: input.lessonId }, select: { titleUz: true } });
    if (!lesson) throw new NotFoundException('Dars topilmadi');

    const data = { ...window, status: input.status };
    const row = await this.prisma.groupLessonRelease.upsert({
      where: { groupId_lessonId: { groupId, lessonId: input.lessonId } },
      update: data,
      create: { groupId, lessonId: input.lessonId, ...data },
    });

    if (row.status === 'OPEN') await this.notifyOpened(groupId, row.id, lesson.titleUz);
    return toDto(row);
  }

  async remove(groupId: string, releaseId: string, actor: Actor) {
    await this.access.owned(groupId, actor);
    const { count } = await this.prisma.groupLessonRelease.deleteMany({ where: { id: releaseId, groupId } });
    if (count === 0) throw new NotFoundException('Release topilmadi');
  }

  /** Har release uchun bir martalik xabar — qayta OPEN qilinsa takrorlanmaydi. */
  private async notifyOpened(groupId: string, releaseId: string, title: string) {
    const members = await this.prisma.groupMember.findMany({ where: { groupId }, select: { studentId: true } });
    if (members.length === 0) return;
    const ids = members.map((m) => m.studentId);
    const already = await this.prisma.notification.findMany({
      where: { userId: { in: ids }, type: 'RELEASE_OPEN', data: { path: ['releaseId'], equals: releaseId } },
      select: { userId: true },
    });
    const sent = new Set(already.map((n) => n.userId));
    const targets = ids.filter((id) => !sent.has(id));
    if (targets.length === 0) return;
    await this.prisma.notification.createMany({
      data: targets.map((userId) => ({
        userId,
        type: 'RELEASE_OPEN',
        titleUz: 'Dars ochildi',
        bodyUz: `"${title}" dars/mavzusi ochildi — davom etishingiz mumkin.`,
        data: { releaseId } satisfies Prisma.InputJsonValue,
      })),
    });
  }
}
