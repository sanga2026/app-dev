import { Global, Module } from '@nestjs/common';
import { SmsWhatsappService } from './sms-whatsapp.service';

@Global()
@Module({
  providers: [SmsWhatsappService],
  exports: [SmsWhatsappService],
})
export class SmsWhatsappModule {}
