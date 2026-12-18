'use client'

import { useDroppable } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { AlertTriangle, HardHat, LockKeyhole, ReceiptText } from 'lucide-react'
import { cn } from '@/lib/utils'
import { KanbanCard } from './kanban-card'
import { PRODUCTION_STAGE_DESCRIPTIONS, type ProductionStage, type ProjectData } from '@/types'

interface KanbanColumnProps {
  stage: ProductionStage
  label: string
  color: string
  projects: ProjectData[]
  referenceDate: Date
  overdueCount: number
  blockedCount: number
  customerSiteCount: number
  boletoPaymentCount: number
  pendingIds: Set<string>
  onMove: (project: ProjectData, direction: -1 | 1) => void
  onToggleBlock: (project: ProjectData) => void
  onEditDeadline: (project: ProjectData) => void
  onCustomerSitePause?: (project: ProjectData) => void
}

export function KanbanColumn({
  stage,
  label,
  color,
  projects,
  referenceDate,
  overdueCount,
  blockedCount,
  customerSiteCount,
  boletoPaymentCount,
  pendingIds,
  onMove,
  onToggleBlock,
  onEditDeadline,
  onCustomerSitePause,
}: KanbanColumnProps) {
  const { setNodeRef, isOver } = useDroppable({ id: stage })

  return (
    <section className="flex h-full min-h-0 w-[min(300px,calc(100vw-2.5rem))] shrink-0 flex-col">
      <header className="flex min-h-[118px] shrink-0 items-start justify-between gap-2 rounded-xl border border-[var(--vertex-divider)] bg-white p-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />
            <h2 className="text-sm font-semibold leading-5 text-[#121212]">{label}</h2>
          </div>
          <p className="mt-1 pl-4 text-xs leading-4 text-[var(--vertex-muted)]">{PRODUCTION_STAGE_DESCRIPTIONS[stage]}</p>
          {overdueCount > 0 || blockedCount > 0 || customerSiteCount > 0 || boletoPaymentCount > 0 ? (
            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 pl-4 text-xs font-medium">
              {overdueCount > 0 ? (
                <span className="flex items-center gap-1 text-red-700"><AlertTriangle size={10} /> {overdueCount} atrasado{overdueCount === 1 ? '' : 's'}</span>
              ) : null}
              {blockedCount > 0 ? (
                <span className="flex items-center gap-1 text-amber-700"><LockKeyhole size={10} /> {blockedCount} bloqueado{blockedCount === 1 ? '' : 's'}</span>
              ) : null}
              {customerSiteCount > 0 ? (
                <span className="flex items-center gap-1 text-[var(--vertex-external)]"><HardHat size={11} aria-hidden="true" /> {customerSiteCount} aguardando obra</span>
              ) : null}
              {boletoPaymentCount > 0 ? (
                <span className="flex items-center gap-1 text-[var(--vertex-external)]"><ReceiptText size={11} aria-hidden="true" /> {boletoPaymentCount} aguardando boletos</span>
              ) : null}
            </div>
          ) : null}
        </div>
        <span
          className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md bg-[#F1F1F1] px-1.5 text-xs font-semibold text-[#555]"
          title={`${projects.length} projeto${projects.length === 1 ? '' : 's'} nesta etapa`}
        >
          {projects.length}
        </span>
      </header>

      <div
        ref={setNodeRef}
        tabIndex={0}
        role="region"
        aria-label={`Projetos em ${label}`}
        className={cn(
          'mt-2 min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain rounded-md pb-4 pr-1 transition-colors [scrollbar-gutter:stable] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6B00]',
          isOver && 'bg-orange-50/70 shadow-[inset_0_0_0_2px_#FDBA74]',
        )}
      >
        <SortableContext items={projects.map((project) => project.id)} strategy={verticalListSortingStrategy}>
          {projects.map((project) => (
            <KanbanCard
              key={project.id}
              project={project}
              referenceDate={referenceDate}
              isPending={pendingIds.has(project.id)}
              onMove={onMove}
              onToggleBlock={onToggleBlock}
              onEditDeadline={onEditDeadline}
              onCustomerSitePause={onCustomerSitePause}
            />
          ))}
        </SortableContext>

        {projects.length === 0 && !isOver ? (
          <div className="flex h-24 items-center justify-center text-center text-xs text-[var(--vertex-muted)]">
            Sem projetos nesta etapa
          </div>
        ) : null}
      </div>
    </section>
  )
}
