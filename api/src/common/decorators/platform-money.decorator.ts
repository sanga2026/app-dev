import { SetMetadata } from '@nestjs/common';

export const PLATFORM_MONEY_KEY = 'platform_money';

/**
 * Marks a route that shows or changes money: bills, payments, refunds,
 * revenue. For platform users (no bank, no branch) the guard also requires
 * the `platform-billing` permission, so Platform Support can open a bank
 * but never its bills or the platform's takings. Bank and branch users are
 * not affected: they keep reaching their own bills through their usual
 * permission.
 */
export const PlatformMoney = (action: 'read' | 'update' = 'read') =>
  SetMetadata(PLATFORM_MONEY_KEY, action);
