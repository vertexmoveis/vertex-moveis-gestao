import assert from 'node:assert/strict'
import test from 'node:test'
import { createWarrantyUploadGrant, readWarrantyUploadGrant } from '@/lib/project-warranty-upload'

const fixture = {
  accessId: 'fixture-access',
  projectId: 'fixture-project',
  ticketId: 'fixture-ticket',
  name: 'Foto da porta.png',
  contentType: 'image/png' as const,
}

test('a autorização da foto mantém vínculo, caminho exclusivo e prazo definidos pelo servidor', (t) => {
  const previous = process.env.NEXTAUTH_SECRET
  process.env.NEXTAUTH_SECRET = 'segredo-local-descartavel-de-teste-garantia'
  t.after(() => {
    if (previous === undefined) delete process.env.NEXTAUTH_SECRET
    else process.env.NEXTAUTH_SECRET = previous
  })

  const now = Date.now()
  const first = createWarrantyUploadGrant(fixture, now)
  const second = createWarrantyUploadGrant(fixture, now)
  assert.notEqual(first.pathname, second.pathname)
  assert.match(first.pathname, /^projects\/fixture-project\/warranty\/fixture-ticket\/[a-z0-9-]+-Foto-da-porta\.png$/)
  assert.deepEqual(readWarrantyUploadGrant(first.authorization, now), {
    ...fixture,
    name: 'Foto-da-porta.png',
    pathname: first.pathname,
    expiresAt: first.expiresAt,
  })
  assert.ok(readWarrantyUploadGrant(first.authorization, first.expiresAt - 1))
  assert.equal(readWarrantyUploadGrant(first.authorization, first.expiresAt), null)
  assert.equal(readWarrantyUploadGrant('autorização-inválida', now), null)
})
