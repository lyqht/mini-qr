import { test, expect, type Page } from '@playwright/test'

// A time zone with an offset, so that UTC in the code and local time in the form differ.
test.use({ timezoneId: 'America/Toronto' })

const openTemplates = async (page: Page) => {
  await page.getByRole('button', { name: 'Data templates' }).click()
  return page.getByRole('dialog')
}

test('reopening a WiFi template and saving it keeps the code', async ({ page }) => {
  await page.goto('/')
  let dialog = await openTemplates(page)
  await dialog.locator('#dataType').selectOption('wifi')
  await dialog.locator('#wifiEncryption').selectOption('WPA')
  await dialog.locator('#wifiSSID').fill('Home')
  await dialog.locator('#wifiPassword').fill('pa;ss')
  await dialog.getByRole('button', { name: 'Save' }).click()

  const code = 'WIFI:T:WPA;S:Home;P:pa\\;ss;;'
  await expect(page.locator('#data')).toHaveValue(code)

  dialog = await openTemplates(page)
  await expect(dialog.locator('#wifiEncryption')).toHaveValue('WPA')
  await expect(dialog.locator('#wifiPassword')).toHaveValue('pa;ss')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('#data')).toHaveValue(code)
})

test('reopening an event template shows its times and keeps them', async ({ page }) => {
  await page.goto('/')
  let dialog = await openTemplates(page)
  await dialog.locator('#dataType').selectOption('event')
  await dialog.locator('#eventTitle').fill('Lunch')
  await dialog.locator('#eventLocation').fill('1 Main St, Apt 4')
  await dialog.locator('#eventStartTime').fill('2026-07-01T22:30')
  await dialog.locator('#eventEndTime').fill('2026-07-01T23:45')
  await dialog.getByRole('button', { name: 'Save' }).click()

  const code =
    /LOCATION:1 Main St\\, Apt 4\nDTSTART:20260702T023000Z\nDTEND:20260702T034500Z\nDTSTAMP:/
  await expect(page.locator('#data')).toHaveValue(code)

  dialog = await openTemplates(page)
  await expect(dialog.locator('#eventLocation')).toHaveValue('1 Main St, Apt 4')
  await expect(dialog.locator('#eventStartTime')).toHaveValue('2026-07-01T22:30')
  await expect(dialog.locator('#eventEndTime')).toHaveValue('2026-07-01T23:45')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('#data')).toHaveValue(code)
})

test('an event in the hour that happens twice keeps its time, unless it is changed', async ({
  page
}) => {
  await page.goto('/')
  // 01:30 in Toronto, for the second time that night
  await page
    .locator('#data')
    .fill(
      'BEGIN:VEVENT\nSUMMARY:Night bus\nDTSTART:20261101T063000Z\nDTEND:20261101T080000Z\nEND:VEVENT'
    )
  let dialog = await openTemplates(page)
  await expect(dialog.locator('#eventStartTime')).toHaveValue('2026-11-01T01:30')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('#data')).toHaveValue(
    /DTSTART:20261101T063000Z\nDTEND:20261101T080000Z/
  )

  dialog = await openTemplates(page)
  await dialog.locator('#eventStartTime').fill('2026-11-01T02:15')
  await dialog.locator('#eventEndTime').fill('2026-11-01T04:00')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('#data')).toHaveValue(
    /DTSTART:20261101T071500Z\nDTEND:20261101T090000Z/
  )
})
