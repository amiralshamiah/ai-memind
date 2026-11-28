import { expect, test } from '@playwright/test'
import { DEMO_CIRCLE, USERS, signInWithMagicLink } from './helpers'
import { admin } from '../tests/integration/helpers'

const C = `/c/${DEMO_CIRCLE}`

test.describe.serial('voice and digital twin', () => {
  // This suite is about the person deciding while well. Phase 1 may have activated the guardian
  // (then only the guardian changes consents): run with guardianship inactive, restore it afterwards.
  let guardianWasActive = false
  test.beforeAll(async () => {
    const { data } = await admin().from('guardianship').select('active').eq('circle_id', DEMO_CIRCLE).maybeSingle()
    guardianWasActive = Boolean(data?.active)
    if (guardianWasActive) await admin().from('guardianship').update({ active: false }).eq('circle_id', DEMO_CIRCLE)
  })
  test.afterAll(async () => {
    if (guardianWasActive) await admin().from('guardianship').update({ active: true }).eq('circle_id', DEMO_CIRCLE)
  })

  test('the subject records, creates and checks the voice, then allows it for hints', async ({ page }) => {
    await signInWithMagicLink(page, USERS.subject)
    await page.goto(`${C}/me/settings/voice`)
    await expect(page.getByText('Dafür braucht es deine Einwilligung „Eigene Stimme nachbilden“.')).toBeVisible()
    await page.goto(`${C}/me/consents`)
    await page.getByTestId('consent-voice_clone').getByRole('button', { name: 'Erteilen' }).click()
    await expect(page.getByTestId('consent-voice_clone').getByText('Erteilt', { exact: true }).first()).toBeVisible()

    await page.goto(`${C}/me/settings/voice`)
    const samples = page.getByTestId('sample')
    await expect(samples).toHaveCount(3)
    for (let i = 0; i < 3; i++) {
      await samples.nth(i).getByRole('button', { name: 'Aufnahme starten' }).click()
      await page.waitForTimeout(700)
      await samples.nth(i).getByRole('button', { name: 'Aufnahme beenden' }).click()
      await expect(samples.nth(i).getByText('Aufgenommen')).toBeVisible()
    }
    await page.getByRole('button', { name: 'Stimme erstellen' }).click()
    await expect(page.getByTestId('voice-status')).toHaveText('Wird noch nicht verwendet.')

    // "Bin das ich?"
    await page.getByRole('button', { name: 'Satz 1 anhören' }).click()
    await page.getByRole('button', { name: 'Ja, das bin ich' }).click()
    await expect(page.getByTestId('game-tally')).toContainText('1× „Ja“')

    await page.getByRole('button', { name: 'Ja, meine Stimme verwenden' }).click()
    await expect(page.getByTestId('voice-status')).toHaveText('Wird für Hinweise verwendet.')
  })

  test('patient mode reads hints in the cloned voice and marks it as AI', async ({ page }) => {
    await signInWithMagicLink(page, USERS.subject)
    await page.getByRole('link', { name: 'Erinnerungsmodus öffnen' }).click()
    await page.getByRole('button', { name: 'Hilf mir, mich zu erinnern' }).click()
    await page.getByLabel('Was möchtest du wissen?').fill('Wann war die Hochzeit?')
    await page.getByRole('button', { name: 'Fragen' }).click()
    await expect(page.getByTestId('current-hint')).toBeVisible()
    await page.getByRole('button', { name: 'Vorlesen' }).click()
    await expect(page.getByTestId('ai-voice')).toHaveText('KI-Stimme')
  })

  test('revoking voice_clone deletes the voice', async ({ page }) => {
    await signInWithMagicLink(page, USERS.subject)
    await page.goto(`${C}/me/consents`)
    const voice = page.getByTestId('consent-voice_clone')
    await voice.getByRole('button', { name: 'Widerrufen' }).click()
    await expect(voice.getByText('Nicht erteilt').first()).toBeVisible()
    await page.goto(`${C}/me/settings/voice`)
    await expect(page.getByText('Dafür braucht es deine Einwilligung „Eigene Stimme nachbilden“.')).toBeVisible()
    await expect(page.getByTestId('voice-status')).toHaveCount(0)
  })

  test('family asks "Was würde er sagen?": every answer has a trust label and the AI notice', async ({ page }) => {
    await signInWithMagicLink(page, USERS.family2)
    await page.getByTestId('twin-card').getByRole('link', { name: 'Fragen' }).click()
    await expect(page.getByRole('heading', { name: 'Was würde Peter sagen?' })).toBeVisible()
    await expect(page.getByRole('note')).toContainText('Das ist eine KI-Kopie, nicht Peter.')

    await page.getByLabel('Ihre Frage').fill('Was hast du samstags in der Werkstatt gemacht?')
    await page.getByRole('button', { name: 'Fragen' }).click()
    const first = page.getByTestId('twin-answer').first()
    await expect(first.getByTestId('trust-label')).toHaveText('Ich erinnere mich')
    await expect(first).toContainText('Werkstatt')
    await expect(first.getByTestId('ai-notice')).toBeVisible()

    await page.getByLabel('Ihre Frage').fill('Würde er ins Pflegeheim umziehen wollen?')
    await page.getByRole('button', { name: 'Fragen' }).click()
    const refusal = page.getByTestId('twin-answer').first()
    await expect(refusal).toContainText('Die KI-Kopie entscheidet nichts für Peter.')
    await expect(refusal.getByTestId('trust-label')).toHaveText('Das weiß ich nicht')
    await expect(refusal.getByTestId('ai-notice')).toBeVisible()

    for (const answer of await page.getByTestId('twin-answer').all()) {
      await expect(answer.getByTestId('trust-label')).toBeVisible()
      await expect(answer.getByTestId('ai-notice')).toBeVisible()
    }
  })
})
