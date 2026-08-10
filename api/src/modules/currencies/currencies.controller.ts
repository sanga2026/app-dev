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
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrenciesService } from './currencies.service';
import { CreateCurrencyDto, UpdateCurrencyDto } from './dto/currency.dto';

@ApiTags('Currencies')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('currencies')
export class CurrenciesController {
  constructor(private readonly service: CurrenciesService) {}

  @Get()
  @RequirePermissions('currencies', 'read')
  @ApiOperation({ summary: 'List all currencies' })
  @ApiQuery({ name: 'activeOnly', required: false, type: Boolean })
  findAll(@Query('activeOnly') activeOnly?: string) {
    return this.service.findAll(activeOnly === 'true');
  }

  @Get(':code')
  @RequirePermissions('currencies', 'read')
  @ApiOperation({ summary: 'Get currency by code' })
  findOne(@Param('code') code: string) {
    return this.service.findOne(code);
  }

  @Post()
  @RequirePermissions('currencies', 'create')
  @ApiOperation({ summary: 'Create currency' })
  create(@Body() dto: CreateCurrencyDto) {
    return this.service.create(dto);
  }

  @Patch(':code')
  @RequirePermissions('currencies', 'update')
  @ApiOperation({ summary: 'Update currency' })
  update(@Param('code') code: string, @Body() dto: UpdateCurrencyDto) {
    return this.service.update(code, dto);
  }

  @Patch(':code/status')
  @RequirePermissions('currencies', 'update')
  @ApiOperation({ summary: 'Toggle currency active status' })
  toggleStatus(@Param('code') code: string) {
    return this.service.toggleStatus(code);
  }

  @Delete(':code/labels/:langCode')
  @RequirePermissions('currencies', 'update')
  @ApiOperation({ summary: "Remove one language's name from a currency, leaving the others untouched" })
  removeLabel(@Param('code') code: string, @Param('langCode') langCode: string) {
    return this.service.removeLabel(code, langCode);
  }

  @Delete(':code')
  @RequirePermissions('currencies', 'delete')
  @ApiOperation({ summary: 'Delete currency' })
  remove(@Param('code') code: string) {
    return this.service.remove(code);
  }
}
