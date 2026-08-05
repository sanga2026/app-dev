import {
  Controller,
  Get,
  Query,
  UseGuards,
  DefaultValuePipe,
  ParseIntPipe,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { CustomersService } from './customers.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';

/**
 * A KYC approver's task queue — kept as its own top-level controller (rather than
 * nested under banks/:bankId/branches/:branchId/customers) since a query here
 * spans whichever branch(es) the requester is a configured approver for, not one
 * specific branch. Mirrors MakerCheckerController's /maker-checker/my-tasks.
 */
@ApiTags('Customer KYC Tasks')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('customers')
export class CustomerTasksController {
  constructor(private readonly customersService: CustomersService) {}

  @Get('my-kyc-tasks')
  @RequirePermissions('customers', 'read')
  @ApiOperation({
    summary:
      "Fetch the current user's KYC approver queue: pending customers awaiting their review, plus their own verify/reject history",
  })
  async getMyKycTasks(
    @Query('status') status: string,
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('search') search?: string,
  ) {
    return await this.customersService.getMyKycTasks(
      user,
      status,
      limit,
      offset,
      search,
    );
  }
}
