import { Entity, Column, PrimaryColumn } from 'typeorm';

@Entity('currencies')
export class CurrencyEntity {
  @PrimaryColumn({ type: 'char', length: 3 })
  code: string; // ISO 4217 e.g. INR, USD, EUR

  // Map of platform-language code -> display name, e.g. { en: 'Indian
  // Rupee', kn: 'ಭಾರತೀಯ ರೂಪಾಯಿ' } — same pattern as
  // ReferenceListEntryEntity.labels. Always carries at least the platform's
  // default language's key (enforced in the DTO/service, not the DB), every
  // other language optional. Adding a new platform language never requires
  // a migration here: existing currencies simply have no key for it until
  // an admin fills one in, and resolution falls back to the default
  // language's key.
  @Column({ type: 'jsonb' })
  labels: Record<string, string>;

  @Column({ type: 'varchar', length: 10 })
  symbol: string;

  @Column({ type: 'smallint', default: 2 })
  decimalPlaces: number;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;
}
