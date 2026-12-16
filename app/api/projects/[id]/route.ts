import { paymentReceived } from '@/lib/finance-settlements'
import { technicalApprovalSelect } from '@/lib/technical-approval'
import { NextRequest, NextResponse } from 'next/server'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { BOLETO_PAYMENT_BLOCK_KIND, BOLETO_PAYMENT_PAUSE_LABEL, productionPauseFields } from '@/lib/production-pause'
import {
  assertBoletoProductionRelease, boletoProductionSelect, BoletoProductionConflict,
  getBoletoProductionRelease, needsBoletoProductionRelease, needsBoletoStatusRelease,
} from '@/lib/boleto-production-release'
import { projectPatchSchema, projectUpdateSchema } from '@/lib/schemas'
import {
  buildPaymentSchedule,
  financialScheduleChanged,
  PAYMENT_TYPE_INSTALLMENT,
  PaymentScheduleConflictError,
  reconcilePaymentSchedule,
} from '@/lib/payments'
import { calculateProjectProductionDates } from '@/lib/business-days'
import { deliveryForecastMonthLabel } from '@/lib/delivery-forecast'
import { ensureProjectChecklist } from '@/lib/checklist'
import {
  ensureProjectEnvironmentsFromRoom,
  serializeEnvironment,
  summarizeEnvironments,
  syncProjectEnvironments,
} from '@/lib/project-environments'
import {
  normalizeProductionStage,
  PRODUCTION_STAGE_LABELS,
  PRODUCTION_STAGE_STATUS,
  type ProductionStage,
  type ProjectEnvironmentStatus,
} from '@/types'
import {
  badRequest,
  canAccessProject,
  forbidden,
  getClientIp,
  requireAuth,
  requireRole,
  serverError,
  serviceUnavailable,
} from '@/lib/security'
import { rateLimit, RateLimitUnavailableError } from '@/lib/rate-limit'
import { calculateProjectCostSummary } from '@/lib/project-costs'
import { moneyValue, optionalMoneyValue } from '@/lib/money'
import { syncClientRelationshipStage } from '@/lib/client-relationship'
import { settleInventoryReservations } from '@/lib/inventory-reservation-lifecycle'
import { calculateProjectPaymentPlan } from '@/lib/project-payment-plan'
import {
  getProjectContractReadiness,
  getProjectFinancialReadiness,
  type ProjectContractWorkflowStatus,
} from '@/lib/project-workflow'
import {
  getProjectMacroPhase,
  getProjectMacroPhaseIndex,
  getProjectNextAction,
  getProjectPhaseBlockers,
  getProjectPhaseTasks,
  getProjectTransitionBlockers,
} from '@/lib/project-phases'

function addCalendarDays(date: Date, days: number) {
  const result = new Date(date)
  result.setDate(result.getDate() + days)
  return result
}

