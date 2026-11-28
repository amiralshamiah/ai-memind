import { expect, test, type Page } from '@playwright/test'
import sharp from 'sharp'
import { DEMO_CIRCLE, USERS, signInWithMagicLink } from './helpers'

const C = `/c/${DEMO_CIRCLE}`
const PEOPLE = `${C}/family/more/people`

// A generated test image (no real person).
async function testPhoto() {
  return sharp({ create: { width: 1600, height: 1200, channels: 3, background: { r: 120, g: 170, b: 150 } } }).jpeg().toBuffer()
}

async function newContextPage(page: Page) {
  const ctx = await page.context().browser()!.newContext()
  return { ctx, p: await ctx.newPage() }
}

test.describe.serial('close people', () => {
  test('family adds a person with a photo; the relationship map groups people', async ({ page }) => {
    await signInWithMagicLink(page, USERS.family)
    await page.goto(PEOPLE)
    await expect(page.getByTestId('group-partner')).toContainText('Anna Brandt')
    await expect(page.getByTestId('group-partner')).toContainText('Verstorben')
    await expect(page.getByTestId('group-family')).toContainText('Lena Brandt')
    await expect(page.getByTestId('group-neighbours')).toContainText('Abgelehnt')

    await page.getByRole('link', { name: 'Person hinzufügen' }).click()
    await page.getByLabel('Name', { exact: true }).fill('Karl Huber')
    await page.getByLabel('Beziehung').selectOption('friends')
    await page.getByLabel('Genauer (optional)').fill('Kollege')
    await page.locator('#photo').setInputFiles({ name: 'karl.jpg', mimeType: 'image/jpeg', buffer: await testPhoto() })
    await page.getByRole('button', { name: 'Speichern' }).click()
    await expect(page.getByRole('heading', { name: 'Karl Huber' })).toBeVisible()
    await expect(page.getByTestId('consent-status')).toContainText('Zustimmung offen')
    await expect(page.locator('img[src*="/storage/v1/object/sign/photos/"]')).toBeVisible()
  })

  test('the person declines via their link: the photo is deleted at once and they never reach patient mode', async ({ page }) => {
    await signInWithMagicLink(page, USERS.family)
    await page.goto(PEOPLE)
    await page.getByRole('link', { name: /Karl Huber/ }).click()
    await page.getByRole('button', { name: 'Zustimmungslink erstellen' }).click()
    const link = await page.getByTestId('person-consent-link').inputValue()

    const { ctx, p } = await newContextPage(page)
    await p.goto(link)
    await expect(p.getByRole('heading', { name: 'Peter möchte sich mit Memind an Sie erinnern' })).toBeVisible()
    await expect(p.getByText('Name, Beziehung, ein Foto und kurze Notizen der Familie.')).toBeVisible()
    await expect(p.getByText('Brandt')).toHaveCount(0)
    await p.getByRole('button', { name: 'Ich stimme nicht zu' }).click()
    await expect(p.getByRole('heading', { name: /Ein Foto wurde gelöscht/ })).toBeVisible()
    await p.goto(link)
    await expect(p.getByRole('heading', { name: 'Dieser Link gilt nicht mehr' })).toBeVisible()
    await ctx.close()

    await page.reload()
    await expect(page.getByTestId('consent-status')).toContainText('Abgelehnt')
    await expect(page.locator('img[src*="/storage/v1/object/sign/photos/"]')).toHaveCount(0)
    await expect(page.getByText('Diese Person hat abgelehnt. Ein Foto kann nicht gespeichert werden.')).toBeVisible()
  })

  test('a minor’s parent must give their name before deciding', async ({ page }) => {
    await signInWithMagicLink(page, USERS.family)
    await page.goto(PEOPLE)
    await page.getByRole('link', { name: /Lena Brandt/ }).click()
    await page.getByRole('button', { name: 'Zustimmungslink erstellen' }).click()
    const link = await page.getByTestId('person-consent-link').inputValue()

    const { ctx, p } = await newContextPage(page)
    await p.goto(link)
    await expect(p.getByRole('heading', { name: 'Es geht um Lena: Darf Memind das Foto zeigen?' })).toBeVisible()
    await p.getByRole('button', { name: 'Ich stimme zu' }).click()
    await expect(p.getByRole('alert')).toContainText('sorgeberechtigt')
    await p.getByLabel('Ihr Name').fill('Julia Brandt')
    await p.getByLabel('Ich bin für Lena sorgeberechtigt.').check()
    await p.getByRole('button', { name: 'Ich stimme zu' }).click()
    await expect(p.getByRole('heading', { name: 'Danke. Ihre Zustimmung ist gespeichert.' })).toBeVisible()
    await ctx.close()

    await page.reload()
    await expect(page.getByTestId('consent-status')).toContainText('durch Julia Brandt')
  })

  test('patient mode shows only living people who agreed', async ({ page }) => {
    await signInWithMagicLink(page, USERS.subject)
    await page.getByRole('link', { name: 'Erinnerungsmodus öffnen' }).click()
    // faces without names (the name is the answer to "Wer ist das?"); without photos the initials show
    const grid = page.getByTestId('faces-grid')
    await expect(grid.getByRole('link')).toHaveCount(3)
    for (const initials of ['JB', 'TB', 'LB']) await expect(grid).toContainText(initials) // Lena: agreed by her parent above
    for (const initials of ['MW', 'AD', 'KH', 'AB']) await expect(grid).not.toContainText(initials)
  })

  test('doctors have no access to close people', async ({ page }) => {
    await signInWithMagicLink(page, USERS.doctor)
    await page.goto(`${C}/doctor/more`)
    await expect(page.getByRole('link', { name: /Menschen/ })).toHaveCount(0)
    await page.goto(`${C}/family/more/people`)
    await expect(page.getByRole('heading', { name: 'Kein Zugriff' })).toBeVisible()
  })
})
