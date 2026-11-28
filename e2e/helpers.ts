import { expect, type Page, type APIRequestContext } from '@playwright/test'

export const MAILPIT = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324'
export const DEMO_CIRCLE = '00000000-0000-4000-b000-000000000001'
export const USERS = {
  subject: 'peter.brandt@demo.memind.test',
  family: 'julia.brandt@demo.memind.test',
  family2: 'thomas.brandt@demo.memind.test',
  doctor: 'dr.keller@demo.memind.test',
} as const

interface MailpitSummary {
  ID: string
  Created: string
}

async function latestMagicLink(request: APIRequestContext, email: string, after: number): Promise<string> {
  let link: string | undefined
  await expect
    .poll(
      async () => {
        const res = await request.get(`${MAILPIT}/api/v1/search`, { params: { query: `to:"${email}"` } })
        const body = (await res.json()) as { messages: MailpitSummary[] }
        const fresh = body.messages.find((m) => new Date(m.Created).getTime() >= after - 1000)
        if (!fresh) return undefined
        const msg = (await (await request.get(`${MAILPIT}/api/v1/message/${fresh.ID}`)).json()) as { Text: string; HTML: string }
        const match = (msg.HTML || msg.Text).match(/https?:\/\/[^\s"'<>]+\/auth\/v1\/verify[^\s"'<>]+/)
        link = match?.[0].replaceAll('&amp;', '&')
        return link
      },
      { timeout: 15_000, message: `magic link mail for ${email}` },
    )
    .toBeTruthy()
  return link as string
}

/** Signs in through the real magic-link flow: login form → email in Mailpit → link → app. */
export async function signInWithMagicLink(page: Page, email: string, opts: { fromCurrentPage?: boolean } = {}) {
  const startedAt = Date.now()
  if (!opts.fromCurrentPage) await page.goto('/login')
  await page.getByLabel('E-Mail-Adresse').fill(email)
  const sent = page.getByText('Bitte schauen Sie in Ihr Postfach')
  // Supabase Auth rate-limits repeated links per user (max_frequency); retry after a short pause.
  for (let attempt = 0; attempt < 4; attempt++) {
    await page.getByRole('button', { name: 'Anmeldelink senden' }).click()
    await expect(sent.or(page.getByRole('alert'))).toBeVisible()
    if (await sent.isVisible()) break
    await page.waitForTimeout(1500)
  }
  await expect(sent).toBeVisible()
  const link = await latestMagicLink(page.request, email, startedAt)
  await page.goto(link)
  // wait until the app has exchanged the code and left the callback page
  await page.waitForURL((u) => !u.pathname.startsWith('/auth/') && u.pathname !== '/login', { timeout: 15_000 })
  await page.waitForLoadState('networkidle')
}

export const DEMO_PIN = '2468'

export const freshEmail = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}@test.memind.test`
