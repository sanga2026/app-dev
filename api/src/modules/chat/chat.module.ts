import { Module, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ChatMessageEntity } from './entities/chat-message.entity';
import { ChatConversationEntity } from './entities/chat-conversation.entity';
import { ChatConversationMemberEntity } from './entities/chat-conversation-member.entity';
import { UserEntity } from '../users/entities/user.entity';
import { ChatService } from './chat.service';
import { ChatController } from './chat.controller';
import { GlobalSettingsModule } from '../global-settings/global-settings.module';

// How often to re-check the CHAT_HISTORY_RETENTION_DAYS setting and sweep —
// a plain setInterval instead of @nestjs/schedule (avoids a new dependency
// for one periodic job); a Platform Owner changing the setting takes effect on
// the next tick rather than instantly, which is fine for a retention policy.
const RETENTION_SWEEP_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours

@Module({
  imports: [
    TypeOrmModule.forFeature([ChatMessageEntity, ChatConversationEntity, ChatConversationMemberEntity, UserEntity]),
    GlobalSettingsModule,
  ],
  controllers: [ChatController],
  providers: [ChatService],
})
export class ChatModule implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ChatModule.name);
  private sweepTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly chatService: ChatService) {}

  onModuleInit() {
    // Run once shortly after boot, then on the fixed interval — a fresh
    // deploy self-heals instead of waiting up to 6h for the first sweep.
    setTimeout(() => this.runSweep(), 30_000);
    this.sweepTimer = setInterval(
      () => this.runSweep(),
      RETENTION_SWEEP_INTERVAL_MS,
    );
  }

  onModuleDestroy() {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
  }

  private runSweep() {
    this.chatService.purgeOldMessages().catch((err) => {
      this.logger.error(
        `Chat retention sweep failed: ${err instanceof Error ? err.message : err}`,
      );
    });
  }
}
