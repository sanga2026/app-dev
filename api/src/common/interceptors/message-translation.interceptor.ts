import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { SystemMessageService } from '../../modules/system-messages/system-message.service';

/**
 * The success-response counterpart to SystemLogExceptionFilter's error-
 * response translation — resolves a `codedMessage()`-shaped `message` field
 * (see coded-message.util.ts) on any 2xx response body to the caller's own
 * language before it reaches the client. Registered FIRST among the global
 * interceptors (see app.module.ts) so it's the OUTERMOST wrapper: every
 * other interceptor (audit trail, realtime broadcast, usage metering) still
 * sees the original, untranslated body — only the actual HTTP response sent
 * to THIS caller gets the language-resolved text. A response with no
 * `messageCode` (the vast majority of endpoints, and every not-yet-migrated
 * hardcoded message) passes through completely unchanged.
 */
@Injectable()
export class MessageTranslationInterceptor implements NestInterceptor {
  constructor(private readonly systemMessages: SystemMessageService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest();
    return next.handle().pipe(
      map((body) => {
        if (!body || typeof body !== 'object' || typeof body.messageCode !== 'string') return body;
        const lang = this.systemMessages.resolveRequestLanguage(
          request.user,
          request.headers?.['x-language'],
        );
        return this.systemMessages.translateResponseBody(body, lang);
      }),
    );
  }
}
