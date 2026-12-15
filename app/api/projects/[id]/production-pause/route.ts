import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { toDateOnlyUtc } from '@/lib/date-only'
import { prisma } from '@/lib/db'
import {
  isEnvironmentCompleted,
  productionPauseFields,
  serializeProductionPause,
} from '@/lib/production-pause'
import { rateLimit, RateLimitUnavailableError } from '@/lib/rate-limit'
import { badRequest, canAccessProject, forbidden, getClientIp, requireRole, serverError, serviceUnavailable } from '@/lib/security'

const pauseUpdate = z.strictObject({
  environmentId: z.string().trim().min(1).max(100).nullable(),
  pause: z.strictObject({
    note: z.string().trim().max(500).nullable(),
    reviewDate: z.iso.date().nullable(),
  }).nullable(),
})

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(['ADMIN', 'MANAGER'])
  if (!auth.ok) return auth.response

  const parsed = pauseUpdate.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return badRequest('Confira o ambiente, a observação e a data de acompanhamento.')

  const { id } = await params
  const { environmentId, pause } = parsed.data

  try {
    const limited = await rateLimit(`api:production-pause:${auth.user.id}:${getClientIp(req)}`, 60, 60_000)
      .catch(error => {
        if (error instanceof RateLimitUnavailableError) return null
        throw error
      })
    if (!limited) return serviceUnavailable()
    if (!limited.allowed) return NextResponse.json({ error: 'Aguarde antes de tentar novamente.' }, { status: 429 })

    return await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Project" WHERE "id" = ${id} FOR NO KEY UPDATE`
      const project = await tx.project.findFirst({
        where: { id, archivedAt: null },
        select: { name: true, managerId: true, stage: true, ...productionPauseFields },
      })
      if (!project) return NextResponse.json({ error: 'Projeto não encontrado.' }, { status: 404 })
      if (!canAccessProject(auth.user, project.managerId)) return forbidden()

      const environmentWhere = { id: environmentId ?? '', projectId: id }
      if (environmentId) {
        await tx.$queryRaw`SELECT "id" FROM "ProjectEnvironment" WHERE "id" = ${environmentId} AND "projectId" = ${id} FOR NO KEY UPDATE`
      }
      const environment = environmentId ? await tx.projectEnvironment.findFirst({
        where: environmentWhere,
        select: { name: true, status: true, ...productionPauseFields },
      }) : null
      if (environmentId && !environment) {
        return NextResponse.json({ error: 'Ambiente não encontrado neste projeto.' }, { status: 404 })
      }

      if (pause && (project.stage === 'COMPLETED' || (environment && isEnvironmentCompleted(environment.status)))) {
        return NextResponse.json({ error: 'A pausa só pode ser registrada para etapas em aberto.' }, { status: 409 })
      }

      const previous = serializeProductionPause(environment ?? project)
      const note = pause?.note || null
      const reviewDate = pause?.reviewDate ?? null
      if (Boolean(previous) === Boolean(pause) && (previous?.note ?? null) === note && (previous?.reviewDate ?? null) === reviewDate) {
        return NextResponse.json({ environmentId, productionPause: previous })
      }

      const data = {
        customerSitePausedAt: pause ? (environment ?? project).customerSitePausedAt ?? new Date() : null,
        customerSitePauseNote: note,
        customerSiteReviewDate: toDateOnlyUtc(reviewDate),
      }

      const saved = environmentId
        ? await tx.projectEnvironment.update({ where: environmentWhere, data, select: productionPauseFields })
        : await tx.project.update({ where: { id }, data, select: productionPauseFields })

      await tx.activityLog.create({
        data: {
          userId: auth.user.id,
          projectId: id,
          action: pause
            ? previous ? 'Pausa por obra atualizada' : 'Aguardando obra do cliente'
            : 'Pausa por obra encerrada',
          details: JSON.stringify({
            scope: environment ? environment.name : 'Projeto inteiro',
            environmentId,
            note: pause ? note : previous?.note,
            reviewDate: pause ? reviewDate : previous?.reviewDate,
          }),
        },
      })

      return NextResponse.json({ environmentId, productionPause: serializeProductionPause(saved) })
    })
  } catch (error) {
    console.error('[production-pause] Não foi possível salvar a pausa.', error)
    return serverError()
  }
}
