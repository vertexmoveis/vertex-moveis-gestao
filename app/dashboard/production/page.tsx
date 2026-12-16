import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { Header } from '@/components/layout/header'
import { KanbanBoard } from '@/components/kanban/kanban-board'
import type { ProjectData } from '@/types'
import { serializeEnvironment, summarizeEnvironments } from '@/lib/project-environments'
import { optionalMoneyValue } from '@/lib/money'
import { COMPANY_PROFILE_ID, DEFAULT_COMPANY_PROFILE } from '@/lib/company-profile'
import { getProductionCapacityWeeks } from '@/lib/production-capacity'
import { toDateOnlyUtc } from '@/lib/date-only'
import { productionPauseFields, serializeProductionPause } from '@/lib/production-pause'
import { boletoProductionSelect, getBoletoProductionRelease } from '@/lib/boleto-production-release'
import { installationForecastFromNote, installationForecastNotes } from '@/lib/installation-forecast'

type DashboardUser = { id?: string; role?: string }

const COMPLETED_VISIBLE_DAYS = 7
const PRODUCTION_PROJECT_LIMIT = 250

async function getProjects(user: DashboardUser): Promise<{ projects: ProjectData[]; limited: boolean }> {
  const isAdmin = user.role === 'ADMIN'
  const completedVisibleSince = new Date()
  completedVisibleSince.setDate(completedVisibleSince.getDate() - COMPLETED_VISIBLE_DAYS)

  const projects = await prisma.project.findMany({
    where: {
      archivedAt: null,
      ...(isAdmin ? {} : { managerId: user.id }),
      OR: [
        { stage: { not: 'COMPLETED' } },
        {
          stage: 'COMPLETED',
          OR: [
            { actualEndDate: { gte: completedVisibleSince } },
            { actualEndDate: null, updatedAt: { gte: completedVisibleSince } },
          ],
        },
      ],
    },
    orderBy: { updatedAt: 'desc' },
    take: PRODUCTION_PROJECT_LIMIT + 1,
    select: {
      id: true,
      name: true,
      room: true,
      status: true,
      stage: true,
      approvalDate: true,
      deliveryBusinessDays: true,
      deliveryDeadlineDate: true,
      deliveryForecastMonth: true,
      productionReminderBusinessDays: true,
      productionStartReminderDate: true,
      startDate: true,
      estimatedEndDate: true,
      actualEndDate: true,
      ...boletoProductionSelect,
      productionCost: isAdmin,
      downPayment: isAdmin,
      downPaymentDate: isAdmin,
      installmentCount: isAdmin,
      installmentValue: isAdmin,
      firstInstallmentDate: isAdmin,
      internalNotes: false,
      notes: installationForecastNotes,
      productionBlockedAt: true,
      productionBlockReason: true,
      ...productionPauseFields,
      stageDeadlineDate: true,
      _count: {
        select: {
          materials: { where: { status: { in: ['PENDING', 'ORDERED'] } } },
        },
      },
      environments: {
        select: { id: true, name: true, status: true, workflowStage: true, position: true, notes: true, startedAt: true, completedAt: true, ...productionPauseFields },
        orderBy: { position: 'asc' },
      },
      createdAt: true,
      updatedAt: true,
      client: { select: { id: true, name: true, phone: true, whatsapp: true } },
      manager: { select: { id: true, name: true } },
    },
  })

  return {
    limited: projects.length > PRODUCTION_PROJECT_LIMIT,
    projects: projects.slice(0, PRODUCTION_PROJECT_LIMIT).map(({
      customerSitePausedAt, customerSitePauseNote, customerSiteReviewDate, notes, payments, paymentMethod, ...p
    }) => {
      const boletoRelease = getBoletoProductionRelease({ ...p, payments, paymentMethod })
      return {
        ...p,
        internalNotes: null,
        installationForecast: p.stage === 'COMPLETED' ? null : installationForecastFromNote(notes[0]?.content),
        productionBlockedAt: p.productionBlockedAt?.toISOString() || null,
        productionBlockReason: p.productionBlockReason,
        boletoProductionPending: boletoRelease && !boletoRelease.ready ? boletoRelease.detail : null,
        productionPause: serializeProductionPause({ customerSitePausedAt, customerSitePauseNote, customerSiteReviewDate }),
        stageDeadlineDate: p.stageDeadlineDate?.toISOString() || null,
        pendingMaterialCount: p._count.materials,
        value: isAdmin ? optionalMoneyValue(p.value) : null,
        productionCost: isAdmin ? optionalMoneyValue(p.productionCost) : null,
        downPayment: isAdmin ? optionalMoneyValue(p.downPayment) : null,
        downPaymentDate: isAdmin ? p.downPaymentDate?.toISOString() || null : null,
        installmentCount: isAdmin ? p.installmentCount : 0,
        installmentValue: isAdmin ? optionalMoneyValue(p.installmentValue) : null,
        firstInstallmentDate: isAdmin ? p.firstInstallmentDate?.toISOString() || null : null,
        environments: p.environments.map(serializeEnvironment),
        environmentSummary: summarizeEnvironments(p.environments),
        client: {
          ...p.client,
          phone: isAdmin ? p.client.phone : null,
          whatsapp: isAdmin ? p.client.whatsapp : null,
        },
        status: p.status as ProjectData['status'],
        stage: p.stage as ProjectData['stage'],
        approvalDate: p.approvalDate?.toISOString() || null,
        deliveryBusinessDays: p.deliveryBusinessDays,
        deliveryDeadlineDate: p.deliveryDeadlineDate?.toISOString() || null,
        deliveryForecastMonth: p.deliveryForecastMonth,
        productionReminderBusinessDays: p.productionReminderBusinessDays,
        productionStartReminderDate: p.productionStartReminderDate?.toISOString() || null,
        startDate: p.startDate?.toISOString() || null,
        estimatedEndDate: p.estimatedEndDate?.toISOString() || null,
        actualEndDate: p.actualEndDate?.toISOString() || null,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      }
    }),
  }
}

