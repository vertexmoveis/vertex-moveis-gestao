import { loginForTest } from './local-session'
import { expect, test } from '@playwright/test'

test('login abre sem erro e exibe os controles de segurança', async ({ page, baseURL }) => {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })

  await page.goto('/login')

  await expect(page).toHaveTitle(/Vertex Móveis/)
  await expect(page.getByRole('heading', { name: 'Vertex Móveis' })).toBeVisible()
  await expect(page.getByPlaceholder('seu@email.com')).toBeVisible()
  await expect(page.getByPlaceholder('Sua senha')).toBeVisible()
  await expect(page.getByPlaceholder('Código do autenticador, se ativado')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible()
  expect(errors).toEqual([])
})

test('dashboard protegido redireciona visitante para o login', async ({ page, baseURL }) => {
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/login(?:\?.*)?$/)
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible()
})

test('manifesto instalável possui identidade da Vertex', async ({ request }) => {
  const response = await request.get('/manifest.webmanifest')
  expect(response.ok()).toBeTruthy()
  const manifest = await response.json()
  expect(manifest.name).toBe('Vertex Móveis - Gestão')
  expect(manifest.start_url).toBe('/dashboard')
  expect(manifest.display).toBe('standalone')
})

test('fluxo autenticado abre dashboard e configurações', async ({ page, baseURL }) => {
  test.skip(!process.env.E2E_EMAIL || !process.env.E2E_PASSWORD, 'Credenciais E2E não configuradas.')

  await loginForTest(page, baseURL)
  if (await page.getByRole('button', { name: 'Abrir menu' }).isVisible()) await page.getByRole('button', { name: 'Abrir menu' }).click()
  await expect(page.getByRole('link', { name: 'Projetos', exact: true })).toBeVisible()

  await page.goto('/dashboard/settings')
  await expect(page.getByText('Segurança da conta')).toBeVisible()
})

test('fluxo autenticado navega pelos modulos principais sem erros de pagina', async ({ page, baseURL }) => {
  test.skip(!process.env.E2E_EMAIL || !process.env.E2E_PASSWORD, 'Credenciais E2E não configuradas.')

  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))

  await loginForTest(page, baseURL)

  const routes = [
    ['/dashboard/clients', 'Clientes'],
    ['/dashboard/quotes', 'Orçamentos'],
    ['/dashboard/projects', 'Projetos'],
    ['/dashboard/production', 'Produção'],
    ['/dashboard/calendar', 'Calendário'],
    ['/dashboard/financeiro', 'Financeiro'],
    ['/dashboard/purchases', 'Compras'],
  ] as const

  for (const [route, title] of routes) {
    await page.goto(route)
    if (await page.getByRole('button', { name: 'Abrir menu' }).isVisible()) {
      await page.getByRole('button', { name: 'Abrir menu' }).click()
    }
    await expect(page.getByText(title, { exact: true }).first()).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText('Application error')).toHaveCount(0)
  }

  await page.goto('/dashboard/quotes')
  await page.getByRole('button', { name: 'Novo Orçamento' }).click()
  await expect(page.getByRole('dialog', { name: 'Novo orçamento', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Elaborar orçamento agora', exact: true }).click()
  await expect(page.getByLabel('Nome do orçamento')).toBeVisible()
  await page.getByRole('button', { name: 'Fechar' }).click()

  expect(pageErrors).toEqual([])
})
