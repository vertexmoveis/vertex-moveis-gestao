import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { createProjectEnvironmentSheet, projectEnvironmentSheetSchema } from '@/lib/project-environment-sheet'
import { rateLimit, RateLimitUnavailableError } from '@/lib/rate-limit'
import { badRequest, getClientIp, requireAuth, requireRole, serverError, serviceUnavailable } from '@/lib/security'

export const runtime = 'nodejs'

type RouteContext = { params: Promise<{ id: string; environmentId: string }> }

const privateHeaders = { 'Cache-Control': 'private, no-store' }

async function checkRate(req: NextRequest, userId: string, projectId: string, action: string, limit: number) {
  const result = await rateLimit(
    `api:environment-sheet:${action}:${userId}:${projectId}:${getClientIp(req)}`, limit, 60_000,
  ).catch(error => {
    if (error instanceof RateLimitUnavailableError) return null
    throw error
  })
  if (!result) return serviceUnavailable()
  if (!result.allowed) return NextResponse.json({ error: 'Muitas tentativas. Aguarde um instante.' }, { status: 429 })
  return null
}

function notFound() {
  return NextResponse.json({ error: 'Ambiente não encontrado neste projeto.' }, { status: 404, headers: privateHeaders })
}

export async function GET(req: NextRequest, { params }: RouteContext) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response
  const { id, environmentId } = await params
  const pdf = req.nextUrl.searchParams.get('format') === 'pdf'

  try {
    const blocked = await checkRate(req, auth.user.id, id, pdf ? 'pdf' : 'get', pdf ? 30 : 120)
    if (blocked) return blocked

    const environment = await prisma.projectEnvironment.findFirst({
      where: {
        id: environmentId,
        projectId: id,
        project: { archivedAt: null, ...(auth.user.role === 'ADMIN' ? {} : { managerId: auth.user.id }) },
      },
      select: {
        name: true,
        materialSheet: true,
        project: { select: { name: true, client: { select: { name: true } } } },
      },
    })
    if (!environment) return notFound()

    const stored = environment.materialSheet
    const parsed = stored == null ? null : projectEnvironmentSheetSchema.safeParse(stored)
    if (parsed && !parsed.success) return serverError()
    const sheet = parsed?.data ?? null
    if (!pdf) return NextResponse.json({ sheet }, { headers: privateHeaders })

    const [{ renderProjectEnvironmentSheetPdf }, logo] = await Promise.all([
      import('@/lib/project-environment-sheet-pdf'),
      readFile(path.join(process.cwd(), 'public', 'vertex-symbol.png')),
    ])
    const buffer = await renderProjectEnvironmentSheetPdf({
      projectName: environment.project.name,
      clientName: environment.project.client.name,
      environmentName: environment.name,
      sheet: sheet ?? createProjectEnvironmentSheet(),
      logoDataUrl: `data:image/png;base64,${logo.toString('base64')}`,
    })
    const filename = environment.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'ambiente'
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        ...privateHeaders,
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="ficha-${filename}.pdf"`,
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    console.error('Erro ao abrir ficha do ambiente.', error)
    return serverError()
  }
}

export async function PATCH(req: NextRequest, { params }: RouteContext) {
  const auth = await requireRole(['ADMIN', 'MANAGER'])
  if (!auth.ok) return auth.response
  const { id, environmentId } = await params

  try {
    const blocked = await checkRate(req, auth.user.id, id, 'patch', 80)
    if (blocked) return blocked
    const parsed = projectEnvironmentSheetSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return badRequest('Confira os campos da ficha e tente novamente.')

    const saved = await prisma.projectEnvironment.updateMany({
      where: {
        id: environmentId,
        projectId: id,
        project: { archivedAt: null, ...(auth.user.role === 'ADMIN' ? {} : { managerId: auth.user.id }) },
      },
      data: { materialSheet: parsed.data },
    })
    if (saved.count === 0) return notFound()
    return NextResponse.json({ sheet: parsed.data }, { headers: privateHeaders })
  } catch (error) {
    console.error('Erro ao salvar ficha do ambiente.', error)
    return serverError()
  }
}
