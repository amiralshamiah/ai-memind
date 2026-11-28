import { expect, test } from '@playwright/test'
import { DEMO_CIRCLE, USERS, signInWithMagicLink } from './helpers'

const C = `/c/${DEMO_CIRCLE}`

test.describe.serial('personality constitution', () => {
  test('the subject reviews proposals with evidence, and only confirmed rules count', async ({ page }) => {
    await signInWithMagicLink(page, USERS.subject)
    await expect(page.getByTestId('constitution-card')).toContainText('2 Vorschläge warten auf dich.')
    await page.getByTestId('constitution-card').getByRole('link', { name: 'Ansehen' }).click()
    await expect(page.getByRole('heading', { name: 'Meine Verfassung' })).toBeVisible()
    await expect(page.getByText('Es warten 2 Vorschläge auf dich.')).toBeVisible()

    // evidence view
    const help = page.getByTestId('rule-card').filter({ hasText: 'Hilft anderen gern' })
    await help.getByRole('button', { name: /Woher kommt das\?/ }).click()
    await expect(help.getByTestId('evidence')).toContainText('Samstags in der Werkstatt')
    await expect(help.getByTestId('evidence')).toContainText('Wer was kaputt hatte, kam zu mir in die Werkstatt.')

    await help.getByRole('button', { name: 'Stimmt', exact: true }).click()
    const pride = page.getByTestId('rule-card').filter({ hasText: 'Ist stolz auf ehrliche Handarbeit' })
    await pride.getByRole('button', { name: 'Nicht immer' }).click()
    await page.getByLabel('Wann nicht? (freiwillig)').fill('Nur bei der Arbeit.')
    await page.getByRole('button', { name: 'Speichern' }).click()
    await expect(page.getByText('Gerade gibt es nichts zu prüfen.')).toBeVisible()

    const confirmed = page.locator('section', { has: page.getByRole('heading', { name: 'Das bin ich' }) })
    await expect(confirmed).toContainText('Hilft anderen gern, ohne etwas dafür zu wollen.')
    await expect(confirmed).toContainText('Beginnt mit einem Witz, wenn er nervös ist.')
    await expect(confirmed).not.toContainText('Ist stolz auf ehrliche Handarbeit')
    const notAlways = page.locator('section', { has: page.getByRole('heading', { name: 'Nicht immer' }) })
    await expect(notAlways).toContainText('„Nur bei der Arbeit.“')

    // own rule
    await page.getByLabel('In deinen Worten').fill('Trinkt den Kaffee schwarz.')
    await page.getByRole('button', { name: 'Hinzufügen' }).click()
    await expect(confirmed).toContainText('Trinkt den Kaffee schwarz.')

    // new proposals (rule-based provider locally), never confirmed automatically
    await page.getByRole('button', { name: 'Neue Vorschläge suchen' }).click()
    await expect(page.getByRole('status').filter({ hasText: /neue? Vorschl|Keine neuen Vorschläge/ })).toBeVisible()
    await expect(confirmed.getByTestId('rule-card')).toHaveCount(3)
  })

  // Thomas: family, never the guardian (phase 1 may have made Julia the active guardian, who may decide flagged)
  test('family reads the constitution but cannot decide', async ({ page }) => {
    await signInWithMagicLink(page, USERS.family2)
    await page.goto(`${C}/family/more`)
    await page.getByRole('link', { name: /Persönlichkeits-Verfassung/ }).click()
    await expect(page.getByRole('heading', { name: 'Persönlichkeits-Verfassung' })).toBeVisible()
    await expect(page.getByText('Nur die Person selbst entscheidet über diese Regeln.')).toBeVisible()
    await expect(page.getByText('Hilft anderen gern, ohne etwas dafür zu wollen.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Stimmt', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Neue Vorschläge suchen' })).toHaveCount(0)
  })
})
