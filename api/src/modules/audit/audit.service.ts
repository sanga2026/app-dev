import { Injectable, Logger, HttpException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AccessLogEntity } from './entities/access-log.entity';
import { UserEntity } from '../users/entities/user.entity';
import { getErrorMessage } from '../../common/utils/error-handler.util';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { SystemLoggingService } from '../system-logs/system-logging.service';
import {
  CodedNotFoundException,
  CodedBadRequestException,
  CodedInternalServerErrorException,
} from '../../common/utils/coded-exception.util';

@Injectable()
export class AuditService {
  // 🚀 Standardize internal logging for your backend console/monitoring tools
  private readonly logger = new Logger(AuditService.name);

  constructor(
    @InjectRepository(AccessLogEntity)
    private readonly logRepository: Repository<AccessLogEntity>,
    // 🚀 Injecting UserRepository to validate user existence
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    private readonly systemLogging: SystemLoggingService,
  ) {}

  /**
   * 📝 Creates an access log entry for a specific event
   */
  async createLog(
    userId: string,
    event: string,
    ip: string,
    userAgent: string,
  ): Promise<AccessLogEntity> {
    // 1. Basic Input Validation
    if (!userId || !event) {
      throw new CodedBadRequestException(
        'AUDIT.USER_ID_AND_EVENT_REQUIRED',
        'User ID and Event description are required to create an audit log.',
      );
    }

    try {
      // 2. Validate User Existence (Foreign Key Integrity)
      const userExists = await this.userRepository.exists({
        where: { id: userId },
      });
      if (!userExists) {
        this.logger.warn(
          `Security Warning: Attempted to log event '${event}' for non-existent user ID: ${userId}`,
        );
        throw new CodedNotFoundException(
          'AUDIT.LOG_USER_NOT_EXIST',
          'Cannot create access log: User does not exist.',
        );
      }

      // 3. Create and Save Log
      const log = this.logRepository.create({
        userId,
        event,
        ipAddress: ip || '0.0.0.0', // Fallback for missing IP
        device: this.parseUserAgent(userAgent),
      });

      return await this.logRepository.save(log);
    } catch (error) {
      // Re-throw our known HTTP exceptions so they reach the controller
      if (error instanceof HttpException) {
        throw error;
      }

      // Catch DB errors (like connection drops) and log internally
      this.logger.error(
        `Database error creating log for user ${userId}: ${getErrorMessage(error)}`,
        error instanceof Error ? error.stack : String(error),
      );
      throw new CodedInternalServerErrorException(
        'AUDIT.LOG_SAVE_FAILED',
        'A critical error occurred while saving the audit log.',
      );
    }
  }

  /**
   * 📖 Retrieves the most recent access logs for a user
   */
  async getUserLogs(
    userId: string,
    limit: number,
    offset: number,
    requester: UserEntity,
    search?: string,
  ): Promise<{
    success: true;
    data: AccessLogEntity[];
    meta: { total: number; limit: number; offset: number; hasMore: boolean };
  }> {
    // 1. Strict Input Validation
    if (!userId) {
      throw new CodedBadRequestException('AUDIT.USER_ID_REQUIRED', 'User ID is required to fetch user logs');
    }

    // 2. Hacker-Free Bounds Checking
    // Prevents DB strain by capping limit and ensuring offset isn't negative
    const safeLimit = Math.min(Math.max(1, limit), 50);
    const safeOffset = Math.max(0, offset);

    try {
      // 3. Existence + Tenant Scope Check
      // Fetch just enough of the target user to confirm they exist AND belong to
      // the requester's own bank before ever touching the logs table (cross-user
      // access is already gated by 'audit:read' at the controller; this closes
      // the remaining cross-BANK gap for holders of that permission).
      const targetUser = await this.userRepository.findOne({
        where: { id: userId },
        select: ['id', 'bankId'],
      });

      if (!targetUser) {
        this.logger.warn(
          `⚠️ Unauthorized Log Access: User ID ${userId} does not exist.`,
        );
        // We throw a specific message that the Frontend 'showDirectToast' will display
        throw new CodedNotFoundException(
          'AUDIT.PROFILE_NOT_VERIFIED',
          'User profile could not be verified. Access logs unavailable.',
        );
      }

      if (targetUser.id !== requester.id) {
        try {
          TenantScope.assertBankAccess(
            requester,
            targetUser.bankId,
            'access logs for a user outside your own institution',
          );
        } catch (error) {
          this.systemLogging
            .logError({
              severity: 'WARNING',
              category: 'BUSINESS_LOGIC',
              message: `Tenant bypass attempt: ${requester.email} tried to view access logs for a user outside their own institution.`,
              operation: 'AuditService.getUserLogs',
              bankId: requester.bankId ?? null,
              branchId: requester.branchId ?? null,
              userId: requester.id,
              statusCode: 403,
              context: { targetUserId: userId, targetBankId: targetUser.bankId },
            })
            .catch(() => {});
          throw error;
        }
      }

      // 4. Paginated (and optionally searched) Database Query
      const query = this.logRepository
        .createQueryBuilder('log')
        .where('log.userId = :userId', { userId });

      if (search) {
        query.andWhere(
          '(log.event ILIKE :s OR log.ipAddress ILIKE :s OR log.device ILIKE :s)',
          { s: `%${search}%` },
        );
      }

      const [logs, total] = await query
        .orderBy('log.createdAt', 'DESC') // Keep latest logs at the top
        .take(safeLimit) // SQL LIMIT
        .skip(safeOffset) // SQL OFFSET (The fix for your "repeating data" issue)
        .getManyAndCount();

      return {
        success: true,
        data: logs,
        meta: {
          total,
          limit: safeLimit,
          offset: safeOffset,
          hasMore: safeOffset + logs.length < total,
        },
      };
    } catch (error) {
      // 5. Intelligent Exception Bubbling
      // If it's a known error (400, 403, 404), throw it directly so the message reaches the Frontend
      if (error instanceof HttpException) {
        throw error;
      }

      // 6. Internal Sanitization
      // Log the real system error for the developer, but give the user a clean, non-technical message
      this.logger.error(
        `🔥 DB Sync Error [User: ${userId}]: ${getErrorMessage(error)}`,
        error instanceof Error ? error.stack : String(error),
      );

      throw new CodedInternalServerErrorException(
        'AUDIT.SYNC_ERROR',
        'System Synchronization Error: Unable to communicate with the audit database.',
      );
    }
  }

  /**
   * 🛠️ Helper to simplify User-Agent strings into readable UI text
   */
  private parseUserAgent(ua: string): string {
    try {
      if (!ua) return 'Unknown Device';

      const uaLower = ua.toLowerCase();

      if (
        uaLower.includes('mobile') ||
        uaLower.includes('android') ||
        uaLower.includes('iphone')
      ) {
        if (uaLower.includes('safari') && !uaLower.includes('chrome'))
          return 'Safari (Mobile)';
        if (uaLower.includes('chrome')) return 'Chrome (Mobile)';
        return 'Mobile Device';
      }

      if (uaLower.includes('chrome')) return 'Chrome (Desktop)';
      if (uaLower.includes('safari')) return 'Safari (Desktop)';
      if (uaLower.includes('firefox')) return 'Firefox (Desktop)';
      if (uaLower.includes('edge')) return 'Edge (Desktop)';

      return 'Unknown Browser';
    } catch (error) {
      this.logger.error('Error parsing User-Agent string', error);
      return 'System Device';
    }
  }
}