function addCalendarYear(date: Date) {
  const result = new Date(date)
  result.setFullYear(result.getFullYear() + 1)
  return result
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  const { id } = await params
  const limited = await rateLimit(`api:projects:id:get:${auth.user.id}:${id}:${getClientIp(req)}`, 120, 60 * 1000).catch((error) => {
    if (error instanceof RateLimitUnavailableError) return null
    throw error
  })
  if (!limited) return serviceUnavailable()
  if (!limited.allowed) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })

  const access = await prisma.project.findFirst({
    where: { id, archivedAt: null },
    select: {
      managerId: true,
      downPayment: true,
      paymentConfirmedAt: true,
      ...boletoProductionSelect,
    },
  })
  if (!access) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (!canAccessProject(auth.user, access.managerId)) return forbidden()
  const canViewFinance = auth.user.role === 'ADMIN' || auth.user.role === 'MANAGER'

  const project = await prisma.project.findFirst({
    where: { id, archivedAt: null },
    select: {
      id: true,
      name: true,
      room: true,
      status: true,
      stage: true,
      approvalDate: true,
        ...technicalApprovalSelect,
      paymentConfirmedAt: true,
      deliveryBusinessDays: true,
      deliveryDeadlineDate: true,
      deliveryForecastMonth: true,
      productionReminderBusinessDays: true,
      productionStartReminderDate: true,
      startDate: true,
      estimatedEndDate: true,
      actualEndDate: true,
      postSaleFollowUpAt: true,
      postSaleContactedAt: true,
      warrantyEndsAt: true,
      value: canViewFinance,
      productionCost: auth.user.role === 'ADMIN',
      paymentMethod: canViewFinance,
      paymentDiscount: canViewFinance,
      cardFeePercent: canViewFinance,
      cardFeeAmount: canViewFinance,
      downPayment: canViewFinance,
      downPaymentDate: canViewFinance,
      installmentCount: canViewFinance,
      installmentValue: canViewFinance,
      firstInstallmentDate: canViewFinance,
      internalNotes: auth.user.role === 'ADMIN',
      productionBlockedAt: true,
      productionBlockReason: true,
      productionBlockKind: true,
      stageDeadlineDate: true,
      contractRequirement: true,
      contractWaivedAt: true,
      contractWaivedReason: true,
      contractWaivedBy: { select: { id: true, name: true } },
      contractRevisionRequiredAt: true,
      contractRevisionChanges: true,
      createdAt: true,
      updatedAt: true,
      client: {
        select: {
          id: true,
          name: true,
          phone: true,
          whatsapp: true,
          email: auth.user.role === 'ADMIN',
          address: auth.user.role === 'ADMIN',
          createdAt: true,
          updatedAt: true,
        },
      },
      manager: { select: { id: true, name: true, email: auth.user.role === 'ADMIN' } },
      notes: {
        include: { author: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'desc' },
      },
      files: {

        orderBy: { createdAt: 'desc' },
      },
      timeline: { select: { id: true, event: true, description: true, date: true, createdAt: true }, orderBy: { date: 'asc' } },
      payments: canViewFinance
        ? {
            select: {
              receiptAllocations: { include: { receipt: { select: { reversedAt: true } } } },
              id: true,
              installmentNumber: true,
              type: true,
              amount: true,
              dueDate: true,
              paidAt: true,
              paymentMethod: true,
              createdAt: true,
              updatedAt: true,
              history: {
                select: {
                  id: true,
                  action: true,
                  method: true,
                  amount: true,
                  createdAt: true,
                  user: { select: { id: true, name: true } },
                },
                orderBy: { createdAt: 'desc' },
              },
            },
            orderBy: [{ installmentNumber: 'asc' }, { dueDate: 'asc' }],
          }
        : false,
      checklist: {
        select: { id: true, label: true, position: true, completedAt: true, createdAt: true, updatedAt: true },
        orderBy: { position: 'asc' },
      },
      environments: {
        select: { id: true, name: true, status: true, workflowStage: true, position: true, notes: true, mdfSpecifications: true, startedAt: true, completedAt: true, createdAt: true, updatedAt: true, ...productionPauseFields },
        orderBy: { position: 'asc' },
      },
      materials: auth.user.role === 'ADMIN'
        ? { select: { estimatedCost: true, actualCost: true } }
        : false,
      expenses: auth.user.role === 'ADMIN'
        ? { select: { amount: true } }
        : false,
      contracts: {
        orderBy: { version: 'desc' },
        take: 1,
        select: {
          id: true,
          version: true,
          status: true,
          sentAt: true,
          viewedAt: true,
          lastReminderAt: true,
          reminderCount: true,
          expiresAt: true,
          signedAt: true,
          signatoryName: true,
        },
      },
    },
  })

  if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  let checklist = project.checklist
  const environments = await ensureProjectEnvironmentsFromRoom(id, project.room)
  checklist = await ensureProjectChecklist(id, prisma, checklist)
  const costSummary = auth.user.role === 'ADMIN' && 'materials' in project && Array.isArray(project.materials)
    ? calculateProjectCostSummary(
        project.productionCost,
        project.materials,
        'expenses' in project && Array.isArray(project.expenses) ? project.expenses : [],
      )
    : null
  const currentContract = project.contracts[0] || null
  const contractStatus = currentContract?.expiresAt
    && currentContract.expiresAt.getTime() < Date.now()
    && !currentContract.signedAt
      ? 'EXPIRED'
      : (currentContract?.status || 'NONE') as ProjectContractWorkflowStatus
  const financialReadiness = getProjectFinancialReadiness({
    paymentConfirmedAt: access.paymentConfirmedAt,
    workflowVersion: project.workflowVersion,
    initialPaymentRequired: project.initialPaymentRequired,
    downPayment: access.downPayment,
    payments: access.payments,
  })
  const boletoRelease = getBoletoProductionRelease(access)
  const contractReadiness = getProjectContractReadiness({
    createdAt: project.createdAt,
    requirement: project.contractRequirement as 'REQUIRED' | 'OPTIONAL_LEGACY' | 'WAIVED',
    contractStatus,
    viewedAt: currentContract?.viewedAt,
    revisionRequiredAt: project.contractRevisionRequiredAt,
    waivedReason: project.contractWaivedReason,
  })
  const currentPhase = getProjectMacroPhase(project.stage as ProductionStage)
  const phaseTasks = getProjectPhaseTasks({
    stage: project.stage as ProductionStage,
    createdAt: project.createdAt.toISOString(),
    approvalDate: project.approvalDate?.toISOString() || null,
    workflowVersion: project.workflowVersion,
    initialPaymentRequired: project.initialPaymentRequired,
    technicalApprovedAt: project.technicalApprovedAt?.toISOString() || null,
    technicalApprovalSnapshot: project.technicalApprovalSnapshot,

    paymentConfirmedAt: project.paymentConfirmedAt?.toISOString() || null,
    downPayment: moneyValue(access.downPayment),
    financialReady: financialReadiness.ready,
    boletoRelease,
    contractStatus,
    contractRequirement: project.contractRequirement as 'REQUIRED' | 'OPTIONAL_LEGACY' | 'WAIVED',
    contractViewedAt: currentContract?.viewedAt?.toISOString() || null,
    contractRevisionRequiredAt: project.contractRevisionRequiredAt?.toISOString() || null,
    contractWaivedReason: project.contractWaivedReason,
    productionBlockedAt: project.productionBlockedAt?.toISOString() || null,
    environments: environments.map((environment) => ({ status: environment.status as ProjectEnvironmentStatus })),
    files: project.files.map((file) => ({ category: file.category })),
    payments: access.payments,
    clientPhone: project.client.whatsapp || project.client.phone,
    postSaleContactedAt: project.postSaleContactedAt?.toISOString() || null,
  }, currentPhase)
  const phaseBlockers = getProjectPhaseBlockers(phaseTasks)

  return NextResponse.json({
    ...project,
    value: 'value' in project ? optionalMoneyValue(project.value) : null,
    productionCost: 'productionCost' in project ? optionalMoneyValue(project.productionCost) : null,
    paymentDiscount: 'paymentDiscount' in project ? optionalMoneyValue(project.paymentDiscount) : null,
    cardFeeAmount: 'cardFeeAmount' in project ? optionalMoneyValue(project.cardFeeAmount) : null,
    downPayment: 'downPayment' in project ? optionalMoneyValue(project.downPayment) : null,
    installmentValue: 'installmentValue' in project ? optionalMoneyValue(project.installmentValue) : null,
    approvalDate: project.approvalDate?.toISOString() || null,
    workflowVersion: project.workflowVersion,
    initialPaymentRequired: project.initialPaymentRequired,
    technicalApprovedAt: project.technicalApprovedAt?.toISOString() || null,
    technicalApprovalSnapshot: project.technicalApprovalSnapshot,
    technicalApprovalCustomer: project.technicalApprovalCustomer,
    technicalApprovalEvidence: project.technicalApprovalEvidence,
    paymentConfirmedAt: project.paymentConfirmedAt?.toISOString() || null,
    deliveryDeadlineDate: project.deliveryDeadlineDate?.toISOString() || null,
    deliveryForecastMonth: project.deliveryForecastMonth,
    productionStartReminderDate: project.productionStartReminderDate?.toISOString() || null,
    startDate: project.startDate?.toISOString() || null,
    estimatedEndDate: project.estimatedEndDate?.toISOString() || null,
    actualEndDate: project.actualEndDate?.toISOString() || null,
    postSaleFollowUpAt: project.postSaleFollowUpAt?.toISOString() || null,
    postSaleContactedAt: project.postSaleContactedAt?.toISOString() || null,
    warrantyEndsAt: project.warrantyEndsAt?.toISOString() || null,
    productionBlockedAt: project.productionBlockedAt?.toISOString() || null,
    stageDeadlineDate: project.stageDeadlineDate?.toISOString() || null,
    contractRevisionRequiredAt: project.contractRevisionRequiredAt?.toISOString() || null,
    contractWaivedAt: project.contractWaivedAt?.toISOString() || null,
    downPaymentDate: 'downPaymentDate' in project && project.downPaymentDate ? project.downPaymentDate.toISOString() : null,
    firstInstallmentDate: 'firstInstallmentDate' in project && project.firstInstallmentDate ? project.firstInstallmentDate.toISOString() : null,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
    canWrite: ['ADMIN', 'MANAGER'].includes(auth.user.role),
    canOverridePhase: auth.user.role === 'ADMIN',
    workflow: {
      financial: financialReadiness,
      boletoRelease,
      contract: contractReadiness,
      nextAction: getProjectNextAction(phaseTasks, currentPhase),
      blockers: phaseBlockers,
    },
    contractSummary: currentContract ? {
      ...currentContract,
      status: contractStatus,
      sentAt: currentContract.sentAt?.toISOString() || null,
      viewedAt: currentContract.viewedAt?.toISOString() || null,
      lastReminderAt: currentContract.lastReminderAt?.toISOString() || null,
      expiresAt: currentContract.expiresAt?.toISOString() || null,
      signedAt: currentContract.signedAt?.toISOString() || null,
    } : null,
    contracts: undefined,
    client: {
      ...project.client,
      createdAt: project.client.createdAt.toISOString(),
      updatedAt: project.client.updatedAt.toISOString(),
    },
    notes: project.notes.map((n) => ({ ...n, createdAt: n.createdAt.toISOString() })),
    files: 'files' in project && Array.isArray(project.files) ? project.files.map((f) => ({ ...f, createdAt: f.createdAt.toISOString() })) : [],
    payments: 'payments' in project && Array.isArray(project.payments)
      ? project.payments.map((payment) => ({
          ...payment,
          amount: moneyValue(payment.amount),
          received: paymentReceived({ ...payment, receiptAllocations: 'receiptAllocations' in payment && Array.isArray(payment.receiptAllocations) ? payment.receiptAllocations : [] }),
          remaining: moneyValue(Math.max(moneyValue(payment.amount) - paymentReceived({ ...payment, receiptAllocations: 'receiptAllocations' in payment && Array.isArray(payment.receiptAllocations) ? payment.receiptAllocations : [] }), 0)),
          dueDate: payment.dueDate.toISOString(),
          paidAt: payment.paidAt?.toISOString() || null,
          history: ('history' in payment && Array.isArray(payment.history) ? payment.history : []).map((history) => ({
              ...history,
              amount: moneyValue(history.amount),
              createdAt: history.createdAt.toISOString(),
            })),
          createdAt: payment.createdAt.toISOString(),
          updatedAt: payment.updatedAt.toISOString(),
        }))
      : [],
    checklist: checklist.map((item) => ({
      ...item,
      completedAt: item.completedAt?.toISOString() || null,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    })),
    environments: environments.map(serializeEnvironment),
    environmentSummary: summarizeEnvironments(environments),
    costSummary,
    timeline: project.timeline.map((t) => ({
      ...t,
      date: t.date.toISOString(),
      createdAt: t.createdAt.toISOString(),
    })),
  })
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(['ADMIN'])
  if (!auth.ok) return auth.response

  const { id } = await params
  const limited = await rateLimit(`api:projects:id:put:${auth.user.id}:${getClientIp(req)}`, 30, 60 * 1000).catch((error) => {
    if (error instanceof RateLimitUnavailableError) return null
    throw error
  })
  if (!limited) return serviceUnavailable()
  if (!limited.allowed) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return badRequest()
  }

  const parsed = projectUpdateSchema.safeParse(body)
  if (!parsed.success) return badRequest()

  try {
    const input = parsed.data
    const stage = normalizeProductionStage(input.stage as ProductionStage)
    const project = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Project" WHERE "id" = ${id} FOR UPDATE`
      const existing = await tx.project.findFirst({
        where: { id, archivedAt: null },
        include: {
          payments: {
            select: {
              id: true,
              installmentNumber: true,
              type: true,
              amount: true,
              dueDate: true,
              paidAt: true,
            },
          },
          contracts: {
            orderBy: { version: 'desc' },
            take: 1,
            select: { id: true, status: true },
          },
        },
      })
      if (!existing) throw new PaymentScheduleConflictError('Projeto não encontrado.')
      if (input.clientId !== existing.clientId && await tx.financeReceipt.count({ where: { projectId: id } })) {
        throw new PaymentScheduleConflictError('Este projeto já tem histórico de recebimentos. Preserve o cliente para manter o controle de crédito e os registros financeiros.')
      }
      if (existing.workflowVersion >= 2 && (stage !== existing.stage || input.status !== existing.status)) throw new PaymentScheduleConflictError('Avance o projeto pelo painel de etapas para conferir as pendências.')
      if (existing.workflowVersion >= 2 && (input.paymentConfirmedAt?.toISOString().slice(0, 10) || null) !== (existing.paymentConfirmedAt?.toISOString().slice(0, 10) || null)) throw new PaymentScheduleConflictError('Registre ou reabra recebimentos no Financeiro.')
      const releasingProduction = needsBoletoProductionRelease(existing.stage, stage) || needsBoletoStatusRelease(existing.status, input.status)
      if (releasingProduction) await assertBoletoProductionRelease(tx, id)

      const productionDates = calculateProjectProductionDates({
        approvalDate: existing.workflowVersion >= 2 ? existing.paymentConfirmedAt : input.paymentConfirmedAt || input.approvalDate,
        deliveryBusinessDays: input.deliveryBusinessDays,
        reminderBusinessDays: input.productionReminderBusinessDays,
      })
      const estimatedEndDate = existing.workflowVersion >= 2 ? input.estimatedEndDate : productionDates.deliveryDeadlineDate || input.estimatedEndDate
      const completedAt = stage === 'COMPLETED' ? existing.actualEndDate || new Date() : existing.actualEndDate
      const postSaleFollowUpAt = stage === 'COMPLETED'
        ? existing.postSaleFollowUpAt || addCalendarDays(completedAt || new Date(), 30)
        : existing.postSaleFollowUpAt
      const warrantyEndsAt = stage === 'COMPLETED'
        ? existing.warrantyEndsAt || addCalendarYear(completedAt || new Date())
        : existing.warrantyEndsAt
      const paymentPlan = calculateProjectPaymentPlan({
        value: input.value,
        paymentMethod: input.paymentMethod,
        paymentDiscount: input.paymentDiscount,
        cardFeePercent: input.cardFeePercent,
        downPayment: input.downPayment,
        downPaymentDate: input.downPaymentDate,
        installmentCount: input.installmentCount,
        firstInstallmentDate: input.firstInstallmentDate,
        paymentConfirmedAt: input.paymentConfirmedAt,
        baseDate: input.startDate || existing.startDate || existing.createdAt,
      })
      const scheduleInput = {
        value: input.value,
        downPayment: paymentPlan.downPayment,
        downPaymentDate: paymentPlan.downPaymentDate,
        installmentCount: paymentPlan.installmentCount,
        firstInstallmentDate: paymentPlan.firstInstallmentDate,
        baseDate: paymentPlan.baseDate,
        startDate: input.startDate,
      }
      const schedule = buildPaymentSchedule({ ...scheduleInput, markDownPaymentReceived: existing.workflowVersion < 2 })
      const effectiveFirstInstallmentDate = schedule.payments.find(
        (payment) => payment.type === PAYMENT_TYPE_INSTALLMENT,
      )?.dueDate || null
      const shouldReconcilePayments = financialScheduleChanged(existing, scheduleInput)
      if (shouldReconcilePayments && await tx.financeReceiptAllocation.count({ where: { payment: { projectId: id } } })) {
        throw new PaymentScheduleConflictError('Este projeto tem recebimentos no Financeiro. Preserve o cronograma para manter o histórico dos valores recebidos.')
      }
      const paymentChanges = shouldReconcilePayments
        ? reconcilePaymentSchedule(schedule, existing.payments)
        : null

      const environments = await syncProjectEnvironments(id, input.environments, input.room, tx)
      const room = environments.length > 0
        ? environments.map((environment) => environment.name).join(', ')
        : input.room
      const dateTime = (value: Date | null | undefined) => value?.getTime() || 0
      const contractChanges: string[] = []
      const changed = (condition: boolean, label: string) => {
        if (condition) contractChanges.push(label)
      }
      changed(existing.clientId !== input.clientId, 'cliente')
      changed(existing.name !== input.name, 'nome do projeto')
      changed((existing.room || '') !== (room || ''), 'ambientes')
      changed(moneyValue(existing.value) !== moneyValue(input.value), 'valor total')
      changed(existing.paymentMethod !== paymentPlan.paymentMethod, 'forma de pagamento')
      changed(moneyValue(existing.paymentDiscount) !== paymentPlan.paymentDiscount, 'desconto')
      changed(Number(existing.cardFeePercent) !== paymentPlan.cardFeePercent, 'taxa do cartão')
      changed(moneyValue(existing.cardFeeAmount) !== paymentPlan.cardFeeAmount, 'valor da taxa')
      changed(moneyValue(existing.downPayment) !== schedule.terms.downPayment, 'entrada')
      changed(existing.installmentCount !== schedule.terms.installmentCount, 'quantidade de parcelas')
      changed(dateTime(existing.firstInstallmentDate) !== dateTime(effectiveFirstInstallmentDate), 'primeiro vencimento')
      changed(existing.deliveryBusinessDays !== input.deliveryBusinessDays, 'prazo de entrega')
      changed(dateTime(existing.approvalDate) !== dateTime(input.approvalDate), 'data de aprovação')
      const contractTermsChanged = existing.contracts.length > 0 && contractChanges.length > 0
      const contractRevisionRequiredAt = contractTermsChanged
        ? new Date()
        : existing.contractRevisionRequiredAt

      const updatedProject = await tx.project.update({
        where: { id },
        data: {
          clientId: input.clientId,
          name: input.name,
          room,
          status: input.status,
          stage,
          approvalDate: input.approvalDate,
          paymentConfirmedAt: existing.workflowVersion >= 2 ? existing.paymentConfirmedAt : input.paymentConfirmedAt,
          deliveryBusinessDays: input.deliveryBusinessDays,
          deliveryDeadlineDate: existing.workflowVersion >= 2 ? existing.deliveryDeadlineDate : productionDates.deliveryDeadlineDate,
          productionReminderBusinessDays: input.productionReminderBusinessDays,
          productionStartReminderDate: existing.workflowVersion >= 2 ? existing.productionStartReminderDate : productionDates.productionStartReminderDate,
          startDate: input.startDate,
          estimatedEndDate,
          actualEndDate: completedAt,
          postSaleFollowUpAt,
          warrantyEndsAt,
          value: input.value,
          productionCost: input.productionCost || 0,
          paymentMethod: paymentPlan.paymentMethod,
          paymentDiscount: paymentPlan.paymentDiscount,
          cardFeePercent: paymentPlan.cardFeePercent,
          cardFeeAmount: paymentPlan.cardFeeAmount,
          downPayment: schedule.terms.downPayment,
          downPaymentDate: paymentPlan.downPaymentDate,
          installmentCount: schedule.terms.installmentCount,
          installmentValue: schedule.terms.installmentValue,
          firstInstallmentDate: effectiveFirstInstallmentDate,
          managerId: input.managerId,
          internalNotes: input.internalNotes,
          contractRevisionRequiredAt,
          ...(contractTermsChanged
            ? { contractRevisionChanges: contractChanges as Prisma.InputJsonValue }
            : {}),
        },
        include: {
          client: { select: { id: true, name: true, phone: true, whatsapp: true } },
          manager: { select: { id: true, name: true } },
          environments: { orderBy: { position: 'asc' } },
        },
      })

      if (paymentChanges) {
        if (paymentChanges.deleteIds.length > 0) {
          await tx.projectPayment.deleteMany({ where: { id: { in: paymentChanges.deleteIds } } })
        }

        for (const payment of paymentChanges.updates) {
          await tx.projectPayment.update({
            where: { id: payment.id },
            data: {
              amount: payment.amount,
              dueDate: payment.dueDate,
              paidAt: payment.paidAt,
            },
          })
        }

        if (paymentChanges.creates.length > 0) {
          await tx.projectPayment.createMany({
            data: paymentChanges.creates.map((payment) => ({ ...payment, projectId: id })),
          })
        }
      }

      if (releasingProduction) await assertBoletoProductionRelease(tx, id)
      await ensureProjectChecklist(id, tx)

      if (existing.status !== updatedProject.status || existing.stage !== updatedProject.stage) {
        await tx.activityLog.create({
          data: {
            userId: auth.user.id,
            projectId: id,
            action: 'Projeto atualizado',
            details: `Status: ${updatedProject.status} | Etapa: ${updatedProject.stage}`,
          },
        })
      }

      if (contractTermsChanged) {
        await tx.projectContract.updateMany({
          where: {
            projectId: id,
            status: { in: ['DRAFT', 'SENT'] },
            signedAt: null,
            voidedAt: null,
          },
          data: { status: 'VOID', voidedAt: contractRevisionRequiredAt },
        })
        await tx.timelineEvent.create({
          data: {
            projectId: id,
            event: 'Contrato precisa de nova versão',
            description: 'Os dados comerciais do projeto foram alterados. O link anterior foi cancelado.',
          },
        })
        await tx.activityLog.create({
          data: {
            userId: auth.user.id,
            projectId: id,
            action: 'Contrato invalidado após alteração',
            details: 'Uma nova versão deve ser gerada com os dados atualizados.',
          },
        })
      }

      await syncClientRelationshipStage(tx, input.clientId, { activityAt: new Date() })
      if (existing.clientId !== input.clientId) {
        await syncClientRelationshipStage(tx, existing.clientId)
      }

      return updatedProject
    })

    return NextResponse.json({
      ...project,
      value: optionalMoneyValue(project.value),
      productionCost: optionalMoneyValue(project.productionCost),
      paymentDiscount: optionalMoneyValue(project.paymentDiscount),
      cardFeeAmount: optionalMoneyValue(project.cardFeeAmount),
      downPayment: optionalMoneyValue(project.downPayment),
      installmentValue: optionalMoneyValue(project.installmentValue),
      approvalDate: project.approvalDate?.toISOString() || null,
    workflowVersion: project.workflowVersion,
    initialPaymentRequired: project.initialPaymentRequired,
    technicalApprovedAt: project.technicalApprovedAt?.toISOString() || null,
    technicalApprovalSnapshot: project.technicalApprovalSnapshot,
    technicalApprovalCustomer: project.technicalApprovalCustomer,
    technicalApprovalEvidence: project.technicalApprovalEvidence,
      paymentConfirmedAt: project.paymentConfirmedAt?.toISOString() || null,
      deliveryDeadlineDate: project.deliveryDeadlineDate?.toISOString() || null,
      productionStartReminderDate: project.productionStartReminderDate?.toISOString() || null,
      startDate: project.startDate?.toISOString() || null,
      estimatedEndDate: project.estimatedEndDate?.toISOString() || null,
      actualEndDate: project.actualEndDate?.toISOString() || null,
      postSaleFollowUpAt: project.postSaleFollowUpAt?.toISOString() || null,
      postSaleContactedAt: project.postSaleContactedAt?.toISOString() || null,
      warrantyEndsAt: project.warrantyEndsAt?.toISOString() || null,
      downPaymentDate: project.downPaymentDate?.toISOString() || null,
      firstInstallmentDate: project.firstInstallmentDate?.toISOString() || null,
      environments: project.environments.map(serializeEnvironment),
      environmentSummary: summarizeEnvironments(project.environments),
      createdAt: project.createdAt.toISOString(),
      updatedAt: project.updatedAt.toISOString(),
      contractRevisionRequiredAt: project.contractRevisionRequiredAt?.toISOString() || null,
      contractRevisionChanges: project.contractRevisionChanges,
    })
  } catch (error) {
    if (error instanceof BoletoProductionConflict) return NextResponse.json({ error: error.message }, { status: 409 })
    if (error instanceof PaymentScheduleConflictError) {
      const status = error.message === 'Projeto não encontrado.' ? 404 : 409
      return NextResponse.json({ error: error.message }, { status })
    }
    return serverError()
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(['ADMIN', 'MANAGER'])
  if (!auth.ok) return auth.response

  const { id } = await params
  const limited = await rateLimit(`api:projects:id:patch:${auth.user.id}:${getClientIp(req)}`, 60, 60 * 1000).catch((error) => {
    if (error instanceof RateLimitUnavailableError) return null
    throw error
  })
  if (!limited) return serviceUnavailable()
  if (!limited.allowed) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return badRequest()
  }

  const parsed = projectPatchSchema.safeParse(body)
  if (!parsed.success) return badRequest()

  try {
    const existing = await prisma.project.findFirst({
      where: { id, archivedAt: null },
      select: {
        managerId: true,
        stage: true,
        createdAt: true,
        approvalDate: true,
        ...technicalApprovalSelect,
        paymentConfirmedAt: true,
        downPayment: true,
        actualEndDate: true,
        deliveryForecastMonth: true,
        postSaleFollowUpAt: true,
        warrantyEndsAt: true,
        productionBlockedAt: true,
        productionBlockKind: true,
        contractRequirement: true,
        contractWaivedReason: true,
        contractRevisionRequiredAt: true,
        environments: { select: { status: true } },
        files: {

          select: { id: true, category: true, securityStatus: true, expiresAt: true },
        },
        payments: { select: { type: true, amount: true, paidAt: true, dueDate: true } },
        contracts: {
          orderBy: { version: 'desc' },
          take: 1,
          select: { status: true, viewedAt: true, expiresAt: true, signedAt: true },
        },
        client: { select: { whatsapp: true, phone: true } },
        postSaleContactedAt: true,
      },
    })
    if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    if (!canAccessProject(auth.user, existing.managerId)) return forbidden()

    const forecastChanged = parsed.data.deliveryForecastMonth !== undefined
      && parsed.data.deliveryForecastMonth !== existing.deliveryForecastMonth
    const nextStage = parsed.data.stage
      ? normalizeProductionStage(parsed.data.stage as ProductionStage)
      : undefined
    if (existing.workflowVersion >= 2 && parsed.data.status && !nextStage) return badRequest('Altere o andamento pelo painel de etapas.')
    const stageOverrideReason = parsed.data.stageOverrideReason?.trim() || null
    if (stageOverrideReason && auth.user.role !== 'ADMIN') return forbidden()
    if (parsed.data.contractRequirement && auth.user.role !== 'ADMIN') return forbidden()

    if (nextStage && nextStage !== existing.stage) {
      const currentPhase = getProjectMacroPhase(existing.stage as ProductionStage)
      const targetPhase = getProjectMacroPhase(nextStage)
      const advancingMacroPhase = getProjectMacroPhaseIndex(targetPhase) > getProjectMacroPhaseIndex(currentPhase)

      if (advancingMacroPhase) {
        const currentContract = existing.contracts[0] || null
        const contractStatus = currentContract?.expiresAt
          && currentContract.expiresAt.getTime() < Date.now()
          && !currentContract.signedAt
            ? 'EXPIRED'
            : (currentContract?.status || 'NONE') as ProjectContractWorkflowStatus
        const financialReadiness = getProjectFinancialReadiness({
          workflowVersion: existing.workflowVersion,
          initialPaymentRequired: existing.initialPaymentRequired,
          paymentConfirmedAt: existing.paymentConfirmedAt,
          downPayment: existing.downPayment,
          payments: existing.payments,
        })
        const blockers = getProjectTransitionBlockers({
          stage: existing.stage as ProductionStage,
          createdAt: existing.createdAt.toISOString(),
          approvalDate: existing.approvalDate?.toISOString() || null,
          workflowVersion: existing.workflowVersion,
          initialPaymentRequired: existing.initialPaymentRequired,
          technicalApprovedAt: existing.technicalApprovedAt?.toISOString() || null,
          technicalApprovalSnapshot: existing.technicalApprovalSnapshot,
          paymentConfirmedAt: existing.paymentConfirmedAt?.toISOString() || null,
          downPayment: moneyValue(existing.downPayment),
          financialReady: financialReadiness.ready,
          contractStatus,
          contractRequirement: existing.contractRequirement as 'REQUIRED' | 'OPTIONAL_LEGACY' | 'WAIVED',
          contractViewedAt: currentContract?.viewedAt?.toISOString() || null,
          contractRevisionRequiredAt: existing.contractRevisionRequiredAt?.toISOString() || null,
          contractWaivedReason: existing.contractWaivedReason,
          productionBlockedAt: existing.productionBlockedAt?.toISOString() || null,
          environments: existing.environments.map((environment) => ({ status: environment.status as ProjectEnvironmentStatus })),
          files: existing.files,
          payments: existing.payments,
          clientPhone: existing.client.whatsapp || existing.client.phone,
          postSaleContactedAt: existing.postSaleContactedAt?.toISOString() || null,
        }, targetPhase)

        if (blockers.length > 0 && !stageOverrideReason) {
          return NextResponse.json({
            error: `Resolva antes de avançar: ${blockers.join('; ')}.`,
            blockers,
          }, { status: 409 })
        }
      }
    }
    const actualEndDate =
      nextStage === 'COMPLETED'
        ? parsed.data.actualEndDate ?? existing.actualEndDate ?? new Date()
        : nextStage
          ? parsed.data.actualEndDate ?? null
          : parsed.data.actualEndDate
    const {
      productionBlocked,
      productionBlockKind,
      stageOverrideReason: _stageOverrideReason,
      contractRequirement,
      contractWaiverReason,
      ...patchData
    } = parsed.data
    void _stageOverrideReason
    const contractPolicyData = contractRequirement
      ? contractRequirement === 'WAIVED'
        ? {
            contractRequirement,
            contractWaivedAt: new Date(),
            contractWaivedReason: contractWaiverReason?.trim() || null,
            contractWaivedById: auth.user.id,
          }
        : {
            contractRequirement,
            contractWaivedAt: null,
            contractWaivedReason: null,
            contractWaivedById: null,
          }
      : {}
    const data = {
      ...patchData,
      ...contractPolicyData,
      ...(nextStage ? { stage: nextStage } : {}),
      status:
        nextStage && !parsed.data.status
          ? PRODUCTION_STAGE_STATUS[nextStage]
          : parsed.data.status,
      actualEndDate,
      ...(productionBlocked === undefined
        ? {}
        : productionBlocked
          ? { productionBlockedAt: existing.productionBlockedAt || new Date(), productionBlockKind }
          : { productionBlockedAt: null, productionBlockReason: null, productionBlockKind: null }),
      ...(nextStage && nextStage !== existing.stage && productionBlocked === undefined
        && existing.productionBlockKind !== BOLETO_PAYMENT_BLOCK_KIND
        ? { productionBlockedAt: null, productionBlockReason: null, productionBlockKind: null }
        : {}),
      ...(nextStage === 'COMPLETED'
        ? {
            postSaleFollowUpAt: existing.postSaleFollowUpAt || addCalendarDays(actualEndDate || new Date(), 30),
            warrantyEndsAt: existing.warrantyEndsAt || addCalendarYear(actualEndDate || new Date()),
          }
        : {}),
    }

    const project = await prisma.$transaction(async (tx) => {
      if (nextStage || parsed.data.status || productionBlocked !== undefined) {
        const [current] = await tx.$queryRaw<Array<{ stage: string; status: string; productionBlockKind: string | null; managerId: string | null }>>`
          SELECT "stage", "status", "productionBlockKind", "managerId" FROM "Project"
          WHERE "id" = ${id} AND "archivedAt" IS NULL FOR UPDATE`
        if (!current || !canAccessProject(auth.user, current.managerId) || current.stage !== existing.stage) {
          throw new BoletoProductionConflict('O projeto foi atualizado. Recarregue a página antes de alterar a etapa.')
        }
        const removingBoletoBlock = current.productionBlockKind === BOLETO_PAYMENT_BLOCK_KIND &&
          (productionBlocked === false || (productionBlocked === true && productionBlockKind === null))
        if (removingBoletoBlock || needsBoletoProductionRelease(current.stage, nextStage || null)
          || needsBoletoStatusRelease(current.status, parsed.data.status)) {
          await assertBoletoProductionRelease(tx, id)
        }
      }
      const updatedProject = await tx.project.update({
        where: { id },
        data,
        select: {
          stage: true,
          status: true,
          actualEndDate: true,
          postSaleFollowUpAt: true,
          postSaleContactedAt: true,
          warrantyEndsAt: true,
          productionBlockedAt: true,
          productionBlockReason: true,
          productionBlockKind: true,
          stageDeadlineDate: true,
          deliveryForecastMonth: true,
          contractRequirement: true,
          contractWaivedAt: true,
          contractWaivedReason: true,
        },
      })

      if (nextStage && nextStage !== existing.stage) {
        await tx.timelineEvent.create({
          data: {
            projectId: id,
            event: nextStage === 'COMPLETED' ? 'Projeto concluído' : 'Etapa atualizada',
            description: nextStage === 'COMPLETED'
              ? 'Pós-venda agendado automaticamente para 30 dias após a conclusão.'
              : stageOverrideReason
                ? `Avanço manual para ${PRODUCTION_STAGE_LABELS[nextStage]}. Justificativa: ${stageOverrideReason}`
                : `Projeto avançou para ${PRODUCTION_STAGE_LABELS[nextStage]}.`,
          },
        })
        if (nextStage === 'PRODUCTION' || nextStage === 'COMPLETED') {
          await settleInventoryReservations(tx, id, 'CONSUMED')
        }
      }

      if (contractRequirement && contractRequirement !== existing.contractRequirement) {
        const label = contractRequirement === 'WAIVED'
          ? 'Contrato dispensado'
          : contractRequirement === 'OPTIONAL_LEGACY'
            ? 'Contrato definido como opcional'
            : 'Contrato definido como obrigatório'
        await tx.timelineEvent.create({
          data: {
            projectId: id,
            event: label,
            description: contractRequirement === 'WAIVED'
              ? `Justificativa: ${contractWaiverReason?.trim()}`
              : 'Política contratual atualizada pelo administrador.',
          },
        })
      }

      if (forecastChanged) {
        const forecast = deliveryForecastMonthLabel(updatedProject.deliveryForecastMonth)
        await tx.timelineEvent.create({
          data: {
            projectId: id,
            event: 'Previsão de entrega atualizada',
            description: forecast
              ? `Previsão operacional: ${forecast}.`
              : 'Previsão operacional por mês removida.',
          },
        })
      }

      await tx.activityLog.create({
        data: {
          userId: auth.user.id,
          projectId: id,
          action: productionBlockKind === BOLETO_PAYMENT_BLOCK_KIND ? BOLETO_PAYMENT_PAUSE_LABEL : 'Projeto atualizado',
          details: `Status: ${updatedProject.status} | Etapa: ${PRODUCTION_STAGE_LABELS[updatedProject.stage as ProductionStage]}${stageOverrideReason ? ` | Avanço manual: ${stageOverrideReason}` : ''}${forecastChanged ? ` | Previsão: ${deliveryForecastMonthLabel(updatedProject.deliveryForecastMonth) || 'sem previsão mensal'}` : ''}`,
        },
      })
      return updatedProject
    })

    return NextResponse.json({
      success: true,
      stage: project.stage,
      status: project.status,
      actualEndDate: project.actualEndDate?.toISOString() || null,
      postSaleFollowUpAt: project.postSaleFollowUpAt?.toISOString() || null,
      postSaleContactedAt: project.postSaleContactedAt?.toISOString() || null,
      warrantyEndsAt: project.warrantyEndsAt?.toISOString() || null,
      productionBlockedAt: project.productionBlockedAt?.toISOString() || null,
      productionBlockReason: project.productionBlockReason,
      productionBlockKind: project.productionBlockKind,
      stageDeadlineDate: project.stageDeadlineDate?.toISOString() || null,
      deliveryForecastMonth: project.deliveryForecastMonth,
      contractRequirement: project.contractRequirement,
      contractWaivedAt: project.contractWaivedAt?.toISOString() || null,
      contractWaivedReason: project.contractWaivedReason,
    })
  } catch (error) {
    if (error instanceof BoletoProductionConflict) return NextResponse.json({ error: error.message }, { status: 409 })
    return serverError()
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(['ADMIN'])
  if (!auth.ok) return auth.response

  const { id } = await params
  const limited = await rateLimit(`api:projects:id:delete:${auth.user.id}:${getClientIp(req)}`, 20, 60 * 1000).catch((error) => {
    if (error instanceof RateLimitUnavailableError) return null
    throw error
  })
  if (!limited) return serviceUnavailable()
  if (!limited.allowed) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })

  try {
    await prisma.$transaction(async (tx) => {
      const project = await tx.project.update({
        where: { id },
        data: { archivedAt: new Date() },
        select: { name: true },
      })
      await settleInventoryReservations(tx, id, 'RELEASED')
      await tx.installationSchedule.updateMany({
        where: { projectId: id, status: { in: ['SCHEDULED', 'CONFIRMED', 'ON_ROUTE', 'IN_PROGRESS'] } },
        data: { status: 'CANCELLED' },
      })
      await tx.activityLog.create({
        data: {
          userId: auth.user.id,
          projectId: id,
          action: 'Projeto movido para a lixeira',
          details: `Projeto "${project.name}" arquivado pelo administrador`,
        },
      })
    })
  } catch {
    return serverError()
  }

  return NextResponse.json({ success: true, archived: true })
}
