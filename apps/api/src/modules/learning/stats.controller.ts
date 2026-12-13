import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';

import { ZQuery } from '../../common/http/zod.pipe';
import { type Actor, CurrentActor, Roles } from '../auth/actor';
import { type ActivityQuery, StatsService, type TimelineQuery, activityQuerySchema, timelineQuerySchema } from './stats.service';

@Controller('stats')
export class StatsController {
  constructor(private readonly stats: StatsService) {}

  /** Talaba bo'lmasa yoki guruhi yo'q bo'lsa `{data: null}`. */
  @Get('me')
  me(@CurrentActor() actor: Actor) {
    return this.stats.me(actor);
  }

  /** So'nggi faollik: kim kirdi, nima bajardi; hozir onlayn talabalar. */
  @Get('activity')
  @Roles('TEACHER')
  activity(@ZQuery(activityQuerySchema) q: ActivityQuery, @CurrentActor() actor: Actor) {
    return this.stats.activity(actor, q);
  }

  @Get('groups/:id')
  @Roles('TEACHER')
  group(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor) {
    return this.stats.group(id, actor);
  }

  /** Baholar jurnali: talabalar × mavzular (foiz va 5 ballik baho). */
  @Get('groups/:id/gradebook')
  @Roles('TEACHER')
  gradebook(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor) {
    return this.stats.gradebook(id, actor);
  }

  @Get('groups/:id/students')
  @Roles('TEACHER')
  groupStudents(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor) {
    return this.stats.groupStudents(id, actor);
  }

  /** Talaba o'zinikini ham shu yo'l bilan oladi (/stats/me sahifasi). */
  @Get('students/:id/overview')
  overview(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor) {
    return this.stats.studentOverview(id, actor);
  }

  @Get('students/:id/timeline')
  timeline(
    @Param('id', ParseUUIDPipe) id: string,
    @ZQuery(timelineQuerySchema) q: TimelineQuery,
    @CurrentActor() actor: Actor,
  ) {
    return this.stats.timeline(id, q, actor);
  }
}
