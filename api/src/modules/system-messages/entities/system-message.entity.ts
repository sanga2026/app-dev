import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { UserEntity } from '../../users/entities/user.entity';

/**
 * Groups messages in the admin UI's category filter and gives an operator a
 * rough sense of where a code is thrown from — purely organizational, no
 * code branches on it (the `category` column is plain varchar, not a DB
 * enum, so a future module never needs a migration to get its own
 * category). One category per NestJS module/table is the segregation this
 * mirrors — a message's category should always match the module its throw
 * site lives in, the same way SAP message classes map to functional areas.
 * Free-text/custom categories an admin adds later are allowed too; this is
 * just the seeded starting set, kept in sync with api/src/modules/*.
 */
export enum SystemMessageCategory {
  VALIDATION = 'VALIDATION',
  AUTH = 'AUTH',
  USERS = 'USERS',
  ROLES = 'ROLES',
  BANKS = 'BANKS',
  BRANCHES = 'BRANCHES',
  CUSTOMERS = 'CUSTOMERS',
  ACCOUNTS = 'ACCOUNTS',
  LOANS = 'LOANS',
  ACCOUNT_PRODUCTS = 'ACCOUNT_PRODUCTS',
  TICKETS = 'TICKETS',
  CHAT = 'CHAT',
  NOTIFICATIONS = 'NOTIFICATIONS',
  SUPPORT_ACCESS = 'SUPPORT_ACCESS',
  GEOGRAPHY = 'GEOGRAPHY',
  CURRENCIES = 'CURRENCIES',
  MASTER_DATA = 'MASTER_DATA',
  REFERENCE_DATA = 'REFERENCE_DATA',
  CUSTOM_FIELDS = 'CUSTOM_FIELDS',
  NUMBER_RANGES = 'NUMBER_RANGES',
  RECORD_LOCKS = 'RECORD_LOCKS',
  BILLING = 'BILLING',
  SUBSCRIPTION_PLANS = 'SUBSCRIPTION_PLANS',
  PROMOTIONS = 'PROMOTIONS',
  FEATURE_ACCESS = 'FEATURE_ACCESS',
  GLOBAL_SETTINGS = 'GLOBAL_SETTINGS',
  REPORTS = 'REPORTS',
  SYSTEM_JOBS = 'SYSTEM_JOBS',
  SYSTEM_LOGS = 'SYSTEM_LOGS',
  UPLOADS = 'UPLOADS',
  SYSTEM = 'SYSTEM',
}

/**
 * SAP-message-class-style, DB-managed, multi-language catalog for every
 * string the API GENERATES itself (DTO validation errors, business-rule
 * exceptions) — the backend counterpart to the frontend's ngx-translate
 * catalog, which already handles every STATIC UI string. Neither replaces
 * the other: a screen's own labels/buttons stay in portal/public/assets/
 * i18n/*.json (never touch the API at all), while anything the API decides
 * to SAY at runtime (an error, a validation message) is looked up here by
 * `code` and resolved to the caller's language — see SystemMessageService.
 * translate() and the language-aware exception filter that calls it.
 *
 * `code` is the stable identifier call sites reference (e.g.
 * 'VALIDATION.isNotEmpty', 'SUPPORT_ACCESS.DUPLICATE_PENDING') — renaming it
 * would silently break every throw site still using the old code (falls
 * back to whatever fallback text that call site passed), so the admin UI
 * only lets an operator edit category/texts/description, never the code
 * itself, once a message exists (mirrors ReferenceListEntryEntity.value's
 * identical immutability reasoning).
 */
@Entity('system_messages')
export class SystemMessageEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 100 })
  code: string;

  @Index()
  @Column({ type: 'varchar', length: 50 })
  category: string;

  // SAP-message-class-style display number, auto-assigned sequentially
  // WITHIN its category at creation time (e.g. the 3rd AUTH message ever
  // created gets 3, shown in the admin UI as "AUTH-003") — never reused,
  // never editable. Purely a scannable reference for an admin browsing the
  // catalog; `code` (not this) is what call sites actually reference, since
  // a number alone carries no meaning in application code.
  @Column({ type: 'int', name: 'message_number' })
  messageNumber: number;

  // Map of platform-language code -> text, e.g. { en: "{field} is
  // required.", kn: "{field} ಅಗತ್ಯವಿದೆ." }. `{placeholder}` tokens are
  // substituted by SystemMessageService.translate()'s caller-supplied
  // params — plain string replace, not a templating engine, since every
  // param this app ever interpolates is already-safe display text (a field
  // name, a bank name, a count), never raw user HTML. Always carries at
  // least the platform's default language's key, enforced in the DTO/
  // service (not the DB) — same reasoning as ReferenceListEntryEntity.labels.
  @Column({ type: 'jsonb' })
  texts: Record<string, string>;

  // Internal note for whoever's editing this catalog — where/when this
  // message fires, what {placeholders} it expects. Never shown to an end user.
  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  // Platform-seeded infrastructure messages (the generic VALIDATION.* set
  // every DTO's class-validator errors resolve through) — blocks deletion
  // regardless of whether a specific call site still references it, since
  // there's no reliable way to grep every decorator across the codebase for
  // "is this constraint type still in use somewhere." Renaming texts is
  // still allowed; only removal is blocked. Mirrors ReferenceListEntryEntity
  // .isProtected's identical reasoning.
  @Column({ type: 'boolean', name: 'is_system', default: false })
  isSystem: boolean;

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
