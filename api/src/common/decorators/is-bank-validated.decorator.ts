// src/common/decorators/is-bank-validated.ts

import { registerDecorator, ValidationOptions } from 'class-validator';
// 🚀 Adjust this import path if your AppValidators is located elsewhere
import { AppValidators } from '../utils/app-validators.util';

/* =========================================================================
 * 1. CORE IDENTITY DECORATORS
 * ========================================================================= */

export function IsBankEmail(validationOptions?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isBankEmail',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate: (value: any) =>
          typeof value === 'string' && AppValidators.EMAIL_REGEX.test(value),
        defaultMessage: () => 'Invalid email address format.',
      },
    });
  };
}

export function IsBankIdentifier(validationOptions?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isBankIdentifier',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate: (value: any) => {
          if (typeof value !== 'string') return false;

          // 🛡️ Hacker-Free logic: Check if it's a valid email OR numeric username
          const isEmail = AppValidators.EMAIL_REGEX.test(value);
          const isNumericUsername = AppValidators.USERNAME_REGEX.test(value);

          return isEmail || isNumericUsername;
        },
        defaultMessage: () =>
          'Identifier must be a valid email or a system ID.',
      },
    });
  };
}

export function IsBankPassword(validationOptions?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isBankPassword',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate: (value: any) =>
          typeof value === 'string' && AppValidators.PASSWORD_REGEX.test(value),
        defaultMessage: () =>
          'Password must be 8-25 chars with uppercase, lowercase, number, and special character.',
      },
    });
  };
}

export function IsBankName(
  type: 'first' | 'middle' | 'last',
  validationOptions?: ValidationOptions,
) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: type === 'first' ? 'isBankFirstName' : type === 'middle' ? 'isBankMiddleName' : 'isBankLastName',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate: (value: any) => {
          if (typeof value !== 'string') return false;

          let regex: RegExp;
          if (type === 'first') {
            regex = AppValidators.FIRST_NAME_REGEX;
          } else if (type === 'middle') {
            // Make sure you define MIDDLE_NAME_REGEX in your AppValidators file!
            // It is usually the same as FIRST_NAME_REGEX but might allow fewer minimum characters.
            regex = AppValidators.MIDDLE_NAME_REGEX;
          } else {
            regex = AppValidators.LAST_NAME_REGEX;
          }

          return regex.test(value.trim());
        },
        defaultMessage: () => {
          if (type === 'first') {
            return 'First name must be between 2 and 100 characters long and contain only letters.';
          }
          if (type === 'middle') {
            return 'Middle name must contain only letters and valid name characters.';
          }
          return 'Last name must contain only letters and valid name characters.';
        },
      },
    });
  };
}

export function IsBankMobile(validationOptions?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isBankMobile',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate: (value: any) => {
          if (typeof value !== 'string') return false;

          // 1. 🛡️ Hacker-Free: Strip all non-numeric characters (removes the '+', spaces, dashes)
          const cleanValue = value.replace(/\D/g, '');

          // 2. 🌍 Define the country codes your platform actively supports (without the '+')
          const supportedCodes = ['91', '1', '44', '971'];

          let finalValue = cleanValue;

          // 3. 🔍 Dynamically check for and strip the country code
          for (const code of supportedCodes) {
            // If the string starts with the country code AND the remaining length is exactly 10
            if (
              cleanValue.startsWith(code) &&
              cleanValue.length === code.length + 10
            ) {
              finalValue = cleanValue.substring(code.length);
              break; // Stop searching once we find a match
            }
          }

          // 4. ✅ Validate the pure 10-digit base number against your core regex
          return AppValidators.MOBILE_REGEX.test(finalValue);
        },
        defaultMessage: () =>
          'Mobile number must be a valid 10-digit number with a supported country code.',
      },
    });
  };
}

/* =========================================================================
 * 2. REGULATORY & COMPLIANCE DECORATORS (NEW)
 * ========================================================================= */

