import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BankEntity, TransliterationMode } from '../banks/entities/bank.entity';
import { UserEntity } from '../users/entities/user.entity';
import {
  BranchEntity, BranchDataEntryLanguage, BranchTransliterationEngine,
} from '../branches/entities/branch.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { CodedForbiddenException } from '../../common/utils/coded-exception.util';

/** What the portal needs to know to set up a branch's forms. */
export interface DataEntryConfig {
  /** The script names are kept in besides Latin; 'en' = Latin only. */
  language: BranchDataEntryLanguage;
  /** The branch manager's stored choice. */
  engine: BranchTransliterationEngine;
  /** Whether the bank permits Google at all. */
  bankAllowsOnline: boolean;
  /** Effective: Google will actually be consulted. */
  online: boolean;
}

/** The scripts the aid can produce. Mirrors the portal's own list. */
export type TransliterableScript = 'kn' | 'hi';

const GOOGLE_INPUT_TOOLS = 'https://inputtools.google.com/request';

/**
 * How long to wait for Google before giving up on a single word.
 *
 * Short on purpose. The clerk already has the offline result on screen; this
 * is only ever an improvement on something that is already usable, so a slow
 * answer is worth less than a fast "no answer" that leaves typing responsive.
 */
const TIMEOUT_MS = 2500;

/** Longest text worth sending. A name or an address line, never a paragraph. */
const MAX_LENGTH = 120;

/**
 * The online half of the English-to-Kannada typing aid.
 *
 * This exists as a server-side proxy rather than a call from the browser for
 * one reason: the society's consent has to be enforced somewhere the UI cannot
 * reach around. A branch clerk's browser must not be the thing that decides
 * whether member names may leave the co-operative — this service refuses
 * unless the caller's own bank is set to ONLINE_GOOGLE, so a stale bundle, a
 * modified client or a replayed request all fail the same way.
 *
 * It also keeps Google from seeing the branch's own address, and gives one
 * place to put the timeout and the length cap.
 */
@Injectable()
export class TransliterationService {
  private readonly logger = new Logger(TransliterationService.name);

  constructor(
    @InjectRepository(BankEntity)
    private readonly banks: Repository<BankEntity>,
    @InjectRepository(BranchEntity)
    private readonly branches: Repository<BranchEntity>,
  ) {}

  /**
   * How a branch's forms capture names: the branch manager's choice, capped
   * by the bank's consent to Google.
   *
   * `branchId` names the branch whose record is being typed — a bank admin
   * editing a member of branch X gets branch X's setting, not their own. A
   * branch-scoped user can only ever ask about their own branch. With no
   * branch at all (a bank-level form) the answer is Latin only.
   */
  async configFor(user: UserEntity, branchId?: string | null): Promise<DataEntryConfig> {
    const latinOnly: DataEntryConfig = {
      language: 'en', engine: 'OFFLINE', bankAllowsOnline: false, online: false,
    };
    const targetId = branchId || user?.branchId;
    if (!targetId || (!user?.bankId && !TenantScope.isPlatformUser(user))) return latinOnly;

    const branch = await this.branches.findOne({
      where: { id: targetId },
      select: { id: true, bankId: true, dataEntryLanguage: true, transliterationEngine: true },
    });
    if (!branch) return latinOnly;
    TenantScope.assertBranchAccess(user, branch.bankId, branch.id, 'this branch');

    const bank = await this.banks.findOne({
      where: { id: branch.bankId },
      select: { id: true, transliterationMode: true },
    });
    const bankAllowsOnline = bank?.transliterationMode === TransliterationMode.ONLINE_GOOGLE;
    const language = branch.dataEntryLanguage ?? 'en';
    const engine = branch.transliterationEngine ?? 'OFFLINE';
    return {
      language,
      engine,
      bankAllowsOnline,
      online: language !== 'en' && engine === 'ONLINE_GOOGLE' && bankAllowsOnline,
    };
  }

  /**
   * Google's reading of one word, or null.
   *
   * Null is an ordinary outcome, not an error: offline, rate-limited, timed
   * out, or simply no confident candidate. Every caller already holds the
   * offline result, so null means "keep what you have" and nothing is lost.
   */
  async suggest(
    user: UserEntity,
    text: string,
    script: TransliterableScript,
    branchId?: string | null,
  ): Promise<string | null> {
    // Both halves of consent: the branch chose Google for this script, and
    // the bank allows it at all. Checked here, never trusted to the portal.
    const config = await this.configFor(user, branchId);
    if (!config.online || config.language !== script) {
      throw new CodedForbiddenException(
        'TRANSLITERATION.ONLINE_NOT_ENABLED',
        'Online transliteration is not enabled for this branch. Names are converted offline only.',
      );
    }

    const word = (text ?? '').trim();
    if (!word || word.length > MAX_LENGTH || !/^[A-Za-z][A-Za-z\s'-]*$/.test(word)) {
      return null;
    }

    const url = `${GOOGLE_INPUT_TOOLS}?itc=${script}-t-i0-und&num=1&cp=0&cs=1&ie=utf-8&oe=utf-8`
      + `&text=${encodeURIComponent(word)}`;

    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      // Shape: ["SUCCESS", [[ "<typed>", ["<candidate>", ...], [], {} ]]]
      const body = (await res.json()) as unknown;
      if (!Array.isArray(body) || body[0] !== 'SUCCESS') return null;
      const first = (body[1] as unknown[])?.[0] as unknown[] | undefined;
      const candidates = first?.[1] as unknown;
      if (!Array.isArray(candidates) || typeof candidates[0] !== 'string') return null;
      const out = candidates[0].trim();
      // Refuse anything that came back still in Latin — that is not a
      // transliteration, and echoing it would quietly undo the clerk's intent.
      return out && !/[A-Za-z]/.test(out) ? out : null;
    } catch (err) {
      // Deliberately not an error path for the caller: a village branch losing
      // its link should degrade to the offline engine, not show a failure.
      this.logger.debug(`Online transliteration unavailable: ${String(err)}`);
      return null;
    }
  }
}
