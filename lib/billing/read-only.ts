import type { AccessLevel } from './access'

/** True when the company may view data but cannot create or edit records. */
export function isWriteDisabled(access: AccessLevel | string | null | undefined): boolean {
  return access === 'read_only'
}
