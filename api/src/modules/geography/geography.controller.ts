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
import { GeographyService } from './geography.service';
import {
  CreateCountryDto,
  UpdateCountryDto,
  CreateStateDto,
  UpdateStateDto,
  CreateTownDto,
  UpdateTownDto,
  CreateVillageDto,
  UpdateVillageDto,
} from './dto/geography.dto';

@ApiTags('Geography')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('geography')
export class GeographyController {
  constructor(private readonly service: GeographyService) {}

  // ─── COUNTRIES ───────────────────────────────────────────────────────────────

  @Get('countries')
  @RequirePermissions('geography', 'read')
  @ApiOperation({ summary: 'List all countries' })
  @ApiQuery({ name: 'activeOnly', required: false, type: Boolean })
  getCountries(@Query('activeOnly') activeOnly?: string) {
    return this.service.findAllCountries(activeOnly === 'true');
  }

  @Get('countries/:code')
  @RequirePermissions('geography', 'read')
  getCountry(@Param('code') code: string) {
    return this.service.findCountry(code);
  }

  @Post('countries')
  @RequirePermissions('geography', 'create')
  @ApiOperation({ summary: 'Create country' })
  createCountry(@Body() dto: CreateCountryDto) {
    return this.service.createCountry(dto);
  }

  @Patch('countries/:code')
  @RequirePermissions('geography', 'update')
  updateCountry(@Param('code') code: string, @Body() dto: UpdateCountryDto) {
    return this.service.updateCountry(code, dto);
  }

  // ─── STATES ──────────────────────────────────────────────────────────────────

  @Get('countries/:countryCode/states')
  @RequirePermissions('geography', 'read')
  @ApiOperation({ summary: 'List states for a country' })
  @ApiQuery({ name: 'activeOnly', required: false, type: Boolean })
  getStates(
    @Param('countryCode') countryCode: string,
    @Query('activeOnly') activeOnly?: string,
  ) {
    return this.service.findStates(countryCode, activeOnly === 'true');
  }

  @Get('states/:id')
  @RequirePermissions('geography', 'read')
  getState(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.findState(id);
  }

  @Post('countries/:countryCode/states')
  @RequirePermissions('geography', 'create')
  createState(
    @Param('countryCode') countryCode: string,
    @Body() dto: CreateStateDto,
  ) {
    return this.service.createState(countryCode, dto);
  }

  @Patch('states/:id')
  @RequirePermissions('geography', 'update')
  updateState(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStateDto,
  ) {
    return this.service.updateState(id, dto);
  }

  // ─── TOWNS ───────────────────────────────────────────────────────────────────

  @Get('states/:stateId/towns')
  @RequirePermissions('geography', 'read')
  @ApiOperation({ summary: 'List towns for a state' })
  @ApiQuery({ name: 'activeOnly', required: false, type: Boolean })
  getTowns(
    @Param('stateId', ParseUUIDPipe) stateId: string,
    @Query('activeOnly') activeOnly?: string,
  ) {
    return this.service.findTowns(stateId, activeOnly === 'true');
  }

  @Post('states/:stateId/towns')
  @RequirePermissions('geography', 'create')
  createTown(
    @Param('stateId', ParseUUIDPipe) stateId: string,
    @Body() dto: CreateTownDto,
  ) {
    return this.service.createTown(stateId, dto);
  }

  @Patch('towns/:id')
  @RequirePermissions('geography', 'update')
  updateTown(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTownDto,
  ) {
    return this.service.updateTown(id, dto);
  }

  // ─── VILLAGES ────────────────────────────────────────────────────────────────

  @Get('towns/:townId/villages')
  @RequirePermissions('geography', 'read')
  @ApiOperation({ summary: 'List villages for a town' })
  @ApiQuery({ name: 'activeOnly', required: false, type: Boolean })
  getVillages(
    @Param('townId', ParseUUIDPipe) townId: string,
    @Query('activeOnly') activeOnly?: string,
  ) {
    return this.service.findVillages(townId, activeOnly === 'true');
  }

  @Post('towns/:townId/villages')
  @RequirePermissions('geography', 'create')
  createVillage(
    @Param('townId', ParseUUIDPipe) townId: string,
    @Body() dto: CreateVillageDto,
  ) {
    return this.service.createVillage(townId, dto);
  }

  @Patch('villages/:id')
  @RequirePermissions('geography', 'update')
  updateVillage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVillageDto,
  ) {
    return this.service.updateVillage(id, dto);
  }

  @Delete('countries/:code')
  @RequirePermissions('geography', 'delete')
  removeCountry(@Param('code') code: string) {
    return this.service.removeCountry(code);
  }

  @Delete('states/:id')
  @RequirePermissions('geography', 'delete')
  removeState(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.removeState(id);
  }

  @Delete('towns/:id')
  @RequirePermissions('geography', 'delete')
  removeTown(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.removeTown(id);
  }

  @Delete('villages/:id')
  @RequirePermissions('geography', 'delete')
  removeVillage(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.removeVillage(id);
  }
}
