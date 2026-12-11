import { Module } from '@nestjs/common';

import { AiConfigService } from './ai-config.service';
import { AiSettingsService } from './ai-settings.service';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { HomeMediaService } from './home-media.service';
import { LandingTeachersService } from './landing-teachers.service';
import { EcoReportsController, NewsController } from './legacy-content.controller';
import { LegacyContentService } from './legacy-content.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { PublicHomeController } from './public-home.controller';
import { SettingsController } from './settings.controller';
import { PlatformSettingsService } from './settings.service';

/**
 * Platforma xizmatlari. Boshqa modullar `NotificationsService.notify()` ni,
 * chatbot esa `AiConfigService` ni shu moduldan oladi.
 */
@Module({
  controllers: [
    NotificationsController,
    SettingsController,
    AnalyticsController,
    EcoReportsController,
    NewsController,
    PublicHomeController,
  ],
  providers: [
    PlatformSettingsService,
    AiConfigService,
    AiSettingsService,
    HomeMediaService,
    LandingTeachersService,
    NotificationsService,
    AnalyticsService,
    LegacyContentService,
  ],
  exports: [NotificationsService, PlatformSettingsService, AiConfigService, LandingTeachersService],
})
export class PlatformModule {}
