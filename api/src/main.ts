import { NestFactory, Reflector } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { initializeTransactionalContext } from 'typeorm-transactional';
import { AppModule } from './app.module';
import {
  BadRequestException,
  ClassSerializerInterceptor,
  Logger,
  ValidationPipe,
} from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { json } from 'express';
import helmet from 'helmet';
import { join } from 'path';
import { mkdirSync } from 'fs';
import { SystemLoggingService } from './modules/system-logs/system-logging.service';

/**
 * Flattens class-validator's ValidationError tree into
 * SystemLogExceptionFilter's coded-message shape — `constraints` is keyed by
 * the built-in validator name (isNotEmpty, isEmail, minLength, ...), a
 * small, stable, finite set shared by every DTO in the app, which is what
 * makes this ONE generic mapping cover every existing and future DTO's
 * validation errors without a single per-DTO change: each becomes
 * `VALIDATION.{constraintKey}` (e.g. 'VALIDATION.isEmail'), a code the
 * message catalog is seeded with (see the system-messages seed), with the
 * field name available as the `{field}` interpolation token. A DTO that
 * still passes its own custom `{ message: '...' }` to a decorator isn't
 * broken by this — that custom string just becomes the ENGLISH FALLBACK
 * for its (likely catalog-miss) code, so nothing regresses; it's simply not
 * yet translated until an admin adds a more specific catalog entry.
 */
function flattenValidationErrors(
  errors: ValidationError[],
  parentPath = '',
): { code: string; fallback: string; params: Record<string, string> }[] {
  const out: { code: string; fallback: string; params: Record<string, string> }[] = [];
  for (const err of errors) {
    const path = parentPath ? `${parentPath}.${err.property}` : err.property;
    if (err.constraints) {
      for (const [constraintKey, message] of Object.entries(err.constraints)) {
        out.push({ code: `VALIDATION.${constraintKey}`, fallback: message, params: { field: path } });
      }
    }
    if (err.children?.length) {
      out.push(...flattenValidationErrors(err.children, path));
    }
  }
  return out;
}

