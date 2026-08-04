/**
 * Organizational hierarchy level — independent of `roleType`/permissions, this
 * captures "who reports to whom" for the reporting-chain view on a user's profile.
 * A custom bank role isn't automatically any particular level; it's set explicitly
 * (defaulting from the mapping in users.service.ts for the built-in system roles).
 */
export enum HierarchyLevel {
  L1_PLATFORM_OWNER = 'L1',
  L2_BANK_OWNER = 'L2',
  L3_BRANCH_OWNER = 'L3',
  L4_BRANCH_STAFF = 'L4',
}
