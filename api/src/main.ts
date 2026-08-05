import { NestFactory, Reflector } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import {
  ClassSerializerInterceptor,
  Logger,
  ValidationPipe,
} from '@nestjs/common';
import { json } from 'express';
import helmet from 'helmet';
import { join } from 'path';
import { mkdirSync } from 'fs';
import { SystemLoggingService } from './modules/system-logs/system-logging.service';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Ticket attachments (images/PDFs) — served back at the same /uploads path
  // TicketsController hands out in each attachment's `url`. multer's
  // diskStorage doesn't create missing destination folders itself, so this
  // makes a fresh checkout/deploy self-healing instead of 500ing on the first upload.
  mkdirSync(join(process.cwd(), 'uploads', 'tickets'), { recursive: true });
  app.useStaticAssets(join(process.cwd(), 'uploads'), { prefix: '/uploads' });

  // HTTP security headers — prevents clickjacking, MIME sniffing, XSS, etc.
  // This API only ever serves JSON plus static ticket-attachment uploads
  // (images/PDFs) — never app HTML/JS — so a maximally-restrictive CSP costs
  // nothing functionally. Left off outside production because dev tooling
  // (e.g. hitting an endpoint directly in a browser to eyeball a response)
  // can trip strict directives in ways that aren't worth chasing locally.
  const isProduction = process.env.NODE_ENV === 'production';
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
    ],
  });

  app.use(json({ limit: '100kb' }));

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      stopAtFirstError: true,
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
