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
    const a = admin()
    await a.from('patient_settings').update({ ambient_enabled: false, ambient_photo_seconds: 60, ambient_hesitation_seconds: 4, hint_wait_seconds: 8 }).eq('circle_id', DEMO_CIRCLE)
    // later specs expect the library as seeded: remove what the protocol produced
    await a.from('memories').delete().eq('circle_id', DEMO_CIRCLE).eq('source', 'ambient')
    await a.from('ambient_segments').delete().eq('circle_id', DEMO_CIRCLE)
  })

  test('opens by itself: brains, "Begleitmodus läuft", no "Hilf mir" button, who was here today', async ({ page }) => {
    await signInWithMagicLink(page, USERS.subject)
    await page.goto(`${C}/patient`)
    await expect(page.getByTestId('companion-bar')).toContainText('Begleitmodus läuft')
    await expect(page.getByRole('heading', { level: 1, name: 'Hallo, Peter.' })).toBeVisible()
    await expect(page.getByTestId('companion-hero')).toContainText('Memind ist bei dir.')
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
    await expect(page.getByTestId('companion-question')).toHaveText('Wo ist meine Brille')
    await expect(page.getByTestId('companion-answer')).toContainText('Ich lege meine Brille auf das Sideboard neben das grüne Buch.', { timeout: 20_000 })
    await expect(page.getByTestId('companion-label')).toHaveText(/Automatische Antwort|Verbunden/i)
    await expect(page.getByText('Aus deinem Tag')).toBeVisible()
    await page.getByRole('button', { name: 'Danke' }).click()
    await expect(page.getByTestId('companion-question')).toHaveCount(0)
  })

  test('spoken questions one after another are all answered (recognition restarts, speechSynthesis.speaking stuck)', async ({ page }) => {
    test.setTimeout(120_000)
    // a fake recogniser that behaves like Chrome: one session at a time (a new one aborts the old one, whose
    // "end" arrives late), and a session ends by itself after a few seconds of silence
    await page.addInitScript(() => {
      type Rec = { onstart?: () => void; onend?: () => void; onresult?: (e: unknown) => void; onerror?: (e: unknown) => void; alive: boolean; timer?: number }
      const w = window as unknown as { __active: Rec | null; __say: (t: string) => boolean; __starts: number; webkitSpeechRecognition: unknown; SpeechRecognition: unknown }
      w.__active = null
      w.__starts = 0
      const end = (r: Rec, ms: number) => {
        if (!r.alive) return
        r.alive = false
        if (w.__active === r) w.__active = null
        setTimeout(() => r.onend?.(), ms)
      }
      class Fake {
        lang = ''; continuous = false; interimResults = false
        onstart?: () => void; onend?: () => void; onresult?: (e: unknown) => void; onerror?: (e: unknown) => void
        alive = false; timer?: number
        start() {
          if (this.alive) throw new Error('InvalidStateError')
          if (w.__active) end(w.__active, 600) // Chrome aborts the other session, late
          this.alive = true
          w.__active = this as unknown as Rec
          w.__starts++
          setTimeout(() => this.alive && this.onstart?.(), 50)
          this.timer = window.setTimeout(() => end(this as unknown as Rec, 150), 3000)
        }
        stop() { end(this as unknown as Rec, 100) }
        abort() { end(this as unknown as Rec, 100) }
      }
      w.webkitSpeechRecognition = Fake
      w.SpeechRecognition = undefined
      // some browsers keep reporting speechSynthesis.speaking after speech has ended
      if ('speechSynthesis' in window) Object.defineProperty(window.speechSynthesis, 'speaking', { get: () => true })
      w.__say = (text: string) => {
        const r = w.__active as (Rec & Fake) | null
        if (!r) return false
        window.clearTimeout(r.timer)
        r.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: true, 0: { transcript: text } })] })
        r.timer = window.setTimeout(() => end(r, 150), 3000)
        return true
      }
    })
    await signInWithMagicLink(page, USERS.subject)
    await page.goto(`${C}/patient`)
    await expect(page.getByText(/Zuhören an/)).toBeVisible()
    const say = async (text: string) => {
      await expect.poll(() => page.evaluate((t) => (window as unknown as { __say: (t: string) => boolean }).__say(t), text), { timeout: 15_000 }).toBe(true)
    }
    await say('wo ist meine Brille')
    await expect(page.getByTestId('companion-question')).toHaveText('wo ist meine Brille')
    await expect(page.getByTestId('companion-answer')).toContainText('Sideboard', { timeout: 20_000 })
    // sessions end and restart in the meantime; Memind keeps listening
    await page.waitForTimeout(12_000)
    await say('ich habe vergessen habe ich heute gegessen oder nicht')
    await expect(page.getByTestId('companion-question')).toHaveText('ich habe vergessen habe ich heute gegessen oder nicht', { timeout: 10_000 })
    await page.waitForTimeout(12_000)
    await say('wer war heute da')
    await expect(page.getByTestId('companion-question')).toHaveText('wer war heute da', { timeout: 10_000 })
    await expect(page.getByText(/Zuhören an/)).toBeVisible()
    // "kennst du …" is a question too, answered from the close people
    await page.waitForTimeout(10_000)
    await say('kennst du Julia')
    await expect(page.getByTestId('companion-question')).toHaveText('kennst du Julia', { timeout: 10_000 })
    await expect(page.getByTestId('companion-answer')).toContainText('Julia ist deine Tochter', { timeout: 25_000 })
    // Julia was recognised a moment ago (silently): "Wer ist das?" starts the graded hints about her
    await page.waitForTimeout(8_000)
    await say('wer ist das')
    await expect(page.getByTestId('companion-question')).toHaveText('wer ist das', { timeout: 10_000 })
    await expect(page.getByTestId('companion-hint-level')).toHaveText(/^Hinweis \d von 4$/, { timeout: 20_000 })
  })

  test('someone asks the patient: time first, then quiet hints by themselves, stop on "ach ja"', async ({ page }) => {
    await admin().from('patient_settings').update({ ambient_hesitation_seconds: 2, hint_wait_seconds: 5 }).eq('circle_id', DEMO_CIRCLE)
    await admin().from('ambient_segments').insert({ circle_id: DEMO_CIRCLE, kind: 'presence', at: new Date(Date.now() - 10_000).toISOString(), people: ['00000000-0000-4000-c000-000000000002'] })
    await signInWithMagicLink(page, USERS.subject)
    await page.goto(`${C}/patient`)
    await page.getByRole('button', { name: 'Frage eintippen' }).click()
    await page.getByLabel('Deine Frage').fill('Weißt du, wer ich bin?')
    await page.getByRole('button', { name: 'Fragen', exact: true }).click()

    // the question was for the patient: Memind waits first
    await expect(page.getByTestId('companion-question')).toHaveAttribute('data-mode', 'other')
    await expect(page.getByTestId('companion-answer')).toHaveText(/Lass dir Zeit/)
    // no answer: the first quiet hint comes by itself, then the next one
    await expect(page.getByTestId('companion-hint-level')).toHaveText(/^Hinweis \d von 4$/, { timeout: 15_000 })
    const first = await page.getByTestId('companion-hint-level').innerText()
    await expect(page.getByTestId('companion-hint-level')).not.toHaveText(first, { timeout: 15_000 })
    await expect(page.getByTestId('companion-hero')).toHaveAttribute('data-stage', 'assisting')

    // the patient remembers: the help stops
    await page.getByRole('button', { name: 'Frage eintippen' }).click()
    await page.getByLabel('Deine Frage').fill('Ach ja, Julia!')
    await page.getByRole('button', { name: 'Fragen', exact: true }).click()
    await expect(page.getByTestId('companion-question')).toHaveCount(0)

    // the patient answers in time: no hint at all
    await page.getByRole('button', { name: 'Frage eintippen' }).click()
    await page.getByLabel('Deine Frage').fill('Erinnerst du dich an die Hochzeit?')
    await page.getByRole('button', { name: 'Fragen', exact: true }).click()
    await expect(page.getByTestId('companion-answer')).toHaveText(/Lass dir Zeit/)
    await page.getByRole('button', { name: 'Frage eintippen' }).click()
    await page.getByLabel('Deine Frage').fill('Ja, im Mai in Bremen.')
    await page.getByRole('button', { name: 'Fragen', exact: true }).click()
    await page.waitForTimeout(4000)
    await expect(page.getByTestId('companion-hint-level')).toHaveCount(0)

    // the family sees what Memind did
    const { data } = await admin().from('ambient_segments').select('transcript').eq('circle_id', DEMO_CIRCLE).eq('kind', 'assist')
    expect((data ?? []).length).toBeGreaterThanOrEqual(2)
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
    await expect(page.getByTestId('protocol-entry').filter({ hasText: 'Wo ist meine Brille' }).first()).toContainText('Frage')
    await expect(page.getByTestId('protocol-entry').filter({ hasText: 'Memind hat geholfen' }).first()).toBeVisible()
    await expect(page.getByTestId('protocol-memories')).toContainText('Julia war da')
    await expect(page.getByTestId('protocol-entry').and(page.locator('[data-kind="photo"]')).first()).toBeVisible()
  })
})
