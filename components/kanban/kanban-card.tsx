'use client'
import { deliveryForecastMonthLabel, formatDeliveryForecastMonth } from '@/lib/delivery-forecast'
import { environmentWorkflowLabel, environmentWorkflowSummary, environmentWorkflowTone } from '@/lib/environment-workflow'

import { useState, type PointerEvent } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import Link from 'next/link'
import {
  CalendarClock,
  Boxes,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleAlert,
  GripVertical,
  HardHat,
  Loader2,
  LockKeyhole,
  UnlockKeyhole,
} from 'lucide-react'
import { cn, formatDate } from '@/lib/utils'
import { Avatar } from '@/components/ui/avatar'
import { BoletoPaymentPauseSummary, ProductionPauseSummary } from './production-pause-summary'
import { InstallationForecastSummary } from './installation-forecast-summary'
import { isEnvironmentCompleted } from '@/lib/project-environments'
import {
  getAdjacentProductionStage,
  getProductionProjectState,
  productionDeadlineDateLabel,
  productionDeadlineLabel,
} from '@/lib/production-board'
import {
  PRODUCTION_STAGE_LABELS,
  type ProjectData,
} from '@/types'

interface KanbanCardProps {
  project: ProjectData
  referenceDate: Date
  isDragging?: boolean
  isPending?: boolean
  onMove?: (project: ProjectData, direction: -1 | 1) => void
  onToggleBlock?: (project: ProjectData) => void
  onEditDeadline?: (project: ProjectData) => void
  onCustomerSitePause?: (project: ProjectData) => void
}

function stopPointer(event: PointerEvent<HTMLElement>) {
  event.stopPropagation()
}

function compactEnvironmentNames(project: ProjectData) {
  const names = project.environments?.map((environment) => environment.name).filter(Boolean) || []
  if (names.length === 0) return project.room
  if (names.length <= 2) return names.join(', ')
  return `${names.slice(0, 2).join(', ')} +${names.length - 2}`
}

