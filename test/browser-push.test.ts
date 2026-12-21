import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { claimThisDevice } from '../ui/src/lib/push'
import { api } from '../ui/src/lib/api'

vi.mock('../ui/src/lib/api', () => ({ api: vi.fn() }))
const request = vi.mocked(api)
const endpoint = 'https://push.example/device'
const publicKey = 'AQID'
function install(bytes: number[] | null) {
  const sub = {
    endpoint,
    options: { applicationServerKey: bytes === null ? null : Uint8Array.from(bytes).buffer },
    toJSON: () => ({ endpoint, keys: { p256dh: 'test', auth: 'test' } }),
  }
  vi.stubGlobal('window', { PushManager: class {}, Notification: class {} })
  vi.stubGlobal('Notification', { permission: 'granted' })
  vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription: async () => sub } }) } })
  return sub
}
beforeEach(() => {
  request.mockReset()
  request.mockImplementation(async (path) => path === '/api/push/vapid' ? { public_key: publicKey } : { ok: true })
})
afterEach(() => vi.unstubAllGlobals())

describe('claimThisDevice VAPID reconciliation', () => {
  it('registers a compatible subscription', async () => {
    const sub = install([1, 2, 3])
    await claimThisDevice()
    expect(request).toHaveBeenCalledWith('/api/push/subscribe', { method: 'POST', body: sub.toJSON() })
  })
  it.each([{ bytes: [1, 2, 4] }, { bytes: [1, 2] }, { bytes: null }])('does not claim an incompatible subscription ($bytes)', async ({ bytes }) => {
    install(bytes)
    await claimThisDevice()
    expect(request).toHaveBeenCalledWith('/api/push/subscribe', { method: 'DELETE', body: { endpoint } })
    expect(request.mock.calls.some(([, opts]) => opts?.method === 'POST')).toBe(false)
  })
})
