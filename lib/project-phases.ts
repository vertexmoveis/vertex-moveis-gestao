import { technicalApprovalReady, type TechnicalFile } from '@/lib/technical-approval'
import type { ProductionStage, ProjectEnvironmentStatus } from '@/types'
import type { BoletoProductionRelease } from '@/lib/boleto-production-release'
import {
  getProjectContractReadiness,
  getProjectFinancialReadiness,
  type ProjectContractRequirement,
  type ProjectContractWorkflowStatus,
  type ProjectWorkflowPayment,
} from '@/lib/project-workflow'

export const PROJECT_MACRO_PHASES = [
  'PREPARATION',
  'PRODUCTION',
  'DELIVERY',
  'COMPLETED',
] as const

export type ProjectMacroPhase = typeof PROJECT_MACRO_PHASES[number]

export const PROJECT_MACRO_PHASE_LABELS: Record<ProjectMacroPhase, string> = {
  PREPARATION: 'Preparação',
  PRODUCTION: 'Em produção',
  DELIVERY: 'Entrega e instalação',
  COMPLETED: 'Finalizado',
}

export const PROJECT_MACRO_PHASE_DESCRIPTIONS: Record<ProjectMacroPhase, string> = {
  PREPARATION: 'Pagamento e contrato, seguidos da conferência técnica do projeto.',
  PRODUCTION: 'Fabricação por ambiente, materiais e custos reais.',
  DELIVERY: 'Agendamento, transporte, instalação e conferência.',
  COMPLETED: 'Resultado final, garantia e pós-venda.',
}

export const PROJECT_MACRO_PHASE_TARGET_STAGE: Partial<Record<ProjectMacroPhase, ProductionStage>> = {
  PREPARATION: 'PRODUCTION',
  PRODUCTION: 'TRANSPORTATION',
  DELIVERY: 'COMPLETED',
}

export type ProjectWorkflowAction =
  | 'EDIT_PROJECT'
  | 'OPEN_FINANCE'
  | 'OPEN_CONTRACT'
  | 'OPEN_FILES'
  | 'REQUEST_APPROVAL'
  | 'ADVANCE_PHASE'

export type ProjectPhaseTask = {
  key: string
  label: string
  completed: boolean
  required: boolean
  group: 'COMMERCIAL' | 'TECHNICAL' | 'OPERATIONAL'
  action: ProjectWorkflowAction
}

export type ProjectNextAction = {
  key: string
  label: string
  detail: string
  action: ProjectWorkflowAction
}

export type ProjectPhaseInput = {
  stage: ProductionStage
  createdAt: string
  workflowVersion?: number
  initialPaymentRequired?: boolean
  technicalApprovedAt?: string | null
  technicalApprovalSnapshot?: string | null
  approvalDate?: string | null
  paymentConfirmedAt?: string | null
  downPayment?: number | null
  financialReady?: boolean
  boletoRelease?: BoletoProductionRelease | null
  contractStatus?: ProjectContractWorkflowStatus | null
  contractRequirement?: ProjectContractRequirement | null
  contractViewedAt?: string | null
  contractRevisionRequiredAt?: string | null
  contractWaivedReason?: string | null
  productionBlockedAt?: string | null
  environments: { status: ProjectEnvironmentStatus }[]
  files: TechnicalFile[]
  payments: ProjectWorkflowPayment[]
  clientPhone?: string | null
  postSaleContactedAt?: string | null
}

export const PREPARATION_STAGES: ProductionStage[] = [
  'PENDING_START',
  'MEASUREMENT',
  'DESIGN_PENDING',
  'DESIGN',
  'PROJECT_READY',
  'DIMENSIONING',
  'PROJECT_APPROVED',
  'SENDING_TO_PRODUCTION',
]

const READY_FOR_INSTALLATION: ProjectEnvironmentStatus[] = ['READY', 'INSTALLED', 'COMPLETED']
const INSTALLED_ENVIRONMENTS: ProjectEnvironmentStatus[] = ['INSTALLED', 'COMPLETED']

