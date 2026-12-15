import {
  Controller, Post, Get, Body, UseGuards, HttpCode, HttpStatus, Query, ParseUUIDPipe,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { TransliterationService } from './transliteration.service';
import { SuggestTransliterationDto } from './dto/suggest-transliteration.dto';

/**
 * The typing aid's server side.
 *
 * Both routes reuse the `customers` permissions rather than introducing a new
 * matrix resource, the same choice BanksController documents for its billing
 * routes: the permission matrix UI models four actions per resource, and a
 * one-off "use" action would break that uniformity for a route that is not a
 * business operation at all. `customers.read` is the honest gate — this only
 * ever converts what a person is typing into a member record, so anyone
 * already entitled to see member names may use it.
 *
 * What actually protects the member data is not the permission but the
 * branch's own engine choice AND the bank's TransliterationMode, both checked
 * inside the service.
 */
@ApiTags('Transliteration')
@ApiBearerAuth()
@Controller('transliteration')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class TransliterationController {
  constructor(private readonly transliteration: TransliterationService) {}

  /**
   * How names are captured on a branch's forms: the branch manager's language
   * and engine, plus whether the bank lets Google be used. `branchId` is the
   * branch whose record is being typed; omitted, it is the caller's own.
   * Cheap and read-only; the portal caches it per branch.
   */
  @Get('config')
  @RequirePermissions('customers', 'read')
  async config(
    @CurrentUser() user: UserEntity,
    @Query('branchId', new ParseUUIDPipe({ optional: true })) branchId?: string,
  ) {
    return await this.transliteration.configFor(user, branchId);
  }

  /**
   * One word, read in the target script.
   *
   * Rate-limited well below the global ceiling because this fires while
   * someone types: a debounce bug in the portal should cost a few refusals,
   * not a flood of outbound requests carrying member names.
   */
  @Post('suggest')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('customers', 'read')
  @Throttle({ global: { limit: 40, ttl: 60000 } })
  async suggest(
    @CurrentUser() user: UserEntity,
    @Body() dto: SuggestTransliterationDto,
  ) {
    const text = await this.transliteration.suggest(user, dto.text, dto.script, dto.branchId);
    // null is an ordinary answer meaning "keep the offline result".
    return { text };
  }
}
