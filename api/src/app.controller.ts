import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  // Unauthenticated by design — a load balancer / container orchestrator
  // has no JWT to present. AuditInterceptor and RealtimeInterceptor already
  // special-case this exact path to skip it, so this was a wired-up gap
  // (both interceptors expected a /health route that never existed) rather
  // than new plumbing.
  @Get('health')
  getHealth() {
    return this.appService.getHealth();
  }
}
