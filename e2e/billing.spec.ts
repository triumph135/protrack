import { expect, test } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

const shots: Array<[string, string]> = [
  ['Billing trial', 'Current plan'],
  ['Billing active', 'Team'],
  ['Billing comped', 'Complimentary'],
  ['Trial banner', 'Free trial'],
  ['Read-only', 'Edits are paused'],
  ['Register trial', '14-day free trial'],
  ['Seats full modal', 'All paid seats are in use'],
  ['Seats full modal trial', 'Trial seats are full'],
  ['Seats full non-master', 'Ask a Master'],
  ['Remove unused seats', 'Remove unused seats'],
  ['Seat ready after checkout', 'Send the invite now'],
]

test.beforeAll(async () => {
  await mkdir('/opt/cursor/artifacts', { recursive: true })
})

for (const [screen, text] of shots) {
  test(`gallery ${screen}`, async ({ page }, info) => {
    const slug = screen.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    await page.goto(`/preview?screen=${encodeURIComponent(screen)}&bare=1&theme=dark`)
    await expect(page.getByText(text, { exact: false }).first()).toBeVisible()
    await page.screenshot({
      path: `/opt/cursor/artifacts/${slug}-${info.project.name}.png`,
      fullPage: true,
    })
  })
}
