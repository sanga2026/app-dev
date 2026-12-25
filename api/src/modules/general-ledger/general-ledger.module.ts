import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GlGroupEntity } from './entities/gl-group.entity';
import { GlAccountEntity } from './entities/gl-account.entity';
import { JournalEntryEntity } from './entities/journal-entry.entity';
import { JournalLineEntity } from './entities/journal-line.entity';
import { LedgerPeriodCloseEntity } from './entities/ledger-period-close.entity';
import { VoucherRequestEntity } from './entities/voucher-request.entity';
import { GlDailyBalanceEntity } from './entities/gl-daily-balance.entity';
import { VoucherApproverEntity } from './entities/voucher-approver.entity';
import { GlCounterpartyEntity } from './entities/gl-counterparty.entity';
import { BankEntity } from '../banks/entities/bank.entity';
import { UserEntity } from '../users/entities/user.entity';
import { RoleEntity } from '../access-control/entities/role.entity';
import { AccountEntity } from '../accounting/entities/account.entity';
import { GeneralLedgerService } from './general-ledger.service';
import { LedgerReportsService } from './ledger-reports.service';
import { JournalService } from './journal.service';
import { CashBankService } from './cash-bank.service';
import { LedgerPostingService } from './ledger-posting.service';
import { PeriodCloseService } from './period-close.service';
import { VoucherApprovalService } from './voucher-approval.service';
import { LedgerSchedulesService } from './ledger-schedules.service';
import { VoucherApproverService } from './voucher-approver.service';
import { GlCounterpartyService } from './gl-counterparty.service';
import { GlCatalogueService } from './gl-catalogue.service';
import { GlHeadRequestService } from './gl-head-request.service';
import { GlHeadRequestEntity } from './entities/gl-head-request.entity';
import { GlCatalogueController } from './gl-catalogue.controller';
import { GlCatalogueGroupEntity } from './entities/gl-catalogue-group.entity';
import { GlCatalogueHeadEntity } from './entities/gl-catalogue-head.entity';
import { GlCatalogueAdoptionEntity } from './entities/gl-catalogue-adoption.entity';
import { GlobalSettingEntity } from '../global-settings/entities/global-setting.entity';
import { PlatformLanguageModule } from '../platform-languages/platform-language.module';
import { GeneralLedgerController } from './general-ledger.controller';
import { VoucherApproverController } from './voucher-approver.controller';
import { GlCounterpartyController } from './gl-counterparty.controller';
import { BackdatedPostingService } from '../accounting/backdated-posting.service';
import { LedgerAdjustmentEntity } from './entities/ledger-adjustment.entity';
import { LedgerAdjustmentApproverEntity } from './entities/ledger-adjustment-approver.entity';
import { LedgerAdjustmentService } from './ledger-adjustment.service';
import { LedgerAdjustmentController } from './ledger-adjustment.controller';

/**
 * JournalService is exported because the posting paths that produce entries
 * — disbursement, settlement, the interest job, transfers — live in other
 * modules and must write their ledger entry inside their own transaction.
 * Importing this module is how they get that, and it is why a customer
 * posting and its ledger entry can never commit apart.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      GlGroupEntity,
      GlAccountEntity,
      JournalEntryEntity,
      JournalLineEntity,
      LedgerPeriodCloseEntity,
      VoucherRequestEntity,
      GlDailyBalanceEntity,
      VoucherApproverEntity,
      GlCounterpartyEntity,
      GlHeadRequestEntity,
      GlCatalogueGroupEntity,
      GlCatalogueAdoptionEntity,
      GlCatalogueHeadEntity,
      GlobalSettingEntity,
      BankEntity,
      AccountEntity,
      UserEntity,
      RoleEntity,
      LedgerAdjustmentEntity,
      LedgerAdjustmentApproverEntity,
    ]),
    // Vouchers tell their approvers they are waiting, and tell the maker how
    // it went — same inbox loans and KYC already use.
    NotificationsModule,
    // The catalogue validates that a name exists in the platform's DEFAULT
    // language before saving it, which is the only slot anything depends on.
    PlatformLanguageModule,
  ],
  controllers: [GeneralLedgerController, VoucherApproverController, GlCounterpartyController, GlCatalogueController, LedgerAdjustmentController],
  providers: [CashBankService, GeneralLedgerService, LedgerReportsService, JournalService, LedgerPostingService, PeriodCloseService, VoucherApprovalService, LedgerSchedulesService, VoucherApproverService, GlCounterpartyService, GlCatalogueService, GlHeadRequestService, BackdatedPostingService, LedgerAdjustmentService],
  exports: [JournalService, LedgerPostingService, GeneralLedgerService, GlCatalogueService, GlCounterpartyService, BackdatedPostingService, LedgerReportsService, CashBankService, LedgerAdjustmentService, LedgerSchedulesService, VoucherApprovalService, PeriodCloseService],
})
export class GeneralLedgerModule {}
