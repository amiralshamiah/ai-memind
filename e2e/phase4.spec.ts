import { expect, test } from '@playwright/test'
import { DEMO_CIRCLE, USERS, signInWithMagicLink } from './helpers'

const C = `/c/${DEMO_CIRCLE}`

test.describe.serial('memory library', () => {
  test('subject searches, filters, pins and hides; interview quotes stay verbatim', async ({ page }) => {
    await signInWithMagicLink(page, USERS.subject)
    await page.goto(`${C}/me/memories`)
    const library = page.getByTestId('library')
    await expect(library).toContainText('Schulden nach dem Hausbau')
    await expect(library).toContainText('für Familie verborgen')

    await page.getByLabel('Suchen').fill('Hochzeit')
    await page.getByRole('button', { name: 'Suchen' }).click()
    await expect(page.getByRole('status')).toHaveText(/\d+ Treffer/)
    await expect(library.locator('h2').first()).toHaveText('Hochzeit mit Anna')
    await page.getByRole('button', { name: 'Alle zeigen' }).click()

    await page.getByLabel('Nur angeheftete').check()
    await expect(library.locator('h2')).toHaveText(['Hochzeit mit Anna'])
    await page.getByLabel('Nur angeheftete').uncheck()

    await page.getByLabel('Lebensbereich').selectOption('work')
    // order-independent: the seed has more than one work memory since phase 7
    await expect(library.locator('h2', { hasText: 'Erste Stelle bei der Werft' })).toBeVisible()
    await expect(library.locator('h2', { hasText: 'Hochzeit mit Anna' })).toHaveCount(0)
    await page.getByLabel('Lebensbereich').selectOption('')

    const card = library.locator('li', { hasText: 'Michael und das Butterbrot' })
    await card.getByRole('link', { name: 'Bearbeiten' }).click()
    await expect(page.getByLabel('Wörtliches Zitat')).toHaveAttribute('readonly', '')
    await expect(page.getByText('Das Zitat stammt wörtlich aus deinem Gespräch und bleibt unverändert.')).toBeVisible()
    await page.getByRole('link', { name: 'Zurück' }).click()

    await page.getByRole('link', { name: 'Erinnerung aufschreiben' }).click()
    await page.getByLabel('Titel').fill('Der erste Fernseher')
    await page.getByLabel('Was ist passiert?').fill('1962 kam der erste Fernseher ins Wohnzimmer, alle Nachbarn kamen zum Schauen.')
    await page.getByLabel('Lebensbereich').selectOption('homes')
    await page.getByLabel('Ayşe Demir').check()
    await page.getByRole('button', { name: 'Speichern' }).click()
    await expect(library).toContainText('Der erste Fernseher')
    await expect(library.locator('li', { hasText: 'Der erste Fernseher' })).toContainText('Ayşe Demir')
  })

  test('family never sees hidden memories and adds "told" entries of their own', async ({ page }) => {
    await signInWithMagicLink(page, USERS.family)
    await page.goto(`${C}/family/memories`)
    const library = page.getByTestId('library')
    await expect(library).toContainText('Hochzeit mit Anna')
    await expect(library).not.toContainText('Schulden nach dem Hausbau')
    await page.getByLabel('Suchen').fill('Schulden')
    await page.getByRole('button', { name: 'Suchen' }).click()
    await expect(page.getByRole('status')).toHaveText(/\d+ Treffer/)
    await expect(library).not.toContainText('Schulden nach dem Hausbau')
    await page.getByRole('button', { name: 'Alle zeigen' }).click()

    // only her own entry is editable
    await expect(library.locator('li', { hasText: 'Hochzeit mit Anna' }).getByRole('link', { name: 'Bearbeiten' })).toHaveCount(0)
    await expect(library.locator('li', { hasText: 'Sonntagsbraten bei Oma' }).getByRole('link', { name: 'Bearbeiten' })).toHaveCount(1)

    await page.getByRole('link', { name: 'Erinnerung aufschreiben' }).click()
    await expect(page.getByText('Ergänzungen der Familie gelten als „Man hat mir erzählt“.')).toBeVisible()
    await page.getByLabel('Titel').fill('Papas Fahrrad')
    await page.getByLabel('Was ist passiert?').fill('Papa fuhr jeden Tag mit dem schwarzen Hollandrad zur Werft.')
    await page.getByRole('button', { name: 'Speichern' }).click()
    await expect(library.locator('li', { hasText: 'Papas Fahrrad' })).toContainText('Man hat mir erzählt')
  })

  test('self-messages are hidden from family until shared', async ({ page, browser }) => {
    await signInWithMagicLink(page, USERS.subject)
    await page.goto(`${C}/me/memories`)
    await page.getByRole('tab', { name: 'Selbstnachrichten' }).click()
    await page.getByLabel('Titel der Nachricht').fill('Für Thomas')
    await page.getByRole('button', { name: 'Aufnehmen' }).click()
    await expect(page.getByTestId('dual-brain')).toHaveAttribute('data-state', 'listening')
    await page.waitForTimeout(1200)
    await page.getByRole('button', { name: 'Aufnahme beenden' }).click()
    await expect(page.getByText(/Aufnahme bereit/)).toBeVisible()
    await page.getByLabel('Text (optional)').fill('Thomas, ich bin stolz auf dich.')
    await page.getByRole('button', { name: 'Nachricht speichern' }).click()
    const mine = page.getByTestId('self-messages').locator('li', { hasText: 'Für Thomas' })
    await expect(mine).toContainText('für Familie verborgen')
    await expect(mine.locator('audio')).toBeVisible()

    const ctx = await browser.newContext()
    const fam = await ctx.newPage()
    await signInWithMagicLink(fam, USERS.family2)
    await fam.goto(`${C}/family/memories`)
    await fam.getByRole('tab', { name: 'Selbstnachrichten' }).click()
    await expect(fam.getByText('Keine freigegebenen Selbstnachrichten.')).toBeVisible()

    await mine.getByRole('button', { name: 'Für Familie freigeben' }).click()
    await expect(mine).not.toContainText('für Familie verborgen')
    await fam.reload()
    await fam.getByRole('tab', { name: 'Selbstnachrichten' }).click()
    const shared = fam.getByTestId('self-messages').locator('li', { hasText: 'Für Thomas' })
    await expect(shared).toContainText('ich bin stolz auf dich')
    await expect(shared.locator('audio')).toBeVisible()
    await expect(fam.getByText('Für schwere Tage')).toHaveCount(0)
    await ctx.close()
  })
})
