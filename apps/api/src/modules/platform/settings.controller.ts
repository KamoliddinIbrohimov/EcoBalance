import { BadRequestException, Body, Controller, Get, Patch, Post, Put, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';

import { ZBody } from '../../common/http/zod.pipe';
import { type Actor, Client, type ClientInfo, CurrentActor, Roles } from '../auth/actor';
import { AiSettingsService, type UpdateAiSettingsInput, updateAiSettingsSchema } from './ai-settings.service';
import { HOME_MEDIA_MULTER_LIMIT, HomeMediaService, isCardKey } from './home-media.service';
import {
  LandingTeachersService,
  type SaveTeachersInput,
  saveTeachersSchema,
  TEACHER_PHOTO_MULTER_LIMIT,
} from './landing-teachers.service';

@Controller('settings')
export class SettingsController {
  constructor(
    private readonly ai: AiSettingsService,
    private readonly homeMedia: HomeMediaService,
    private readonly teachers: LandingTeachersService,
  ) {}

  @Get('ai')
  @Roles('TEACHER')
  getAi() {
    return this.ai.view();
  }

  @Patch('ai')
  @Roles('TEACHER')
  updateAi(
    @ZBody(updateAiSettingsSchema) body: UpdateAiSettingsInput,
    @CurrentActor() actor: Actor,
    @Client() client: ClientInfo,
  ) {
    return this.ai.update(body, actor, client);
  }

  /** Bosh sahifa har bir kirgan foydalanuvchiga ko'rinadi — o'qish ochiq. */
  @Get('home-media')
  getHomeMedia() {
    return this.homeMedia.get();
  }

  @Post('home-media')
  @Roles('TEACHER')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: HOME_MEDIA_MULTER_LIMIT } }))
  uploadHomeMedia(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body('cardKey') cardKey: unknown,
    @CurrentActor() actor: Actor,
    @Client() client: ClientInfo,
  ) {
    if (!isCardKey(cardKey)) throw new BadRequestException("cardKey 'eco' yoki 'edu' bo'lishi kerak");
    if (!file) throw new BadRequestException('Fayl yuklanmadi');
    return this.homeMedia.upload(cardKey, file, actor, client);
  }

  /** Ochiq bosh sahifadagi o'qituvchilar bo'limi. */
  @Get('landing-teachers')
  @Roles('TEACHER')
  getTeachers() {
    return this.teachers.list();
  }

  @Put('landing-teachers')
  @Roles('TEACHER')
  saveTeachers(
    @ZBody(saveTeachersSchema) body: SaveTeachersInput,
    @CurrentActor() actor: Actor,
    @Client() client: ClientInfo,
  ) {
    return this.teachers.save(body, actor, client);
  }

  @Post('landing-teachers/photo')
  @Roles('TEACHER')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: TEACHER_PHOTO_MULTER_LIMIT } }))
  uploadTeacherPhoto(@UploadedFile() file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException('Fayl yuklanmadi');
    return this.teachers.uploadPhoto(file);
  }
}
