import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { badRequest, canAccessProject, forbidden, requireAuth, requireRole } from '@/lib/security'
import { ACTIVE_INSTALLATION_SCHEDULE_STATUSES, INSTALLATION_SCHEDULE_STATUSES } from '@/lib/installation-schedule'
import { PRODUCTION_STAGE_STATUS } from '@/types'
import { DELIVERY_CHECKS } from '@/lib/operational-toolkit'
import { settleInventoryReservations } from '@/lib/inventory-reservation-lifecycle'
import { assertBoletoProductionRelease, BoletoProductionConflict } from '@/lib/boleto-production-release'

const scheduleSchema = z.object({
  projectId: z.string().trim().min(1),
  scheduledStart: z.string().datetime({ offset: true }),
  scheduledEnd: z.string().datetime({ offset: true }),
  teamId: z.string().trim().nullable().optional(),
  vehicleId: z.string().trim().nullable().optional(),
  notes: z.string().trim().max(800).nullable().optional(),
  clientConfirmation: z.string().trim().max(120).nullable().optional(),
  completionNotes: z.string().trim().max(1200).nullable().optional(),
  deliveryChecklist: z.array(z.enum(DELIVERY_CHECKS.map((item) => item.key) as [typeof DELIVERY_CHECKS[number]['key'], ...typeof DELIVERY_CHECKS[number]['key'][]])).optional(),
  status: z.enum(INSTALLATION_SCHEDULE_STATUSES).default('SCHEDULED'),
}).strict()

function serializeSchedule(schedule: {
  id: string
  projectId: string
  scheduledStart: Date
  scheduledEnd: Date
  teamId: string | null
  vehicleId: string | null
  status: string
  notes: string | null
  departureAt: Date | null
  arrivalAt: Date | null
  completedAt: Date | null
  clientConfirmation: string | null
  completionNotes: string | null
  project: { id: string; name: string; client: { name: string } }
  team: { id: string; name: string } | null
  vehicle: { id: string; name: string } | null
}) {
  return {
    ...schedule,
    scheduledStart: schedule.scheduledStart.toISOString(),
    scheduledEnd: schedule.scheduledEnd.toISOString(),
    departureAt: schedule.departureAt?.toISOString() || null,
    arrivalAt: schedule.arrivalAt?.toISOString() || null,
    completedAt: schedule.completedAt?.toISOString() || null,
  }
}

