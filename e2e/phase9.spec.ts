import { expect, test } from '@playwright/test'
import { DEMO_CIRCLE, USERS, signInWithMagicLink } from './helpers'

const C = `/c/${DEMO_CIRCLE}`
// fictitious memory content from the seed; none of it may ever appear in the doctor area
const MEMORY_CONTENT = ['Hochzeit mit Anna', 'Butterbrot', 'Werft', 'Schulden', 'Sonntagsbraten', 'Demo-Frage', 'Werkstatt', 'Witz']

test.describe.serial('doctor area', () => {
  test('the doctor sees usage reports without memory content, exports a PDF and writes a note', async ({ page }) => {
    await signInWithMagicLink(page, USERS.doctor)
    await expect(page.getByTestId('area-doctor')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Berichte für Peter Brandt' })).toBeVisible()
    await expect(page.getByTestId('report-list').getByRole('link')).toHaveCount(4)
    await page.getByRole('tab', { name: 'Monate' }).click()
    await expect(page.getByTestId('report-list').getByRole('link')).toHaveCount(3)
    await page.getByRole('tab', { name: 'Wochen' }).click()

    await page.getByTestId('report-list').getByRole('link').first().click()
    const lines = page.getByTestId('report-lines')
    await expect(lines).toContainText('Tage mit Nutzung:')
    await expect(lines).toContainText('Hinweise genutzt:')
    await expect(lines).toContainText('Besuche:')
    await expect(page.getByTestId('intended-purpose')).toHaveText(/Memind stellt keine Diagnosen, misst keinen Krankheitsverlauf und gibt keine Behandlungsempfehlungen\./)

    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Als PDF herunterladen' }).click()
    expect((await download).suggestedFilename()).toMatch(/^memind-bericht-week-\d{4}-\d{2}-\d{2}\.pdf$/)

    await page.getByLabel('Ihre Notiz').fill('Beim Termin am Freitag besprochen.')
    await page.getByRole('button', { name: 'Notiz speichern' }).click()
    await expect(page.getByTestId('notes')).toContainText('Beim Termin am Freitag besprochen.')

    await page.getByRole('link', { name: 'Notizen' }).first().click()
    await expect(page.getByText('Beim Termin am Freitag besprochen.')).toBeVisible()

    // Done when: no memory content anywhere in the doctor area
    for (const path of [`${C}/doctor`, `${C}/doctor/notes`, `${C}/doctor/more`, `${C}/doctor/more/topics`]) {
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      const body = await page.locator('body').innerText()
      for (const word of MEMORY_CONTENT) expect(body, `${path} shows "${word}"`).not.toContain(word)
    }
  })

  test('a doctor cannot open memories (§9.3)', async ({ page }) => {
    await signInWithMagicLink(page, USERS.doctor)
    for (const path of [`${C}/me/memories`, `${C}/family/memories`, `${C}/family/twin`]) {
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      const body = await page.locator('body').innerText()
      for (const word of MEMORY_CONTENT) expect(body, `${path} shows "${word}"`).not.toContain(word)
      await expect(page.getByTestId('area-doctor').or(page.getByRole('heading', { name: 'Kein Zugriff' }))).toBeVisible()
    }
  })

  test('family reads the same reports, the subject sees the doctor\'s note', async ({ page }) => {
    await signInWithMagicLink(page, USERS.subject)
    await page.goto(`${C}/me/settings/reports`)
    await page.getByTestId('report-list').getByRole('link').first().click()
    await expect(page.getByTestId('notes')).toContainText('Beim Termin am Freitag besprochen.')
    await expect(page.getByLabel('Ihre Notiz')).toHaveCount(0)
  })
})