export function getProjectMacroPhase(stage: ProductionStage): ProjectMacroPhase {
  if (PREPARATION_STAGES.includes(stage)) return 'PREPARATION'
  if (stage === 'PRODUCTION' || stage === 'PRODUCTION_READY') return 'PRODUCTION'
  if (stage === 'COMPLETED') return 'COMPLETED'
  return 'DELIVERY'
}

export function getProjectMacroPhaseIndex(phase: ProjectMacroPhase) {
  return PROJECT_MACRO_PHASES.indexOf(phase)
}

function hasFile(input: ProjectPhaseInput, category: string) {
  return input.files.some((file) => file.category === category)
}

function hasEnvironments(input: ProjectPhaseInput) {
  return input.environments.length > 0
}

function allEnvironmentsMatch(input: ProjectPhaseInput, statuses: ProjectEnvironmentStatus[]) {
  return hasEnvironments(input) && input.environments.every((environment) => statuses.includes(environment.status))
}

export function getProjectPhaseTasks(input: ProjectPhaseInput, phase: ProjectMacroPhase): ProjectPhaseTask[] {
  // Stage changes are manual decisions. Keep the checklist informative without
  // treating missing records as completed or creating payments/approvals.
  const boletoTask: ProjectPhaseTask[] = input.boletoRelease ? [{
    key: 'payment',
    label: input.boletoRelease.label,
    completed: input.boletoRelease.ready,
    required: true,
    group: 'COMMERCIAL',
    action: 'OPEN_FINANCE',
  }] : []
  if (phase === 'PREPARATION') {
    const financial = getProjectFinancialReadiness({
      workflowVersion: input.workflowVersion,
      initialPaymentRequired: input.initialPaymentRequired,
      paymentConfirmedAt: input.paymentConfirmedAt,
      downPayment: input.downPayment,
      payments: input.payments,
    })
    const contract = getProjectContractReadiness({
      createdAt: input.createdAt,
      requirement: input.contractRequirement,
      contractStatus: input.contractStatus,
      viewedAt: input.contractViewedAt,
      revisionRequiredAt: input.contractRevisionRequiredAt,
      waivedReason: input.contractWaivedReason,
    })

    return [
      ...(boletoTask.length ? boletoTask : [{
        key: 'payment',
        label: financial.label,
        completed: input.financialReady ?? financial.ready,
        required: false,
        group: 'COMMERCIAL' as const,
        action: 'OPEN_FINANCE' as const,
      }]),
      {
        key: 'contract',
        label: contract.label,
        completed: contract.ready,
        required: false,
        group: 'COMMERCIAL',
        action: 'OPEN_CONTRACT',
      },
      { key: 'environments', label: 'Ambientes cadastrados', completed: hasEnvironments(input), required: false, group: 'TECHNICAL', action: 'EDIT_PROJECT' },
      { key: 'measurement', label: 'Medição anexada', completed: hasFile(input, 'MEASUREMENT'), required: false, group: 'TECHNICAL', action: 'OPEN_FILES' },
      { key: 'technical-project', label: 'Projeto técnico anexado', completed: hasFile(input, 'TECHNICAL_PROJECT'), required: false, group: 'TECHNICAL', action: 'OPEN_FILES' },
      { key: 'approval', label: 'Aprovação técnica do cliente registrada', completed: technicalApprovalReady(input), required: false, group: 'TECHNICAL', action: 'REQUEST_APPROVAL' },
      { key: 'unblocked', label: 'Projeto sem impedimentos', completed: !input.productionBlockedAt, required: false, group: 'OPERATIONAL', action: 'EDIT_PROJECT' },
    ]
  }

  if (phase === 'PRODUCTION') {
    return [
      ...boletoTask,
      { key: 'environments', label: 'Ambientes cadastrados', completed: hasEnvironments(input), required: false, group: 'OPERATIONAL', action: 'EDIT_PROJECT' },
      { key: 'unblocked', label: 'Produção sem impedimentos', completed: !input.productionBlockedAt, required: false, group: 'OPERATIONAL', action: 'EDIT_PROJECT' },
      {
        key: 'ready',
        label: 'Todos os ambientes prontos para instalar',
        completed: allEnvironmentsMatch(input, READY_FOR_INSTALLATION),
        required: false,
        group: 'OPERATIONAL',
        action: 'EDIT_PROJECT',
      },
      { key: 'production-files', label: 'Fotos da fabricação anexadas', completed: hasFile(input, 'PRODUCTION'), required: false, group: 'OPERATIONAL', action: 'OPEN_FILES' },
    ]
  }

  if (phase === 'DELIVERY') {
    return [
      ...boletoTask,
      { key: 'contact', label: 'WhatsApp do cliente disponível', completed: Boolean(input.clientPhone), required: false, group: 'OPERATIONAL', action: 'EDIT_PROJECT' },
      {
        key: 'installed',
        label: 'Todos os ambientes instalados e conferidos',
        completed: allEnvironmentsMatch(input, INSTALLED_ENVIRONMENTS),
        required: false,
        group: 'OPERATIONAL',
        action: 'EDIT_PROJECT',
      },
      {
        key: 'final-files',
        label: 'Fotos da instalação ou entrega anexadas',
        completed: hasFile(input, 'INSTALLATION') || hasFile(input, 'DELIVERY'),
        required: false,
        group: 'OPERATIONAL',
        action: 'OPEN_FILES',
      },
    ]
  }

  return [
    { key: 'completed', label: 'Projeto concluído', completed: input.stage === 'COMPLETED', required: false, group: 'OPERATIONAL', action: 'ADVANCE_PHASE' },
    {
      key: 'final-files',
      label: 'Fotos finais arquivadas',
      completed: hasFile(input, 'INSTALLATION') || hasFile(input, 'DELIVERY'),
      required: false,
      group: 'OPERATIONAL',
      action: 'OPEN_FILES',
    },
    { key: 'post-sale', label: 'Pós-venda realizado', completed: Boolean(input.postSaleContactedAt), required: false, group: 'OPERATIONAL', action: 'EDIT_PROJECT' },
  ]
}

