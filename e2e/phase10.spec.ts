import { expect, test } from '@playwright/test'
import { DEMO_CIRCLE, USERS, signInWithMagicLink } from './helpers'
import { admin } from '../tests/integration/helpers'

const C = `/c/${DEMO_CIRCLE}`

test.describe.serial('legacy and sealed box', () => {
  // The death flow changes the demo circle for good: restore it, so later specs see the seeded state.
  let guardianWasActive = false
  test.beforeAll(async () => {
    const { data } = await admin().from('guardianship').select('active').eq('circle_id', DEMO_CIRCLE).single()
    guardianWasActive = Boolean(data?.active)
  })
  test.afterAll(async () => {
    const a = admin()
    await a.from('legacy_state').delete().eq('circle_id', DEMO_CIRCLE)
    await a.from('sealed_messages').update({ released_at: null, released_by: null, opened_at: null }).eq('circle_id', DEMO_CIRCLE).eq('kind', 'after_death')
    await a.from('sealed_messages').delete().eq('circle_id', DEMO_CIRCLE).eq('title', 'Für Thomas zum Abschluss')
    await a.from('guardianship').update({ active: guardianWasActive }).eq('circle_id', DEMO_CIRCLE)
  })

  test('the person sees the will and seals a message', async ({ page }) => {
    await signInWithMagicLink(page, USERS.subject)
    await page.goto(`${C}/me/settings/legacy`)
    await expect(page.getByTestId('will-current')).toContainText('Archivieren und KI-Kopie für eine Zeit')
    await expect(page.getByTestId('will-current')).toContainText('Julia Brandt')
    await expect(page.getByTestId('sealed-list')).toContainText('Für Weihnachten 2027')

    await page.getByRole('button', { name: 'Neue Nachricht' }).click()
    await page.getByLabel('Titel', { exact: true }).fill('Für Thomas zum Abschluss')
    await page.getByLabel('Für wen?').selectOption({ label: 'Thomas Brandt' })
    await page.getByLabel('Datum', { exact: true }).fill('2030-06-01')
    await page.getByLabel('Nachricht', { exact: true }).fill('Lieber Thomas, gut gemacht.')
    await page.getByRole('button', { name: 'Versiegeln' }).click()
    const item = page.getByTestId('sealed-list').locator('li', { hasText: 'Für Thomas zum Abschluss' })
    await expect(item).toContainText('Versiegelt')
    await expect(item).toContainText('Für Thomas Brandt')
  })

  test('a recipient reads only what is open', async ({ page }) => {
    await signInWithMagicLink(page, USERS.family)
    await page.goto(`${C}/family/more/messages`)
    await expect(page.getByTestId('open-message')).toHaveCount(1)
    await expect(page.getByTestId('open-message')).toContainText('Zu deinem Geburtstag')
    await expect(page.getByText('Für Weihnachten 2027')).toHaveCount(0)
    await expect(page.getByText('An meine Familie')).toHaveCount(0)
  })

  test('after death: the guardian reports, two others confirm, the will applies', async ({ browser }) => {
    const julia = await browser.newPage()
    await signInWithMagicLink(julia, USERS.family)
    await julia.goto(`${C}/family/more/legacy`)
    await julia.getByLabel('Todestag').fill(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date()))
    await julia.getByRole('button', { name: 'Todesfall melden' }).click()
    await julia.getByRole('button', { name: 'Ja, melden' }).click()
    await expect(julia.getByTestId('death-status')).toContainText('Bestätigungen: 0 von 2')

    const thomas = await browser.newPage()
    await signInWithMagicLink(thomas, USERS.family2)
    await thomas.getByTestId('death-confirm-card').getByRole('button', { name: 'Ich bestätige' }).click()
    await expect(thomas.getByTestId('death-confirm-card')).toContainText('Sie haben bestätigt.')
    await thomas.goto(`${C}/family/more/messages`)
    await expect(thomas.getByText('An meine Familie')).toHaveCount(0) // one confirmation is not enough

    const doctor = await browser.newPage()
    await signInWithMagicLink(doctor, USERS.doctor)
    await doctor.getByTestId('death-confirm-card').getByRole('button', { name: 'Ich bestätige' }).click()
    await expect(doctor.getByTestId('death-confirm-card')).toHaveCount(0)

    await thomas.reload()
    await expect(thomas.getByTestId('open-message')).toContainText('An meine Familie')

    await julia.reload()
    await expect(julia.getByTestId('death-status')).toContainText('In Erinnerung an Peter')
    await expect(julia.getByTestId('will-applied')).toContainText('KI-Kopie bis')

    // the twin: only for the people in the will, with the legacy notice
    await julia.goto(`${C}/family/twin`)
    await expect(julia.getByRole('note')).toContainText('Peter ist verstorben.')
    await julia.getByLabel('Ihre Frage').fill('Was hast du samstags in der Werkstatt gemacht?')
    await julia.getByRole('button', { name: 'Fragen' }).click()
    await expect(julia.getByTestId('twin-answer').first().getByTestId('ai-notice')).toBeVisible()

    await thomas.goto(`${C}/family/twin`)
    await thomas.getByLabel('Ihre Frage').fill('Was hast du samstags gemacht?')
    await thomas.getByRole('button', { name: 'Fragen' }).click()
    await expect(thomas.getByText('Die KI-Kopie ist nicht mehr verfügbar.')).toBeVisible()
  })
})
