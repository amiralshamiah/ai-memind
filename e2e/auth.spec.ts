import { expect, test } from '@playwright/test'
import { DEMO_CIRCLE, USERS, signInWithMagicLink } from './helpers'

test('unauthenticated visitors are sent to the login page', async ({ page }) => {
  await page.goto(`/c/${DEMO_CIRCLE}/family`)
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('heading', { name: 'Willkommen bei Memind' })).toBeVisible()
  await expect(page.getByText(/stellt keine Diagnosen/)).toBeVisible()
})

test('subject signs in by magic link and lands in their own area', async ({ page }) => {
  await signInWithMagicLink(page, USERS.subject)
  await expect(page).toHaveURL(new RegExp(`/c/${DEMO_CIRCLE}/me$`))
  await expect(page.getByRole('heading', { name: 'Hallo Peter' })).toBeVisible()
  await expect(page.getByTestId('area-subject')).toBeVisible()

  await page.getByRole('button', { name: 'Abmelden' }).click()
  await expect(page).toHaveURL(/\/login$/)
})

test('family member lands in the family area and cannot open the subject area', async ({ page }) => {
  await signInWithMagicLink(page, USERS.family)
  await expect(page).toHaveURL(new RegExp(`/c/${DEMO_CIRCLE}/family$`))
  await expect(page.getByRole('heading', { name: 'Kreis von Peter Brandt' })).toBeVisible()
  await expect(page.getByText('Familie · Vertrauensperson')).toBeVisible()

  await page.goto(`/c/${DEMO_CIRCLE}/me`)
  await expect(page.getByRole('heading', { name: 'Kein Zugriff' })).toBeVisible()
  await page.goto(`/c/${DEMO_CIRCLE}/patient`)
  await expect(page.getByRole('heading', { name: 'Kein Zugriff' })).toBeVisible()
})

test('doctor sees only the doctor area', async ({ page }) => {
  await signInWithMagicLink(page, USERS.doctor)
  await expect(page).toHaveURL(new RegExp(`/c/${DEMO_CIRCLE}/doctor$`))
  await expect(page.getByRole('heading', { name: 'Berichte für Peter Brandt' })).toBeVisible()
  await expect(page.getByText('Die Berichte zeigen, wie Memind genutzt wurde. Sie enthalten keine Inhalte aus Erinnerungen.')).toBeVisible()

  for (const area of ['me', 'family', 'patient']) {
    await page.goto(`/c/${DEMO_CIRCLE}/${area}`)
    await expect(page.getByRole('heading', { name: 'Kein Zugriff' })).toBeVisible()
  }
})

test('an invalid magic link shows a calm error', async ({ page }) => {
  await page.goto('/auth/callback?error=access_denied&error_description=expired')
  await expect(page.getByRole('heading', { name: 'Die Anmeldung hat nicht geklappt' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Neuen Link anfordern' })).toBeVisible()
})
