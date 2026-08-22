// src/modules/global-settings/global-settings.controller.ts

import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { GlobalSettingsService } from './global-settings.service';
import { CreateSettingDto, UpdateSettingDto } from './dto/global-setting.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { codedMessage } from '../../common/utils/coded-message.util';

@Controller('global-settings')
export class GlobalSettingsController {
  constructor(private readonly settingsService: GlobalSettingsService) {}

  // 🌐 1. PUBLIC GET (Open to Angular App Initializer)
  @Get()
  async getAllSettings() {
    const settings = await this.settingsService.getAllSettings();
    return {
      success: true,
      ...codedMessage('GLOBAL_SETTINGS.RETRIEVED', 'Global settings retrieved successfully.'),
      data: settings,
    };
  }

  // 🛡️ 2. SECURE POST (Platform Owner Only)
  @Post()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('global-settings', 'create')
  @HttpCode(HttpStatus.CREATED)
  async createSetting(
    @Body() dto: CreateSettingDto,
    @CurrentUser() admin: UserEntity,
  ) {
    dto.key = dto.key.toUpperCase().trim();
    const newSetting = await this.settingsService.createSetting(dto, admin.id);

    return {
      success: true,
      ...codedMessage('GLOBAL_SETTINGS.CREATED', `Setting '${newSetting.key}' created successfully.`, { key: newSetting.key }),
      data: newSetting,
    };
  }

  // 🛡️ 3. SECURE PATCH (Platform Owner Only)
  @Patch(':key') // 👈 Changed from ':id' back to ':key' to match the Param
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('global-settings', 'update')
  async updateSetting(
    @Param('key') key: string, // 👈 Now this will correctly map to the URL
    @Body() dto: UpdateSettingDto,
    @CurrentUser() admin: UserEntity,
  ) {
    const sanitizedKey = key.toUpperCase().trim();

    const updatedSetting = await this.settingsService.updateSetting(
      sanitizedKey,
      dto,
      admin.id,
    );

    return {
      success: true,
      ...codedMessage('GLOBAL_SETTINGS.UPDATED', `Setting '${sanitizedKey}' updated successfully.`, { key: sanitizedKey }),
      data: updatedSetting,
    };
  }
}
