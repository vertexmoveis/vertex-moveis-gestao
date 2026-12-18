'use client'
import { deliveryForecastMonthLabel } from '@/lib/delivery-forecast'

import Link from 'next/link'
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  HardHat,
  Loader2,
  LockKeyhole,
  UnlockKeyhole,
} from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { BoletoPaymentPauseSummary, ProductionPauseSummary } from './production-pause-summary'
import { InstallationForecastSummary } from './installation-forecast-summary'
import { isEnvironmentCompleted } from '@/lib/project-environments'
import { cn, formatDate } from '@/lib/utils'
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

export function ProductionList({
  projects,
  referenceDate,
  pendingIds,
  onMove,
  onToggleBlock,
  onEditDeadline,
  onCustomerSitePause,
}: {
  projects: ProjectData[]
  referenceDate: Date
  pendingIds: Set<string>
  onMove: (project: ProjectData, direction: -1 | 1) => void
  onToggleBlock: (project: ProjectData) => void
  onEditDeadline: (project: ProjectData) => void
  onCustomerSitePause?: (project: ProjectData) => void
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-[var(--vertex-divider)] bg-white">
      <div className="hidden grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_75px_minmax(0,0.9fr)_minmax(0,0.7fr)_182px] gap-3 border-b border-[#E8E8E8] bg-[#FAFAFA] px-4 py-2.5 text-xs font-semibold uppercase text-[var(--vertex-muted)] xl:grid">
        <span>Projeto</span>
        <span>Etapa</span>
        <span>Ambientes</span>
        <span>Prazo</span>
        <span>Responsável</span>
        <span className="text-right">Ações</span>
      </div>

      <div className="divide-y divide-[#ECECEC]">
        {projects.map((project) => {
          const attention = getProductionProjectState(project, referenceDate)
          const hasBlock = attention.blocked || attention.awaitingBoletoPayment
          const previousStage = getAdjacentProductionStage(project.stage, -1)
          const nextStage = getAdjacentProductionStage(project.stage, 1)
          const pending = pendingIds.has(project.id)
          const environments = project.environmentSummary || {
            total: project.environments?.length || 0,
            completed: project.environments?.filter((item) => isEnvironmentCompleted(item.status)).length || 0,
          }

          return (
            <article
              key={project.id}
              aria-label={project.name}
              className={cn(
                'grid grid-cols-2 items-start gap-3 px-4 py-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_75px_minmax(0,0.9fr)_minmax(0,0.7fr)_182px] xl:items-center',
                attention.overdue && 'bg-red-50/40',
                attention.blocked && !attention.overdue && 'bg-amber-50/40',
              )}
            >
              <div className="col-span-2 min-w-0 xl:col-span-1">
                <Link href={`/dashboard/projects/${project.id}`} className="inline-flex max-w-full items-center gap-1 text-sm font-semibold text-[#121212] hover:text-[var(--vertex-action)]">
                  <span className="break-words">{project.name}</span>
                  <ExternalLink size={12} className="shrink-0" />
                </Link>
                <p className="break-words text-xs text-[var(--vertex-muted)]">{project.client.name}</p>
                {attention.hasCustomerSitePause ? <div className="mt-1"><ProductionPauseSummary project={project} /></div> : null}
                {attention.awaitingBoletoPayment ? <div className="mt-1"><BoletoPaymentPauseSummary note={project.productionBlockReason} /></div> : null}
                {attention.blocked ? (
                  <p className="mt-1 break-words text-xs font-medium text-red-700">
                    Bloqueado: {project.productionBlockReason}
                  </p>
                ) : null}
                {project.installationForecast ? (
                  <div className="mt-1"><InstallationForecastSummary forecast={project.installationForecast} /></div>
                ) : null}
              </div>

              <div>
                <span className="inline-flex rounded-md bg-[var(--vertex-info-bg)] px-2 py-1 text-xs font-semibold text-[var(--vertex-info)]">
                  {PRODUCTION_STAGE_LABELS[project.stage]}
                </span>
              </div>

              <div className="text-xs text-[#555]">
                {environments.total > 0 ? <><span className="font-semibold text-[#121212]">{environments.completed}/{environments.total}</span> ambientes concluídos</> : 'Sem ambientes cadastrados'}
              </div>

              <button
                type="button"
                onClick={() => onEditDeadline(project)}
                className={cn(
                  'min-h-10 text-left text-xs font-semibold hover:text-[var(--vertex-action)]',
                  attention.overdue ? 'text-red-700' : attention.dueSoon ? 'text-amber-700' : 'text-[#555]',
                )}
              >
                {productionDeadlineLabel(attention)}
                {attention.forecastMonth ? <span className="block text-xs font-normal text-[#666]">{deliveryForecastMonthLabel(attention.forecastMonth)}</span> : null}
                {attention.deadline ? (
                  <span className="block text-xs font-normal text-[var(--vertex-muted)]">
                    {productionDeadlineDateLabel(attention)}: {formatDate(attention.deadline)}
                  </span>
                ) : null}
              </button>

              <div className="flex min-w-0 items-center gap-2">
                {project.manager ? (
                  <>
                    <Avatar name={project.manager.name} size="xs" />
                    <span className="break-words text-xs text-[var(--vertex-muted)]">{project.manager.name}</span>
                  </>
                ) : <span className="text-xs text-[var(--vertex-muted)]">Sem responsável</span>}
              </div>

              <div className="col-span-2 flex flex-wrap items-center gap-1 border-t border-[var(--vertex-divider)] pt-2 xl:col-span-1 xl:justify-end xl:border-0 xl:pt-0">
                {pending ? <Loader2 size={15} className="mr-1 animate-spin text-[var(--vertex-action)]" /> : null}
                {onCustomerSitePause && !attention.completed ? (
                  <button
                    type="button"
                    title="Pausa por obra"
                    aria-label={attention.hasCustomerSitePause ? 'Gerenciar pausa por obra' : 'Pausa por obra'}
                    disabled={pending}
                    onClick={() => onCustomerSitePause(project)}
                    className="flex size-11 xl:size-8 shrink-0 items-center justify-center rounded-lg border border-[var(--vertex-divider)] text-sky-800 hover:bg-sky-50"
                  >
                    <HardHat size={14} aria-hidden="true" />
                  </button>
                ) : null}
                <button
                  type="button"
                  title={previousStage ? `Voltar para ${PRODUCTION_STAGE_LABELS[previousStage]}` : 'Primeira etapa'}
                  aria-label="Voltar etapa"
                  disabled={!previousStage || pending}
                  onClick={() => previousStage && onMove(project, -1)}
                  className="flex size-11 xl:size-8 items-center justify-center rounded-lg border border-[var(--vertex-divider)] text-[#555] hover:bg-[#F5F5F5] disabled:opacity-25"
                >
                  <ChevronLeft size={14} />
                </button>
                <button
                  type="button"
                  title={hasBlock ? 'Gerenciar pendência da produção' : 'Registrar pendência'}
                  aria-label={hasBlock ? 'Gerenciar pendência da produção' : 'Bloquear produção'}
                  disabled={pending}
                  onClick={() => onToggleBlock(project)}
                  className={cn(
                    'flex size-11 xl:size-8 items-center justify-center rounded-lg border border-[var(--vertex-divider)] hover:bg-[#F5F5F5] disabled:opacity-25',
                    attention.awaitingBoletoPayment ? 'text-sky-800' : attention.blocked ? 'text-red-600' : 'text-[#555]',
                  )}
                >
                  {hasBlock ? <UnlockKeyhole size={14} /> : <LockKeyhole size={14} />}
                </button>
                <button
                  type="button"
                  title="Alterar prazo da etapa"
                  aria-label="Alterar prazo da etapa"
                  disabled={pending}
                  onClick={() => onEditDeadline(project)}
                  className="flex size-11 xl:size-8 items-center justify-center rounded-lg border border-[var(--vertex-divider)] text-[#555] hover:bg-[#F5F5F5] disabled:opacity-25"
                >
                  <CalendarClock size={14} />
                </button>
                <button
                  type="button"
                  title={nextStage ? `Avançar para ${PRODUCTION_STAGE_LABELS[nextStage]}` : 'Projeto concluído'}
                  aria-label="Avançar etapa"
                  disabled={!nextStage || pending}
                  onClick={() => nextStage && onMove(project, 1)}
                  className="flex size-11 xl:size-8 items-center justify-center rounded-lg bg-[var(--vertex-action)] text-white hover:bg-[var(--vertex-action-hover)] disabled:bg-[var(--vertex-disabled-bg)] disabled:text-[var(--vertex-disabled-text)]"
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            </article>
          )
        })}
      </div>
    </div>
  )
}
