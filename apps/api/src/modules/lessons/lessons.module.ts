import { Module } from '@nestjs/common';

import { LessonAccess } from './lesson-access.service';
import { LessonsController, MaterialsController } from './lessons.controller';
import { LessonsService } from './lessons.service';
import { MaterialsService } from './materials.service';

/** Mavzular (darslar) va mavzu materiallari — kurs va bo'lim tushunchasisiz. */
@Module({
  controllers: [LessonsController, MaterialsController],
  providers: [LessonAccess, LessonsService, MaterialsService],
  // LessonAccess — groups/learning/chatbot modullari uchun umumiy ko'rinish siyosati.
  exports: [LessonAccess, LessonsService],
})
export class LessonsModule {}
