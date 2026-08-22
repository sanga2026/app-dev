import { AppDataSource } from '../../config/data-source';
import { UserEntity } from '../../modules/users/entities/user.entity';
import { RoleEntity } from '../../modules/access-control/entities/role.entity';
import { UserRole } from '../../modules/access-control/enums/user-role.enum';
import { HierarchyLevel } from '../../modules/users/enums/hierarchy-level.enum';
import { IsNull } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { randomInt } from 'crypto';

// Mirrors UsersService's generateTemporaryPassword() — a fixed CSPRNG-random
// tail guaranteeing at least one digit, so the result always satisfies this
// app's own AppValidators.PASSWORD_REGEX (upper+lower+digit+special char).
// Duplicated here rather than imported since this script runs standalone via
// AppDataSource, outside Nest's DI container (UsersService isn't constructible
// without its full module graph).
function generateRandomSeedPassword(): string {
  const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const digits = '23456789';
  let randomPart = '';
  for (let i = 0; i < 6; i++) randomPart += charset[randomInt(charset.length)];
  randomPart += digits[randomInt(digits.length)];
  return `Bank@${randomPart}`;
}

export async function seedPlatformOwnerUser() {
  const userRepo = AppDataSource.getRepository(UserEntity);
  const roleRepo = AppDataSource.getRepository(RoleEntity);

  const email = process.env.PLATFORM_OWNER_EMAIL || 'superadmin@banking-os.com';

  const exists = await userRepo.findOne({ where: { email } });
  if (exists) {
    console.log('✅ Platform Owner user already exists — skipping.');
    return;
  }

  const platformOwnerRole = await roleRepo.findOne({
    where: { role: UserRole.PLATFORM_OWNER, bankId: IsNull() as any },
  });

  if (!platformOwnerRole) {
    console.warn('⚠️  System roles not found. Run system roles seed first.');
    return;
  }

  // No hardcoded default — a fixed fallback password on the platform's single
  // most powerful (L1, cross-every-bank) account is a real credential-based
  // takeover vector for any environment that runs this seed without setting
  // PLATFORM_OWNER_PASSWORD (a realistic slip, not a hypothetical one). Falls
  // back to a fresh CSPRNG-random password instead, printed once below the
  // same way a temp password reset already works elsewhere in this app.
  const usingGeneratedPassword = !process.env.PLATFORM_OWNER_PASSWORD;
  const password =
    process.env.PLATFORM_OWNER_PASSWORD || generateRandomSeedPassword();
  const hashedPassword = await bcrypt.hash(password, 12);

  const user = userRepo.create({
    firstName: 'Super',
    lastName: 'Admin',
    email,
    username: 'SA00000001',
    password: hashedPassword,
    roleType: UserRole.PLATFORM_OWNER,
    roleId: platformOwnerRole.id,
    bankId: null,
    branchId: null,
    // Top of the org chart — nobody senior to report to — and inherently
    // manager-eligible: every new Bank Admin must report to a Platform Owner
    // (see UsersService.validateReportsTo()), so at least one needs to be a
    // valid "Reports To" candidate from day one.
    hierarchyLevel: HierarchyLevel.L1_PLATFORM_OWNER,
    isManager: true,
    isActive: true,
    preferences: {},
  });

  // Bypass hash hook since we already hashed manually
  (user as any)._skipPasswordHash = true;
  await userRepo.save(user);

  console.log(`✅ Platform Owner user seeded`);
  console.log(`   Email: ${email}`);
  console.log(
    `   Password: ${password}${usingGeneratedPassword ? ' (randomly generated — PLATFORM_OWNER_PASSWORD was not set)' : ''}`,
  );
  console.log(`   ⚠️  Change this password immediately after first login!`);
}
