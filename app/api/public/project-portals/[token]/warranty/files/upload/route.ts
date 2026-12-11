import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { hashProjectPortalToken } from '@/lib/project-portal'
import { findWarrantyUploadAccess } from '@/lib/project-warranty-files'
import {
  createWarrantyUploadGrant,
  MAX_WARRANTY_PHOTO_SIZE,
  WARRANTY_PHOTO_TYPES,
} from '@/lib/project-warranty-upload'
import { isValidPublicToken, publicRateLimitKey } from '@/lib/public-access'
import { rateLimit, RateLimitUnavailableError } from '@/lib/rate-limit'
import { getClientIp } from '@/lib/security'

const schema = z.strictObject({
  ticketId: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(180),
  contentType: z.enum(WARRANTY_PHOTO_TYPES),
})

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!isValidPublicToken(token)) {
    return NextResponse.json({ error: 'Chamado não encontrado.' }, { status: 404 })
  }
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Dados da foto inválidos. Recarregue a página e tente novamente.' }, { status: 400 })
  }
  const blobToken = process.env.BLOB_READ_WRITE_TOKEN
  if (!blobToken) {
    return NextResponse.json({ error: 'O armazenamento de fotos não está disponível.' }, { status: 503 })
  }

  const limited = await rateLimit(publicRateLimitKey('project-portal:warranty:upload', getClientIp(req)), 30, 10 * 60 * 1000)
    .catch(error => {
      if (error instanceof RateLimitUnavailableError) return null
      throw error
    })
  if (!limited?.allowed) {
    return NextResponse.json({ error: 'Aguarde alguns minutos antes de enviar outra foto.' }, { status: 429 })
  }

  const { ticketId, name, contentType } = parsed.data
  const access = await findWarrantyUploadAccess(prisma, hashProjectPortalToken(token), ticketId)
  if (!access) return NextResponse.json({ error: 'Chamado não encontrado.' }, { status: 404 })

  try {
    const grant = createWarrantyUploadGrant({ accessId: access.id, projectId: access.projectId, ticketId, name, contentType })
    const uploadToken = await generateClientTokenFromReadWriteToken({
      token: blobToken,
      pathname: grant.pathname,
      allowedContentTypes: [contentType],
      maximumSizeInBytes: MAX_WARRANTY_PHOTO_SIZE,
      validUntil: grant.expiresAt,
      addRandomSuffix: false,
      allowOverwrite: false,
    })
    return NextResponse.json({ ...grant, uploadToken }, {
      headers: { 'Cache-Control': 'private, no-store' },
    })
  } catch (error) {
    console.error('Falha ao autorizar o envio da foto de assistência.', error)
    return NextResponse.json({ error: 'Não foi possível preparar o envio da foto.' }, { status: 503 })
  }
}
