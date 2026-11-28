import { expect, test } from '@playwright/test'
import { DEMO_CIRCLE, USERS, signInWithMagicLink } from './helpers'

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true })

test('patient mode is usable on a 360px phone', async ({ page }) => {
  await signInWithMagicLink(page, USERS.subject)
  await expect(page).toHaveURL(new RegExp(`/c/${DEMO_CIRCLE}/me$`))
  await page.getByRole('link', { name: 'Erinnerungsmodus öffnen' }).click()

  await expect(page.getByTestId('area-patient')).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Guten (Morgen|Tag|Abend), Peter\.$/)

  // Base font 20px in patient mode (§11)
  const fontSize = await page.getByTestId('area-patient').evaluate((el) => getComputedStyle(el).fontSize)
  expect(fontSize).toBe('20px')

  // Big help button and three tabs, all tap targets ≥ 56px, nothing wider than the screen
  const help = page.getByRole('button', { name: 'Hilf mir, mich zu erinnern' })
  await expect(help).toBeVisible()
  const tabs = page.getByRole('navigation').getByRole('link')
  await expect(tabs).toHaveText(['Heute', 'Erinnern', 'Abend'])
  for (const target of [help, ...(await tabs.all())]) {
    const box = await target.boundingBox()
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(56)
  }
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(scrollWidth).toBeLessThanOrEqual(360)

  await help.tap()
  await expect(page).toHaveURL(new RegExp(`/c/${DEMO_CIRCLE}/patient/remember$`))
  await page.getByRole('link', { name: 'Abend' }).tap()
  await expect(page.getByRole('heading', { name: 'Abend' })).toBeVisible()
})
