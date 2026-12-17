import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * A licence file we issued to an office-server bank (docs/on-premise.md).
 * The file itself is kept so it can be downloaded again. lastSeen* is filled
 * in when that bank's server checks the update feed with this licence.
 */
@Entity('issued_licences')
@Index(['bankId', 'issuedAt'])
export class IssuedLicenceEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'bank_id' })
  bankId: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 40, name: 'licence_id' })
  licenceId: string;

  @Column({ type: 'varchar', length: 255 })
  licensee: string;

  @Column({ type: 'int', name: 'max_branches' })
  maxBranches: number;

  @Column({ type: 'date', name: 'valid_from' })
  validFrom: string;

  @Column({ type: 'date', name: 'valid_until' })
  validUntil: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes: string | null;

  @Column({ type: 'text' })
  text: string;

  @Column({ type: 'uuid', name: 'issued_by', nullable: true })
  issuedBy: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'issued_at' })
  issuedAt: Date;

  @Column({ type: 'timestamptz', name: 'last_seen_at', nullable: true })
  lastSeenAt: Date | null;

  @Column({ type: 'varchar', length: 40, name: 'last_seen_version', nullable: true })
  lastSeenVersion: string | null;
}
