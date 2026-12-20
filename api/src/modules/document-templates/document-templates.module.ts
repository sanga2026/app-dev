import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DocumentTemplateEntity } from './entities/document-template.entity';
import { DocumentTemplateDefaultEntity } from './entities/document-template-default.entity';
import { AccountEntity } from '../accounting/entities/account.entity';
import { TransactionEntity } from '../accounting/entities/transaction.entity';
import { CustomerEntity } from '../customers/entities/customer.entity';
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import { BankEntity } from '../banks/entities/bank.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { AccountProductEntity } from '../account-products/entities/account-product.entity';
import { CustomFieldDefinitionEntity } from '../custom-fields/entities/custom-field-definition.entity';
import { DocumentTemplatesService } from './document-templates.service';
import { DocumentContextService } from './document-context.service';
import { DocumentTemplatesController, DocumentsController, LedgerDocumentsController, InvoiceDocumentsController } from './document-templates.controller';
import { GeneralLedgerModule } from '../general-ledger/general-ledger.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      DocumentTemplateEntity,
      DocumentTemplateDefaultEntity,
      AccountEntity,
      TransactionEntity,
      CustomerEntity,
      LoanApplicationEntity,
      BankEntity,
      BranchEntity,
      AccountProductEntity,
      CustomFieldDefinitionEntity,
    ]),
    // The ledger reports print through the same forms.
    GeneralLedgerModule,
  ],
  controllers: [DocumentTemplatesController, DocumentsController, LedgerDocumentsController, InvoiceDocumentsController],
  providers: [DocumentTemplatesService, DocumentContextService],
  exports: [DocumentTemplatesService],
})
export class DocumentTemplatesModule {}
