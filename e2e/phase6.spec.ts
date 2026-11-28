import { expect, test } from '@playwright/test'
import { DEMO_CIRCLE, USERS, signInWithMagicLink } from './helpers'

const C = `/c/${DEMO_CIRCLE}`
const berlin = (d: Date) => new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d)
const berlinHour = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', hourCycle: 'h23' }).format(new Date()))

test('the next visit appears on the patient home', async ({ page }) => {
  await signInWithMagicLink(page, USERS.subject)
  await page.getByRole('link', { name: 'Erinnerungsmodus öffnen' }).click()
  const card = page.getByTestId('next-visit')
  await expect(card).toContainText('Julia, Tochter')
  await expect(card).toContainText(/um 15:00 Uhr/)
  await expect(card).toContainText('Julia kommt zum Kaffee')
})

test.describe.serial('family area', () => {
  test('a missed medication shows in the family summary; confirming in patient mode clears it', async ({ page, browser }) => {
    test.skip(berlinHour() < 2, 'needs a dose earlier today (Berlin)')
    const due = berlin(new Date(Date.now() - 90 * 60_000))
    await signInWithMagicLink(page, USERS.family)
    await page.goto(`${C}/family/medications`)
    await page.getByRole('button', { name: 'Medikament eintragen' }).click()
    await page.getByLabel('Name').fill('Eisentablette')
    await page.getByLabel('Einnahmezeiten 1').fill(due)
    await page.getByRole('button', { name: 'Speichern' }).click()
    await expect(page.getByTestId('doses').locator('li', { hasText: 'Eisentablette' })).toContainText('nicht bestätigt')

    await page.getByRole('link', { name: 'Übersicht' }).first().click()
    await expect(page.getByTestId('missed-medications')).toContainText(`Eisentablette (${due} Uhr)`)
    await expect(page.getByTestId('daily-summary')).toContainText('nicht bestätigt')

    const ctx = await browser.newContext()
    const patient = await ctx.newPage()
    await signInWithMagicLink(patient, USERS.subject)
    await patient.getByRole('link', { name: 'Erinnerungsmodus öffnen' }).click()
    const med = patient.getByTestId('due-medication')
    // several doses may be open today (seed): confirm them one after another
    for (let i = 0; i < 8 && !(await med.getByText('Danke, ist notiert.').isVisible()); i++) {
      const reloaded = patient.waitForResponse((r) => r.url().includes('/rpc/medication_day'))
      await med.getByRole('button', { name: 'Genommen' }).click()
      await reloaded
      await patient.waitForTimeout(200)
    }
    await expect(med).toContainText('Danke, ist notiert.')
    await ctx.close()

    await page.reload()
    await expect(page.getByTestId('daily-summary')).toBeVisible()
    await expect(page.getByTestId('missed-medications').filter({ hasText: 'Eisentablette' })).toHaveCount(0)
  })

  test('family adds a visit, enters the mood, and follows a suggestion', async ({ page }) => {
    await signInWithMagicLink(page, USERS.family)
    await page.goto(`${C}/family/appointments`)
    await page.getByLabel('Was?').fill('Thomas bringt die Enkel')
    await page.getByLabel('Wer kommt? (optional)').selectOption({ label: 'Thomas Brandt' })
    await page.getByLabel('Wann?').fill('2030-05-04T16:30')
    await page.getByRole('button', { name: 'Speichern' }).click()
    await expect(page.getByTestId('appointments')).toContainText('Thomas bringt die Enkel')
    await expect(page.getByTestId('appointments')).toContainText('16:30')

    await page.getByRole('link', { name: 'Übersicht' }).first().click()
    await page.getByRole('button', { name: 'ruhig', exact: true }).click()
    await expect(page.getByRole('button', { name: 'ruhig', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText('eingetragen von Julia Brandt')).toBeVisible()
    await expect(page.getByTestId('daily-summary')).toContainText('Hinweise genutzt')
    await expect(page.getByText('Beschreibt die Nutzung von Memind, keine Gesundheit.')).toBeVisible()

    const suggestion = page.getByTestId('missing').getByRole('link', { name: 'Ein Foto von Julia Brandt hinzufügen' })
    await suggestion.click()
    await expect(page.getByRole('heading', { name: 'Julia Brandt' })).toBeVisible()
  })
})
