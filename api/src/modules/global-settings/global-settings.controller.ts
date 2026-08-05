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
  HttpStatus
} from '@nestjs/common';
import { GlobalSettingsService } from './global-settings.service';
import { CreateSettingDto, UpdateSettingDto } from './dto/global-setting.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';

@Controller('global-settings')
export class GlobalSettingsController {
  constructor(private readonly settingsService: GlobalSettingsService) {}

  // 🌐 1. PUBLIC GET (Open to Angular App Initializer)
  @Get()
  async getAllSettings() {
    const settings = await this.settingsService.getAllSettings();
    return {
      success: true,
      message: 'Global settings retrieved successfully.',
      data: settings,
    };
  }

  // 🛡️ 2. SECURE POST (Super Admin Only)
  @Post()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('global-settings', 'create')
  @HttpCode(HttpStatus.CREATED)
  async createSetting(
    @Body() dto: CreateSettingDto,
    @CurrentUser() admin: UserEntity,
  ) {
    console.log('\n👉 [HTTP POST] /global-settings hit! Controller reached.');
    console.log(`👉 [PAYLOAD] Key: ${dto.key}, Admin: ${admin?.email}\n`);

    dto.key = dto.key.toUpperCase().trim();
    const newSetting = await this.settingsService.createSetting(dto, admin.id);

    return {
      success: true,
      message: `Setting '${newSetting.key}' created successfully.`,
      data: newSetting,
    };
  }

  // 🛡️ 3. SECURE PATCH (Super Admin Only)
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
      admin.id
    );

    return {
      success: true,
      message: `Setting '${sanitizedKey}' updated successfully.`,
      data: updatedSetting,
    };
  }
}