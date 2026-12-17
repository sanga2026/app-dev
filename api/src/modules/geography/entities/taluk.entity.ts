import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, OneToMany, Index } from 'typeorm';
import { TownEntity } from './town.entity';
import { VillageEntity } from './village.entity';

/**
 * Taluk (tehsil / block) — the level between a District and its villages.
 * The district itself is still stored in `towns` (shown everywhere as
 * "District"), so existing addresses and lookups keep working.
 */
@Entity('taluks')
export class TalukEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The district this taluk belongs to (a row in `towns`). */
  @Index()
  @Column({ type: 'uuid' })
  townId: string;

  @ManyToOne(() => TownEntity, (town) => town.taluks, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'townId' })
  town: TownEntity;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({ type: 'varchar', length: 10, nullable: true })
  pinCode: string;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @OneToMany(() => VillageEntity, (v) => v.taluk)
  villages: VillageEntity[];
}
