import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from 'typeorm';

/**
 * A browser or phone a user has allowed (2026-12-24). The device keeps a
 * random key of its own; only its SHA-256 (with the user id) is stored.
 * Signing in from a trusted device needs no approval, and its session stays
 * signed in until the user signs out or removes the device (Profile ->
 * Active sessions). A new device must be approved by the user's signed-in
 * device or, if none is online, by their branch manager / bank admin.
 * The first device a user ever signs in on is trusted without asking.
 */
@Entity('trusted_devices')
@Index(['userId', 'keyHash'], { unique: true })
export class TrustedDeviceEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  userId: string;

  @Column({ length: 64 })
  keyHash: string;

  /** e.g. "Chrome (Windows)" or "Pigmy Collect (Android)". */
  @Column({ length: 120 })
  label: string;

  /** Who allowed it: the user, a manager, or null for the first device. */
  @Column({ type: 'uuid', nullable: true })
  approvedBy: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  lastUsedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  revokedAt: Date | null;
}