function addCalendarDays(date: Date, days: number) {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

function addCalendarYear(date: Date) {
  const next = new Date(date)
  next.setFullYear(next.getFullYear() + 1)
  return next
}

const INSTALLATION_EVENT = {
  SCHEDULED: 'Instalação reagendada',
  CONFIRMED: 'Instalação confirmada',
  ON_ROUTE: 'Equipe em rota',
  IN_PROGRESS: 'Instalação em andamento',
  COMPLETED: 'Instalação concluída',
  CANCELLED: 'Instalação cancelada',
} as const

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(['ADMIN', 'MANAGER'])
  if (!auth.ok) return auth.response

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return badRequest('Dados inválidos')
  }
  const parsed = scheduleSchema.safeParse(body)
  if (!parsed.success) return badRequest(parsed.error.issues[0]?.message || 'Dados inválidos')

  const { id } = await params
  if (parsed.data.status === 'COMPLETED') {
    const completedKeys = new Set(parsed.data.deliveryChecklist || [])
    if (!parsed.data.clientConfirmation?.trim() || DELIVERY_CHECKS.some((item) => !completedKeys.has(item.key))) {
      return badRequest('Conclua a conferência da entrega e informe quem recebeu.')
    }
  }
  const existing = await prisma.installationSchedule.findFirst({
    where: { id, project: { archivedAt: null } },
    include: { project: { select: { managerId: true } } },
  })
  if (!existing) return NextResponse.json({ error: 'Agendamento não encontrado' }, { status: 404 })
  if (!canAccessProject(auth.user, existing.project.managerId)) return forbidden()

  const targetProject = await prisma.project.findFirst({
    where: { id: parsed.data.projectId, archivedAt: null },
    select: {
      id: true,
      managerId: true,
      name: true,
      stage: true,
      actualEndDate: true,
      postSaleFollowUpAt: true,
      warrantyEndsAt: true,
    },
  })
  if (!targetProject) return NextResponse.json({ error: 'Projeto não encontrado' }, { status: 404 })
  if (!canAccessProject(auth.user, targetProject.managerId)) return forbidden()

  const scheduledStart = new Date(parsed.data.scheduledStart)
  const scheduledEnd = new Date(parsed.data.scheduledEnd)
  if (scheduledEnd <= scheduledStart) return badRequest('O fim da instalação deve ser posterior ao início')

  const resourceIds = [parsed.data.teamId, parsed.data.vehicleId].filter((value): value is string => Boolean(value))
  if (resourceIds.length > 0) {
    const resources = await prisma.operationalResource.findMany({
      where: { id: { in: resourceIds }, active: true },
      select: { id: true, type: true },
    })
    const resourceTypes = new Map(resources.map((resource) => [resource.id, resource.type]))
    if (
      resources.length !== resourceIds.length ||
      (parsed.data.teamId && resourceTypes.get(parsed.data.teamId) !== 'TEAM') ||
      (parsed.data.vehicleId && resourceTypes.get(parsed.data.vehicleId) !== 'VEHICLE')
    ) {
      return badRequest('Equipe ou veículo inválido.')
    }
  }

  const resourceFilters = [
    ...(parsed.data.teamId ? [{ teamId: parsed.data.teamId }] : []),
    ...(parsed.data.vehicleId ? [{ vehicleId: parsed.data.vehicleId }] : []),
  ]
  const conflict = resourceFilters.length > 0
    ? await prisma.installationSchedule.findFirst({
        where: {
          id: { not: id },
          status: { in: ACTIVE_INSTALLATION_SCHEDULE_STATUSES },
          project: { archivedAt: null },
          scheduledStart: { lt: scheduledEnd },
          scheduledEnd: { gt: scheduledStart },
          OR: resourceFilters,
        },
        include: { project: { select: { name: true } }, team: { select: { name: true } }, vehicle: { select: { name: true } } },
      })
    : null
  if (conflict) {
    const resourceName = conflict.team?.name || conflict.vehicle?.name || 'recurso'
    return NextResponse.json({ error: `${resourceName} já está reservado para ${conflict.project.name} nesse horário.` }, { status: 409 })
  }

  const now = new Date()
  const completionDate = parsed.data.status === 'COMPLETED'
    ? existing.completedAt || now
    : existing.status === 'COMPLETED'
      ? null
      : existing.completedAt
  const schedule = await prisma.$transaction(async (tx) => {
    if (['ON_ROUTE', 'IN_PROGRESS', 'COMPLETED'].includes(parsed.data.status)
      && (existing.status !== parsed.data.status || existing.projectId !== targetProject.id)) {
      await tx.$queryRaw`SELECT "id" FROM "Project" WHERE "id" = ${targetProject.id} FOR UPDATE`
      await assertBoletoProductionRelease(tx, targetProject.id)
    }
    const scheduleData = { ...parsed.data }
    delete scheduleData.deliveryChecklist
    const updated = await tx.installationSchedule.update({
      where: { id },
      data: {
        ...scheduleData,
        scheduledStart,
        scheduledEnd,
        departureAt: parsed.data.status === 'ON_ROUTE' ? existing.departureAt || now : existing.departureAt,
        arrivalAt: parsed.data.status === 'IN_PROGRESS' ? existing.arrivalAt || now : existing.arrivalAt,
        completedAt: completionDate,
      },
      include: {
        project: { select: { id: true, name: true, client: { select: { name: true } } } },
        team: { select: { id: true, name: true } },
        vehicle: { select: { id: true, name: true } },
      },
    })

    if (existing.status !== updated.status) {
      const progressStage = updated.status === 'ON_ROUTE'
        ? 'TRANSPORTATION'
        : updated.status === 'IN_PROGRESS'
          ? 'INSTALLATION'
          : null
      if (existing.status === 'COMPLETED' && updated.status !== 'COMPLETED') {
        await tx.project.update({
          where: { id: targetProject.id },
          data: {
            stage: progressStage || 'INSTALLATION',
            status: PRODUCTION_STAGE_STATUS[progressStage || 'INSTALLATION'],
            actualEndDate: null,
            postSaleFollowUpAt: null,
            warrantyEndsAt: null,
          },
        })
        await tx.projectDeliveryProof.deleteMany({ where: { installationScheduleId: updated.id } })
      }
      if (progressStage) {
        await tx.project.update({
          where: { id: targetProject.id },
          data: { stage: progressStage, status: PRODUCTION_STAGE_STATUS[progressStage] },
        })
      }

      if (updated.status === 'COMPLETED') {
        const completedAt = completionDate || now
        await tx.project.update({
          where: { id: targetProject.id },
          data: {
            stage: 'COMPLETED',
            status: PRODUCTION_STAGE_STATUS.COMPLETED,
            actualEndDate: targetProject.actualEndDate || completedAt,
            postSaleFollowUpAt: targetProject.postSaleFollowUpAt || addCalendarDays(completedAt, 30),
            warrantyEndsAt: targetProject.warrantyEndsAt || addCalendarYear(completedAt),
          },
        })
        await settleInventoryReservations(tx, targetProject.id, 'CONSUMED')
        await tx.projectDeliveryProof.upsert({
          where: { installationScheduleId: updated.id },
          create: {
            projectId: targetProject.id,
            installationScheduleId: updated.id,
            createdById: auth.user.id,
            confirmedBy: updated.clientConfirmation || '',
            checklist: Object.fromEntries(DELIVERY_CHECKS.map((item) => [item.key, parsed.data.deliveryChecklist?.includes(item.key) || false])),
            notes: updated.completionNotes,
            deliveredAt: completedAt,
          },
          update: {
            confirmedBy: updated.clientConfirmation || '',
            checklist: Object.fromEntries(DELIVERY_CHECKS.map((item) => [item.key, parsed.data.deliveryChecklist?.includes(item.key) || false])),
            notes: updated.completionNotes,
            deliveredAt: completedAt,
          },
        })
      }

      const details = [
        `Projeto "${targetProject.name}".`,
        updated.status === 'COMPLETED' && updated.clientConfirmation ? `Confirmado por ${updated.clientConfirmation}.` : '',
        updated.status === 'COMPLETED' && updated.completionNotes ? updated.completionNotes : '',
      ].filter(Boolean).join(' ')
      await tx.timelineEvent.create({
        data: { projectId: targetProject.id, event: INSTALLATION_EVENT[updated.status as keyof typeof INSTALLATION_EVENT], description: details || null },
      })
      await tx.activityLog.create({
        data: {
          userId: auth.user.id,
          projectId: targetProject.id,
          action: 'Instalação atualizada',
          details: INSTALLATION_EVENT[updated.status as keyof typeof INSTALLATION_EVENT],
        },
      })
    }

    return updated
  }).catch((error: unknown) => {
    if (error instanceof BoletoProductionConflict) return error
    throw error
  })
  if (schedule instanceof BoletoProductionConflict) {
    return NextResponse.json({ error: schedule.message }, { status: 409 })
  }
  return NextResponse.json(serializeSchedule(schedule))
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  const { id } = await params
  const existing = await prisma.installationSchedule.findFirst({
    where: { id, project: { archivedAt: null } },
    include: { project: { select: { managerId: true } } },
  })
  if (!existing) return NextResponse.json({ error: 'Agendamento não encontrado' }, { status: 404 })
  if (!canAccessProject(auth.user, existing.project.managerId)) return forbidden()

  await prisma.installationSchedule.delete({ where: { id } })
  return NextResponse.json({ success: true })
}
