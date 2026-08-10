import {
  Entity,
  Column,
  PrimaryColumn,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { UserEntity } from '../../users/entities/user.entity';

/**
 * The platform's supported UI languages — drives the app's language switcher
 * (Profile > Language) AND which label a `ReferenceListEntryEntity.labels`
 * map is expected to carry. Adding a language here is a data change, not a
 * code change: it does NOT by itself provide translations for the app's own
 * static UI strings (those still need a matching `public/assets/i18n/
 * {code}.json` file shipped in a release) — but every reference-data
 * dropdown value immediately gains an editable label slot for it, and the
 * Profile language picker immediately offers it, with zero further
 * deployment once that JSON file exists.
 */
@Entity('platform_languages')
export class PlatformLanguageEntity {
  // The ngx-translate lang code (e.g. 'en', 'kn', 'hi') — also the JSON
  // filename under public/assets/i18n/ and the key every reference-data
  // entry's `labels` map is keyed by for this language.
  @PrimaryColumn({ type: 'varchar', length: 10 })
  code: string;

  // English-language display name, e.g. "Kannada" — shown to an admin
  // managing this list, independent of whatever language THEY currently use.
  @Column({ type: 'varchar', length: 100 })
  name: string;

  // Shown in the language's own script in the Profile switcher, e.g. "ಕನ್ನಡ".
  @Column({ type: 'varchar', length: 100, name: 'native_name' })
  nativeName: string;

  @Column({ type: 'int', name: 'display_order', default: 0 })
  displayOrder: number;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  // The platform's fallback language — every reference-data entry must carry
  // at least this language's label, and it can never be deleted or
  // deactivated (see PlatformLanguageService guards).
  @Column({ type: 'boolean', name: 'is_default', default: false })
  isDefault: boolean;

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
