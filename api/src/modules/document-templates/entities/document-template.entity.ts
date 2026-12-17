import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { DocumentLayout } from '../document-layout';

/**
 * A printable bank form — passbook, statement, certificate, letter.
 *
 * bankId NULL = a standard form delivered by the platform. Banks can read
 * and print standard forms but never change them (Tier C row-level
 * security); to change one they copy it (copiedFromId) and edit the copy, or
 * start from scratch. Which form each page prints is chosen per bank in
 * DocumentTemplateDefaultEntity; with no choice made, the standard form
 * marked isDefault prints.
 */
@Entity('document_templates')
@Index('IDX_document_templates_bank_type', ['bankId', 'documentType'])
export class DocumentTemplateEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', nullable: true })
  bankId: string | null;

  /** Stable code for standard forms (seed key); null for bank-made forms. */
  @Column({ type: 'varchar', length: 60, nullable: true })
  code: string | null;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  description: string | null;

  @Column({ type: 'varchar', length: 40 })
  documentType: string;

  /** Standard form that prints when a bank has not chosen its own. */
  @Column({ type: 'boolean', default: false })
  isDefault: boolean;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'jsonb' })
  layout: DocumentLayout;

  @Column({ type: 'uuid', nullable: true })
  copiedFromId: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @Column({ type: 'uuid', nullable: true })
  updatedById: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
