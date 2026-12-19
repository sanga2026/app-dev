import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/** Who an article is written for; the list shows each user only what fits them. */
export const HELP_AUDIENCES = ['ALL', 'PLATFORM', 'BANK', 'BRANCH'] as const;
export type HelpAudience = (typeof HELP_AUDIENCES)[number];

/** Fixed categories so the Help page can group and translate them. */
export const HELP_CATEGORIES = [
  'GETTING_STARTED', 'CUSTOMERS', 'ACCOUNTS', 'LOANS', 'LEDGER', 'REPORTS',
  'COMMUNICATION', 'OFFLINE', 'ADMIN', 'PLATFORM', 'SECURITY', 'BANK',
] as const;
export type HelpCategory = (typeof HELP_CATEGORIES)[number];

/** One help article. Text fields are per language: { en, kn, hi }. */
@Entity('help_articles')
@Index('IDX_help_articles_bank_category', ['bankId', 'category'])
export class HelpArticleEntity {
  @PrimaryGeneratedColumn('uuid') id: string;

  /** NULL = a standard article from the platform; otherwise the bank's own. */
  @Column({ type: 'uuid', nullable: true }) bankId: string | null;

  @Column({ type: 'varchar', length: 80 }) slug: string;
  @Column({ type: 'varchar', length: 40 }) category: string;
  @Column({ type: 'varchar', length: 20, default: 'ALL' }) audience: string;
  @Column({ type: 'jsonb' }) title: Record<string, string>;
  @Column({ type: 'jsonb', default: {} }) summary: Record<string, string>;
  /** Markdown per language. A language with no text falls back to English. */
  @Column({ type: 'jsonb', default: {} }) body: Record<string, string>;
  @Column({ type: 'varchar', length: 300, nullable: true }) tags: string | null;
  @Column({ type: 'int', default: 100 }) sortOrder: number;
  @Column({ type: 'boolean', default: true }) isPublished: boolean;
  @Column({ type: 'uuid', nullable: true }) createdById: string | null;
  @Column({ type: 'uuid', nullable: true }) updatedById: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}
