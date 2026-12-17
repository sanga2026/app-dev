import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { TownEntity } from './town.entity';
import { TalukEntity } from './taluk.entity';

@Entity('villages')
export class VillageEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid' })
  townId: string;

  @ManyToOne(() => TownEntity, (town) => town.villages, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'townId' })
  town: TownEntity;

  /** The taluk this village sits in. Null only for villages added before
   *  taluks existed; `townId` (the district) is always set as well. */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  talukId: string | null;

  @ManyToOne(() => TalukEntity, (t) => t.villages, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'talukId' })
  taluk: TalukEntity | null;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({ type: 'varchar', length: 10, nullable: true })
  pinCode: string;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;
}
