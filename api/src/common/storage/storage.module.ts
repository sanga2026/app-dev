import { Global, Module } from '@nestjs/common';
import { StorageService } from './storage.service';
import { DocumentsController } from './documents.controller';

/**
 * Global so any feature that grows a document need not re-import it — the
 * point of the abstraction is that storage is ambient infrastructure, not a
 * per-feature dependency.
 */
@Global()
@Module({
  controllers: [DocumentsController],
  providers: [StorageService],
  exports: [StorageService],
})
export class StorageModule {}
