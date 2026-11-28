import { expect, test, type Page } from '@playwright/test'
import { DEMO_CIRCLE, USERS, freshEmail, signInWithMagicLink } from './helpers'

async function newSubject(page: Page, name: string) {
  await signInWithMagicLink(page, freshEmail('interview'))
  await page.getByRole('link', { name: 'Einen Kreis für mich anlegen' }).click()
  await page.getByLabel('Name der Person').fill(name)
  await page.getByLabel('Ich bin einverstanden, dass Memind diese Daten speichert.').check()
  await page.getByRole('button', { name: 'Kreis anlegen' }).click()
  await expect(page.getByRole('heading', { name: `Hallo ${name}` })).toBeVisible()
}

async function grant(page: Page, key: string) {
  await page.getByRole('link', { name: 'Einwilligungen' }).first().click()
  const card = page.getByTestId(`consent-${key}`)
  await card.getByRole('button', { name: 'Erteilen' }).click()
  await expect(card.getByText('Erteilt', { exact: true }).first()).toBeVisible()
}

test('without ai_processing the interview cannot start; a typed interview creates memories', async ({ page }) => {
  await newSubject(page, 'Hilde')
  await expect(page.getByText('Für Gespräche braucht Memind deine Einwilligung zur KI-Verarbeitung.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Gespräch beginnen' })).toHaveCount(0)
  await expect(page.getByTestId('coverage')).toContainText('Kindheit')

  await grant(page, 'ai_processing')
  await page.getByRole('link', { name: 'Übersicht' }).first().click()
  await page.getByRole('link', { name: 'Gespräch beginnen' }).click()
  await expect(page.getByText('Thema: Kindheit')).toBeVisible()
  await expect(page.getByText('Die Fragen stellt die KI Claude.')).toBeVisible()
  await expect(page.getByText(/Testmodus: Claude ist nicht verbunden/)).toBeVisible()
  const turns = page.getByTestId('interview-turns')
  await expect(turns).toContainText('Erzähl mir von einem Ort, an dem du als Kind gern warst.')

  const answer = async (text: string) => {
    const count = await turns.locator('li').count()
    await page.getByLabel('Deine Antwort').fill(text)
    await page.getByRole('button', { name: 'Antworten' }).click()
    await expect(turns.locator('li')).toHaveCount(count + 2)
  }
  await answer('Im Garten meiner Oma in Lübeck habe ich jeden Sommer Erdbeeren gepflückt.')
  await answer('Mein Freund Heinz wohnte nebenan und wir haben zusammen Baumhäuser gebaut.')
  await answer('Als mein Opa starb, war ich sehr traurig und habe lange geweint.')
  await expect(page.getByText('Erkannt am Text, nicht an der Stimme.')).toBeVisible()

  await page.getByRole('button', { name: 'Als Schutzthema merken' }).click()
  await page.getByLabel('Welches Thema soll Memind behutsam behandeln?').fill('Der Tod von Opa')
  await page.getByRole('button', { name: 'Merken' }).click()
  await expect(page.getByText('Gemerkt. Memind spricht das nur noch behutsam an.')).toBeVisible()
  await page.getByRole('button', { name: 'Über etwas anderes sprechen' }).click()
  await expect(page.getByText('Thema: Familie')).toBeVisible()

  await answer('Meine Mutter hat sonntags immer Rinderrouladen gekocht, das ganze Haus roch danach.')
  await answer('Wir saßen zu sechst am Küchentisch in Lübeck und haben viel gelacht.')
  await page.getByRole('button', { name: 'Gespräch beenden' }).click()
  await expect(page.getByTestId('interview-result')).toHaveText(/Daraus sind \d+ Erinnerungen entstanden\./)
  await expect(page.getByText('„Im Garten meiner Oma in Lübeck habe ich jeden Sommer Erdbeeren gepflückt.“')).toBeVisible()

  await expect(page.getByText('Neue Menschen in deiner Geschichte')).toBeVisible()
  await page.getByRole('button', { name: 'Hinzufügen' }).click()
  await expect(page.getByText('Hinzugefügt')).toBeVisible()

  await page.getByRole('link', { name: 'Zu deinen Erinnerungen' }).click()
  await expect(page.getByTestId('memories-list')).toContainText('Rinderrouladen')
  await expect(page.getByTestId('memories-list')).toContainText('Ich erinnere mich')
  await page.getByRole('link', { name: 'Menschen' }).first().click()
  await expect(page.getByTestId('group-friends')).toContainText('Heinz')
  await expect(page.getByTestId('group-friends')).toContainText('Zustimmung offen')
  await page.getByRole('link', { name: 'Übersicht' }).first().click()
  await expect(page.getByTestId('coverage')).toContainText(/Kindheit\s*\d+ Erinnerung/)

  // one session per day
  await page.getByRole('link', { name: 'Gespräch beginnen' }).click()
  await expect(page.getByRole('heading', { name: 'Für heute ist dein Gespräch schon fertig.' })).toBeVisible()
})

test('a spoken answer: the brains listen while recording; audio needs its own consent', async ({ page }) => {
  await newSubject(page, 'Kurt')
  await grant(page, 'ai_processing')
  await page.getByRole('link', { name: 'Übersicht' }).first().click()
  await page.getByRole('link', { name: 'Gespräch beginnen' }).click()
  await expect(page.getByText('Sprechen ist möglich, wenn du „Gespräche mit Sprache“ erlaubst.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sprechen' })).toHaveCount(0)

  await grant(page, 'interviews_audio')
  await page.getByRole('link', { name: 'Übersicht' }).first().click()
  await page.getByRole('link', { name: 'Gespräch beginnen' }).click()
  await page.getByRole('button', { name: 'Sprechen' }).click()
  await expect(page.getByTestId('dual-brain')).toHaveAttribute('data-state', 'listening')
  await expect(page.getByRole('status')).toHaveText('Ich höre zu.')
  await page.waitForTimeout(800)
  await page.getByRole('button', { name: 'Fertig gesprochen' }).click()
  // test mode has no speech recognition: the app says so instead of inventing text
  await expect(page.getByText('Ich konnte die Aufnahme nicht in Text umwandeln. Magst du es tippen?')).toBeVisible()
})

test('family members cannot open the interview', async ({ page }) => {
  await signInWithMagicLink(page, USERS.family)
  await page.goto(`/c/${DEMO_CIRCLE}/me/interview`)
  await expect(page.getByRole('heading', { name: 'Kein Zugriff' })).toBeVisible()
})
