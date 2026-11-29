import { expect, test } from '@playwright/test'
import { DEMO_CIRCLE, USERS, signInWithMagicLink } from './helpers'
import { admin } from '../tests/integration/helpers'

const C = `/c/${DEMO_CIRCLE}`
const berlinDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(d)

test.describe.serial('adaptation and nightly job', () => {
  let guardianWasActive = false
  test.beforeAll(async () => {
    const { data } = await admin().from('guardianship').select('active').eq('circle_id', DEMO_CIRCLE).single()
    guardianWasActive = Boolean(data?.active)
    // the person chooses the view while well (phase 1 may have activated the guardian)
    await admin().from('guardianship').update({ active: false }).eq('circle_id', DEMO_CIRCLE)
  })
  test.afterAll(async () => {
    const a = admin()
    await a.from('circles').update({ disease_stage: 'well' }).eq('id', DEMO_CIRCLE)
    await a.from('appointments').delete().eq('circle_id', DEMO_CIRCLE).eq('title', 'Julia schaut kurz vorbei')
    await a.from('drift_checks').delete().eq('circle_id', DEMO_CIRCLE)
    await a.from('drift_questions').delete().eq('circle_id', DEMO_CIRCLE)
    await a.from('guardianship').update({ active: guardianWasActive }).eq('circle_id', DEMO_CIRCLE)
  })

  test('the view in patient mode follows the setting', async ({ page }) => {
    await signInWithMagicLink(page, USERS.subject)
    await page.goto(`${C}/me/settings/patient`)
    await page.getByTestId('stage-select').getByText('Einfach', { exact: true }).click()
    await expect(page.getByText('Gespeichert')).toBeVisible()

    await page.goto(`${C}/patient`)
    await expect(page.getByTestId('area-patient')).toHaveAttribute('data-stage', 'moderate')
    await expect(page.getByRole('button', { name: 'Hilf mir, mich zu erinnern' })).toBeVisible()
    await expect(page.getByTestId('faces-grid')).toBeVisible()
    await expect(page.getByRole('navigation')).toHaveCount(0) // no tab bar
    await expect(page.getByTestId('next-visit')).toHaveCount(0)
    await page.goto(`${C}/patient/evening`)
    await expect(page).toHaveURL(new RegExp(`${C}/patient$`)) // not offered in this view

    await page.evaluate(() => localStorage.clear()) // leave patient mode (the PIN flow has its own test); signs out too
    await signInWithMagicLink(page, USERS.subject)
    await page.goto(`${C}/me/settings/patient`)
    await page.getByTestId('stage-select').getByText('Nur heute', { exact: true }).click()
    await expect(page.getByText('Gespeichert')).toBeVisible()
    await page.goto(`${C}/patient`)
    await expect(page.getByTestId('read-today')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Hilf mir, mich zu erinnern' })).toHaveCount(0)
    await expect(page.getByTestId('next-visit')).toBeVisible()
    await page.goto(`${C}/patient/remember`)
    await expect(page).toHaveURL(new RegExp(`${C}/patient$`))
  })

  test('the night prepares today\'s visitor: one tap to the person card', async ({ page }) => {
    const a = admin()
    await a.from('circles').update({ disease_stage: 'well' }).eq('id', DEMO_CIRCLE)
    const startsAt = new Date(Date.now() + 30 * 60_000)
    const { data: appt } = await a.from('appointments').insert({
      circle_id: DEMO_CIRCLE, title: 'Julia schaut kurz vorbei', kind: 'visit', person_id: '00000000-0000-4000-c000-000000000002', starts_at: startsAt.toISOString(),
    }).select('id').single()
    const day = berlinDay(new Date(startsAt.getTime() - 86_400_000))
    const { error } = await a.rpc('nightly_sql', { p_circle_id: DEMO_CIRCLE, p_day: day })
    expect(error).toBeNull()
    expect((await a.from('prepared_hints').select('person_id').eq('appointment_id', appt!.id)).data).toHaveLength(1)

    await signInWithMagicLink(page, USERS.subject)
    await page.goto(`${C}/patient`)
    await expect(page.getByTestId('next-visit')).toContainText('Julia schaut kurz vorbei')
    await page.getByTestId('prepared-visitor').click()
    await expect(page.getByRole('heading', { name: 'Wer ist das?' })).toBeVisible()
  })

  test('the person answers the drift questions; the family sees an alert with the difference', async ({ browser }) => {
    const peter = await browser.newPage()
    await signInWithMagicLink(peter, USERS.subject)
    await peter.goto(`${C}/me/constitution`)
    await peter.getByText('Was ist dir im Leben am wichtigsten? …').click()
    await peter.getByLabel('1. Was ist dir im Leben am wichtigsten?').fill('Meine Familie und ehrliche Arbeit.')
    await peter.getByRole('button', { name: 'Speichern' }).first().click()
    await expect(peter.getByTestId('drift-progress')).toHaveText('1 von 20 beantwortet')

    // a monthly check with a large difference (as the night would write it)
    await admin().from('drift_checks').insert({
      circle_id: DEMO_CIRCLE, month: `${berlinDay(new Date()).slice(0, 7)}-01`, score: 0.42, alert: true, provider: 'mock',
      details: [{ idx: 1, question: 'Was ist dir im Leben am wichtigsten?', subject_answer: 'Meine Familie und ehrliche Arbeit.', twin_answer: 'Das weiß ich nicht.', trust: 'unknown', similarity: 0.1 }],
    })
    const julia = await browser.newPage()
    await signInWithMagicLink(julia, USERS.family)
    const alert = julia.getByTestId('drift-alert')
    await expect(alert).toContainText('Die KI-Kopie weicht ab')
    await alert.getByText('Unterschiede ansehen').click()
    await expect(alert).toContainText('Meine Familie und ehrliche Arbeit.')
    await expect(alert).toContainText('KI-Kopie: Das weiß ich nicht.')
  })
})
