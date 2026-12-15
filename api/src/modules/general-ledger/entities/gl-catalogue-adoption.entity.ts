import {
  Entity, Column, PrimaryGeneratedColumn, CreateDateColumn, Index, Unique,
} from 'typeorm';

/**
 * Which societies have taken which catalogue head.
 *
 * Exists because the obvious way to count this does not work. `gl_accounts`
 * is Tier A with a single policy keyed on `app.current_bank_id` and no
 * platform escape hatch — deliberately, since a society's books must be
 * unreachable from the platform tier. So the GL Catalogue screen, which only
 * a Platform Owner ever opens, counted adoptions by scanning `gl_accounts`
 * and got zero every single time. The column read "0 banks" for every head
 * while 126 bank heads were in fact linked.
 *
 * The fix is not to weaken that policy. Adoption is a fact about the
 * CATALOGUE — "43 societies carry head 45" — not about anybody's books, so
 * it is recorded platform-side where it belongs, Tier D alongside the
 * catalogue tables themselves. The bank's own request writes the row as it
 * adopts, which is the one moment both sides are legitimately in view.
 *
 * Keyed by catalogue CODE rather than by the head's uuid: the code is what
 * the platform hands down unchanged and what a bank's `catalogueCode` records,
 * so the two line up without a join through a table the platform cannot read.
 */
@Entity('gl_catalogue_adoptions')
@Unique('UQ_GL_CAT_ADOPTION', ['catalogueCode', 'bankId'])
export class GlCatalogueAdoptionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'int', name: 'catalogue_code' })
  catalogueCode: number;

  @Index()
  @Column({ type: 'uuid', name: 'bank_id' })
  bankId: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'adopted_at' })
  adoptedAt: Date;
}
