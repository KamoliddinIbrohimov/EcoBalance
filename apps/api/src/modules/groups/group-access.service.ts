import { Injectable, NotFoundException } from '@nestjs/common';
import type { ContentVisibility } from '@prisma/client';

import { PrismaService } from '../../infra/prisma.service';
import { type Actor, isTeacher } from '../auth/actor';

/**
 * Guruh egaligi: SA — hammasi, o'qituvchi — faqat `teacherId` o'zi bo'lganlari.
 * Begona guruh uchun 404 (mavjudligini oshkor qilmaymiz).
 */
@Injectable()
export class GroupAccess {
  constructor(private readonly prisma: PrismaService) {}

  async owned(groupId: string, actor: Actor) {
    const group = await this.prisma.group.findUnique({
      where: { id: groupId },
      select: { id: true, teacherId: true },
    });
    if (!group || (!isTeacher(actor) && group.teacherId !== actor.id)) {
      throw new NotFoundException('Guruh topilmadi');
    }
    return group;
  }
}

/** Testni guruhga biriktirish mumkinmi: o'ziniki yoki LIBRARY. */
export function canBindContent(
  content: { ownerId: string | null; visibility: ContentVisibility },
  actor: Actor,
): boolean {
  return isTeacher(actor) || content.ownerId === actor.id || content.visibility === 'LIBRARY';
}
