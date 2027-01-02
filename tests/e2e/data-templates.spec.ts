import { test, expect } from '@playwright/test'

test('PayNow template checks its fields, makes a code, and reads it back', async ({ page }) => {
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
