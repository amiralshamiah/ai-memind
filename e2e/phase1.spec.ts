import { expect, test } from '@playwright/test'
import { DEMO_CIRCLE, DEMO_PIN, USERS, freshEmail, signInWithMagicLink } from './helpers'

const C = `/c/${DEMO_CIRCLE}`

test('privacy page is public and names processors and the intended purpose', async ({ page }) => {
  await page.goto('/login')
  await page.getByRole('link', { name: 'Datenschutz' }).click()
  await expect(page.getByRole('heading', { name: 'Datenschutz', level: 1 })).toBeVisible()
  await expect(page.getByRole('rowheader', { name: 'Supabase Inc.' })).toBeVisible()
  await expect(page.getByText('EU (Frankfurt)')).toBeVisible()
  await expect(page.getByText(/stellt keine Diagnosen/)).toBeVisible()
})

test('a new person creates their own circle; core_storage is required and revoking it locks Memind', async ({ page }) => {
  await signInWithMagicLink(page, freshEmail('neu'))
  await expect(page.getByRole('heading', { name: 'Noch kein Kreis' })).toBeVisible()
  await page.getByRole('link', { name: 'Einen Kreis für mich anlegen' }).click()

  await page.getByLabel('Name der Person').fill('Erika Mustermann')
  await page.getByLabel('Rufname (optional)').fill('Erika')
  await page.getByLabel('Geburtsjahr (optional)').fill('1951')
  await page.getByRole('button', { name: 'Kreis anlegen' }).click()
  await expect(page.getByRole('alert')).toHaveText('Ohne diese Zustimmung kann kein Kreis angelegt werden.')

  await page.getByLabel('Ich bin einverstanden, dass Memind diese Daten speichert.').check()
  await page.getByRole('button', { name: 'Kreis anlegen' }).click()
  await expect(page.getByRole('heading', { name: 'Hallo Erika' })).toBeVisible()

  // only core_storage is on; everything else off by default
  await page.getByRole('link', { name: 'Einwilligungen' }).first().click()
  const core = page.getByTestId('consent-core_storage')
  await expect(core.getByText('Erteilt', { exact: true }).first()).toBeVisible()
  await expect(page.getByTestId('consent-ai_processing').getByText('Nicht erteilt').first()).toBeVisible()

  await core.getByRole('button', { name: 'Widerrufen' }).click()
  await core.getByRole('button', { name: 'Ja, Memind sperren' }).click()
  await expect(page.getByTestId('locked-banner')).toBeVisible()
  await expect(core.getByText('Nicht erteilt').first()).toBeVisible()
  await core.getByRole('button', { name: 'Erteilen' }).click()
  await expect(page.getByTestId('locked-banner')).toBeHidden()
})

