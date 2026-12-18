import { loginForTest } from './local-session'
import { expect, test } from '@playwright/test'

// Use only an isolated local application and its demonstration account.
test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!process.env.E2E_EMAIL || !process.env.E2E_PASSWORD, 'Conta de demonstração não configurada.')
  test.skip(!baseURL || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(baseURL).hostname), 'Redesign validado somente em ambiente local isolado.')
  await loginForTest(page, baseURL)
})

test('modal de cadastro contém o foco e devolve ao botão de origem', async ({ page }) => {
  await page.goto('/dashboard/clients')
  await page.waitForLoadState('networkidle')
  const opener = page.getByRole('button', { name: 'Novo contato', exact: true })
  await opener.click()
  const dialog = page.getByRole('dialog', { name: 'Novo contato' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Fechar', exact: true })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  if (await page.evaluate(() => document.activeElement?.tagName === 'BODY')) await page.keyboard.press('Shift+Tab')
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest('dialog[open]')))).toBe(true)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(opener).toBeFocused()
})

test('menu móvel abre com foco e fecha por Escape', async ({ page, viewport }) => {
  test.skip(!viewport || viewport.width >= 1024, 'Comportamento do menu móvel.')
  await page.goto('/dashboard/projects')
  await page.waitForLoadState('networkidle')
  const opener = page.getByRole('button', { name: 'Abrir menu' })
  await opener.click()
  const menu = page.getByRole('dialog', { name: 'Navegação principal' })
  await expect(menu.getByRole('button', { name: 'Fechar menu' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(opener).toBeFocused()
})

test('voltar do projeto mantém o texto pesquisado', async ({ page }) => {
  await page.goto('/dashboard/projects')
  await page.waitForLoadState('networkidle')
  const projectLink = page.locator('a[href^="/dashboard/projects/"]').first()
  test.skip(await projectLink.count() === 0, 'É necessário um projeto fictício para validar a navegação.')
  const name = (await projectLink.innerText()).trim()
  await page.getByRole('searchbox', { name: 'Buscar projeto ou cliente' }).fill(name)
  await page.getByRole('link', { name, exact: true }).click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Voltar para Projetos' }).click()
  await expect(page.getByRole('searchbox', { name: 'Buscar projeto ou cliente' })).toHaveValue(name)
})

test('produção adapta o modo inicial e permite alternar entre lista e quadro', async ({ page, viewport }) => {
  await page.goto('/dashboard/production')
  const compact = Boolean(viewport && viewport.width < 1024)
  await expect(page.getByRole('button', { name: compact ? 'Lista' : 'Quadro', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: compact ? 'Quadro' : 'Lista', exact: true }).click()
  await expect(page.getByRole('button', { name: compact ? 'Quadro' : 'Lista', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('projetos diferencia falha de carregamento de busca sem resultados', async ({ page }) => {
  let failOnce = true
  await page.route('**/api/projects**', async route => {
    if (failOnce) {
      failOnce = false
      await route.fulfill({ status: 503, json: { error: 'Falha simulada no ambiente de teste' } })
    } else await route.continue()
  })
  await page.goto('/dashboard/projects')
  const loadError = page.getByRole('alert').filter({ hasText: 'Não foi possível carregar os projetos.' })
  await expect(loadError).toBeVisible({ timeout: 15000 })
  await expect(page.getByText('Nenhum projeto encontrado', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Tentar novamente', exact: true }).click()
  await expect(loadError).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Projetos encontrados' })).toBeVisible()
  await page.getByRole('searchbox', { name: 'Buscar projeto ou cliente' }).fill('vertex-sem-resultado-de-validacao-8973')
  await expect(page.getByText('Nenhum projeto encontrado', { exact: true })).toBeVisible()
  await expect(page.getByText('Tente outros filtros', { exact: true })).toBeVisible()
})
