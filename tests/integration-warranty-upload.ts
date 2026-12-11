import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { prisma } from '@/lib/db'
import { findWarrantyUploadAccess, recordWarrantyPhoto } from '@/lib/project-warranty-files'
import { createWarrantyUploadGrant, readWarrantyUploadGrant } from '@/lib/project-warranty-upload'

async function main() {
  const database = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null
  assert.ok(database && ['postgres:', 'postgresql:'].includes(database.protocol))
  assert.ok(['127.0.0.1', '[::1]'].includes(database.hostname), 'Defina um banco de teste em loopback.')
  const [{ version }] = await prisma.$queryRaw<{ version: string }[]>`SELECT version()`
  assert.match(version, /PGlite/i, 'Use a instância descartável do PGlite.')
  process.env.NEXTAUTH_SECRET = 'segredo-local-descartavel-de-teste-garantia'

  const fixture = `warranty-check-${randomUUID()}`
  const owner = await prisma.user.create({
    data: { name: 'Responsável fictício', email: `${fixture}@example.test`, password: 'fixture-only' },
  })
  const client = await prisma.client.create({ data: { name: 'Cliente fictício', managerId: owner.id } })
  const project = await prisma.project.create({ data: { name: fixture, clientId: client.id, managerId: owner.id } })
  const ticketData = { title: 'Garantia fictícia', description: 'Chamado de teste', projectId: project.id }
  const first = await prisma.warrantyTicket.create({ data: ticketData })
  const second = await prisma.warrantyTicket.create({ data: ticketData })
  const tokenHash = randomUUID()
  const access = await prisma.projectPortalAccess.create({
    data: { projectId: project.id, tokenHash, tokenEncrypted: 'fixture-only' },
  })

  function issueGrant() {
    const issued = createWarrantyUploadGrant({
      accessId: access.id,
      projectId: project.id,
      ticketId: first.id,
      name: 'foto.png',
      contentType: 'image/png',
    })
    const grant = readWarrantyUploadGrant(issued.authorization)
    assert.ok(grant)
    return { grant, url: `https://fixture.private.blob.vercel-storage.com/${grant.pathname}` }
  }

  const allowed = await findWarrantyUploadAccess(prisma, tokenHash, first.id)
  assert.equal(allowed?.id, access.id)

  for (const category of ['TECHNICAL_PROJECT', 'WARRANTY']) {
    const { grant, url } = issueGrant()
    const existing = await prisma.projectFile.create({
      data: {
        projectId: project.id, category, url, name: 'anterior.png', type: 'image/png',
        securityStatus: 'CLEAN', warrantyTicketId: category === 'WARRANTY' ? second.id : null,
      },
    })
    const result = await recordWarrantyPhoto(grant, tokenHash, { url, size: 300, status: 'REJECTED', details: 'Teste' })
    assert.equal(result.outcome, 'conflict')
    assert.deepEqual(await prisma.projectFile.findUnique({ where: { id: existing.id } }), existing)
  }

  const { grant, url } = issueGrant()
  const photo = { url, size: 300, status: 'TYPE_CHECKED' as const, details: 'Formato conferido em teste' }
  const writes = await Promise.all([
    recordWarrantyPhoto(grant, tokenHash, photo),
    recordWarrantyPhoto(grant, tokenHash, photo),
  ])
  assert.ok(writes.every(write => write.outcome === 'saved'))
  assert.equal(writes.filter(write => write.outcome === 'saved' && write.created).length, 1)
  assert.equal(await prisma.timelineEvent.count({ where: { projectId: project.id, event: 'Arquivo adicionado' } }), 1)
  const saved = await prisma.projectFile.findUniqueOrThrow({ where: { projectId_url: { projectId: project.id, url } } })
  assert.equal(saved.warrantyTicketId, first.id)
  assert.equal(saved.category, 'WARRANTY')

  const retry = issueGrant()
  const unavailable = await recordWarrantyPhoto(retry.grant, tokenHash, { ...photo, url: retry.url, status: 'ERROR' })
  const recovered = await recordWarrantyPhoto(retry.grant, tokenHash, { ...photo, url: retry.url })
  assert.ok(unavailable.outcome === 'saved' && recovered.outcome === 'saved')
  assert.equal(recovered.id, unavailable.id)
  assert.equal(recovered.status, 'TYPE_CHECKED')
  assert.equal(recovered.created, false)

  const obsolete = issueGrant()
  await prisma.projectPortalAccess.update({ where: { id: access.id }, data: { revokedAt: new Date() } })
  const denied = await recordWarrantyPhoto(obsolete.grant, tokenHash, { ...photo, url: obsolete.url })
  assert.equal(denied.outcome, 'unauthorized')
  assert.equal(await prisma.projectFile.count({ where: { url: obsolete.url } }), 0)
  console.log('PASS garantia: vínculo, anexos anteriores preservados, repetição, recuperação e acesso revogado.')
}

main().finally(() => prisma.$disconnect())
