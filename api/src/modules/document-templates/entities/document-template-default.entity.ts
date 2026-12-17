import { Column, Entity, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';

/** Which form a bank prints for each document type (one row per type). */
@Entity('document_template_defaults')
@Unique('UQ_document_template_defaults_bank_type', ['bankId', 'documentType'])
export class DocumentTemplateDefaultEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  bankId: string;

  @Column({ type: 'varchar', length: 40 })
  documentType: string;

  @Column({ type: 'uuid' })
  templateId: string;

  @Column({ type: 'uuid', nullable: true })
  updatedById: string | null;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
