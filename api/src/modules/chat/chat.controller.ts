import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { ChatService } from './chat.service';
import { SendChatMessageDto } from './dto/send-chat-message.dto';
import { UpdateChatPreferencesDto } from './dto/update-chat-preferences.dto';
import { EditChatMessageDto } from './dto/edit-chat-message.dto';

@ApiTags('Chat')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('chat')
export class ChatController {
  constructor(private readonly service: ChatService) {}

  @Get('contacts')
  @RequirePermissions('chat', 'read')
  @ApiOperation({
    summary:
      'Paginated, name-searchable list of same-bank colleagues with last message + unread count, most recently active first',
  })
  async listContacts(
    @CurrentUser() user: UserEntity,
    @Query('search') search?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    const result = await this.service.listContacts(user, {
      search,
      limit: limit ? parseInt(limit, 10) : undefined,
      offset: offset ? parseInt(offset, 10) : undefined,
    });
    return { success: true, ...result };
  }

  @Get('unread-count')
  @RequirePermissions('chat', 'read')
  @ApiOperation({
    summary:
      'Total unread message count across all conversations, for the floating bubble badge',
  })
  async unreadCount(@CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.getUnreadSummary(user) };
  }

  @Get('messages/:userId')
  @RequirePermissions('chat', 'read')
  @ApiOperation({
    summary:
      'Open (or page further back into) the thread with a colleague — the initial page auto-marks their messages to me as read',
  })
  async getConversation(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: UserEntity,
    @Query('before') before?: string,
    @Query('limit') limit?: string,
  ) {
    const result = await this.service.getConversation(user, userId, {
      before,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
    return { success: true, ...result };
  }

  @Patch('messages/:userId/read')
  @RequirePermissions('chat', 'read')
  @ApiOperation({
    summary:
      "Mark a colleague's messages to me as read without re-fetching (and resetting) the loaded page of history",
  })
  async markRead(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return { success: true, data: await this.service.markRead(user, userId) };
  }

  @Post('messages')
  @RequirePermissions('chat', 'create')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Send a direct message (text and/or attachments) to a same-bank colleague',
  })
  async sendMessage(
    @Body() dto: SendChatMessageDto,
    @CurrentUser() user: UserEntity,
  ) {
    return { success: true, data: await this.service.sendMessage(user, dto) };
  }

  @Patch('messages/:id')
  @RequirePermissions('chat', 'update')
  @ApiOperation({ summary: 'Edit the text of one of my own messages' })
  async editMessage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: EditChatMessageDto,
    @CurrentUser() user: UserEntity,
  ) {
    return {
      success: true,
      data: await this.service.editMessage(user, id, dto.message),
    };
  }

  @Delete('messages/:id')
  @RequirePermissions('chat', 'delete')
  @ApiOperation({
    summary:
      'Delete one of my own messages (content is cleared; a placeholder remains for conversation continuity)',
  })
  async deleteMessage(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return { success: true, data: await this.service.deleteMessage(user, id) };
  }

  @Patch('preferences')
  @RequirePermissions('chat', 'read')
  @ApiOperation({
    summary:
      "Update the caller's own chat sound/background/composer preferences",
  })
  async updatePreferences(
    @Body() dto: UpdateChatPreferencesDto,
    @CurrentUser() user: UserEntity,
  ) {
    return {
      success: true,
      data: await this.service.updatePreferences(user, dto),
    };
  }
}