export function getProjectPhaseBlockers(tasks: ProjectPhaseTask[]) {
  return tasks.filter((task) => task.required && !task.completed).map((task) => task.label)
}

export function getProjectTransitionBlockers(input: ProjectPhaseInput, targetPhase: ProjectMacroPhase) {
  const start = getProjectMacroPhaseIndex(getProjectMacroPhase(input.stage))
  const end = getProjectMacroPhaseIndex(targetPhase)
  return [...new Set(PROJECT_MACRO_PHASES.slice(start, Math.max(start, end)).flatMap(phase => getProjectPhaseBlockers(getProjectPhaseTasks(input, phase))))]
}

export function getProjectNextAction(tasks: ProjectPhaseTask[], phase: ProjectMacroPhase): ProjectNextAction {
  const task = tasks.find((item) => item.required && !item.completed)
  if (task) {
    return {
      key: task.key,
      label: task.label,
      detail: task.group === 'COMMERCIAL'
        ? 'Resolva esta pendência comercial antes de liberar a fabricação.'
        : task.group === 'TECHNICAL'
          ? 'Complete esta etapa técnica para o projeto seguir com segurança.'
          : 'Atualize esta pendência operacional para avançar o projeto.',
      action: task.action,
    }
  }

  return {
    key: 'advance',
    label: phase === 'COMPLETED' ? 'Acompanhar garantia e pós-venda' : 'Etapa pronta para avançar',
    detail: phase === 'COMPLETED'
      ? 'O projeto foi finalizado e permanece disponível para o acompanhamento pós-venda.'
      : 'Você pode avançar a etapa mesmo com registros pendentes na lista de acompanhamento.',
    action: 'ADVANCE_PHASE',
  }
}
