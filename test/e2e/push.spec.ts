import { execFileSync } from 'node:child_process'
import { createServer, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { webcrypto } from 'node:crypto'
import { expect, test } from '@playwright/test'

const b64url = (b: Uint8Array) => Buffer.from(b).toString('base64url')

test('notifications: service worker registered, card subscribes, /api/push/test reaches a stub push endpoint', async ({ page, context }) => {
  // A tiny push service: accepts the POST and records what the Worker sent.
  const got: { url: string; headers: IncomingHttpHeaders; bytes: number }[] = []
  const stub = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => { got.push({ url: req.url ?? '', headers: req.headers, bytes: Buffer.concat(chunks).length }); res.statusCode = 201; res.end() })
  })
  await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r))
  const endpoint = `http://127.0.0.1:${(stub.address() as AddressInfo).port}/push/e2e-device`

  try {
    await context.grantPermissions(['notifications'])
    await page.setViewportSize({ width: 360, height: 740 })
    await page.goto('/settings/profile') // signed in via the shared storageState
    await expect(page.getByRole('heading', { name: 'Notifications' })).toBeVisible()

    // The service worker is registered and active.
    const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)
    expect(scope).toMatch(/\/$/)
    expect(await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration('/'))?.active)).toBe(true)

    // Headless hosts can omit Web Push or deny permission; check the actual UI state, not an assumed capability.
    const card = page.getByTestId('notifications-card')
    const turnOn = card.getByRole('button', { name: 'Turn on notifications' })
    const unsupported = card.getByText('This browser cannot receive notifications.')
    const denied = card.getByText('Notifications are blocked for this site.')
    await expect(turnOn.or(unsupported).or(denied)).toBeVisible()
    if (await turnOn.isVisible()) {
      await turnOn.click()
      await expect(card.getByText('On for this device').or(card.getByRole('alert'))).toBeVisible({ timeout: 20_000 })
    } else {
      console.log('Real browser push unavailable in this runner; exercising server delivery with the local stub.')
    }

    // Register a stub device (browser-shaped keys) the same way the SPA does, then send a test to it.
    const pair = (await webcrypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
    const keys = { p256dh: b64url(new Uint8Array(await webcrypto.subtle.exportKey('raw', pair.publicKey))), auth: b64url(webcrypto.getRandomValues(new Uint8Array(16))) }
    const csrf = (await (await page.request.get('/api/auth/me')).json()).csrf as string
    const h = { 'X-CSRF-Token': csrf, Origin: new URL(page.url()).origin }
    const sub = await page.request.post('/api/push/subscribe', { headers: h, data: { endpoint, keys } })
    expect(sub.status()).toBe(200)

    const noCsrf = await page.request.post('/api/push/test', { data: {} })
    expect(noCsrf.status()).toBe(403)

    const r = await page.request.post('/api/push/test', { headers: h, data: {} })
    expect(r.status()).toBe(200)
    const out = await r.json()
    expect(out.sent).toBeGreaterThanOrEqual(1)
    expect(got).toHaveLength(1)
    expect(got[0].headers['content-encoding']).toBe('aes128gcm')
    expect(got[0].headers.ttl).toBe('86400')
    expect(got[0].headers.authorization).toMatch(/^vapid t=/)
    expect(got[0].bytes).toBeGreaterThan(86) // header (86) + at least the tag-padded ciphertext

    await page.request.delete('/api/push/subscribe', { headers: h, data: { endpoint } })
    expect((await page.request.post('/api/push/test', { headers: h, data: {} })).status()).toBe(200)
    expect(got).toHaveLength(1) // removed: nothing more reaches the stub

    await page.reload()
    await expect(page.getByRole('heading', { name: 'Notifications' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.screenshot({ path: 'docs/screenshots/notifications-360.png' })
  } finally {
    await new Promise<void>((r) => stub.close(() => r()))
  }
})

test('logout releases this device; signing in claims it for the signed-in person', async ({ page, browser, baseURL }) => {
  const endpoint = 'http://127.0.0.1:9/push/logout-device' // never contacted: only the subscription row matters here
  const pair = (await webcrypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  const keys = { p256dh: b64url(new Uint8Array(await webcrypto.subtle.exportKey('raw', pair.publicKey))), auth: b64url(webcrypto.getRandomValues(new Uint8Array(16))) }

  // A fresh browser (its own session) whose push manager reports a subscription, as a phone that already enabled push would.
  const ctx = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, viewport: { width: 1280, height: 800 } })
  await ctx.grantPermissions(['notifications'])
  const { public_key: vapidKey } = await (await page.request.get('/api/push/vapid')).json()
  expect(vapidKey).toBeTruthy()
  await ctx.addInitScript(({ endpoint, keys, vapidKey }) => {
    const bytes = Uint8Array.from(atob(vapidKey.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - vapidKey.length % 4) % 4)), c => c.charCodeAt(0))
    const sub = { endpoint, options: { applicationServerKey: bytes.buffer }, toJSON: () => ({ endpoint, keys }), unsubscribe: async () => true }
    // Model an existing subscription even on headless browsers without a real push service.
    if (!('PushManager' in window)) Object.defineProperty(window, 'PushManager', { value: class {} })
    if (!('pushManager' in ServiceWorkerRegistration.prototype)) {
      Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', { get: () => ({ getSubscription: async () => sub }) })
    } else {
      PushManager.prototype.getSubscription = async () => sub as unknown as PushSubscription
    }
    Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'granted' })
  }, { endpoint, keys, vapidKey })
  // Query only the disposable local database, rather than sending repeated tests and hitting the 5/min rate limit.
  const mine = () => {
    const result = JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', '.e2e-state', '--json', '--command',
      "SELECT COUNT(*) AS n FROM push_subscriptions WHERE endpoint='http://127.0.0.1:9/push/logout-device'"], { encoding: 'utf8' }))
    return result[0].results[0].n as number
  }
  try {
    const p2 = await ctx.newPage()
    await p2.goto('/login')
    await p2.evaluate(async () => { await navigator.serviceWorker.ready })
    await p2.getByLabel('Email').fill('admin@example.com')
    await p2.getByLabel('Password').fill('correct horse battery')
    await p2.getByRole('button', { name: 'Log in' }).click()
    await expect(p2.getByRole('heading', { name: 'Today', exact: true })).toBeVisible()
    await expect.poll(mine, { timeout: 10_000 }).toBe(1) // claimed on sign-in (upsert by endpoint)

    await p2.getByRole('button', { name: 'Log out' }).first().click()
    await p2.waitForURL(/\/login$/)
    expect(await mine()).toBe(0) // the subscription row is gone with the session
  } finally {
    await ctx.close()
  }
})
