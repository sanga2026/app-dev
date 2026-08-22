// src/modules/auth/dto/set-initial-password.dto.ts
import { IsNotEmpty, IsString } from 'class-validator';
import { IsBankPassword } from '../../../common/decorators/is-bank-validated.decorator';

/** Body for the public POST /auth/set-initial-password route — completes
 * the invite-link flow UsersService.createUser()'s passwordless branch
 * starts. `token` is the raw, unhashed value from the emailed/texted link;
 * see AuthService.setInitialPassword() for how it's matched against the
 * stored SHA-256 hash. */
export class SetInitialPasswordDto {
  @IsNotEmpty()
  @IsString()
  token: string;

  @IsNotEmpty()
  @IsBankPassword()
  newPassword: string;
}