export function KanbanCard({
  project,
  referenceDate,
  isDragging,
  isPending,
  onMove,
  onToggleBlock,
  onEditDeadline,
  onCustomerSitePause,
}: KanbanCardProps) {
  const [environmentsOpen, setEnvironmentsOpen] = useState(false)
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging: isSortableDragging,
  } = useSortable({ id: project.id, disabled: Boolean(isDragging || isPending) })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  }
  const attention = getProductionProjectState(project, referenceDate)
  const hasBlock = attention.blocked || attention.awaitingBoletoPayment
  const previousStage = getAdjacentProductionStage(project.stage, -1)
  const nextStage = getAdjacentProductionStage(project.stage, 1)
  const environmentSummary = project.environmentSummary || (
    project.environments
      ? {
          total: project.environments.length,
          completed: project.environments.filter((environment) => isEnvironmentCompleted(environment.status)).length,
        }
      : null
  )
  const environmentNames = compactEnvironmentNames(project)

  return (
    <article
      ref={setNodeRef}
      style={style}
      className={cn(
        'select-none rounded-lg border border-[#E3E3E3] border-l-2 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.05)] transition-all duration-150',
        attention.overdue ? 'border-l-red-500' : attention.hasCustomerSitePause || attention.awaitingBoletoPayment ? 'border-l-sky-500' : attention.blocked ? 'border-l-amber-500' : 'border-l-[#E3E3E3]',
        !isPending && 'hover:border-[#CFCFCF] hover:shadow-[0_3px_10px_rgba(0,0,0,0.08)]',
        isSortableDragging && 'opacity-30',
        isDragging && 'rotate-1 shadow-xl',
        isPending && 'opacity-70',
      )}
    >
      <div className="p-3">
        <div className="flex items-start justify-between gap-2">
          <Link
            href={`/dashboard/projects/${project.id}`}
            className="line-clamp-2 pt-1 text-sm font-semibold leading-5 text-[#121212] hover:text-[var(--vertex-action)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)]"
            onPointerDown={stopPointer}
          >
            {project.name}
          </Link>
          <div className="flex items-center gap-1">
            {isPending ? <Loader2 size={14} className="animate-spin text-[var(--vertex-action)]" /> : null}
            {!isDragging ? (
              <button
                type="button"
                aria-label={`Mover ${project.name}`}
                title="Arrastar projeto"
                onPointerDown={stopPointer}
                className="flex h-8 w-8 cursor-grab items-center justify-center rounded-md text-[var(--vertex-muted)] hover:bg-[#F5F5F5] hover:text-[#333] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)] active:cursor-grabbing"
                {...attributes}
                {...listeners}
              >
                <GripVertical size={15} />
              </button>
            ) : null}
          </div>
        </div>

        <p className="mt-0.5 truncate text-[13px] text-[#666]">{project.client.name}</p>
        {environmentNames ? <p className="mt-0.5 line-clamp-2 text-xs leading-4 text-[var(--vertex-muted)]">{environmentNames}</p> : null}

        <div className="mt-2.5 space-y-1.5">
          {attention.hasCustomerSitePause ? <ProductionPauseSummary project={project} /> : null}
          {attention.awaitingBoletoPayment ? <BoletoPaymentPauseSummary note={project.productionBlockReason} /> : null}
          {attention.blocked ? (
            <div className="flex items-center gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-800">
              <LockKeyhole size={11} className="shrink-0" />
              <span className="shrink-0 font-semibold">Bloqueado</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{project.productionBlockReason || 'Motivo não informado'}</span>
            </div>
          ) : null}

          <div
            className={cn(
              'flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs font-semibold',
            attention.overdue
              ? 'bg-red-50 text-red-700'
              : attention.dueSoon
                ? 'bg-amber-50 text-amber-800'
                : attention.noDeadline
                  ? 'bg-[#F5F5F5] text-[#666]'
                  : 'bg-[#F5F5F5] text-[#555]',
            )}
          >
            <span className="flex min-w-0 items-center gap-1 truncate">
              {attention.overdue || attention.noDeadline ? <CircleAlert size={11} className="shrink-0" /> : <CalendarClock size={11} className="shrink-0" />}
              {productionDeadlineLabel(attention)}
            </span>
            {attention.deadline ? (
              <span className="shrink-0">{productionDeadlineDateLabel(attention)}: {formatDate(attention.deadline)}</span>
            ) : attention.forecastMonth ? <span className="text-right">{formatDeliveryForecastMonth(attention.forecastMonth)}</span> : null}
          </div>
          {attention.forecastMonth && attention.deadline ? <p className="text-xs text-[#666]">Entrega: {deliveryForecastMonthLabel(attention.forecastMonth)}</p> : null}
          <InstallationForecastSummary forecast={project.installationForecast} />
        </div>

        {environmentSummary && environmentSummary.total > 0 ? (
          <div className="mt-2.5">
            <button
              type="button"
              onClick={() => setEnvironmentsOpen((current) => !current)}
              onPointerDown={stopPointer}
              aria-expanded={environmentsOpen}
              className="flex w-full items-center justify-between rounded-md bg-[#F7F7F7] px-2 py-1.5 text-xs hover:bg-[#F1F1F1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)]"
            >
              <span className="font-medium text-[#666]">Ambientes {environmentSummary.completed} de {environmentSummary.total}</span>
              <span className="flex items-center gap-1 font-semibold text-[#121212]">
                {environmentsOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </span>
            </button>
            <div className="mt-1 h-1 overflow-hidden rounded-full bg-[#E8E8E8]">
              <div
                className="h-full bg-emerald-500 transition-[width]"
                style={{ width: `${Math.round((environmentSummary.completed / environmentSummary.total) * 100)}%` }}
              />
            </div>
            {project.environments?.some((environment) => environment.workflowStage) ? <p className="mt-1 line-clamp-2 text-xs text-[var(--vertex-muted)]">{environmentWorkflowSummary(project.environments)}</p> : null}
            {environmentsOpen && project.environments ? (
              <div className="mt-1 divide-y divide-[#EFEFEF] rounded-md border border-[#EFEFEF] bg-white">
                {project.environments.map((environment) => (
                  <div key={environment.id} className="flex items-center justify-between gap-2 px-2 py-1.5">
                    <span className="truncate text-xs font-medium text-[#333]">{environment.name}</span>
                    <span className={cn('shrink-0 px-1.5 py-0.5 text-[9px] font-semibold', environmentWorkflowTone(environment))}>
                      {environmentWorkflowLabel(environment)}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
            <Link href={`/dashboard/projects/${project.id}#ambientes`} onPointerDown={stopPointer} className="mt-1 inline-block text-xs font-semibold text-[var(--vertex-action)]">Atualizar etapas dos ambientes</Link>
          </div>
        ) : null}

        <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#EFEFEF] pt-2">
          {project.manager ? (
            <div className="flex min-w-0 items-center gap-1.5">
              <Avatar name={project.manager.name} size="xs" />
              <span className="truncate text-xs text-[var(--vertex-muted)]">{project.manager.name}</span>
            </div>
          ) : <span />}

        </div>
          {!isDragging ? (
            <details className="mt-2 border-t border-[#EFEFEF] pt-2" onPointerDown={stopPointer}>
              <summary className="cursor-pointer rounded text-xs font-medium text-[#666] hover:text-[var(--vertex-action)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)]">Ações do pedido</summary>
            <div className="mt-2 flex items-center justify-between gap-1.5">
              <Link
                href={`/dashboard/projects/${project.id}#materiais`}
                aria-label="Abrir materiais e compras"
                title={project.pendingMaterialCount ? `${project.pendingMaterialCount} material(is) exigem atenção` : 'Abrir materiais e compras'}
                onClick={(event) => event.stopPropagation()}
                onPointerDown={stopPointer}
                className="relative flex h-8 w-8 items-center justify-center rounded-md text-[#666] transition-colors hover:bg-[#F1F1F1] hover:text-[#222] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)]"
              >
                <Boxes size={14} />
                {project.pendingMaterialCount ? (
                    <span className="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-[var(--vertex-action)] px-0.5 text-[8px] font-bold text-white">
                    {Math.min(project.pendingMaterialCount, 9)}{project.pendingMaterialCount > 9 ? '+' : ''}
                  </span>
                ) : null}
              </Link>
              <button
                type="button"
                aria-label="Voltar etapa"
                title={previousStage ? `Voltar para ${PRODUCTION_STAGE_LABELS[previousStage]}` : 'Primeira etapa'}
                disabled={!previousStage || isPending}
                onClick={() => previousStage && onMove?.(project, -1)}
                onPointerDown={stopPointer}
                className="flex h-8 w-8 items-center justify-center rounded-md text-[#666] transition-colors hover:bg-[#F1F1F1] hover:text-[#222] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)] disabled:opacity-25"
              >
                <ChevronLeft size={14} />
              </button>
              <button
                type="button"
                aria-label={hasBlock ? 'Gerenciar pendência da produção' : 'Bloquear produção'}
                title={hasBlock ? 'Gerenciar pendência da produção' : 'Registrar pendência'}
                disabled={isPending}
                onClick={() => onToggleBlock?.(project)}
                onPointerDown={stopPointer}
                className={cn(
                  'flex h-8 w-8 items-center justify-center rounded-md transition-colors hover:bg-[#F1F1F1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)] disabled:opacity-25',
                  attention.awaitingBoletoPayment ? 'text-sky-800' : attention.blocked ? 'text-amber-700' : 'text-[#666]',
                )}
              >
                {hasBlock ? <UnlockKeyhole size={14} /> : <LockKeyhole size={14} />}
              </button>
              <button
                type="button"
                aria-label="Alterar prazo da etapa"
                title="Alterar prazo da etapa"
                disabled={isPending}
                onClick={() => onEditDeadline?.(project)}
                onPointerDown={stopPointer}
                className="flex h-8 w-8 items-center justify-center rounded-md text-[#666] transition-colors hover:bg-[#F1F1F1] hover:text-[#222] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)] disabled:opacity-25"
              >
                <CalendarClock size={14} />
              </button>
              <button
                type="button"
                aria-label="Avançar etapa"
                title={nextStage ? `Avançar para ${PRODUCTION_STAGE_LABELS[nextStage]}` : 'Projeto concluído'}
                disabled={!nextStage || isPending}
                onClick={() => nextStage && onMove?.(project, 1)}
                onPointerDown={stopPointer}
                className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--vertex-action)] text-white transition-colors hover:bg-[var(--vertex-action-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)] focus-visible:ring-offset-2 disabled:bg-[#DDD]"
              >
                <ChevronRight size={14} />
              </button>
            </div>
            {onCustomerSitePause && !attention.completed ? (
              <button
                type="button"
                disabled={isPending}
                onClick={() => onCustomerSitePause(project)}
                onPointerDown={stopPointer}
                className="mt-1 flex min-h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-sky-800 hover:bg-sky-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
              >
                <HardHat size={14} aria-hidden="true" />
                {attention.hasCustomerSitePause ? 'Gerenciar pausa por obra' : 'Pausa por obra'}
              </button>
            ) : null}
            </details>
          ) : null}
      </div>
    </article>
  )
}
