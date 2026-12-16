import type { Prisma } from '@prisma/client'
import { numberValue, type NumericValue } from '@/lib/money'
import { BOLETO_PAYMENT_BLOCK_KIND, BOLETO_PAYMENT_PAUSE_LABEL } from '@/lib/production-pause'
import { PRODUCTION_STAGE_FLOW, type ProductionStage } from '@/types'

export const boletoProductionSelect = {
  paymentMethod: true,
  productionBlockKind: true,
  value: true,
  payments: { select: {
    type: true,
    dueDate: true,
    amount: true,
    paidAt: true,
    receiptAllocations: { select: {
      amount: true,
      receipt: { select: { source: true, reversedAt: true } },
    } },
  } },
} satisfies Prisma.ProjectSelect

type BoletoProductionProject = {
  paymentMethod: string
  productionBlockKind?: string | null
  value: NumericValue
  payments: Array<{
    amount: NumericValue
    paidAt: Date | null
    receiptAllocations: { amount: NumericValue; receipt: { source: string; reversedAt: Date | null } }[]
  }>
}

export type BoletoProductionRelease = {
  ready: boolean
  label: string
  detail: string
}

function cents(value: NumericValue) {
  return Math.round(numberValue(value) * 100)
}

export function getBoletoProductionRelease(project: BoletoProductionProject): BoletoProductionRelease | null {
  if (project.paymentMethod !== 'BOLETO' && project.productionBlockKind !== BOLETO_PAYMENT_BLOCK_KIND) return null

  const payments = project.payments.filter((payment) => cents(payment.amount) > 0)
  const scheduled = payments.reduce((sum, payment) => sum + cents(payment.amount), 0)
  if (!payments.length || scheduled < cents(project.value)) {
    return {
      ready: false,
      label: BOLETO_PAYMENT_PAUSE_LABEL,
      detail: 'Confira o plano de pagamento no Financeiro. O valor do projeto precisa estar coberto pelas parcelas cadastradas.',
    }
  }

  const paid = payments.filter((payment) => {
    if (!payment.receiptAllocations.length) return Boolean(payment.paidAt)
    const customerPayment = payment.receiptAllocations.reduce((sum, allocation) => (
      allocation.receipt.reversedAt || allocation.receipt.source !== 'DIRECT'
        ? sum
        : sum + cents(allocation.amount)
    ), 0)
    return customerPayment >= cents(payment.amount)
  }).length

  const paymentCount = `${paid} de ${payments.length} ${payments.length === 1 ? 'parcela quitada' : 'parcelas quitadas'}.`
  const ready = paid === payments.length
  return {
    ready,
    label: ready ? 'Boletos quitados' : BOLETO_PAYMENT_PAUSE_LABEL,
    detail: ready ? paymentCount : `${paymentCount} Confira as pendências no Financeiro.`,
  }
}

export function needsBoletoProductionRelease(current: string | null, next: string | null) {
  const currentIndex = PRODUCTION_STAGE_FLOW.indexOf(current as ProductionStage)
  const nextIndex = PRODUCTION_STAGE_FLOW.indexOf(next as ProductionStage)
  return nextIndex >= PRODUCTION_STAGE_FLOW.indexOf('SENDING_TO_PRODUCTION') && nextIndex > currentIndex
}

export function needsBoletoStatusRelease(current: string, next?: string) {
  return next !== undefined && next !== current && ['IN_PRODUCTION', 'INSTALLATION_SCHEDULED', 'COMPLETED'].includes(next)
}

export class BoletoProductionConflict extends Error {}

export async function assertBoletoProductionRelease(
  tx: Prisma.TransactionClient,
  projectId: string,
) {
  const project = await tx.project.findFirst({
    where: { id: projectId, archivedAt: null },
    select: boletoProductionSelect,
  })
  if (!project) throw new BoletoProductionConflict('Projeto indisponível. Atualize a página e tente novamente.')
  const release = getBoletoProductionRelease(project)
  if (release && !release.ready) throw new BoletoProductionConflict(`${release.label}. ${release.detail}`)
}
