import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { sanitizeProjectFileName } from '@/lib/project-files'

export const WARRANTY_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export const MAX_WARRANTY_PHOTO_SIZE = 8 * 1024 * 1024

const grantLifetimeMs = 10 * 60 * 1000
const storedGrant = z.strictObject({
  accessId: z.string().min(1),
  projectId: z.string().min(1),
  ticketId: z.string().min(1),
  name: z.string().min(1).max(180),
  contentType: z.enum(WARRANTY_PHOTO_TYPES),
  pathname: z.string().min(1),
  expiresAt: z.number().int().positive(),
})

export type WarrantyUploadGrant = z.infer<typeof storedGrant>

function signature(payload: string) {
  const secret = process.env.NEXTAUTH_SECRET?.trim()
  if (!secret || secret.length < 24) throw new Error('NEXTAUTH_SECRET não está configurado corretamente.')
  return createHmac('sha256', secret).update('vertex:warranty-upload:v1:').update(payload).digest()
}

export function createWarrantyUploadGrant(
  input: Omit<WarrantyUploadGrant, 'pathname' | 'expiresAt'>,
  now = Date.now(),
) {
  const name = sanitizeProjectFileName(input.name)
  const pathname = `projects/${input.projectId}/warranty/${input.ticketId}/${randomUUID()}-${name}`
  const expiresAt = now + grantLifetimeMs
  const grant = { ...input, name, pathname, expiresAt }
  const encoded = Buffer.from(JSON.stringify(grant)).toString('base64url')
  return { pathname, expiresAt, authorization: `${encoded}.${signature(encoded).toString('base64url')}` }
}

export function readWarrantyUploadGrant(authorization: string, now = Date.now()): WarrantyUploadGrant | null {
  if (authorization.length > 2048) return null
  const [encoded, digest, extra] = authorization.split('.')
  if (extra !== undefined || !encoded || !digest || !/^[A-Za-z0-9_-]{43}$/.test(digest)) return null
  const received = Buffer.from(digest, 'base64url')
  const expected = signature(encoded)
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null
  try {
    const parsed = storedGrant.safeParse(JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')))
    return parsed.success && parsed.data.expiresAt > now ? parsed.data : null
  } catch {
    return null
  }
}
