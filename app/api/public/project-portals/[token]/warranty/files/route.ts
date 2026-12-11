import { head } from '@vercel/blob'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { hashProjectPortalToken } from '@/lib/project-portal'
import { isProjectBlobUrl } from '@/lib/project-files'
import { inspectProjectBlob } from '@/lib/project-file-security'
import { findWarrantyUploadAccess, recordWarrantyPhoto } from '@/lib/project-warranty-files'
import { MAX_WARRANTY_PHOTO_SIZE, readWarrantyUploadGrant } from '@/lib/project-warranty-upload'
import { isValidPublicToken, publicRateLimitKey } from '@/lib/public-access'
import { rateLimit, RateLimitUnavailableError } from '@/lib/rate-limit'
import { getClientIp } from '@/lib/security'

const schema = z.strictObject({ authorization: z.string().min(1).max(2048) })
const privateHeaders = { 'Cache-Control': 'private, no-store' }

function unavailableGrant() {
  return NextResponse.json({ error: 'O envio da foto expirou ou não está disponível.' }, { status: 404, headers: privateHeaders })
}

function recordedPhoto(file: { id: string; status: string; created?: boolean }) {
  if (file.status === 'REJECTED') {
    return NextResponse.json({ error: 'A foto foi rejeitada na verificação.' }, { status: 422, headers: privateHeaders })
  }
  if (file.status !== 'CLEAN' && file.status !== 'TYPE_CHECKED') {
    return NextResponse.json({ error: 'Não foi possível verificar a foto. Tente novamente.' }, { status: 503, headers: privateHeaders })
  }
  return NextResponse.json({ id: file.id }, { status: file.created ? 201 : 200, headers: privateHeaders })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!isValidPublicToken(token)) return unavailableGrant()
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Dados da foto inválidos. Recarregue a página e tente novamente.' }, { status: 400, headers: privateHeaders })
  }
  const limited = await rateLimit(publicRateLimitKey('project-portal:warranty:finalize', getClientIp(req)), 60, 10 * 60 * 1000)
    .catch(error => {
      if (error instanceof RateLimitUnavailableError) return null
      throw error
    })
  if (!limited?.allowed) {
    return NextResponse.json({ error: 'Aguarde alguns minutos antes de confirmar outra foto.' }, { status: 429, headers: privateHeaders })
  }

  try {
    const grant = readWarrantyUploadGrant(parsed.data.authorization)
    const tokenHash = hashProjectPortalToken(token)
    if (!grant || !await findWarrantyUploadAccess(prisma, tokenHash, grant.ticketId, grant)) return unavailableGrant()

    const blob = await head(grant.pathname)
    if (!isProjectBlobUrl(blob.url, grant.projectId) || blob.pathname !== grant.pathname ||
      new URL(blob.url).pathname !== `/${grant.pathname}`) return unavailableGrant()

    const existing = await prisma.projectFile.findUnique({
      where: { projectId_url: { projectId: grant.projectId, url: blob.url } },
      select: { id: true, category: true, warrantyTicketId: true, securityStatus: true },
    })
    if (existing) {
      if (existing.category !== 'WARRANTY' || existing.warrantyTicketId !== grant.ticketId) return unavailableGrant()
      if (existing.securityStatus !== 'PENDING' && existing.securityStatus !== 'ERROR') {
        return recordedPhoto({ id: existing.id, status: existing.securityStatus })
      }
    }

    const inspection = blob.size > 0 && blob.size <= MAX_WARRANTY_PHOTO_SIZE
      ? await inspectProjectBlob({ url: blob.url, expectedType: grant.contentType, name: grant.name })
      : { size: blob.size, status: 'REJECTED' as const, details: 'Tamanho da foto inválido.' }
    const result = await recordWarrantyPhoto(grant, tokenHash, {
      url: blob.url,
      size: inspection.size ?? blob.size,
      status: inspection.status,
      details: inspection.details,
    })
    if (result.outcome !== 'saved') return unavailableGrant()
    return recordedPhoto(result)
  } catch (error) {
    console.error('Falha ao verificar a foto de assistência.', error)
    return NextResponse.json({ error: 'Não foi possível verificar a foto. Tente novamente.' }, { status: 503, headers: privateHeaders })
  }
}
