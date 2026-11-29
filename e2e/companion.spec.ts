import { expect, test } from '@playwright/test'
import { DEMO_CIRCLE, USERS, signInWithMagicLink } from './helpers'
import { admin } from '../tests/integration/helpers'

// PROTOTYP Begleitmodus (design "memind-pulse"): fake camera and microphone come from the Playwright config.
const C = `/c/${DEMO_CIRCLE}`

test.describe.serial('Begleitmodus (prototype)', () => {
  test.use({ permissions: ['microphone', 'camera'], viewport: { width: 412, height: 915 } })
  test.beforeAll(async () => {
    await admin().from('patient_settings').update({ ambient_enabled: true, ambient_photo_seconds: 15 }).eq('circle_id', DEMO_CIRCLE)
    // Julia was recognised a few minutes ago (independent of the clock: the seed's visit may be "yesterday" after midnight)
    // two inserts: in one batch the missing "people" of the first row would be sent as null
    await admin().from('ambient_segments').insert({ circle_id: DEMO_CIRCLE, kind: 'speech', at: new Date(Date.now() - 30_000).toISOString(), transcript: 'Ich lege meine Brille auf das Sideboard neben das grüne Buch.' })
    await admin().from('ambient_segments').insert({ circle_id: DEMO_CIRCLE, kind: 'presence', at: new Date(Date.now() - 20_000).toISOString(), people: ['00000000-0000-4000-c000-000000000002'] })
  })
  test.afterAll(async () => {
    await admin().from('patient_settings').update({ ambient_enabled: false, ambient_photo_seconds: 60 }).eq('circle_id', DEMO_CIRCLE)
  })

  test('opens by itself: brains, "Begleitmodus läuft", no "Hilf mir" button, who was here today', async ({ page }) => {
    await signInWithMagicLink(page, USERS.subject)
    await page.goto(`${C}/patient`)
    await expect(page.getByTestId('companion-bar')).toContainText('Begleitmodus läuft')
    await expect(page.getByTestId('companion-hero')).toContainText('Hallo, Peter.')
    await expect(page.getByTestId('companion-label')).toHaveText(/Verbunden/i)
    await expect(page.getByRole('button', { name: 'Hilf mir, mich zu erinnern' })).toHaveCount(0)
    await expect(page.getByText('Mikrofon an · Kamera an')).toBeVisible()
    await expect(page.getByTestId('recognized-person')).toContainText('Julia ist da.')
    await expect(page.getByTestId('recognized-person')).toContainText('Deine Tochter')

    // a photo of the surroundings arrives in the protocol within the interval
    await expect.poll(async () => (await admin().from('ambient_segments').select('id').eq('circle_id', DEMO_CIRCLE).eq('kind', 'photo')).data?.length ?? 0, { timeout: 30_000 }).toBeGreaterThan(0)
  })

  test('a question is answered automatically from the day\'s protocol', async ({ page }) => {
    await signInWithMagicLink(page, USERS.subject)
    await page.goto(`${C}/patient`)
    await page.getByRole('button', { name: 'Frage eintippen' }).click()
    await page.getByLabel('Deine Frage').fill('Wo ist meine Brille')
    await page.getByRole('button', { name: 'Fragen', exact: true }).click()
    await expect(page.getByTestId('companion-question')).toHaveText('Wo ist meine Brille?')
    await expect(page.getByTestId('companion-answer')).toContainText('Ich lege meine Brille auf das Sideboard neben das grüne Buch.', { timeout: 20_000 })
    await expect(page.getByTestId('companion-label')).toHaveText(/Automatische Antwort|Verbunden/i)
    await expect(page.getByText('Aus deinem Tag')).toBeVisible()
    await page.getByRole('button', { name: 'Danke' }).click()
    await expect(page.getByTestId('companion-question')).toHaveCount(0)
  })

  test('pause stops the recording', async ({ page }) => {
    await signInWithMagicLink(page, USERS.subject)
    await page.goto(`${C}/patient`)
    await page.getByTestId('companion-toggle').click()
    await expect(page.getByTestId('companion-bar')).toContainText('Begleitmodus pausiert')
    await expect(page.getByTestId('companion-hero')).toHaveAttribute('data-stage', 'paused')
    await expect(page.getByText('Mikrofon aus · Kamera aus')).toBeVisible()
  })

  test('the family sees the day\'s protocol and the memories made from it', async ({ page }) => {
    await signInWithMagicLink(page, USERS.family2)
    await page.getByRole('link', { name: 'Protokoll' }).first().click()
    await expect(page.getByTestId('protocol-page')).toBeVisible()
    await expect(page.getByTestId('protocol-list')).toContainText('Ich lege meine Brille auf das Sideboard')
    await expect(page.getByTestId('protocol-entry').filter({ hasText: 'Frage' }).first()).toContainText('Wo ist meine Brille?')
    await expect(page.getByTestId('protocol-memories')).toContainText('Julia war da')
    await expect(page.getByTestId('protocol-entry').and(page.locator('[data-kind="photo"]')).first()).toBeVisible()
  })
})
