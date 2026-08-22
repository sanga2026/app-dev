import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
  Unique,
} from 'typeorm';
import { UserEntity } from '../../users/entities/user.entity';

/**
 * Every list key this table currently serves. `value` is the literal string
 * stored on the real column it backs (e.g. TicketEntity.category) — renaming
 * a `value` here would silently orphan every existing row already using the
 * old string, so the admin UI only ever lets an operator rename the LABEL,
 * never the value, for an entry already in use (see
 * ReferenceListService.assertSafeToDelete()/rename guard).
 *
 * Deliberately excludes any list where code branches on the specific value
 * (ticket status/priority, account status/type, loan type/status, KYC
 * status, transaction channel, interest payout/compounding frequency,
 * penalty charge type — see the 2026-08 dropdown audit) — those stay fixed
 * enums in code; only their display labels are meant to be centrally i18n'd,
 * not managed here.
 */
export enum ReferenceListKey {
  TICKET_CATEGORY = 'TICKET_CATEGORY',
  BANK_CATEGORY = 'BANK_CATEGORY',
  CUSTOMER_CATEGORY = 'CUSTOMER_CATEGORY',
  GENDER = 'GENDER',
  MARITAL_STATUS = 'MARITAL_STATUS',
  BRANCH_TYPE = 'BRANCH_TYPE',
  OCCUPATION = 'OCCUPATION',
}

@Entity('reference_list_entries')
@Unique('UQ_REFLIST_KEY_VALUE', ['listKey', 'value'])
export class ReferenceListEntryEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'enum', enum: ReferenceListKey, name: 'list_key' })
  listKey: ReferenceListKey;

  // The literal string persisted on the real business column (e.g.
  // "TECHNICAL_ISSUE" on TicketEntity.category). Immutable once any row
  // exists with this value — see the class doc comment.
  @Column({ type: 'varchar', length: 50 })
  value: string;

  // Map of platform-language code -> label, e.g. { "en": "Technical Issue",
  // "kn": "ತಾಂತ್ರಿಕ ಸಮಸ್ಯೆ" }. Always carries at least the platform's default
  // language's key (enforced in the DTO/service, not the DB) — every other
  // language is optional, so a new entry doesn't have to be translated into
  // every supported language before it can be saved. Adding a new platform
  // language (see PlatformLanguageEntity) never requires a migration here:
  // existing entries simply have no key for it until an admin fills one in,
  // and label resolution falls back to the default language's key.
  @Column({ type: 'jsonb' })
  labels: Record<string, string>;

  @Column({ type: 'int', name: 'display_order', default: 0 })
  displayOrder: number;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  // Reserved sentinel values a service quietly depends on existing (e.g. a
  // generic "OTHER" catch-all some form always needs) — blocks deletion
  // regardless of live usage. Renaming the label is still allowed.
  @Column({ type: 'boolean', name: 'is_protected', default: false })
  isProtected: boolean;

  @Column({ type: 'uuid', nullable: true, name: 'created_by' })
  createdBy: string;

  @Column({ type: 'uuid', nullable: true, name: 'updated_by' })
  updatedBy: string;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'created_by' })
  creator: UserEntity;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'updated_by' })
  updater: UserEntity;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
