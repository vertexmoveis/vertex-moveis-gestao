import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { request } from '@playwright/test'
import bcrypt from 'bcryptjs'

function localUrl(value, protocols, variable) {
  const url = value ? new URL(value) : null
  if (!url || !protocols.includes(url.protocol) || !['127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error(`${variable} deve apontar para o ambiente local isolado.`)
  }
  return url
}

const baseURL = localUrl(process.env.BASE_URL, ['http:'], 'BASE_URL').origin
const database = localUrl(process.env.DATABASE_URL, ['postgres:', 'postgresql:'], 'DATABASE_URL')
const db = new PrismaClient({ datasources: { db: { url: database.href } } })
const fixture = `privacy-${randomUUID()}`
const privateNote = `${fixture}-nota-interna`
const password = `Teste-${randomUUID()}!A2`
const contexts = []

async function login(user) {
  const api = await request.newContext({ baseURL, maxRedirects: 0, timeout: 120_000 })
  contexts.push(api)
  const csrf = await (await api.get('/api/auth/csrf')).json()
  await api.post('/api/auth/callback/credentials', {
    form: { csrfToken: csrf.csrfToken, email: user.email, password, json: 'true' },
  })
  const session = await (await api.get('/api/auth/session')).json()
  assert.equal(session.user?.id, user.id)
  return api
}

try {
  const [{ version }] = await db.$queryRaw`SELECT version()`
  assert.match(version, /PGlite/i, 'Use a instância descartável do PGlite.')
  const hash = await bcrypt.hash(password, 10)
  const seedUser = (profile, role) => db.user.create({
    data: { name: `Operador de teste ${profile}`, email: `${fixture}-${profile}@example.test`, role, password: hash },
  })
  const admin = await seedUser('admin', 'ADMIN')
  const manager = await seedUser('gerente', 'MANAGER')
  const viewer = await seedUser('consulta', 'VIEWER')
  const client = await db.client.create({
    data: { name: 'Cliente fictício', managerId: manager.id, email: 'cliente@example.test', notes: privateNote },
  })
  const project = await db.project.create({
    data: { clientId: client.id, managerId: viewer.id, name: 'Projeto fictício', value: 1250, productionCost: 500, internalNotes: privateNote },
  })
  const payment = await db.projectPayment.create({
    data: { projectId: project.id, installmentNumber: 1, type: 'INSTALLMENT', amount: 1250, dueDate: new Date('2027-01-04T12:00:00Z') },
  })
  await db.projectEnvironment.create({
    data: { projectId: project.id, name: 'Cozinha', position: 1, notes: privateNote, materialSheet: { notes: privateNote } },
  })
  const group = await db.quoteGroup.create({ data: { clientId: client.id, createdById: manager.id, title: 'Grupo fictício' } })
  const quote = await db.quote.create({
    data: { groupId: group.id, clientId: client.id, createdById: manager.id, title: 'Orçamento fictício', total: 1250, costTotal: 500, notes: privateNote },
  })
  await db.quoteItem.create({
    data: { quoteId: quote.id, environment: 'Cozinha', description: 'Armário fictício', sourceItemKey: 'armario', width: 100, height: 200, cost: 500, total: 1250, notes: privateNote, position: 1 },
  })
  await db.privacyRequest.create({
    data: { clientId: client.id, createdById: admin.id, type: 'CORRECTION', notes: privateNote },
  })

  const path = `/api/clients/${client.id}/privacy`
  const anonymous = await request.newContext({ baseURL, maxRedirects: 0, timeout: 120_000 })
  contexts.push(anonymous)
  assert.equal((await anonymous.get(`${path}?export=1`)).status(), 401)

  const managerApi = await login(manager)
  const viewerApi = await login(viewer)
  const adminApi = await login(admin)
  assert.equal((await managerApi.get(`${path}?export=1`)).status(), 403)
  assert.equal((await viewerApi.get(`${path}?export=1`)).status(), 403)
  assert.equal((await viewerApi.post(path, { data: { type: 'EXPORT', notes: 'Pedido de teste' } })).status(), 403)

  const requestResponse = await managerApi.post(path, { data: { type: 'EXPORT', notes: 'Pedido de teste' } })
  assert.equal(requestResponse.status(), 201)
  const ownRequest = await requestResponse.json()
  const managerHistory = await (await managerApi.get(path)).json()
  assert.deepEqual(managerHistory.map(item => item.id), [ownRequest.id])
  assert.equal((await (await adminApi.get(path)).json()).length, 2)

  const download = await adminApi.get(`${path}?export=1`)
  assert.equal(download.status(), 200)
  assert.equal(download.headers()['cache-control'], 'private, no-store')
  assert.match(download.headers()['content-disposition'], /^attachment; filename="dados-cliente-.+\.json"$/)
  const serialized = await download.text()
  const exported = JSON.parse(serialized)
  assert.equal(exported.email, client.email)
  assert.equal(exported.projects[0].payments[0].amount, '1250')
  assert.deepEqual(exported.projects[0].environments, [{ name: 'Cozinha', status: 'PENDING' }])
  assert.equal(exported.quotes[0].items[0].description, 'Armário fictício')
  assert.equal(exported.projects[0].productionCost, undefined)
  assert.equal(exported.quotes[0].costTotal, undefined)
  assert.equal(exported.quotes[0].items[0].cost, undefined)
  assert.ok(!serialized.includes(privateNote))

  console.log('PASS exportação administrativa, histórico por perfil e exclusão de campos internos')

  const paymentPath = `/api/projects/${project.id}/payments/${payment.id}`
  assert.equal((await viewerApi.patch(paymentPath, { data: { paid: true } })).status(), 403)
  assert.equal((await managerApi.patch(paymentPath, { data: { paid: true } })).status(), 404)
  assert.equal((await adminApi.patch(paymentPath, { data: { paid: null } })).status(), 400)
  assert.equal((await db.projectPayment.findUniqueOrThrow({ where: { id: payment.id } })).paidAt, null)
  assert.equal(await db.paymentHistory.count({ where: { paymentId: payment.id } }), 0)

  await db.project.update({ where: { id: project.id }, data: { managerId: manager.id } })
  const received = await managerApi.patch(paymentPath, { data: { paid: true, paymentMethod: 'PIX' } })
  assert.equal(received.status(), 200)
  assert.ok((await received.json()).paidAt)
  const reopened = await adminApi.patch(paymentPath, { data: { paid: false } })
  assert.equal(reopened.status(), 200)
  assert.equal((await reopened.json()).paidAt, null)
  assert.deepEqual(
    (await db.paymentHistory.findMany({ where: { paymentId: payment.id }, orderBy: { createdAt: 'asc' } }))
      .map(({ action, userId }) => ({ action, userId })),
    [{ action: 'RECEIVED', userId: manager.id }, { action: 'REOPENED', userId: admin.id }],
  )
  console.log('PASS autorização por responsável e registro financeiro para operações autorizadas')
} finally {
  await Promise.all(contexts.map(context => context.dispose()))
  await db.$disconnect()
}
