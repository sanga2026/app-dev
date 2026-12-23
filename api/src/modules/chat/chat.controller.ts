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
import {
  CreateChatTeamDto,
  UpdateChatTeamDto,
  ChatTeamMembersDto,
  ChatTeamOwnerDto,
  ChatOpenDirectDto,
  ForwardChatMessageDto,
} from './dto/chat-team.dto';

const int = (v?: string) => (v ? parseInt(v, 10) : undefined);

/** Chat: one-to-one chats, teams, replies and forwards. See docs/chat.md. */
@ApiTags('Chat')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('chat')
export class ChatController {
  constructor(private readonly service: ChatService) {}

  @Get('contacts')
  @RequirePermissions('chat', 'read')
  @ApiOperation({ summary: 'People I can chat with (own bank staff and platform support), searchable and paged' })
  async listContacts(
    @CurrentUser() user: UserEntity,
    @Query('search') search?: string,
    @Query('group') group?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return { success: true, ...(await this.service.listContacts(user, { search, group, limit: int(limit), offset: int(offset) })) };
  }

  @Get('conversations')
  @RequirePermissions('chat', 'read')
  @ApiOperation({ summary: 'My chats (one-to-one and teams), most recent first, with unread counts' })
  async listConversations(
    @CurrentUser() user: UserEntity,
    @Query('kind') kind?: string,
    @Query('search') search?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return { success: true, ...(await this.service.listConversations(user, { kind, search, limit: int(limit), offset: int(offset) })) };
  }

  @Post('conversations/direct')
  @RequirePermissions('chat', 'read')
  @ApiOperation({ summary: 'Open the one-to-one chat with a person (started if new)' })
  async openDirect(@Body() dto: ChatOpenDirectDto, @CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.openDirect(user, dto.userId) };
  }

  @Get('conversations/:id')
  @RequirePermissions('chat', 'read')
  @ApiOperation({ summary: 'One chat with its members' })
  async getConversation(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.getConversation(user, id) };
  }

  @Get('conversations/:id/messages')
  @RequirePermissions('chat', 'read')
  @ApiOperation({ summary: 'Messages of a chat, newest page first; the first page marks it read' })
  async listMessages(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
    @Query('before') before?: string,
    @Query('limit') limit?: string,
  ) {
    return { success: true, ...(await this.service.listMessages(user, id, { before, limit: int(limit) })) };
  }

  @Patch('conversations/:id/read')
  @RequirePermissions('chat', 'read')
  @ApiOperation({ summary: 'Mark a chat read without reloading its messages' })
  async markRead(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.markRead(user, id) };
  }

  @Get('unread-count')
  @RequirePermissions('chat', 'read')
  @ApiOperation({ summary: 'Unread messages across all my chats' })
  async unreadCount(@CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.getUnreadSummary(user) };
  }

  @Post('messages')
  @RequirePermissions('chat', 'create')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Send a message (text and/or files) to a chat or a person, optionally as a reply' })
  async sendMessage(@Body() dto: SendChatMessageDto, @CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.sendMessage(user, dto) };
  }

  @Post('messages/:id/forward')
  @RequirePermissions('chat', 'create')
  @ApiOperation({ summary: 'Forward a message to other chats or people (same bank only)' })
  async forward(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ForwardChatMessageDto, @CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.forwardMessage(user, id, dto) };
  }

  @Patch('messages/:id')
  @RequirePermissions('chat', 'update')
  @ApiOperation({ summary: 'Edit the text of one of my own messages' })
  async editMessage(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EditChatMessageDto, @CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.editMessage(user, id, dto.message) };
  }

  @Delete('messages/:id')
  @RequirePermissions('chat', 'delete')
  @ApiOperation({ summary: 'Delete one of my own messages (a "deleted" placeholder stays)' })
  async deleteMessage(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.deleteMessage(user, id) };
  }

  @Post('teams')
  @RequirePermissions('chat', 'create')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a team; I become its organiser' })
  async createTeam(@Body() dto: CreateChatTeamDto, @CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.createTeam(user, dto) };
  }

  @Patch('teams/:id')
  @RequirePermissions('chat', 'update')
  @ApiOperation({ summary: 'Rename a team or change its description (organiser only)' })
  async updateTeam(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateChatTeamDto, @CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.updateTeam(user, id, dto) };
  }

  @Post('teams/:id/members')
  @RequirePermissions('chat', 'update')
  @ApiOperation({ summary: 'Add people to a team (organiser only)' })
  async addMembers(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ChatTeamMembersDto, @CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.addMembers(user, id, dto.userIds) };
  }

  @Delete('teams/:id/members/:userId')
  @RequirePermissions('chat', 'read')
  @ApiOperation({ summary: 'Remove someone (organiser) or leave the team (yourself)' })
  async removeMember(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return { success: true, data: await this.service.removeMember(user, id, userId) };
  }

  @Post('teams/:id/owner')
  @RequirePermissions('chat', 'update')
  @ApiOperation({ summary: 'Make another member the organiser (organiser only)' })
  async transferOwner(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ChatTeamOwnerDto, @CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.transferOwner(user, id, dto.userId) };
  }

  @Delete('teams/:id')
  @RequirePermissions('chat', 'delete')
  @ApiOperation({ summary: 'Delete a team and its messages (organiser only)' })
  async deleteTeam(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.deleteTeam(user, id) };
  }

  @Patch('preferences')
  @RequirePermissions('chat', 'read')
  @ApiOperation({ summary: "Update the caller's own chat sound/background/composer preferences" })
  async updatePreferences(@Body() dto: UpdateChatPreferencesDto, @CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.updatePreferences(user, dto) };
  }
}
