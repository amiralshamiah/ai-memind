import { expect, test, type Page } from '@playwright/test'
import { DEMO_CIRCLE, USERS, signInWithMagicLink } from './helpers'

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true })

async function openPatientMode(page: Page) {
  await signInWithMagicLink(page, USERS.subject)
  await page.getByRole('link', { name: 'Erinnerungsmodus öffnen' }).click()
  await expect(page.getByTestId('area-patient')).toBeVisible()
}

async function ask(page: Page, question: string) {
  await page.getByRole('button', { name: 'Hilf mir, mich zu erinnern' }).tap()
  await page.getByLabel('Was möchtest du wissen?').fill(question)
  await page.getByRole('button', { name: 'Fragen' }).tap()
}

test('patient mode is usable with one hand at 360px: home, ask, hint ladder', async ({ page }) => {
  await openPatientMode(page)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Guten (Morgen|Tag|Abend), Peter\.$/)
  const fontSize = await page.getByTestId('area-patient').evaluate((el) => getComputedStyle(el).fontSize)
  expect(fontSize).toBe('20px')
  const tabs = page.getByRole('navigation').getByRole('link')
  await expect(tabs).toHaveText(['Heute', 'Erinnern', 'Abend'])

  await ask(page, 'Wann war die Hochzeit?')
  const ladder = page.getByTestId('hint-ladder')
  await expect(ladder.getByText('Hinweis 1 von 5')).toBeVisible()
  await expect(page.getByTestId('current-hint')).toHaveText('Das hat mit deiner Familie zu tun.')
  const more = page.getByRole('button', { name: 'Noch ein Hinweis' })
  await expect(more).toBeDisabled() // the family's wait time first, without a countdown
  for (const target of [page.getByRole('button', { name: 'Ich erinnere mich' }), more, ...(await tabs.all())]) {
    expect((await target.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(56)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)

  await expect(more).toBeEnabled({ timeout: 12_000 })
  await more.tap()
  await expect(ladder.getByText('Hinweis 2 von 5')).toBeVisible()
  await expect(ladder.getByText('Das hat mit deiner Familie zu tun.')).toBeVisible() // earlier hint stays, small
  await expect(page.getByTestId('current-hint')).not.toContainText('Hochzeit mit Anna')
  await page.getByRole('button', { name: 'Ich erinnere mich' }).tap()
  await expect(page.getByTestId('hint-message')).toHaveText('Schön, dass es dir eingefallen ist.')
})

test('a "guess" memory never reaches the patient; a "never" topic gets the gentle reply', async ({ page }) => {
  await openPatientMode(page)
  await ask(page, 'War ich in Paris?')
  await expect(page.getByTestId('hint-message')).toHaveText('Ich finde gerade nichts dazu. Frag gern später noch einmal.')
  await page.getByRole('button', { name: 'Neue Frage' }).tap()
  await page.getByLabel('Was möchtest du wissen?').fill('Was war bei dem Unfall?')
  await page.getByRole('button', { name: 'Fragen' }).tap()
  await expect(page.getByTestId('hint-message')).toHaveText('Darüber sprechen wir heute nicht. Erzähl mir lieber von deinem Garten.')
})

test('"Wer ist das?" from a face; the evening review', async ({ page }) => {
  await openPatientMode(page)
  const faces = page.getByTestId('faces-grid').getByRole('link', { name: 'Wer ist das?' })
  await expect(faces.first()).toBeVisible()
  await faces.first().tap()
  await expect(page.getByRole('heading', { name: 'Wer ist das?' })).toBeVisible()
  await expect(page.getByText(/Hinweis \d von 4/)).toBeVisible()

  await page.getByRole('link', { name: 'Abend' }).tap()
  await page.getByRole('button', { name: 'Beginnen' }).tap()
  await expect(page.getByTestId('evening-done').or(page.getByTestId('hint-ladder'))).toBeVisible()
})

test('family sets the wait time between hints', async ({ page }) => {
  await signInWithMagicLink(page, USERS.family)
  await page.goto(`/c/${DEMO_CIRCLE}/family/more/patient`)
  const slider = page.getByLabel(/Wartezeit bis zum nächsten Hinweis/)
  await slider.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByText('Wartezeit bis zum nächsten Hinweis: 7 Sekunden')).toBeVisible()
  await expect(page.getByRole('status')).toHaveText('Gespeichert')
})
