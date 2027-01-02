import { test, expect } from '@playwright/test'

test('PayNow template checks its fields, makes a code, and reads it back', async ({ page }) => {
  // The expiry date below must not be in the past.
  await page.clock.setFixedTime('2026-06-01T12:00:00+08:00')
  await page.goto('/')
  const openTemplates = page.getByRole('button', { name: 'Data templates' })
  await openTemplates.click()

  const dialog = page.getByRole('dialog')
  const save = dialog.getByRole('button', { name: 'Save' })
  await dialog.getByLabel('Data type').selectOption('paynow')

  // A code for a mistyped number could pay a stranger, so it isn't saved.
  await dialog.getByLabel('Mobile number *').fill('1234')
  await save.click()
  await expect(dialog.getByText('Enter a Singapore mobile number')).toBeVisible()

  // Without an amount the payer types it in, so that can't be turned off.
  const editable = dialog.getByLabel('Payer can change the amount')
  await expect(editable).toBeChecked()
  await expect(editable).toBeDisabled()

  await dialog.getByLabel('Pay to').selectOption('uen')
  await dialog.getByLabel('UEN *').fill('201912345K')
  await dialog.getByLabel('Name').fill('SUNNY DAY KOPI')
  await dialog.getByLabel('Amount (SGD)').fill('4.50')
  await expect(editable).not.toBeChecked()
  await dialog.getByLabel('Payment Reference').fill('INV-1001')
  await dialog.getByLabel('Expiry date').fill('2026-12-31')
  await save.click()

  await expect(page.locator('#data')).toHaveValue(
    '00020101021126490009SG.PAYNOW010120210201912345K0301004082026123152040000530370254044.505802SG5914SUNNY DAY KOPI6009Singapore62120108INV-10016304204C'
  )

  await page.reload()
  await page
    .locator('#data')
    .fill(
      '00020101021126380009SG.PAYNOW010100211+6591234567030115204000053037025802SG5902NA6009Singapore6304B5DB'
    )
  await openTemplates.click()
  await expect(dialog.getByLabel('Data type')).toHaveValue('paynow')
  await expect(dialog.getByLabel('Mobile number *')).toHaveValue('+6591234567')
})

test('Save shows the first field to fix, and refuses a wrong amount or a past date', async ({
  page
}) => {
  await page.goto('/')
  const before = await page.locator('#data').inputValue()
  await page.getByRole('button', { name: 'Data templates' }).click()

  const dialog = page.getByRole('dialog')
  const save = dialog.getByRole('button', { name: 'Save' })
  const number = dialog.getByLabel('Mobile number *')
  const amount = dialog.getByLabel('Amount (SGD)')
  const expiry = dialog.getByLabel('Expiry date')
  await dialog.getByLabel('Data type').selectOption('paynow')

  // The form scrolls: with the last field in view, the first one is out of it.
  await expiry.scrollIntoViewIfNeeded()
  await expect(number).not.toBeInViewport()
  await save.click()
  await expect(number).toBeFocused()
  await expect(number).toBeInViewport()
  await number.fill('91234567')

  for (const wrong of ['-5', '0.001', '1.005']) {
    await amount.fill(wrong)
    await save.click()
    await expect(amount).toBeFocused()
    await expect(dialog.getByText('Enter an amount in dollars and cents')).toBeVisible()
  }
  await amount.fill('5')

  await expiry.fill('2020-01-01')
  await save.click()
  await expect(expiry).toBeFocused()
  await expect(dialog.getByText('Choose today or a later date')).toBeVisible()
  await expect(page.locator('#data')).toHaveValue(before)

  await expiry.fill('')
  await save.click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('#data')).toHaveValue(/54045\.00/)
})

test('An expiry date without its year, or with a five-digit year, is not saved', async ({
  page
}) => {
  await page.goto('/')
  const before = await page.locator('#data').inputValue()
  await page.getByRole('button', { name: 'Data templates' }).click()

  const dialog = page.getByRole('dialog')
  const expiry = dialog.getByLabel('Expiry date')
  await dialog.getByLabel('Data type').selectOption('paynow')
  await dialog.getByLabel('Mobile number *').fill('91234567')

  // Typed into the month and day parts; the field's value stays empty.
  await expiry.press('1')
  await page.keyboard.type('231')
  await expect(expiry).toHaveValue('')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByText('Choose today or a later date')).toBeVisible()

  await expiry.fill('20277-12-31')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByText('Choose today or a later date')).toBeVisible()
  await expect(page.locator('#data')).toHaveValue(before)
})

test('A PayNow code with details the form has no field for is edited as text', async ({ page }) => {
  await page.goto('/')
  // Field 62 holds a till number next to the reference.
  const code =
    '00020101021126380009SG.PAYNOW010100211+65912345670301052040000530370254044.505802SG5902NA6009Singapore62190105INV 90706TILL 36304756B'
  await page.locator('#data').fill(code)
  await page.getByRole('button', { name: 'Data templates' }).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Data type')).toHaveValue('text')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('#data')).toHaveValue(code)
})
