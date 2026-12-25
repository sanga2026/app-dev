import {
  Controller,
  Get,
  Param,
  Query,
  Res,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import type { Response } from 'express';
import { DataSource } from 'typeorm';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { ReportsService } from './reports.service';
import {
  renderLoanCertificatePdf,
  renderBalanceConfirmationPdf,
} from './report-pdf.util';
import { CsvColumn } from '../../common/utils/csv-export.util';
import { periodLine, sendTablePdf, PdfColumn, pdfFileName, dateSpan, pdfNameCodes } from '../document-templates/table-pdf';

/** Numbers right-aligned, the rest left. */
const pdfCols = (cols: CsvColumn<any>[]): PdfColumn<any>[] =>
  cols.map((c) => ({ ...c, align: /amount|interest|principal|balance|paid|outstanding|days/i.test(c.header) && !/type|name|number/i.test(c.header) ? 'right' : 'left' }));

/**
 * Bank-wide / branch-wide oversight & compliance reports — L2 (Bank Admin)
 * and L3 (Branch Manager) only, per the already-seeded `reports` permission
 * key (05-system-roles.seed.ts): both get `read`, only Bank Admin/Super
 * Admin/Auditor get `export` — Branch Manager can view every report on
 * screen but not download it, matching the seeded matrix exactly. Distinct
 * from the per-account Statement/Passbook/CSV feature in
 * accounting/accounts.controller.ts (a teller/customer-facing single-account
 * document) — these are bulk, bank/branch-wide documents for a CA/auditor/
 * tax filer, auto-scoped the same way AccountsGlobalController is.
 */
@ApiTags('Reports')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('reports')
export class ReportsController {
  constructor(private readonly svc: ReportsService, private readonly dataSource: DataSource) {}

  /** Branch code for a report's file name, or "all-branches". */
  private async scopeName(branchId?: string): Promise<string> {
    return branchId ? ((await pdfNameCodes(this.dataSource, { branchId })).branch || 'branch') : 'all-branches';
  }

  private interestSummaryColumns(): CsvColumn<any>[] {
    return [
      { header: 'Account Number', value: (r) => r.accountNumber },
      { header: 'Customer Name', value: (r) => r.customerName },
      { header: 'Account Type', value: (r) => r.accountType },
      {
        header: 'Total Interest Credited',
        value: (r) => r.totalInterest.toFixed(2),
      },
      { header: 'Closing Balance', value: (r) => r.closingBalance.toFixed(2) },
    ];
  }

  private loanInterestColumns(): CsvColumn<any>[] {
    return [
      { header: 'Loan Number', value: (r) => r.loanNumber },
      { header: 'Customer Name', value: (r) => r.customerName },
      { header: 'Loan Type', value: (r) => r.loanType },
      { header: 'Interest Paid', value: (r) => r.interestPaid.toFixed(2) },
      { header: 'Principal Paid', value: (r) => r.principalPaid.toFixed(2) },
      {
        header: 'Outstanding Principal',
        value: (r) => r.outstandingPrincipal?.toFixed(2) ?? 'N/A',
      },
      {
        header: 'Outstanding Interest',
        value: (r) => r.outstandingInterest?.toFixed(2) ?? 'N/A',
      },
    ];
  }

  private npaColumns(): CsvColumn<any>[] {
    return [
      { header: 'Loan Number', value: (r) => r.loanNumber },
      { header: 'Customer Name', value: (r) => r.customerName },
      { header: 'Loan Type', value: (r) => r.loanType },
      { header: 'Account Status', value: (r) => r.accountStatus },
      { header: 'Days Overdue', value: (r) => r.daysOverdue },
      {
        header: 'Principal Outstanding',
        value: (r) => r.principalOutstanding.toFixed(2),
      },
      {
        header: 'Interest Outstanding',
        value: (r) => r.interestOutstanding.toFixed(2),
      },
    ];
  }

  // ── Interest Paid Summary (Deposits) ──────────────────────────────────
  @Get('interest-summary')
  @RequirePermissions('reports', 'read')
  @ApiOperation({
    summary:
      'Bulk list of every account with interest credited in the period (Bank Admin/Branch Manager)',
  })
  async getInterestSummary(
    @CurrentUser() user: UserEntity,
    @Query('bankId', new ParseUUIDPipe({ optional: true })) bankId?: string,
    @Query('branchId', new ParseUUIDPipe({ optional: true })) branchId?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const scope = this.svc.resolveScope(user, bankId, branchId);
    const result = await this.svc.getInterestSummary(scope, dateFrom, dateTo);
    return { success: true, ...result };
  }

  @Get('interest-summary/export')
  @RequirePermissions('reports', 'export')
  @ApiOperation({
    summary:
      'Download the Interest Paid Summary as PDF (Bank Admin/Platform Owner/Auditor only)',
  })
  async exportInterestSummary(
    @CurrentUser() user: UserEntity,
    @Res() res: Response,
    @Query('bankId', new ParseUUIDPipe({ optional: true })) bankId?: string,
    @Query('branchId', new ParseUUIDPipe({ optional: true })) branchId?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const scope = this.svc.resolveScope(user, bankId, branchId);
    const { data } = await this.svc.getInterestSummary(scope, dateFrom, dateTo);
    await sendTablePdf(res, pdfFileName('interest-summary', await this.scopeName(scope.branchId), dateSpan(dateFrom, dateTo)), {
      title: 'Interest paid summary',
      subtitle: periodLine(dateFrom, dateTo),
      columns: pdfCols(this.interestSummaryColumns()),
      rows: data,
    });
  }

  // ── Loan Interest Certificate Register ────────────────────────────────
  @Get('loan-interest-summary')
  @RequirePermissions('reports', 'read')
  @ApiOperation({
    summary:
      'Bulk Loan Interest Certificate register for the period (Bank Admin/Branch Manager)',
  })
  async getLoanInterestSummary(
    @CurrentUser() user: UserEntity,
    @Query('bankId', new ParseUUIDPipe({ optional: true })) bankId?: string,
    @Query('branchId', new ParseUUIDPipe({ optional: true })) branchId?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const scope = this.svc.resolveScope(user, bankId, branchId);
    const result = await this.svc.getLoanInterestSummary(
      scope,
      dateFrom,
      dateTo,
    );
    return { success: true, ...result };
  }

  @Get('loan-interest-summary/export')
  @RequirePermissions('reports', 'export')
  @ApiOperation({
    summary:
      'Download the Loan Interest Certificate register as PDF (Bank Admin/Platform Owner/Auditor only)',
  })
  async exportLoanInterestSummary(
    @CurrentUser() user: UserEntity,
    @Res() res: Response,
    @Query('bankId', new ParseUUIDPipe({ optional: true })) bankId?: string,
    @Query('branchId', new ParseUUIDPipe({ optional: true })) branchId?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const scope = this.svc.resolveScope(user, bankId, branchId);
    const { data } = await this.svc.getLoanInterestSummary(
      scope,
      dateFrom,
      dateTo,
    );
    await sendTablePdf(res, pdfFileName('loan-interest-summary', await this.scopeName(scope.branchId), dateSpan(dateFrom, dateTo)), {
      title: 'Loan interest register',
      subtitle: periodLine(dateFrom, dateTo),
      columns: pdfCols(this.loanInterestColumns()),
      rows: data,
    });
  }

  @Get('loan-interest-summary/:loanId/certificate')
  @RequirePermissions('reports', 'export')
  @ApiOperation({
    summary:
      'Single-loan Interest Certificate PDF (Bank Admin/Platform Owner/Auditor only)',
  })
  async getLoanCertificate(
    @Param('loanId', ParseUUIDPipe) loanId: string,
    @CurrentUser() user: UserEntity,
    @Res() res: Response,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const { loan, account, interestPaid, principalPaid } =
      await this.svc.getLoanCertificateData(loanId, user, dateFrom, dateTo);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${pdfFileName('loan-interest-certificate', loan.loanNumber ?? loanId, dateSpan(dateFrom, dateTo))}"`,
    );
    renderLoanCertificatePdf(res, {
      bank: account.bank,
      branch: account.branch,
      customer: loan.customer,
      loan,
      account,
      interestPaid,
      principalPaid,
      dateFrom,
      dateTo,
    });
  }

  // ── NPA / Overdue Loans Report ─────────────────────────────────────────
  @Get('npa')
  @RequirePermissions('reports', 'read')
  @ApiOperation({
    summary:
      'Point-in-time NPA/overdue loans register (Bank Admin/Branch Manager)',
  })
  async getNpaReport(
    @CurrentUser() user: UserEntity,
    @Query('bankId', new ParseUUIDPipe({ optional: true })) bankId?: string,
    @Query('branchId', new ParseUUIDPipe({ optional: true })) branchId?: string,
  ) {
    const scope = this.svc.resolveScope(user, bankId, branchId);
    const result = await this.svc.getNpaReport(scope);
    return { success: true, ...result };
  }

  @Get('npa/export')
  @RequirePermissions('reports', 'export')
  @ApiOperation({
    summary:
      'Download the NPA/Overdue register as PDF (Bank Admin/Platform Owner/Auditor only)',
  })
  async exportNpaReport(
    @CurrentUser() user: UserEntity,
    @Res() res: Response,
    @Query('bankId', new ParseUUIDPipe({ optional: true })) bankId?: string,
    @Query('branchId', new ParseUUIDPipe({ optional: true })) branchId?: string,
  ) {
    const scope = this.svc.resolveScope(user, bankId, branchId);
    const { data } = await this.svc.getNpaReport(scope);
    await sendTablePdf(res, pdfFileName('npa-overdue-loans', await this.scopeName(scope.branchId), dateSpan()), {
      title: 'NPA / overdue loans',
      columns: pdfCols(this.npaColumns()),
      rows: data,
    });
  }

  // ── Balance Confirmation Certificate ──────────────────────────────────
  @Get('balance-confirmation')
  @RequirePermissions('reports', 'export')
  @ApiOperation({
    summary:
      'Single-account Balance Confirmation Certificate PDF, as of a given date (Bank Admin/Platform Owner/Auditor only)',
  })
  async getBalanceConfirmation(
    @CurrentUser() user: UserEntity,
    @Res() res: Response,
    @Query('accountId', ParseUUIDPipe) accountId: string,
    @Query('asOfDate') asOfDate: string,
  ) {
    const scope = this.svc.resolveScope(user);
    const {
      account,
      asOfDate: resolvedDate,
      balance,
    } = await this.svc.getBalanceConfirmationData(
      accountId,
      asOfDate,
      scope,
      user,
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${pdfFileName('balance-confirmation', account.accountNumber, 'as-on', String(asOfDate ?? '').slice(0, 10))}"`,
    );
    renderBalanceConfirmationPdf(res, {
      bank: account.bank,
      branch: account.branch,
      customer: account.customer,
      account,
      asOfDate: resolvedDate,
      balance,
    });
  }
}
