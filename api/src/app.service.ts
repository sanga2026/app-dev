import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';

@Injectable()
export class AppService {
  constructor(private readonly dataSource: DataSource) {}

  getHello(): string {
    return 'Hello World!';
  }

  // Confirms the process can actually reach its database, not just that
  // the Node event loop is alive — a load balancer / container orchestrator
  // health check that only pings an in-memory route would keep routing
  // traffic to an instance whose DB connection has dropped.
  async getHealth(): Promise<{ status: 'ok'; uptime: number; timestamp: string }> {
    try {
      await this.dataSource.query('SELECT 1');
    } catch {
      throw new ServiceUnavailableException('Database connection is not available.');
    }
    return {
      status: 'ok',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    };
  }
}
