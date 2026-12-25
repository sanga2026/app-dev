// src/modules/number-ranges/entities/number-range.entity.ts

import { Entity, Column, Index, ManyToOne, JoinColumn } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { BankEntity } from '../../banks/entities/bank.entity';
import { BranchEntity } from '../../branches/entities/branch.entity';

@Entity('number_ranges')
// One series per kind per branch (partial unique indexes UQ_nr_branch_type /
// UQ_nr_bank_type, migration 1787660000000); branchId null = head office.
export class NumberRangeEntity extends BaseBankingEntity {
  // --- 1. TENANT LINKAGE (The Institutional Anchor) ---

  @Index()
  @Column({ type: 'uuid', nullable: false })
  bankId: string;

  @ManyToOne(() => BankEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'bankId' })
  bank: BankEntity;

  /** The branch this series belongs to; null = head office (branch codes,
   *  and banks set up before ranges moved to branches). */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @ManyToOne(() => BranchEntity, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'branchId' })
  branch?: BranchEntity;

  /** Put the branch's code in the number (SB-003-001001). Needed for branch
   *  series that share a prefix, so numbers stay unique across the bank. */
  @Column({ type: 'boolean', default: false })
  showBranch: boolean;

  /** Put the financial year's start in the number (JV-003-2026-000001). */
  @Column({ type: 'boolean', default: false })
  showYear: boolean;

  /** Start counting again from the first number every 1 April. */
  @Column({ type: 'boolean', default: false })
  resetEachYear: boolean;

  /** The financial year (its start year) the count currently belongs to. */
  @Column({ type: 'int', nullable: true })
  lastYear: number | null;

  // --- 2. SEQUENCE IDENTITY ---

  @Column({
    type: 'varchar',
    length: 50,
    comment: 'Target entity: LOAN, SAVINGS, CUSTOMER, TRANSACTION',
  })
  type: string;

  @Column({
    type: 'varchar',
    length: 10,
    comment: 'Static prefix: LON, CUS, ACC',
    nullable: true,
  })
  prefix?: string;

  @Column({
    type: 'varchar',
    length: 5,
    default: '-',
    comment: 'Separator between prefix and number',
    nullable: true,
  })
  separator?: string;

  // --- 3. COUNTER LOGIC (Banking Precision) ---

  @Column({ type: 'int', default: 1000 })
  startNumber: number;

  @Column({ type: 'int', default: 1000 })
  currentNumber: number;

  @Column({ type: 'int', default: 99999999 })
  endNumber: number;

  @Column({
    type: 'int',
    default: 6,
    comment: 'Min digits for padding: 1001 becomes 001001 if padding is 6',
  })
  padding: number;

  // --- 4. OPERATIONAL STATUS ---

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'boolean', default: false })
  isExhausted: boolean;

  // --- 5. EXTENSIBILITY ---

  // 🛡️ `separator` deliberately removed from here — it duplicated the real
  // top-level `separator` column above (dead field, never actually read;
  // see the 2026-08 metadata audit that found it).
  @Column({ type: 'jsonb', nullable: true })
  metadata: {
    lastResetDate?: Date;
    resetCycle?: 'ANNUAL' | 'NEVER';
    incrementBy?: number;
    sampleOutput?: string; // e.g., "SBI-CUS-001001"
  };
}