async function getCapacity(user: DashboardUser, referenceDate: Date) {
  const profile = await prisma.companyProfile.findUnique({
    where: { id: COMPANY_PROFILE_ID },
    select: { weeklyProductionCapacity: true },
  })
  const weeklyCapacity = profile?.weeklyProductionCapacity
    || DEFAULT_COMPANY_PROFILE.weeklyProductionCapacity
  const emptyWeeks = getProductionCapacityWeeks([], weeklyCapacity, referenceDate)
  const rangeStart = toDateOnlyUtc(emptyWeeks[0]?.start)
  const rangeEnd = toDateOnlyUtc(emptyWeeks.at(-1)?.end)

  const projects = rangeStart && rangeEnd
    ? await prisma.project.findMany({
        where: {
          archivedAt: null,
          stage: { not: 'COMPLETED' },
          ...(user.role === 'ADMIN' ? {} : { managerId: user.id }),
          OR: [
            { deliveryDeadlineDate: { gte: rangeStart, lte: rangeEnd } },
            {
              deliveryDeadlineDate: null,
              estimatedEndDate: { gte: rangeStart, lte: rangeEnd },
            },
          ],
        },
        select: { startDate: true, productionStartReminderDate: true, deliveryDeadlineDate: true, estimatedEndDate: true, productionWeight: true },
      })
    : []

  return getProductionCapacityWeeks(
    projects.map((project) => ({
      start: project.startDate || project.productionStartReminderDate,
      deadline: project.deliveryDeadlineDate || project.estimatedEndDate,
      weight: project.productionWeight,
    })),
    weeklyCapacity,
    referenceDate,
  )
}

export default async function ProductionPage({ searchParams }: { searchParams: Promise<{ atencao?: string }> }) {
  const session = await getServerSession(authOptions)
  const user = (session?.user as DashboardUser | undefined) || {}
  const referenceDate = new Date()
  const [production, capacityWeeks, filters] = await Promise.all([
    getProjects(user),
    getCapacity(user, referenceDate),
    searchParams,
  ])
  const projects = production.projects

  const totalActive = projects.filter((p) => p.stage !== 'COMPLETED').length

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Header
        title="Produção"
        subtitle={`${totalActive} pedidos em andamento · acompanhe as etapas de cada projeto`}
        userName={session?.user?.name || ''}
      />

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto bg-[#F8F9FA] p-4 lg:px-6">
        {production.limited ? (
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
            Mostrando os {PRODUCTION_PROJECT_LIMIT} projetos mais atualizados. Use Projetos para localizar os demais.
          </div>
        ) : null}
        <KanbanBoard
          key={filters.atencao === 'obra' ? 'aguardando-obra' : 'todos'}
          initialProjects={projects}
          referenceDate={referenceDate.toISOString()}
          capacityWeeks={capacityWeeks}
          initialAttentionFilter={filters.atencao === 'obra' ? 'CUSTOMER_SITE' : 'ALL'}
          canManageCustomerSitePause={user.role === 'ADMIN' || user.role === 'MANAGER'}
        />
      </div>
    </div>
  )
}
