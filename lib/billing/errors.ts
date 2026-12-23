export type BillingErrorCode = 'BILLING_SEAT_LIMIT' | 'BILLING_READ_ONLY'

export interface SeatDetail {
  limit: number
  used: number
  reserved: number
  needed: number
}

export interface ParsedBillingError {
  code: BillingErrorCode
  message: string
  seat?: SeatDetail
}

const PREFIX = /^(BILLING_SEAT_LIMIT|BILLING_READ_ONLY):\s*/i

export function isBillingErrorCode(code: string | null | undefined): code is BillingErrorCode {
  return code === 'BILLING_SEAT_LIMIT' || code === 'BILLING_READ_ONLY'
}

export function parseBillingError(error: {
  code?: string
  message?: string
  details?: string
  hint?: string
} | null | undefined): ParsedBillingError | null {
  if (!error) return null

  const rawMessage = (error.message || '').trim()
  const fromPrefix = rawMessage.match(PREFIX)
  const codeFromMessage = fromPrefix?.[1]?.toUpperCase() as BillingErrorCode | undefined
  const code =
    (isBillingErrorCode(error.code) ? error.code : null) ||
    (isBillingErrorCode(codeFromMessage) ? codeFromMessage : null) ||
    (error.code === 'PT402' && rawMessage.toUpperCase().includes('SEAT')
      ? 'BILLING_SEAT_LIMIT'
      : error.code === 'PT402'
        ? 'BILLING_READ_ONLY'
        : null)

  if (!code) {
    if (rawMessage.toUpperCase().includes('BILLING_SEAT_LIMIT')) {
      return {
        code: 'BILLING_SEAT_LIMIT',
        message: stripPrefix(rawMessage),
        seat: parseSeatDetail(error.details || error.hint || rawMessage),
      }
    }
    if (rawMessage.toUpperCase().includes('BILLING_READ_ONLY')) {
      return { code: 'BILLING_READ_ONLY', message: stripPrefix(rawMessage) }
    }
    return null
  }

  return {
    code,
    message: stripPrefix(rawMessage) || defaultMessage(code),
    seat: code === 'BILLING_SEAT_LIMIT' ? parseSeatDetail(error.details || error.hint || rawMessage) : undefined,
  }
}

export function stripPrefix(message: string): string {
  return message.replace(PREFIX, '').trim()
}

export function defaultMessage(code: BillingErrorCode): string {
  if (code === 'BILLING_SEAT_LIMIT') {
    return 'All paid seats are in use. A Master can add seats or upgrade the plan in Settings → Billing.'
  }
  return 'Your company is read-only. Choose a plan in Settings → Billing to make changes.'
}

export function parseSeatDetail(raw: string | null | undefined): SeatDetail | undefined {
  if (!raw) return undefined
  const jsonMatch = raw.match(/\{[\s\S]*\}/)
  if (!jsonMatch) return undefined
  try {
    const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>
    const limit = Number(parsed.limit)
    const used = Number(parsed.used)
    const reserved = Number(parsed.reserved)
    const needed = Number(parsed.needed ?? 1)
    if ([limit, used, reserved, needed].some((value) => Number.isNaN(value))) return undefined
    return { limit, used, reserved, needed }
  } catch {
    return undefined
  }
}

export function billingHttpStatus(code: BillingErrorCode): 402 {
  void code
  return 402
}

export function joinSeatLimitMessage(companyName: string | null | undefined): string {
  const company = (companyName || 'this company').trim() || 'this company'
  return `This company has no open paid seats right now. Ask a Master at ${company} to add a seat, then use this link again.`
}

export function billingAwareMessage(error: unknown, fallback: string): string {
  if (!error) return fallback
  if (typeof error === 'string') {
    const parsed = parseBillingError({ message: error })
    return parsed?.message || error || fallback
  }
  if (typeof error === 'object') {
    const record = error as { code?: string; message?: string; details?: string; hint?: string; error?: string }
    const parsed = parseBillingError({
      code: record.code,
      message: record.message || record.error,
      details: record.details,
      hint: record.hint,
    })
    if (parsed) return parsed.message
    if (record.message) return record.message
    if (record.error) return record.error
  }
  return fallback
}

export function friendlyBillingToast(
  parsed: ParsedBillingError,
  options?: { isMaster?: boolean }
): { message: string; actionLabel?: string; actionHref?: string } {
  if (parsed.code === 'BILLING_SEAT_LIMIT') {
    return {
      message: parsed.message,
      actionLabel: options?.isMaster ? 'Add seats' : undefined,
      actionHref: options?.isMaster ? '/settings?tab=billing' : undefined,
    }
  }
  return {
    message: parsed.message,
    actionLabel: options?.isMaster ? 'Go to Billing' : undefined,
    actionHref: options?.isMaster ? '/settings?tab=billing' : undefined,
  }
}
