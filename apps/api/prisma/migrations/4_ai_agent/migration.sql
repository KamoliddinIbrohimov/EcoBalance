-- AI agent suhbatlari oddiy yordamchi suhbatlaridan ajratiladi.
CREATE TYPE "AiConversationKind" AS ENUM ('ASSISTANT', 'AGENT');

ALTER TABLE "ai_conversations" ADD COLUMN "kind" "AiConversationKind" NOT NULL DEFAULT 'ASSISTANT';

CREATE INDEX "ai_conversations_kind_idx" ON "ai_conversations"("kind");
