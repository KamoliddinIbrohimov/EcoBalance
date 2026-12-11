import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../infra/prisma.service';
import { type Actor, isTeacher } from '../auth/actor';

interface Totals {
  tokens: number;
  requests: number;
}

/**
 * AI token sarfi: administrator — butun platforma, ustoz — o'zi va o'z
 * guruhlaridagi talabalar. Token javob xabarida saqlanadi, so'rov — talaba/ustoz xabari.
 */
@Injectable()
export class AgentUsageService {
  constructor(private readonly prisma: PrismaService) {}

  /** Qaysi foydalanuvchilar hisobga kiradi (null — hammasi). */
  private async scope(actor: Actor): Promise<string[] | null> {
    if (isTeacher(actor)) return null;
    const members = await this.prisma.groupMember.findMany({
      where: { group: { teacherId: actor.id } },
      select: { studentId: true },
    });
    return [actor.id, ...members.map((m) => m.studentId)];
  }

  async usage(actor: Actor) {
    const users = await this.scope(actor);
    const userFilter = users ? Prisma.sql`AND c.user_id IN (${Prisma.join(users.map((u) => Prisma.sql`${u}::uuid`))})` : Prisma.empty;

    // Toshkent kuni (UTC+5) bo'yicha.
    const day = Prisma.sql`(m.created_at AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Tashkent')::date`;
    const today = Prisma.sql`(now() AT TIME ZONE 'Asia/Tashkent')::date`;

    const [periods, daily, byKind, byRole, top] = await Promise.all([
      this.prisma.$queryRaw<Array<{ period: string; tokens: bigint; requests: bigint }>>`
        SELECT p.period,
               COALESCE(SUM(CASE WHEN m.role = 'ASSISTANT' THEN m.tokens END), 0)::bigint AS tokens,
               COUNT(*) FILTER (WHERE m.role = 'USER')::bigint AS requests
        FROM (VALUES ('today', 0), ('week', 6), ('month', 29), ('all', 100000)) AS p(period, days)
        LEFT JOIN ai_messages m ON ${day} >= ${today} - p.days
        LEFT JOIN ai_conversations c ON c.id = m.conversation_id
        WHERE m.id IS NULL OR (true ${userFilter})
        GROUP BY p.period`,
      this.prisma.$queryRaw<Array<{ d: Date; tokens: bigint; requests: bigint }>>`
        SELECT ${day} AS d,
               COALESCE(SUM(CASE WHEN m.role = 'ASSISTANT' THEN m.tokens END), 0)::bigint AS tokens,
               COUNT(*) FILTER (WHERE m.role = 'USER')::bigint AS requests
        FROM ai_messages m JOIN ai_conversations c ON c.id = m.conversation_id
        WHERE ${day} >= ${today} - 13 ${userFilter}
        GROUP BY 1 ORDER BY 1`,
      this.prisma.$queryRaw<Array<{ kind: string; tokens: bigint; requests: bigint }>>`
        SELECT c.kind::text AS kind,
               COALESCE(SUM(CASE WHEN m.role = 'ASSISTANT' THEN m.tokens END), 0)::bigint AS tokens,
               COUNT(*) FILTER (WHERE m.role = 'USER')::bigint AS requests
        FROM ai_messages m JOIN ai_conversations c ON c.id = m.conversation_id
        WHERE ${day} >= ${today} - 29 ${userFilter}
        GROUP BY 1`,
      this.prisma.$queryRaw<Array<{ role: string; tokens: bigint; requests: bigint }>>`
        SELECT CASE WHEN EXISTS (
                 SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
                 WHERE ur.user_id = c.user_id AND r.slug = 'TEACHER') THEN 'STAFF' ELSE 'STUDENT' END AS role,
               COALESCE(SUM(CASE WHEN m.role = 'ASSISTANT' THEN m.tokens END), 0)::bigint AS tokens,
               COUNT(*) FILTER (WHERE m.role = 'USER')::bigint AS requests
        FROM ai_messages m JOIN ai_conversations c ON c.id = m.conversation_id
        WHERE ${day} >= ${today} - 29 ${userFilter}
        GROUP BY 1`,
      this.prisma.$queryRaw<Array<{ id: string; first_name: string; last_name: string; tokens: bigint; requests: bigint }>>`
        SELECT u.id, u.first_name, u.last_name,
               COALESCE(SUM(CASE WHEN m.role = 'ASSISTANT' THEN m.tokens END), 0)::bigint AS tokens,
               COUNT(*) FILTER (WHERE m.role = 'USER')::bigint AS requests
        FROM ai_messages m JOIN ai_conversations c ON c.id = m.conversation_id JOIN users u ON u.id = c.user_id
        WHERE ${day} >= ${today} - 29 ${userFilter}
        GROUP BY u.id, u.first_name, u.last_name
        ORDER BY tokens DESC LIMIT 10`,
    ]);

    const n = (v: bigint | number | null | undefined) => Number(v ?? 0);
    const totals = Object.fromEntries(
      ['today', 'week', 'month', 'all'].map((p) => {
        const r = periods.find((x) => x.period === p);
        return [p, { tokens: n(r?.tokens), requests: n(r?.requests) } satisfies Totals];
      }),
    ) as Record<'today' | 'week' | 'month' | 'all', Totals>;

    // 14 kunlik qator — bo'sh kunlar ham ko'rinsin.
    const map = new Map(daily.map((d) => [d.d.toISOString().slice(0, 10), d]));
    const base = new Date(Date.now() + 5 * 3600_000);
    const days = Array.from({ length: 14 }, (_, i) => {
      const dt = new Date(base.getTime() - (13 - i) * 86_400_000).toISOString().slice(0, 10);
      const r = map.get(dt);
      return { date: dt, tokens: n(r?.tokens), requests: n(r?.requests) };
    });

    return {
      scope: isTeacher(actor) ? 'platform' : 'teacher',
      totals,
      days,
      byKind: byKind.map((r) => ({ kind: r.kind, tokens: n(r.tokens), requests: n(r.requests) })),
      byRole: byRole.map((r) => ({ role: r.role, tokens: n(r.tokens), requests: n(r.requests) })),
      topUsers: top.map((r) => ({ id: r.id, name: `${r.last_name} ${r.first_name}`, tokens: n(r.tokens), requests: n(r.requests) })),
    };
  }
}
