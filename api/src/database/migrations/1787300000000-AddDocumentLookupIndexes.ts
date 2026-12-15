import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Documents are no longer public files: every download finds the record
 * that owns it (DocumentsController) by containment on its jsonb documents /
 * attachments array. These GIN indexes keep that lookup an index probe
 * instead of a scan of every customer and loan.
 */
export class AddDocumentLookupIndexes1787300000000 implements MigrationInterface {
  name = 'AddDocumentLookupIndexes1787300000000';

  private readonly targets: [string, string, string][] = [
    ['IDX_customers_documents_gin', 'customers', 'documents'],
    ['IDX_loan_applications_documents_gin', 'loan_applications', 'documents'],
    ['IDX_support_tickets_attachments_gin', 'support_tickets', 'attachments'],
    ['IDX_support_ticket_comments_attachments_gin', 'support_ticket_comments', 'attachments'],
    ['IDX_chat_messages_attachments_gin', 'chat_messages', 'attachments'],
  ];

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [name, table, column] of this.targets) {
      await queryRunner.query(
        `CREATE INDEX IF NOT EXISTS "${name}" ON "${table}" USING gin ("${column}" jsonb_path_ops)`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const [name] of this.targets) {
      await queryRunner.query(`DROP INDEX IF EXISTS "${name}"`);
    }
  }
}