async function bootstrap() {
  const logger = new Logger('Bootstrap');

  // Sign-in tokens are only as safe as their secrets: on a real server refuse
  // to start with a missing, short, placeholder or shared secret.
  {
    const a = process.env.JWT_ACCESS_SECRET ?? '', r = process.env.JWT_REFRESH_SECRET ?? '';
    const weak = (x: string) => x.length < 32 || /change_me|generate:|^<|secret$/i.test(x);
    const problem = weak(a) ? 'JWT_ACCESS_SECRET is missing, shorter than 32 characters or a placeholder'
      : weak(r) ? 'JWT_REFRESH_SECRET is missing, shorter than 32 characters or a placeholder'
      : a === r ? 'JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different' : null;
    if (problem) {
      if (process.env.NODE_ENV === 'production') {
        logger.error(`FATAL: ${problem}. Generate new ones (e.g. openssl rand -hex 32) and restart.`);
        process.exit(1);
      }
      logger.warn(`Security: ${problem}. A production server would refuse to start.`);
    }
  }

  // Must happen before any DataSource is created — patches Repository's
  // manager resolution so it can transparently pick up the ALS-held
  // transactional EntityManager TenantTransactionInterceptor establishes
  // per-request (see that interceptor's own doc comment for why this is
  // the only correct way to make RLS session variables — set via SET
  // LOCAL/set_config — actually reach every query in a request on the same
  // physical connection under TypeORM's normal per-statement pooling).
  initializeTransactionalContext();

  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Uploaded documents are NOT served as static files: KYC scans and loan
  // papers are read only through GET /api/v1/documents/:context/:file, which
  // checks the caller may see the record the document belongs to (see
  // DocumentsController). multer's diskStorage doesn't create missing
  // folders itself, so a fresh deploy creates them here instead of 500ing
  // on the first upload.
  for (const folder of ['tickets', 'customers', 'loans', 'chat']) {
    mkdirSync(join(process.cwd(), 'uploads', folder), { recursive: true });
  }

  // HTTP security headers — prevents clickjacking, MIME sniffing, XSS, etc.
  // This API only ever serves JSON plus static ticket-attachment uploads
  // (images/PDFs) — never app HTML/JS — so a maximally-restrictive CSP costs
  // nothing functionally. Left off outside production because dev tooling
  // (e.g. hitting an endpoint directly in a browser to eyeball a response)
  // can trip strict directives in ways that aren't worth chasing locally.
  const isProduction = process.env.NODE_ENV === 'production';
  // Behind a reverse proxy (nginx, a load balancer) every request arrives
  // from the proxy's address; TRUST_PROXY tells Express how many proxy hops
  // to trust so req.ip is the real client (used for sign-in rate limits and
  // the audit trail). Unset = trust none, the safe default when exposed directly.
  const trustProxy = process.env.TRUST_PROXY;
  if (trustProxy) {
    (app as any).set('trust proxy', /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy === 'true' ? true : trustProxy);
  }
  app.use(
    helmet({
      contentSecurityPolicy: isProduction
        ? {
            directives: {
              defaultSrc: ["'none'"],
              frameAncestors: ["'none'"],
              scriptSrc: ["'none'"],
              styleSrc: ["'none'"],
              objectSrc: ["'none'"],
              imgSrc: ["'self'"],
            },
          }
        : false,
      crossOriginEmbedderPolicy: false,
    }),
  );

  app.setGlobalPrefix('api/v1');

  app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));

  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:4200';

  app.enableCors({
    origin: frontendUrl,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    credentials: true,
    allowedHeaders: [
      'Content-Type',
      'Accept',
      'Authorization',
      'x-tenant-id',
      'X-Tenant-ID',
      'X-Language',
    ],
    // Lets the web app read the PDF's file name, so a download keeps it.
    exposedHeaders: ['Content-Disposition'],
  });

  // Form layouts carry the bank's own logos and pictures (shrunk in the
  // browser, at most 600 KB each), so only the Forms & Reports routes accept
  // bigger bodies. Everything else keeps the tight limit.
  // Payment webhooks: the gateway signs the exact bytes it sent, so keep them.
  app.use('/api/v1/payments/webhook', json({ limit: '1mb', verify: (req: any, _res, buf) => { req.rawBody = Buffer.from(buf); } }));
  app.use('/api/v1/document-templates', json({ limit: '4mb' }));
  app.use(json({ limit: '100kb' }));

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      stopAtFirstError: true,
      // Produces coded, translatable validation errors — see
      // flattenValidationErrors()'s doc comment. SystemLogExceptionFilter
      // resolves these to the caller's language before the response ships;
      // this factory itself stays language-agnostic (no request context is
      // available at pipe-construction time), which is exactly why the
      // translation step lives in the filter instead.
      exceptionFactory: (errors: ValidationError[]) =>
        new BadRequestException({
          statusCode: 400,
          error: 'Bad Request',
          message: flattenValidationErrors(errors),
        }),
    }),
  );

  const port = process.env.PORT || 3000;
  await app.listen(port);

  logger.log(`Banking OS API is live on port: ${port}`);
  logger.log(`CORS enabled for: ${frontendUrl}`);

  // Best-effort process-level capture — an unhandled rejection/exception is
  // exactly the "interrupted service" case the System Logs feature exists
  // for, and previously just vanished into stdout with nothing durable
  // recorded. Never guaranteed to persist (the process may already be too
  // unstable to complete an async DB write), but SystemHeartbeatService's
  // gap detection on the next boot is the fallback for whatever this misses.
  const systemLogging = app.get(SystemLoggingService);

  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled promise rejection', reason as any);
    systemLogging
      .logError({
        severity: 'CRITICAL',
        category: 'SYSTEM',
        message: 'Unhandled promise rejection.',
        error: reason,
        operation: 'Process',
      })
      .catch(() => {});
  });

  process.on('uncaughtException', (err) => {
    logger.error('Uncaught exception', err.stack);
    systemLogging
      .logError({
        severity: 'CRITICAL',
        category: 'SYSTEM',
        message: 'Uncaught exception.',
        error: err,
        operation: 'Process',
      })
      .catch(() => {});
    // Node's own guidance: process state may be corrupt after this — let it
    // exit rather than keep serving requests in an unknown state. The
    // process manager (or a container restart policy) is responsible for
    // bringing it back up; SystemHeartbeatService detects the resulting gap.
  });

  const gracefulShutdown = (signal: string) => {
    logger.log(`${signal} received — shutting down gracefully.`);
    systemLogging
      .logError({
        severity: 'INFO',
        category: 'STARTUP_SHUTDOWN',
        message: `Server shutting down (${signal}).`,
        operation: 'Server Shutdown',
      })
      .finally(() => process.exit(0));
  };
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

bootstrap();
