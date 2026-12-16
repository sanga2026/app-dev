/**
 * Public halves of our signing keys. A licence file or update package is
 * accepted only if it was signed with the matching private key, which is
 * kept by us and never shipped (see deploy/tools/release-keys.mjs and
 * docs/on-premise.md → "Keys").
 *
 * Replacing a key: run `release-keys.mjs keygen` into a new folder, paste
 * the new public key here, release a new version. Licences and packages
 * signed with the old key then stop being accepted by that version.
 *
 * Outside production a test key can be supplied through LICENCE_PUBLIC_KEY /
 * RELEASE_PUBLIC_KEY; production always uses the keys below.
 */
const LICENCE_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAH3ilNcxjXNdv1U8m1mmbSvYhg2cUyU5LyhhrW5JF548=
-----END PUBLIC KEY-----
`;

const RELEASE_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAHzhdtYo3oRpUZ6ZsKxnRnWdtPlFhmp5Ffo0bSPKetc4=
-----END PUBLIC KEY-----
`;

const override = (name: string): string | null =>
  process.env.NODE_ENV !== 'production' && process.env[name] ? process.env[name]!.replace(/\\n/g, '\n') : null;

export const licencePublicKey = (): string => override('LICENCE_PUBLIC_KEY') ?? LICENCE_PUBLIC_KEY;
export const releasePublicKey = (): string => override('RELEASE_PUBLIC_KEY') ?? RELEASE_PUBLIC_KEY;
