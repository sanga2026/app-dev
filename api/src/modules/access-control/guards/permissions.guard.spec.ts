import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionsGuard } from './permissions.guard';

describe('PermissionsGuard', () => {
  it('grants changepassword when update access exists for the same resource', () => {
    const reflector = {
      getAllAndOverride: jest
        .fn()
        .mockReturnValue({ resource: 'users', action: 'changepassword' }),
    } as unknown as Reflector;

    const systemLogging = {
      logError: jest.fn().mockResolvedValue(undefined),
    } as any;

    const guard = new PermissionsGuard(reflector, systemLogging, {} as any);

    const context = {
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'PATCH',
          url: '/users/123/reset-password',
          user: {
            email: 'admin@example.com',
            roleType: 'BANK_ADMIN',
            role: {
              permissions: {
                users: { update: true },
              },
            },
          },
        }),
      }),
      getHandler: () => ({}),
      getClass: () => class {},
    } as unknown as ExecutionContext;

    expect(guard.canActivate(context)).toBe(true);
  });
});
