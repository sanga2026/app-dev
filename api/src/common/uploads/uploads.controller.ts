import {
  Controller,
  Post,
  Param,
  UseGuards,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { CodedBadRequestException } from '../utils/coded-exception.util';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiTags,
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../modules/auth/guards/jwt-auth.guard';
import { CurrentUser } from '../decorators/current-user.decorator';
import { UserEntity } from '../../modules/users/entities/user.entity';
import { GlobalSettingsService } from '../../modules/global-settings/global-settings.service';
import { StorageService } from '../storage/storage.service';
import {
  buildDynamicContextUploadOptions,
  toUploadedAttachment,
  resolveMaxUploadBytes,
  assertWithinUploadLimit,
} from './uploads.util';

// Every non-ticket place in the app that lets someone attach a document —
// KYC proof on a customer, supporting documents on a loan application, a file
// shared in chat. Tickets keep their own dedicated endpoint (already shipped,
// left untouched); this is the shared primitive for everything after it, so
// the mime/size policy lives in exactly one place (upload.util.ts) instead of
// being copy-pasted per feature.
const UPLOAD_CONTEXTS = ['customers', 'loans', 'chat'] as const;
type UploadContext = (typeof UPLOAD_CONTEXTS)[number];

@ApiTags('Uploads')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('uploads')
export class UploadsController {
  constructor(
    private readonly globalSettings: GlobalSettingsService,
    private readonly storage: StorageService,
  ) {}

  @Post(':context')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary:
      'Upload a single document/image for the given context — size cap set by the platform MAX_UPLOAD_SIZE_MB setting',
  })
  @UseInterceptors(
    FileInterceptor('file', buildDynamicContextUploadOptions(UPLOAD_CONTEXTS)),
  )
  async upload(
    @Param('context') context: UploadContext,
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: UserEntity,
  ) {
    if (!file) throw new CodedBadRequestException('UPLOADS.NO_FILE_UPLOADED', 'No file was uploaded.');
    assertWithinUploadLimit(
      file,
      await resolveMaxUploadBytes(this.globalSettings),
    );
    // Routed through StorageService rather than described inline, so the day
    // STORAGE_DRIVER flips to object storage this same call uploads to the
    // bucket instead — with no change here. Under the local driver it just
    // describes the file multer already wrote.
    const stored = await this.storage.save(context, file);
    return {
      success: true,
      data: toUploadedAttachment(context, file, user.id, {
        key: stored.key,
        driver: stored.driver,
        url: await this.storage.resolveUrl(stored.key, stored.driver),
      }),
    };
  }
}
