'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { emptyBillingState, type BillingState } from '@/lib/billing/access'
import { isWriteDisabled } from '@/lib/billing/read-only'

export interface BillingStatusPayload extends BillingState {
  is_billing_manager?: boolean
  configured?: boolean
  schemaPending?: boolean
}

interface BillingContextValue {
  state: BillingStatusPayload
  refresh: () => Promise<void>
  isReadOnly: boolean
  isBillingManager: boolean
  configured: boolean
  schemaPending: boolean
  loading: boolean
}

const FAIL_OPEN: BillingStatusPayload = emptyBillingState({
  access: 'full',
  enforcement_mode: 'off',
  is_billing_manager: false,
  configured: false,
  schemaPending: false,
})

const BillingContext = createContext<BillingContextValue | undefined>(undefined)

function asPayload(body: unknown): BillingStatusPayload {
  if (!body || typeof body !== 'object') return FAIL_OPEN
  const raw = body as Record<string, unknown>
  const nested = raw.state && typeof raw.state === 'object' ? (raw.state as Record<string, unknown>) : raw
  return {
    ...FAIL_OPEN,
    ...(nested as Partial<BillingStatusPayload>),
    access: (nested.access as BillingStatusPayload['access']) || 'full',
    is_billing_manager: Boolean(raw.is_billing_manager ?? nested.is_billing_manager),
    configured: Boolean(raw.configured ?? nested.configured),
    schemaPending: Boolean(raw.schemaPending ?? nested.schemaPending),
  }
}

export function BillingProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<BillingStatusPayload>(FAIL_OPEN)
  const [loading, setLoading] = useState(true)
  const fetched = useRef(false)

  const refresh = useCallback(async () => {
    try {
      const response = await fetch('/api/billing/status', { cache: 'no-store' })
      if (!response.ok) {
        setState(FAIL_OPEN)
        return
      }
      const body = await response.json()
      setState(asPayload(body))
    } catch {
      setState(FAIL_OPEN)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (fetched.current) return
    fetched.current = true
    void refresh()
  }, [refresh])

  const value = useMemo<BillingContextValue>(() => ({
    state,
    refresh,
    isReadOnly: isWriteDisabled(state.access),
    isBillingManager: Boolean(state.is_billing_manager),
    configured: Boolean(state.configured),
    schemaPending: Boolean(state.schemaPending),
    loading,
  }), [state, refresh, loading])

  return <BillingContext.Provider value={value}>{children}</BillingContext.Provider>
}

export function useBilling(): BillingContextValue {
  const context = useContext(BillingContext)
  if (!context) {
    return {
      state: FAIL_OPEN,
      refresh: async () => undefined,
      isReadOnly: false,
      isBillingManager: false,
      configured: false,
      schemaPending: false,
      loading: false,
    }
  }
  return context
}
