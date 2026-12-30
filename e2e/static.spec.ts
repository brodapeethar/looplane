import { expect, test } from '@playwright/test'

test.skip(process.env.STATIC_SITE !== '1', 'Static build only')
test.beforeEach(async ({ context }) => {
  await context.route('**/api/**', (route) => route.abort())
})

test('the hosted organizer never silently retries a round after a refresh', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Review settlement' }).click()
  await page.getByText('Separate approvals').click()
  await page.getByRole('button', { name: 'Create invitations' }).click()
  await expect(page.getByLabel('Open Kora Foods invitation')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('alert')).toContainText('The coordinating tab is unavailable')
  await page.getByText('Close', { exact: true }).click()
  await expect(page.locator('tbody tr')).toHaveCount(7)
})

test('public sample receipts verify directly in a mobile browser with no Node API', async ({ page }) => {
  test.skip(!process.env.LIVE_TESTNET, 'Requires public Horizon access')
  test.setTimeout(55000)
  await page.setViewportSize({ width: 390, height: 844 })
  const violations: string[] = []
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) violations.push(message.text())
  })
  await page.goto('/#receipts')
  for (const amount of ['2,400', '2,000']) {
    await page.getByText(amount + ' XLM cleared').click()
    const response = page.waitForResponse((r) =>
      r.url().startsWith('https://horizon-testnet.stellar.org/transactions/'),
    )
    await page.getByRole('button', { name: 'Verify on Stellar' }).click()
    expect((await response).status()).toBe(200)
    await expect(page.getByRole('dialog')).toContainText('Horizon confirms', { timeout: 15000 })
    await page.getByRole('button', { name: 'Done' }).click()
  }
  expect(violations).toEqual([])
})
