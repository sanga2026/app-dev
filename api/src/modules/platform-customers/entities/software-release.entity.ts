import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * A signed office-server release we published. The update feed
 * (GET /releases/feed) answers with the newest one; the office server
 * checks the signature itself, so a wrong row here can never install
 * anything (docs/on-premise.md, section 4).
 */
@Entity('software_releases')
export class SoftwareReleaseEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 40, unique: true })
  version: string;

  @Column({ type: 'varchar', length: 120 })
  file: string;

  @Column({ type: 'varchar', length: 500 })
  url: string;

  @Column({ type: 'char', length: 64 })
  sha256: string;

  @Column({ type: 'varchar', length: 200 })
  signature: string;

  @Column({ type: 'varchar', length: 2000, nullable: true })
  notes: string | null;

  /** Withdrawn releases stay listed but are never offered. */
  @Column({ type: 'boolean', default: false })
  withdrawn: boolean;

  @Column({ type: 'uuid', name: 'published_by', nullable: true })
  publishedBy: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'published_at' })
  publishedAt: Date;
}
