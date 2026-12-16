import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { CodedForbiddenException } from '../../common/utils/coded-exception.util';
import { isOnPremise } from './deployment.config';
import { LicenceService } from './licence.service';

/** Saving stays possible for these even with an ended licence: signing in,
 * installing a new licence or update, backups, and marking messages read. */
const ALWAYS_ALLOWED = [
  /^\/api\/v1\/auth\//,
  /^\/api\/v1\/deployment\//,
  /^\/api\/v1\/health$/,
  /^\/api\/v1\/notifications\//,
  /^\/api\/v1\/sessions\//,
];

const OPEN_BRANCH = /^\/api\/v1\/(banks\/[^/]+\/)?branches\/?$/;

/**
 * On an on-premise installation, an ended licence (past its grace days, or
 * a trial that ran out) means viewing and printing only: every other save
 * is refused with a clear message. Opening more branches than the licence
 * allows is refused too. Cloud installations are never affected.
 * See docs/on-premise.md → Licence.
 */
@Injectable()
export class LicenceMiddleware implements NestMiddleware {
  constructor(private readonly licence: LicenceService) {}

  async use(req: Request, _res: Response, next: NextFunction): Promise<void> {
    if (!isOnPremise() || req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    const path = (req.originalUrl ?? req.url).split('?')[0];
    if (ALWAYS_ALLOWED.some((re) => re.test(path))) return next();

    const s = await this.licence.status();
    if (!s.canSave) {
      if (!s.licence) {
        throw new CodedForbiddenException('LICENCE.TRIAL_ENDED',
          'The trial period of this installation has ended. You can still view and print everything. To save new work, ask your provider for a licence file and upload it under System → Licence.');
      }
      throw new CodedForbiddenException('LICENCE.ENDED',
        `The licence for this installation ended on ${s.saveUntil}. You can still view and print everything. To save new work, ask your provider for a new licence file and upload it under System → Licence.`,
        { date: s.saveUntil ?? '' });
    }
    if (req.method === 'POST' && OPEN_BRANCH.test(path)) {
      const b = await this.licence.canAddBranch();
      if (!b.ok) {
        throw new CodedForbiddenException('LICENCE.BRANCH_LIMIT',
          `The licence allows ${b.max} branch(es), and all of them are in use. Ask your provider for a licence with more branches.`,
          { max: b.max ?? 0 });
      }
    }
    next();
  }
}
