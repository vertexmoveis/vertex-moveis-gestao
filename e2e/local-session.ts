import { readFile } from 'node:fs/promises'
import { expect, type Page } from '@playwright/test'

export async function loginForTest(page: Page, baseURL?: string) {
  if (process.env.E2E_STORAGE_STATE && baseURL && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(baseURL).hostname)) {
    const state = JSON.parse(await readFile(process.env.E2E_STORAGE_STATE, 'utf8'))
    await page.context().addCookies(state.cookies)
    await page.goto('/dashboard')
  } else {
    await page.goto('/login')
    await page.getByPlaceholder('seu@email.com').fill(process.env.E2E_EMAIL!)
    await page.getByPlaceholder('Sua senha').fill(process.env.E2E_PASSWORD!)
    if (process.env.E2E_OTP) await page.getByPlaceholder('Código do autenticador, se ativado').fill(process.env.E2E_OTP)
    await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  }
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 15000 })
}