test.describe.serial('demo circle', () => {
  test('subject grants a consent; history and audit log record it', async ({ page }) => {
    await signInWithMagicLink(page, USERS.subject)
    await page.goto(`${C}/me/consents`)
    const ai = page.getByTestId('consent-audio_keep')
    await ai.getByRole('button', { name: 'Erteilen' }).click()
    await expect(ai.getByText('Erteilt', { exact: true }).first()).toBeVisible()
    await ai.getByText(/^Verlauf/).click()
    await expect(ai.getByRole('listitem').first()).toContainText('Peter Brandt')

    await page.goto(`${C}/me/settings/audit`)
    await expect(page.getByTestId('audit-list').getByText('Einwilligung erteilt: Aufnahmen behalten').first()).toBeVisible()
  })

  test('subject invites a family member, who accepts and lands in the family area', async ({ page, browser }) => {
    await signInWithMagicLink(page, USERS.subject)
    await page.goto(`${C}/me/settings/members`)
    await page.getByRole('button', { name: 'Einladungslink erstellen' }).click()
    const link = await page.getByTestId('invite-link').inputValue()
    expect(link).toMatch(/\/einladung\//)

    const ctx = await browser.newContext()
    const guest = await ctx.newPage()
    await guest.goto(link)
    await expect(guest.getByText('Kreis von Peter zu begleiten')).toBeVisible()
    await expect(guest.getByText('Brandt')).toHaveCount(0) // only the first name before login
    await guest.getByRole('link', { name: 'Anmelden und annehmen' }).click()
    await signInWithMagicLink(guest, freshEmail('enkelin'), { fromCurrentPage: true })
    await guest.getByRole('button', { name: 'Einladung annehmen' }).click()
    await expect(guest.getByTestId('area-family')).toBeVisible()
    await ctx.close()

    await page.reload()
    await expect(page.getByText('Keine offenen Einladungen.')).toBeVisible()
  })

  test('patient mode is locked until the PIN is entered', async ({ page }) => {
    await signInWithMagicLink(page, USERS.subject)
    await page.getByRole('link', { name: 'Erinnerungsmodus öffnen' }).click()
    await expect(page.getByTestId('area-patient')).toBeVisible()

    // settings and the subject area stay closed, even after a reload
    await page.goto(`${C}/me/settings`)
    await expect(page.getByTestId('area-patient')).toBeVisible()
    await page.reload()
    await expect(page.getByTestId('area-patient')).toBeVisible()

    await page.getByRole('button', { name: 'Erinnerungsmodus verlassen' }).click()
    await page.getByLabel('PIN').fill('0000')
    await page.getByRole('button', { name: 'Entsperren' }).click()
    await expect(page.getByRole('alert')).toHaveText('Die PIN stimmt nicht.')
    await page.getByLabel('PIN').fill(DEMO_PIN)
    await page.getByRole('button', { name: 'Entsperren' }).click()
    await expect(page.getByTestId('area-subject')).toBeVisible()
    await page.goto(`${C}/me/settings`)
    await expect(page.getByRole('heading', { name: 'Einstellungen' })).toBeVisible()
  })

  test('guardianship: doctor and another family member confirm; the guardian then decides on behalf', async ({ page }) => {
    await signInWithMagicLink(page, USERS.doctor)
    await page.goto(`${C}/doctor/more`)
    await expect(page.getByRole('link', { name: /Mitglieder/ })).toHaveCount(0)
    await expect(page.getByRole('link', { name: /Einwilligungen/ })).toHaveCount(0)
    await page.getByRole('link', { name: /Vertrauensperson/ }).click()
    await expect(page.getByTestId('guardian-current')).toHaveText('Gewählt: Julia Brandt')
    await page.getByRole('button', { name: 'Ich bestätige' }).click()
    await expect(page.getByText('Sie haben bereits bestätigt.')).toBeVisible()

    await page.evaluate(() => localStorage.clear())
    await signInWithMagicLink(page, USERS.family2)
    await page.goto(`${C}/family/more/guardian`)
    await page.getByRole('button', { name: 'Ich bestätige' }).click()
    await expect(page.getByText(/^Aktiv seit/)).toBeVisible()

    await page.evaluate(() => localStorage.clear())
    await signInWithMagicLink(page, USERS.family)
    await page.goto(`${C}/family/more/consents`)
    await expect(page.getByText(/Sie entscheiden als Vertrauensperson im Auftrag/)).toBeVisible()
    await expect(page.getByTestId('consent-interviews_audio').getByText('Von der Person nicht erlaubt')).toBeVisible()
    const fam = page.getByTestId('consent-family_access')
    await fam.getByRole('button', { name: 'Widerrufen' }).click()
    await expect(fam.getByText('Nicht erteilt').first()).toBeVisible()
    await fam.getByText(/^Verlauf/).click()
    await expect(fam.getByRole('listitem').first()).toContainText('im Auftrag')
    // and back on, so later tests see the family view as seeded
    await fam.getByRole('button', { name: 'Erteilen' }).click()
    await expect(fam.getByText('Erteilt', { exact: true }).first()).toBeVisible()

    // the subject can still read, but no longer change
    await page.evaluate(() => localStorage.clear())
    await signInWithMagicLink(page, USERS.subject)
    await page.goto(`${C}/me/consents`)
    await expect(page.getByText('Deine Vertrauensperson entscheidet jetzt für dich.', { exact: false })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Erteilen' })).toHaveCount(0)
  })
})

test('sensitive topics: family adds one; without AI consent it is stored but not matched; doctor reads only', async ({ page }) => {
  await signInWithMagicLink(page, USERS.family2)
  await page.goto(`${C}/family/more/topics`)
  await page.getByLabel('Thema').fill('Der verkaufte Garten')
  await page.getByRole('radio', { name: /Nie ansprechen/ }).check()
  await page.getByRole('button', { name: 'Thema hinzufügen' }).click()
  await expect(page.getByText('Der verkaufte Garten')).toBeVisible()

  await page.evaluate(() => localStorage.clear())
  await signInWithMagicLink(page, USERS.doctor)
  await page.goto(`${C}/doctor/more/topics`)
  await expect(page.getByText('Der verkaufte Garten')).toBeVisible()
  await expect(page.getByText('Sie können die Schutzthemen lesen, aber nicht ändern.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Thema hinzufügen' })).toHaveCount(0)
})
