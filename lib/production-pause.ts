import type { Prisma } from '@prisma/client'
import { dateOnlyKey } from '@/lib/date-only'
import type { ProductionPauseData, ProjectData } from '@/types'

export const CUSTOMER_SITE_PAUSE_LABEL = 'Aguardando obra do cliente'
export const BOLETO_PAYMENT_PAUSE_LABEL = 'Aguardando quitação dos boletos'
export const BOLETO_PAYMENT_BLOCK_KIND = 'AWAITING_BOLETO_PAYMENT'
export const COMPLETED_ENVIRONMENT_STATUSES = ['COMPLETED', 'INSTALLED']

export const productionPauseFields = {
  customerSitePausedAt: true,
  customerSitePauseNote: true,
  customerSiteReviewDate: true,
} satisfies Prisma.ProjectSelect & Prisma.ProjectEnvironmentSelect

export function serializeProductionPause(item: {
  customerSitePausedAt?: Date | null
  customerSitePauseNote?: string | null
  customerSiteReviewDate?: Date | null
}): ProductionPauseData | null {
  return item.customerSitePausedAt ? {
    since: item.customerSitePausedAt.toISOString(),
    note: item.customerSitePauseNote ?? null,
    reviewDate: dateOnlyKey(item.customerSiteReviewDate),
  } : null
}

export function isEnvironmentCompleted(status: string) {
  return COMPLETED_ENVIRONMENT_STATUSES.includes(status)
}

export function isAwaitingBoletoPayment(project: Pick<ProjectData, 'productionBlockedAt' | 'productionBlockKind' | 'boletoProductionPending'>) {
  return Boolean(project.boletoProductionPending) ||
    (Boolean(project.productionBlockedAt) && project.productionBlockKind === BOLETO_PAYMENT_BLOCK_KIND)
}

export function getCustomerSitePauseState(project: Pick<ProjectData, 'productionPause' | 'environments'>) {
  const unfinished = project.environments?.filter(environment => !isEnvironmentCompleted(environment.status)) ?? []
  const pausedEnvironments = unfinished.filter(environment => environment.productionPause)
  const hasPause = Boolean(project.productionPause) || pausedEnvironments.length > 0
  const teamPaused = Boolean(project.productionPause) || (pausedEnvironments.length > 0 && pausedEnvironments.length === unfinished.length)
  return { hasPause, teamPaused }
}

const unfinishedEnvironment = { status: { notIn: COMPLETED_ENVIRONMENT_STATUSES } }

// A project without unfinished environments still follows its own stage deadline.
export const teamProductionWhere = {
  customerSitePausedAt: null,
  AND: {
    OR: [
      { productionBlockKind: null },
      { productionBlockKind: { not: BOLETO_PAYMENT_BLOCK_KIND } },
      { productionBlockedAt: null },
    ],
  },
  OR: [
    { environments: { none: unfinishedEnvironment } },
    { environments: { some: { ...unfinishedEnvironment, customerSitePausedAt: null } } },
  ],
} satisfies Prisma.ProjectWhereInput

export function customerSiteReviewDueWhere(through: Date): Prisma.ProjectWhereInput {
  const due = { customerSitePausedAt: { not: null }, customerSiteReviewDate: { lte: through } }
  return {
    stage: { not: 'COMPLETED' },
    OR: [due, { environments: { some: { ...unfinishedEnvironment, ...due } } }],
  }
}
