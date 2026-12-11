import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@eco/shared';

import { PrismaService } from '../../infra/prisma.service';
import {
  type ActorRequest,
  PASSWORD_CHANGE_KEY,
  PUBLIC_KEY,
  ROLES_KEY,
  primaryRole,
} from './actor';
import { TokenService } from './token.service';
import { PREVIEW_HEADER, previewWriteAllowed, setPreview } from '../../common/preview';

/**
 * Yagona global guard: JWT → foydalanuvchi faolmi → vaqtinchalik parol →
 * rol. Rollar tokendan emas, DB'dan olinadi — bloklangan yoki roli
 * o'zgargan foydalanuvchi darhol ta'sirlanadi.
 */
/** Oxirgi faollik shu oraliqda bir marta yoziladi (ustoz onlayn belgisi uchun). */
const SEEN_EVERY_MS = 60_000;

@Injectable()
export class AuthGuard implements CanActivate {
  private readonly seenAt = new Map<string, number>();

  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true;

    const req = ctx.switchToHttp().getRequest<ActorRequest>();
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException('Avtorizatsiya talab qilinadi');

    const payload = await this.tokens.verifyAccess(header.slice(7));
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        email: true,
        isActive: true,
        mustChangePassword: true,
        roles: { select: { role: { select: { slug: true } } } },
      },
    });
    if (!user?.isActive) throw new UnauthorizedException('Foydalanuvchi faol emas');

    if (
      user.mustChangePassword &&
      !this.reflector.getAllAndOverride<boolean>(PASSWORD_CHANGE_KEY, targets)
    ) {
      throw new ForbiddenException('Avval parolingizni almashtirishingiz kerak');
    }

    this.touch(user.id);
    const roles = user.roles.map((r) => r.role.slug as Role);
    req.actor = { id: user.id, email: user.email, roles, role: primaryRole(roles) };

    await this.applyPreview(req);

    const allowed = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, targets);
    if (allowed && !allowed.includes(req.actor.role)) {
      throw new ForbiddenException('Bu amal uchun ruxsat yo‘q');
    }
    return true;
  }

  /**
   * «Talaba ko'rinishi»: o'qituvchi so'rovi shu guruh
   * talabasi nomidan bajariladi. Faqat ko'rish — yozuvlar (AI yordamchi va dars
   * ko'rish belgisidan tashqari) rad etiladi.
   */
  private async applyPreview(req: ActorRequest) {
    const raw = req.headers[PREVIEW_HEADER];
    const actor = req.actor!;
    if (typeof raw !== 'string' || !raw || actor.role === 'STUDENT') return;
    if (!/^[0-9a-f-]{36}$/i.test(raw)) throw new ForbiddenException('Guruh noto‘g‘ri');
    const group = await this.prisma.group.findUnique({ where: { id: raw }, select: { teacherId: true } });
    if (!group) {
      throw new ForbiddenException('Bu guruhni talaba ko‘rinishida ochib bo‘lmaydi');
    }
    if (!previewWriteAllowed(req.method, req.path)) {
      throw new ForbiddenException('Talaba ko‘rinishida faqat ko‘rish mumkin');
    }
    req.actor = { ...actor, role: 'STUDENT', roles: ['STUDENT'], preview: { groupId: raw } };
    setPreview({ userId: actor.id, groupId: raw });
  }

  /** lastSeenAt — javobni kutmasdan, daqiqasiga ko'pi bilan bir marta. */
  private touch(userId: string) {
    const now = Date.now();
    if (now - (this.seenAt.get(userId) ?? 0) < SEEN_EVERY_MS) return;
    this.seenAt.set(userId, now);
    if (this.seenAt.size > 10_000) this.seenAt.clear();
    this.prisma.user.update({ where: { id: userId }, data: { lastSeenAt: new Date(now) } }).catch(() => undefined);
  }
}
