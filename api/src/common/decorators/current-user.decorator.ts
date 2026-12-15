import { createParamDecorator, ExecutionContext } from '@nestjs/common';

/**
 * The authenticated user for this request.
 *
 * `requestLanguage` is attached here from the `X-Language` header the portal
 * sends on every call. It is the language the person is LOOKING at right
 * now, which is not necessarily the one saved on their profile — they may
 * have switched without saving. Anything rendering user-facing text should
 * prefer it over `preferences.language`, so a Kannada screen is Kannada all
 * the way down instead of Kannada chrome around English data.
 */
export const CurrentUser = createParamDecorator(
  (data: string | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    const user = request.user; // populated by JwtStrategy.validate()

    if (user && typeof user === 'object') {
      const header = request.headers?.['x-language'];
      const lang = Array.isArray(header) ? header[0] : header;
      if (lang) (user as Record<string, unknown>).requestLanguage = String(lang);
    }

    // @CurrentUser('id') returns just that field; @CurrentUser() the whole user.
    return data ? user?.[data] : user;
  },
);