export function IsBankIfscPrefix(validationOptions?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isBankIfscPrefix',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate: (value: any) => {
          if (typeof value !== 'string') return false;
          // 🛡️ Forgive lowercase inputs but enforce the 4-letter rule
          return AppValidators.IFSC_PREFIX_REGEX.test(value.trim());
        },
        defaultMessage: () =>
          'IFSC Prefix must be exactly 4 letters (e.g., SBIN).',
      },
    });
  };
}

export function IsBankTaxId(validationOptions?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isBankTaxId',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate: (value: any) => {
          if (typeof value !== 'string') return false;
          return AppValidators.TAX_ID_REGEX.test(value.trim());
        },
        defaultMessage: () =>
          'GSTIN must be exactly 15 alphanumeric characters (e.g. 27ABCDE1234F1Z5). For the institution\'s own PAN, use the separate PAN field instead.',
      },
    });
  };
}

export function IsBankPostalCode(validationOptions?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isBankPostalCode',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate: (value: any) => {
          if (typeof value !== 'string') return false;
          // 🛡️ Hacker-Free: Strip spaces in case user types "400 013" instead of "400013"
          const cleanValue = value.replace(/\s/g, '');
          return AppValidators.POSTAL_CODE_REGEX.test(cleanValue);
        },
        defaultMessage: () => 'Postal Code (PIN) must be exactly 6 digits.',
      },
    });
  };
}

export function IsBankRegistrationNumber(
  validationOptions?: ValidationOptions,
) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isBankRegistrationNumber',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate: (value: any) => {
          if (typeof value !== 'string') return false;

          // 🛡️ Hacker-Free: Trim whitespace and force check the length first
          const cleanValue = value.trim();

          if (cleanValue.length !== 21) return false;

          // 🚀 FIX: You must 'return' the result of the test!
          return AppValidators.CIN_REGEX.test(cleanValue);
        },
        defaultMessage: () =>
          'Registration Number must be a valid 21-character CIN (e.g., U74140KA2026PLC123456).',
      },
    });
  };
}

export function IsBankPan(validationOptions?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isBankPan',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate: (value: any) =>
          typeof value === 'string' &&
          AppValidators.PAN_REGEX.test(value.trim()),
        defaultMessage: () => 'PAN must be in the format ABCDE1234F.',
      },
    });
  };
}

export function IsBankSwiftCode(validationOptions?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isBankSwiftCode',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate: (value: any) =>
          typeof value === 'string' &&
          AppValidators.SWIFT_CODE_REGEX.test(value.trim()),
        defaultMessage: () =>
          'SWIFT/BIC Code must be 8 or 11 alphanumeric characters (e.g., SBININBB or SBININBB123).',
      },
    });
  };
}

// A date-of-birth (or any other "must have already happened") field —
// class-validator's own @IsDateString() only checks the string is a valid
// ISO date, not that it's sane relative to "now". Compares by calendar date
// only (not time-of-day) so "today" is still accepted — only a date that
// hasn't happened yet is rejected.
export function IsPastDate(validationOptions?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isPastDate',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate: (value: any) => {
          if (typeof value !== 'string' && !(value instanceof Date)) return false;
          const parsed = new Date(value);
          if (Number.isNaN(parsed.getTime())) return false;
          const todayEnd = new Date();
          todayEnd.setHours(23, 59, 59, 999);
          return parsed.getTime() <= todayEnd.getTime();
        },
        defaultMessage: () => 'Date cannot be in the future.',
      },
    });
  };
}

export function IsBankRbiLicense(validationOptions?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isBankRbiLicense',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate: (value: any) =>
          typeof value === 'string' &&
          AppValidators.RBI_LICENSE_REGEX.test(value.trim()),
        defaultMessage: () =>
          'RBI License Number must be 4-30 characters (letters, numbers, dot, hyphen, slash, space).',
      },
    });
  };
}
