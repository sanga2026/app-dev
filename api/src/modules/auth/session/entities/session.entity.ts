import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
} from 'typeorm';
import { UserEntity } from '../../../users/entities/user.entity';

@Entity('sessions')
export class SessionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  userId: string;

  @Column()
  device: string; // e.g., "Chrome (Windows)"

  @Column()
  ipAddress: string;

  @Column({ unique: true })
  refreshTokenHash: string; // To identify which token to revoke

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  lastActive: Date;

  @Column({ default: true })
  isActive: boolean;

  // The past date this sign-in is working on, or null for today. Held on the
  // session rather than the user so it ends with the sign-in: logging in
  // again always starts on today, and a back-dated day never leaks into a
  // second device. See BusinessClock / WorkingDateService.
  @Column({ type: 'date', nullable: true })
  workingDate: string | null;

  /** Set when signed in from a trusted device: no time limit, and removing
   *  the device (or signing this session out from Profile) ends it. */
  @Column({ type: 'uuid', nullable: true })
  trustedDeviceId: string | null;

  @ManyToOne(() => UserEntity, (user) => user.id, { onDelete: 'CASCADE' })
  user: UserEntity;
}
