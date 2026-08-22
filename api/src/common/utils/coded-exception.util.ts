import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  InternalServerErrorException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';

/**
 * The response body shape LanguageAwareExceptionFilter recognizes and
 * translates before the response ever leaves the process — see that
 * filter's own doc comment for the full flow. `message` is the ENGLISH
 * fallback (what ships today, and what's shown if `code` has no catalog
 * entry yet — e.g. right after a fresh deploy before an admin has seeded
 * it), so throwing one of these is a strict upgrade over a bare hardcoded
 * exception, never a regression if the message catalog is incomplete.
 */
export interface CodedMessageBody {
  messageCode: string;
  messageParams?: Record<string, string | number>;
  message: string;
}

function body(
  code: string,
  fallback: string,
  params?: Record<string, string | number>,
): CodedMessageBody {
  return { messageCode: code, messageParams: params, message: fallback };
}

/**
 * Coded counterparts to Nest's built-in HTTP exceptions — throw one of
 * these instead of `new BadRequestException('hardcoded English string')`
 * anywhere the message should respect the caller's language. `code` is a
 * SystemMessageEntity.code (e.g. 'SUPPORT_ACCESS.DUPLICATE_PENDING');
 * `fallback` is the exact English text this call site used to throw
 * (kept as-is, both for a safety net and so the catalog can be seeded FROM
 * these fallbacks rather than authored from scratch); `params` are
 * `{token}` substitutions the catalog text may reference.
 */
export class CodedBadRequestException extends BadRequestException {
  constructor(code: string, fallback: string, params?: Record<string, string | number>) {
    super(body(code, fallback, params));
  }
}

export class CodedConflictException extends ConflictException {
  constructor(code: string, fallback: string, params?: Record<string, string | number>) {
    super(body(code, fallback, params));
  }
}

export class CodedForbiddenException extends ForbiddenException {
  constructor(code: string, fallback: string, params?: Record<string, string | number>) {
    super(body(code, fallback, params));
  }
}

export class CodedNotFoundException extends NotFoundException {
  constructor(code: string, fallback: string, params?: Record<string, string | number>) {
    super(body(code, fallback, params));
  }
}

export class CodedUnauthorizedException extends UnauthorizedException {
  constructor(code: string, fallback: string, params?: Record<string, string | number>) {
    super(body(code, fallback, params));
  }
}

export class CodedInternalServerErrorException extends InternalServerErrorException {
  constructor(code: string, fallback: string, params?: Record<string, string | number>) {
    super(body(code, fallback, params));
  }
}
