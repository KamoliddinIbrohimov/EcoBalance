import { Module } from '@nestjs/common';

import { ChatbotModule } from '../chatbot/chatbot.module';
import { LessonsModule } from '../lessons/lessons.module';
import { GroupsModule } from '../groups/groups.module';
import { LearningModule } from '../learning/learning.module';
import { QuizzesModule } from '../quizzes/quizzes.module';
import { UsersModule } from '../users/users.module';
import { AgentDocuments } from './agent-documents';
import { AgentTools } from './agent-tools';
import { AgentUsageService } from './agent-usage.service';
import { AgentController } from './agent.controller';
import { AgentService } from './agent.service';

@Module({
  imports: [ChatbotModule, LessonsModule, GroupsModule, LearningModule, QuizzesModule, UsersModule],
  controllers: [AgentController],
  providers: [AgentService, AgentTools, AgentDocuments, AgentUsageService],
})
export class AgentModule {}
