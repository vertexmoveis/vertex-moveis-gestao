'use client'

import {
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  type DragStartEvent,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  AlertTriangle,
  CalendarClock,
  ReceiptText,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  LayoutGrid,
  HardHat,
  List,
  LockKeyhole,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { Modal } from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { KanbanColumn } from './kanban-column'
import { KanbanCard } from './kanban-card'
import { ProductionList } from './production-list'
import { ProductionPauseDialog } from './production-pause-dialog'
import { ProductionCapacity } from '@/components/production/production-capacity'
import { cn } from '@/lib/utils'
import { BOLETO_PAYMENT_BLOCK_KIND, BOLETO_PAYMENT_PAUSE_LABEL, isAwaitingBoletoPayment } from '@/lib/production-pause'
import type { ProductionCapacityWeek } from '@/lib/production-capacity'
import {
  compareProductionProjects,
  getAdjacentProductionStage,
  getProductionProjectState,
  isProductionStageSkip,
  matchesProductionAttention,
  type ProductionAttentionFilter,
  type ProductionViewMode,
} from '@/lib/production-board'
import {
  normalizeProductionStage,
  PRODUCTION_STAGE_FLOW,
  PRODUCTION_STAGE_LABELS,
  PRODUCTION_STAGE_STATUS,
  type ProductionStage,
  type ProductionPauseData,
  type ProjectData,
  type ProjectStatus,
} from '@/types'

const STAGES = PRODUCTION_STAGE_FLOW
const compactBoardQuery = '(max-width: 1023px)'

function subscribeToBoardWidth(onChange: () => void) {
  const media = window.matchMedia(compactBoardQuery)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

function isCompactBoard() {
  return window.matchMedia(compactBoardQuery).matches
}

const STAGE_COLORS: Record<ProductionStage, string> = {
  PENDING_START: '#888888',
  MEASUREMENT: '#2563EB',
  DESIGN_PENDING: '#6366F1',
  DESIGN: '#9333EA',
  PROJECT_READY: '#7C3AED',
  DIMENSIONING: '#A855F7',
  PROJECT_APPROVED: '#059669',
  SENDING_TO_PRODUCTION: '#D97706',
  PRODUCTION: '#F05A00',
  PRODUCTION_READY: '#0D9488',
  TRANSPORTATION: '#2563EB',
  INSTALLATION: '#4F46E5',
  COMPLETED: '#16A34A',
}

type ProjectPatch = {
  stage?: ProductionStage
  status?: ProjectStatus
  productionBlocked?: boolean
  productionBlockReason?: string | null
  productionBlockKind?: ProjectData['productionBlockKind']
  stageDeadlineDate?: string | null
}

type ActionDialog =
  | { type: 'MOVE'; project: ProjectData; targetStage: ProductionStage }
  | { type: 'BLOCK'; project: ProjectData; reason: string; kind: ProjectData['productionBlockKind'] }
  | { type: 'DEADLINE'; project: ProjectData; deadline: string }

type Notice = { type: 'success' | 'error'; text: string } | null

interface KanbanBoardProps {
  initialProjects: ProjectData[]
  referenceDate: string
  capacityWeeks: ProductionCapacityWeek[]
  initialAttentionFilter: ProductionAttentionFilter
  canManageCustomerSitePause: boolean
}

function getDropStage(overId: string, projects: ProjectData[]) {
  const columnStage = STAGES.find((stage) => stage === overId)
  if (columnStage) return columnStage

  const projectStage = projects.find((project) => project.id === overId)?.stage
  return projectStage ? normalizeProductionStage(projectStage) : undefined
}

function projectSearchValue(project: ProjectData) {
  return [
    project.name,
    project.client.name,
    project.room,
    project.manager?.name,
    ...(project.environments?.map((environment) => environment.name) || []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLocaleLowerCase('pt-BR')
}

function optimisticProject(project: ProjectData, patch: ProjectPatch) {
  const next = { ...project }
  if (patch.stage) {
    next.stage = normalizeProductionStage(patch.stage)
    next.status = patch.status || PRODUCTION_STAGE_STATUS[next.stage]
    if (next.stage !== normalizeProductionStage(project.stage) && patch.productionBlocked === undefined && !isAwaitingBoletoPayment(project)) {
      next.productionBlockedAt = null
      next.productionBlockReason = null
      next.productionBlockKind = null
    }
  } else if (patch.status) {
    next.status = patch.status
  }

  if (patch.productionBlocked !== undefined) {
    next.productionBlockedAt = patch.productionBlocked ? project.productionBlockedAt || new Date().toISOString() : null
    next.productionBlockReason = patch.productionBlocked ? patch.productionBlockReason || null : null
    next.productionBlockKind = patch.productionBlocked
      ? patch.productionBlockKind === undefined ? project.productionBlockKind : patch.productionBlockKind
      : null
  }
  if (patch.stageDeadlineDate !== undefined) {
    next.stageDeadlineDate = patch.stageDeadlineDate
  }
  return next
}

export function KanbanBoard({ initialProjects, referenceDate, capacityWeeks, initialAttentionFilter, canManageCustomerSitePause }: KanbanBoardProps) {
  const [projects, setProjects] = useState<ProjectData[]>(initialProjects)
  const [activeProject, setActiveProject] = useState<ProjectData | null>(null)
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set())
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const [managerId, setManagerId] = useState('ALL')
  const [attentionFilter, setAttentionFilter] = useState(initialAttentionFilter)
  const compactBoard = useSyncExternalStore(subscribeToBoardWidth, isCompactBoard, () => false)
  const defaultView = compactBoard ? 'LIST' : 'BOARD'
  const [chosenView, setViewMode] = useState<ProductionViewMode | null>(null)
  const viewMode = chosenView ?? defaultView
  const [projectFilter, setProjectFilter] = useState<'ALL' | 'ACTIVE' | 'COMPLETED'>('ACTIVE')
  const [chosenEmptyStages, setShowEmptyStages] = useState<boolean | null>(null)
  const showEmptyStages = chosenEmptyStages ?? !compactBoard
  const [summaryOpen, setSummaryOpen] = useState(initialAttentionFilter === 'CUSTOMER_SITE')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [dialog, setDialog] = useState<ActionDialog | null>(null)
  const [pauseProject, setPauseProject] = useState<ProjectData | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const activeProjectRef = useRef<ProjectData | null>(null)
  const lastOverStageRef = useRef<ProductionStage | null>(null)
  const today = useMemo(() => new Date(referenceDate), [referenceDate])
  const router = useRouter()

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  )

  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice(null), 4500)
    return () => window.clearTimeout(timeout)
  }, [notice])

  const managers = useMemo(() => {
    const unique = new Map<string, string>()
    for (const project of projects) {
      if (project.manager) unique.set(project.manager.id, project.manager.name)
    }
    return [...unique.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((left, right) => left.name.localeCompare(right.name, 'pt-BR'))
  }, [projects])

  const baseFilteredProjects = useMemo(() => {
    const normalizedQuery = deferredQuery.trim().toLocaleLowerCase('pt-BR')
    return projects.filter((project) => {
      const completed = normalizeProductionStage(project.stage) === 'COMPLETED'
      if (projectFilter === 'ACTIVE' && completed) return false
      if (projectFilter === 'COMPLETED' && !completed) return false
      if (managerId !== 'ALL' && project.manager?.id !== managerId) return false
      return !normalizedQuery || projectSearchValue(project).includes(normalizedQuery)
    })
  }, [deferredQuery, managerId, projectFilter, projects])

  const stats = useMemo(() => {
    return baseFilteredProjects.reduce(
      (result, project) => {
        const state = getProductionProjectState(project, today)
        if (state.needsAttention) result.attention += 1
        if (state.overdue) result.overdue += 1
        if (state.blocked) result.blocked += 1
        if (state.hasCustomerSitePause) result.customerSite += 1
        if (state.awaitingBoletoPayment) result.boletoPayment += 1
        if (state.dueSoon) result.dueSoon += 1
        if (state.noDeadline) result.noDeadline += 1
        return result
      },
      { attention: 0, overdue: 0, blocked: 0, customerSite: 0, boletoPayment: 0, dueSoon: 0, noDeadline: 0 },
    )
  }, [baseFilteredProjects, today])

  const visibleProjects = useMemo(() => {
    return baseFilteredProjects
      .filter((project) => matchesProductionAttention(project, attentionFilter, today))
      .filter((project) => viewMode !== 'ATTENTION' || getProductionProjectState(project, today).needsAttention)
      .sort((left, right) => compareProductionProjects(left, right, today))
  }, [attentionFilter, baseFilteredProjects, today, viewMode])

  const grouped = useMemo(() => {
    return STAGES.reduce<Record<ProductionStage, ProjectData[]>>(
      (result, stage) => {
        result[stage] = visibleProjects.filter((project) => normalizeProductionStage(project.stage) === stage)
        return result
      },
      {} as Record<ProductionStage, ProjectData[]>,
    )
  }, [visibleProjects])

  const visibleStages = useMemo(
    () => showEmptyStages ? STAGES : STAGES.filter((stage) => grouped[stage].length > 0),
    [grouped, showEmptyStages],
  )
  const hiddenStageCount = STAGES.length - visibleStages.length

  const updateScrollState = useCallback(() => {
    const node = scrollRef.current
    if (!node) return
    const maxScroll = node.scrollWidth - node.clientWidth
    setCanScrollLeft(node.scrollLeft > 4)
    setCanScrollRight(node.scrollLeft < maxScroll - 4)
  }, [])

  useEffect(() => {
    const node = scrollRef.current
    if (!node) return
    const frame = window.requestAnimationFrame(updateScrollState)
    node.addEventListener('scroll', updateScrollState, { passive: true })
    window.addEventListener('resize', updateScrollState)
    return () => {
      window.cancelAnimationFrame(frame)
      node.removeEventListener('scroll', updateScrollState)
      window.removeEventListener('resize', updateScrollState)
    }
  }, [updateScrollState, visibleStages.length, viewMode])

  const scrollBoard = useCallback((direction: 'left' | 'right') => {
    const node = scrollRef.current
    if (!node) return
    node.scrollBy({
      left: direction === 'left' ? -node.clientWidth * 0.8 : node.clientWidth * 0.8,
      behavior: 'smooth',
    })
  }, [])

  const persistProjectPatch = useCallback(async (
    sourceProject: ProjectData,
    patch: ProjectPatch,
    successMessage: string,
  ) => {
    if (pendingIds.has(sourceProject.id)) return
    const previous = { ...sourceProject }
    const optimistic = optimisticProject(sourceProject, patch)
    setPendingIds((current) => new Set(current).add(sourceProject.id))
    setProjects((current) => current.map((project) => project.id === sourceProject.id ? optimistic : project))
    setNotice(null)

    try {
      const response = await fetch(`/api/projects/${sourceProject.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(payload.error || 'Não foi possível atualizar o projeto.')
      }

      setProjects((current) => current.map((project) => (
        project.id === sourceProject.id
          ? {
              ...project,
              stage: payload.stage || project.stage,
              status: payload.status || project.status,
              productionBlockedAt: payload.productionBlockedAt,
              productionBlockReason: payload.productionBlockReason,
              productionBlockKind: payload.productionBlockKind,
              stageDeadlineDate: payload.stageDeadlineDate,
              actualEndDate: payload.actualEndDate || project.actualEndDate,
            }
          : project
      )))
      setNotice({ type: 'success', text: successMessage })
      router.refresh()
    } catch (error) {
      setProjects((current) => current.map((project) => project.id === previous.id ? previous : project))
      setNotice({
        type: 'error',
        text: error instanceof Error ? error.message : 'Não foi possível atualizar o projeto.',
      })
    } finally {
      setPendingIds((current) => {
        const next = new Set(current)
        next.delete(sourceProject.id)
        return next
      })
    }
  }, [pendingIds, router])

  const requestStageMove = useCallback((project: ProjectData, targetStage: ProductionStage) => {
    const latest = projects.find((item) => item.id === project.id) || project
    const currentStage = normalizeProductionStage(latest.stage)
    if (currentStage === targetStage) return
    if (isProductionStageSkip(currentStage, targetStage)) {
      setDialog({ type: 'MOVE', project: latest, targetStage })
      return
    }
    void persistProjectPatch(
      latest,
      { stage: targetStage, status: PRODUCTION_STAGE_STATUS[targetStage] },
      `${latest.name} avançou para ${PRODUCTION_STAGE_LABELS[targetStage]}.`,
    )
  }, [persistProjectPatch, projects])

  const handleMove = useCallback((project: ProjectData, direction: -1 | 1) => {
    const latest = projects.find((item) => item.id === project.id) || project
    const targetStage = getAdjacentProductionStage(latest.stage, direction)
    if (targetStage) requestStageMove(latest, targetStage)
  }, [projects, requestStageMove])

  const handleToggleBlock = useCallback((project: ProjectData) => {
    const latest = projects.find((item) => item.id === project.id) || project
    setDialog({
      type: 'BLOCK',
      project: latest,
      reason: latest.productionBlockReason === BOLETO_PAYMENT_PAUSE_LABEL ? '' : latest.productionBlockReason ?? '',
      kind: latest.productionBlockKind ?? null,
    })
  }, [projects])

  const handleEditDeadline = useCallback((project: ProjectData) => {
    const latest = projects.find((item) => item.id === project.id) || project
    setDialog({
      type: 'DEADLINE',
      project: latest,
      deadline: latest.stageDeadlineDate?.slice(0, 10) || '',
    })
  }, [projects])

  function applyCustomerSitePause(environmentId: string | null, productionPause: ProductionPauseData | null) {
    if (!pauseProject) return
    setProjects(current => current.map(project => {
      if (project.id !== pauseProject.id) return project
      if (!environmentId) return { ...project, productionPause }
      return {
        ...project,
        environments: project.environments?.map(environment => environment.id === environmentId
          ? { ...environment, productionPause }
          : environment),
      }
    }))
    setPauseProject(null)
    setNotice({ type: 'success', text: productionPause ? 'Pausa por obra salva.' : 'Pausa encerrada.' })
    router.refresh()
  }

  const handleDragStart = useCallback((event: DragStartEvent) => {
    const project = projects.find((item) => item.id === event.active.id)
    if (!project || pendingIds.has(project.id)) return
    activeProjectRef.current = { ...project }
    lastOverStageRef.current = normalizeProductionStage(project.stage)
    setActiveProject(project)
  }, [pendingIds, projects])

  const handleDragOver = useCallback((event: DragOverEvent) => {
    const { active, over } = event
    if (!over) return
    const activeId = active.id as string
    const overStage = getDropStage(over.id as string, projects)
    if (!overStage) return

    lastOverStageRef.current = overStage
    setProjects((current) => current.map((project) => (
      project.id === activeId
        ? { ...project, stage: overStage, status: PRODUCTION_STAGE_STATUS[overStage] }
        : project
    )))
  }, [projects])

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    const sourceProject = activeProjectRef.current
    const targetStage = event.over
      ? getDropStage(event.over.id as string, projects) || lastOverStageRef.current
      : lastOverStageRef.current

    activeProjectRef.current = null
    lastOverStageRef.current = null
    setActiveProject(null)

    if (!sourceProject || !targetStage) {
      if (sourceProject) {
        setProjects((current) => current.map((project) => project.id === sourceProject.id ? sourceProject : project))
      }
      return
    }

    const sourceStage = normalizeProductionStage(sourceProject.stage)
    if (sourceStage === targetStage) {
      setProjects((current) => current.map((project) => project.id === sourceProject.id ? sourceProject : project))
      return
    }

    if (isProductionStageSkip(sourceStage, targetStage)) {
      setProjects((current) => current.map((project) => project.id === sourceProject.id ? sourceProject : project))
      setDialog({ type: 'MOVE', project: sourceProject, targetStage })
      return
    }

    void persistProjectPatch(
      sourceProject,
      { stage: targetStage, status: PRODUCTION_STAGE_STATUS[targetStage] },
      `${sourceProject.name} avançou para ${PRODUCTION_STAGE_LABELS[targetStage]}.`,
    )
  }, [persistProjectPatch, projects])

  const handleDragCancel = useCallback(() => {
    const sourceProject = activeProjectRef.current
    if (sourceProject) {
      setProjects((current) => current.map((project) => project.id === sourceProject.id ? sourceProject : project))
    }
    activeProjectRef.current = null
    lastOverStageRef.current = null
    setActiveProject(null)
  }, [])

  const submitDialog = () => {
    if (!dialog) return
    if (dialog.type === 'MOVE') {
      const { project, targetStage } = dialog
      setDialog(null)
      void persistProjectPatch(
        project,
        { stage: targetStage, status: PRODUCTION_STAGE_STATUS[targetStage] },
        `${project.name} foi movido para ${PRODUCTION_STAGE_LABELS[targetStage]}.`,
      )
      return
    }
    if (dialog.type === 'BLOCK') {
      const reason = dialog.reason.trim() || (dialog.kind === BOLETO_PAYMENT_BLOCK_KIND ? BOLETO_PAYMENT_PAUSE_LABEL : '')
      if (!reason) return
      const { project } = dialog
      setDialog(null)
      void persistProjectPatch(
        project,
        { productionBlocked: true, productionBlockReason: reason, productionBlockKind: dialog.kind },
        dialog.kind === BOLETO_PAYMENT_BLOCK_KIND
          ? `Pausa por quitação registrada em ${project.name}.`
          : `Bloqueio registrado em ${project.name}.`,
      )
      return
    }

    const { project, deadline } = dialog
    setDialog(null)
    void persistProjectPatch(
      project,
      { stageDeadlineDate: deadline || null },
      deadline ? `Prazo de ${project.name} atualizado.` : `Prazo de ${project.name} removido.`,
    )
  }

  const setMetricFilter = (filter: ProductionAttentionFilter) => {
    setAttentionFilter((current) => current === filter ? 'ALL' : filter)
  }

  const clearFilters = () => {
    setQuery('')
    setManagerId('ALL')
    setAttentionFilter('ALL')
    setProjectFilter('ALL')
    setViewMode(null)
  }

  const renderBoard = () => {
    if (visibleStages.length === 0) return null
    return (
      <DndContext
        id="production-board"
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        <div className="relative min-h-[280px] flex-1">
          <button
            type="button"
            aria-label="Voltar colunas"
            title="Voltar colunas"
            disabled={!canScrollLeft}
            onClick={() => scrollBoard('left')}
            className="absolute left-2 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-[#E0E0E0] bg-white shadow-md transition-all hover:bg-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)] disabled:pointer-events-none disabled:opacity-0"
          >
            <ChevronLeft size={18} />
          </button>

          <div
            ref={scrollRef}
            tabIndex={0}
            role="region"
            aria-label="Quadro de produção: role horizontalmente para ver todas as etapas"
            className="absolute inset-0 overflow-x-auto overflow-y-hidden pb-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)]"
          >
            <div className={cn(
              'flex h-full min-w-max items-stretch gap-3',
              visibleStages.length <= 4 && 'min-w-full',
            )}>
              {visibleStages.map((stage) => {
                const stageStates = grouped[stage].map((project) => getProductionProjectState(project, today))
                return (
                  <KanbanColumn
                    key={stage}
                    stage={stage}
                    label={PRODUCTION_STAGE_LABELS[stage]}
                    color={STAGE_COLORS[stage]}
                    projects={grouped[stage]}
                    referenceDate={today}
                    overdueCount={stageStates.filter((state) => state.overdue).length}
                    blockedCount={stageStates.filter((state) => state.blocked).length}
                    customerSiteCount={stageStates.filter((state) => state.hasCustomerSitePause).length}
                    boletoPaymentCount={stageStates.filter((state) => state.awaitingBoletoPayment).length}
                    pendingIds={pendingIds}
                    onMove={handleMove}
                    onToggleBlock={handleToggleBlock}
                    onEditDeadline={handleEditDeadline}
                    onCustomerSitePause={canManageCustomerSitePause ? setPauseProject : undefined}
                  />
                )
              })}
            </div>
          </div>

          <button
            type="button"
            aria-label="Avançar colunas"
            title="Avançar colunas"
            disabled={!canScrollRight}
            onClick={() => scrollBoard('right')}
            className="absolute right-2 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-[#E0E0E0] bg-white shadow-md transition-all hover:bg-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)] disabled:pointer-events-none disabled:opacity-0"
          >
            <ChevronRight size={18} />
          </button>
        </div>

        <DragOverlay>
          {activeProject ? (
            <div className="w-[350px]">
              <KanbanCard project={activeProject} referenceDate={today} isDragging />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="shrink-0 rounded-xl border border-[var(--vertex-divider)] bg-white px-3 pt-1 sm:px-4">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-[var(--vertex-divider)] pb-2">
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filtrar pedidos">
            {([
              { value: 'ALL', label: 'Geral' },
              { value: 'ACTIVE', label: 'Em andamento' },
              { value: 'COMPLETED', label: 'Concluídos recentes' },
            ] as const).map((filter) => (
              <button key={filter.value} type="button" aria-pressed={projectFilter === filter.value}
                onClick={() => setProjectFilter(filter.value)}
                className={cn('min-h-11 rounded-t-md border-b-2 px-2 py-2.5 text-sm font-medium sm:px-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)]',
                  projectFilter === filter.value ? 'border-[#FF6B00] text-[#B84D00]' : 'border-transparent text-[#666] hover:text-[#222]')}>
                {filter.label}
              </button>
            ))}

          </div>
          <button type="button" onClick={() => setSummaryOpen((current) => !current)} aria-expanded={summaryOpen}
            className="rounded-md px-3 py-2 text-xs font-medium text-[#666] hover:bg-white focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)]">
            {summaryOpen ? 'Ocultar indicadores' : 'Indicadores e capacidade'}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2 py-3">
          <label className="relative w-full min-w-0 lg:w-auto lg:min-w-48 lg:flex-1">
            <span className="sr-only">Buscar projeto, cliente ou ambiente</span>
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--vertex-muted)]" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar projeto, cliente ou ambiente"
              className="min-h-11 w-full rounded-lg border border-[var(--vertex-control-border)] bg-white pl-9 pr-3 text-sm placeholder:text-[var(--vertex-muted)] focus:border-[var(--vertex-action)]"
            />
          </label>

          <button
            type="button"
            onClick={() => setFiltersOpen((current) => !current)}
            aria-expanded={filtersOpen}
            className={cn(
              'flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)]',
              filtersOpen || managerId !== 'ALL'
                ? 'border-[#FF6B00] bg-orange-50 text-[#B84D00]'
                : 'border-[#D9D9D9] bg-white text-[#555] hover:bg-[#F7F7F7]',
            )}
          >
            <SlidersHorizontal size={15} /> Filtros
            {managerId !== 'ALL' ? <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--vertex-action)] px-1 text-xs text-white">1</span> : null}
          </button>

          <div className="inline-flex min-h-11 rounded-lg border border-[var(--vertex-divider)] bg-[var(--vertex-surface-subtle)] p-0.5" role="group" aria-label="Modo de visualização">
            <ViewButton icon={LayoutGrid} label="Quadro" active={viewMode === 'BOARD'} onClick={() => setViewMode('BOARD')} />
            <ViewButton icon={AlertTriangle} label="Atenção" count={stats.attention} active={viewMode === 'ATTENTION'} onClick={() => setViewMode('ATTENTION')} />
            <ViewButton icon={List} label="Lista" active={viewMode === 'LIST'} onClick={() => setViewMode('LIST')} />
          </div>

          {viewMode === 'BOARD' ? (
            <label
              aria-label={showEmptyStages ? 'Ocultar etapas vazias' : 'Exibir etapas vazias'}
              title={showEmptyStages ? 'Ocultar etapas vazias' : 'Exibir etapas vazias'}
              className="flex min-h-11 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border border-[var(--vertex-divider)] bg-white px-3 text-sm font-semibold text-[#555] hover:bg-[#F7F7F7] focus-within:ring-2 focus-within:ring-[#FF6B00]"
            >
              <input
                type="checkbox"
                checked={showEmptyStages}
                onChange={(event) => setShowEmptyStages(event.target.checked)}
                aria-label={showEmptyStages ? 'Ocultar etapas vazias' : 'Exibir etapas vazias'}
                className="sr-only"
              />
              {showEmptyStages ? <Eye size={15} /> : <EyeOff size={15} />}
              <span>{showEmptyStages ? 'Ocultar vazias' : `Exibir vazias${hiddenStageCount > 0 ? ` (${hiddenStageCount})` : ''}`}</span>
            </label>
          ) : null}

          {(query || managerId !== 'ALL' || attentionFilter !== 'ALL') ? (
            <button
              type="button"
              onClick={clearFilters}
              title="Limpar filtros"
              className="flex h-10 items-center gap-1.5 rounded-md px-2 text-xs font-semibold text-[#666] hover:bg-[#F7F7F7] hover:text-[var(--vertex-action)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)]"
            >
              <X size={15} /> <span>Limpar</span>
            </button>
          ) : null}
        </div>

        {filtersOpen ? (
          <div className="flex flex-wrap items-center gap-3 border-t border-[#EFEFEF] px-3 py-2">
            <span className="text-xs font-semibold text-[#555]">Responsável</span>
            {managers.length > 1 ? (
              <select
                value={managerId}
                onChange={(event) => setManagerId(event.target.value)}
                aria-label="Filtrar por responsável"
                className="h-9 min-w-[190px] rounded-md border border-[#D9D9D9] bg-white px-3 text-xs outline-none focus:border-[#FF6B00] focus:ring-2 focus:ring-orange-100"
              >
                <option value="ALL">Todos os responsáveis</option>
                {managers.map((manager) => <option key={manager.id} value={manager.id}>{manager.name}</option>)}
              </select>
            ) : (
              <span className="text-xs text-[var(--vertex-muted)]">Todos os responsáveis disponíveis já estão incluídos.</span>
            )}
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-sm text-[var(--vertex-muted)]">
        <p role="status">{visibleProjects.length} {visibleProjects.length === 1 ? 'pedido' : 'pedidos'}</p>
        {viewMode === 'ATTENTION' && <span>Projetos com prazos ou pendências a revisar</span>}
      </div>

      {summaryOpen ? <div className="shrink-0 space-y-3">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
          <MetricButton
            label="Atrasados"
            value={stats.overdue}
            icon={AlertTriangle}
            active={attentionFilter === 'OVERDUE'}
            tone="red"
            onClick={() => setMetricFilter('OVERDUE')}
          />
          <MetricButton
            label="Bloqueados"
            value={stats.blocked}
            icon={LockKeyhole}
            active={attentionFilter === 'BLOCKED'}
            tone="amber"
            onClick={() => setMetricFilter('BLOCKED')}
          />
          <MetricButton
            label="Aguardando obra"
            value={stats.customerSite}
            icon={HardHat}
            active={attentionFilter === 'CUSTOMER_SITE'}
            tone="blue"
            onClick={() => setMetricFilter('CUSTOMER_SITE')}
          />
          <MetricButton
            label="Aguardando boletos"
            value={stats.boletoPayment}
            icon={ReceiptText}
            active={attentionFilter === 'BOLETO_PAYMENT'}
            tone="blue"
            onClick={() => setMetricFilter('BOLETO_PAYMENT')}
          />
          <MetricButton
            label="Próximos 7 dias"
            value={stats.dueSoon}
            icon={CalendarClock}
            active={attentionFilter === 'DUE_SOON'}
            tone="blue"
            onClick={() => setMetricFilter('DUE_SOON')}
          />
          <MetricButton
            label="Sem prazo"
            value={stats.noDeadline}
            icon={CalendarClock}
            active={attentionFilter === 'NO_DEADLINE'}
            tone="gray"
            onClick={() => setMetricFilter('NO_DEADLINE')}
          />
        </div>

        <ProductionCapacity weeks={capacityWeeks} />
      </div> : null}

      {notice ? (
        <div
          role={notice.type === 'error' ? 'alert' : 'status'}
          className={cn(
            'flex items-center justify-between border px-3 py-2 text-xs font-semibold',
            notice.type === 'error'
              ? 'rounded-md border-red-200 bg-red-50 text-red-700'
              : 'rounded-md border-emerald-200 bg-emerald-50 text-emerald-700',
          )}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Fechar mensagem"><X size={14} /></button>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col">
        {visibleProjects.length === 0 ? (
          <div className="flex min-h-[260px] flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-[#D9D9D9] bg-white text-center">
            <Search size={22} className="mb-3 text-[#AAA]" />
            <p className="text-sm font-semibold text-[#333]">{viewMode === 'ATTENTION' && !query && attentionFilter === 'ALL' && managerId === 'ALL' ? 'Nenhum pedido requer atenção' : 'Nenhum projeto encontrado'}</p>
            <button type="button" onClick={clearFilters} className="mt-3 min-h-11 text-sm font-semibold text-[var(--vertex-action)]">
              Limpar filtros
            </button>
          </div>
        ) : viewMode === 'BOARD' ? (
          renderBoard()
        ) : (
          <div className="min-h-0 flex-1 overflow-auto">
            <ProductionList
              projects={visibleProjects}
              referenceDate={today}
              pendingIds={pendingIds}
              onMove={handleMove}
              onToggleBlock={handleToggleBlock}
              onEditDeadline={handleEditDeadline}
              onCustomerSitePause={canManageCustomerSitePause ? setPauseProject : undefined}
            />
          </div>
        )}
      </div>

      {pauseProject ? (
        <ProductionPauseDialog
          key={pauseProject.id}
          project={pauseProject}
          onClose={() => setPauseProject(null)}
          onSaved={applyCustomerSitePause}
        />
      ) : null}

      {dialog ? (
        <Modal open onClose={() => setDialog(null)}
          title={dialog.type === 'MOVE' ? 'Confirmar mudança de etapa'
            : dialog.type === 'BLOCK' ? (dialog.project.productionBlockedAt ? 'Gerenciar pendência' : 'Registrar pendência') : 'Prazo da etapa'}>
          <div className="space-y-4">
              {dialog.type === 'MOVE' ? (
                <p className="text-sm leading-6 text-[#555]">
                  Mover <strong className="text-[#121212]">{dialog.project.name}</strong> de{' '}
                  <strong className="text-[#121212]">{PRODUCTION_STAGE_LABELS[normalizeProductionStage(dialog.project.stage)]}</strong>{' '}
                  diretamente para <strong className="text-[#121212]">{PRODUCTION_STAGE_LABELS[dialog.targetStage]}</strong>?
                </p>
              ) : null}

              {dialog.type === 'BLOCK' ? (
                <div className="space-y-4">
                  <label className="block">
                    <span className="mb-1.5 block text-xs font-semibold text-[#444]">Tipo de pendência</span>
                    <select
                      autoFocus
                      value={dialog.kind ?? ''}
                      onChange={event => setDialog({ ...dialog, kind: event.target.value === BOLETO_PAYMENT_BLOCK_KIND ? BOLETO_PAYMENT_BLOCK_KIND : null })}
                      className="h-10 w-full rounded-md border border-[#D9D9D9] bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)]"
                    >
                      <option value="">Outro impedimento</option>
                      <option value={BOLETO_PAYMENT_BLOCK_KIND}>{BOLETO_PAYMENT_PAUSE_LABEL}</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1.5 block text-xs font-semibold text-[#444]">{dialog.kind ? 'Observação (opcional)' : 'Motivo do bloqueio'}</span>
                    <textarea
                      value={dialog.reason}
                      onChange={(event) => setDialog({ ...dialog, reason: event.target.value })}
                      rows={4}
                      maxLength={500}
                      placeholder={dialog.kind ? undefined : 'Ex.: aguardando confirmação do cliente'}
                      className="w-full resize-none border border-[#D9D9D9] px-3 py-2 text-sm outline-none focus:border-[#FF6B00]"
                    />
                  </label>
                </div>
              ) : null}

              {dialog.type === 'DEADLINE' ? (
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-[#444]">Prazo de {dialog.project.name}</span>
                  <input
                    type="date"
                    value={dialog.deadline}
                    onChange={(event) => setDialog({ ...dialog, deadline: event.target.value })}
                    autoFocus
                    className="h-10 w-full border border-[#D9D9D9] px-3 text-sm outline-none focus:border-[#FF6B00]"
                  />
                </label>
              ) : null}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--vertex-divider)] pt-4">
              {dialog.type === 'BLOCK' && dialog.project.productionBlockedAt ? (
                <button
                  type="button"
                  onClick={() => {
                    setDialog(null)
                    void persistProjectPatch(dialog.project, { productionBlocked: false }, `Produção de ${dialog.project.name} liberada.`)
                  }}
                  className="mr-auto text-xs font-semibold text-[#555] hover:text-[var(--vertex-action)]"
                >
                  Retomar
                </button>
              ) : null}
              <Button type="button" variant="outline" onClick={() => setDialog(null)}>Cancelar</Button>
              <Button
                type="button"
                onClick={submitDialog}
                disabled={dialog.type === 'BLOCK' && !dialog.kind && !dialog.reason.trim()}
              >
                <Check size={14} aria-hidden="true" />
                {dialog.type === 'BLOCK' ? dialog.project.productionBlockedAt ? 'Salvar pendência' : 'Registrar' : 'Confirmar'}
              </Button>
            </div>
        </Modal>
      ) : null}
    </div>
  )
}

function MetricButton({
  label,
  value,
  icon: Icon,
  active,
  tone,
  onClick,
}: {
  label: string
  value: number
  icon: typeof AlertTriangle
  active: boolean
  tone: 'red' | 'amber' | 'blue' | 'gray'
  onClick: () => void
}) {
  const tones = {
    red: 'border-red-200 bg-red-50/60 text-red-700',
    amber: 'border-amber-200 bg-amber-50/60 text-amber-800',
    blue: 'border-[#D9D9D9] bg-white text-[#555]',
    gray: 'border-[#D9D9D9] bg-white text-[#555]',
  }
  const iconTones = {
    red: 'bg-red-100 text-red-700',
    amber: 'bg-amber-100 text-amber-800',
    blue: 'bg-[#F1F1F1] text-[#666]',
    gray: 'bg-[#F1F1F1] text-[#666]',
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'flex min-h-14 items-center justify-between rounded-lg border px-3 py-2 text-left transition-colors hover:border-[#CFCFCF] hover:bg-[#FAFAFA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)]',
        value === 0 ? 'border-[#E7E7E7] bg-white text-[var(--vertex-muted)]' : tones[tone],
        active && 'border-[#FF6B00] bg-orange-50/50 ring-1 ring-inset ring-[#FF6B00]',
      )}
    >
      <span className="flex items-center gap-2.5 text-xs font-semibold">
        <span className={cn('flex h-8 w-8 items-center justify-center rounded-md', value === 0 ? 'bg-[#F3F3F3] text-[var(--vertex-muted)]' : iconTones[tone])}>
          <Icon size={15} />
        </span>
        {label}
      </span>
      <span className="text-xl font-bold leading-none">{value}</span>
    </button>
  )
}

function ViewButton({
  icon: Icon,
  label,
  count,
  active,
  onClick,
}: {
  icon: typeof LayoutGrid
  label: string
  count?: number
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={label}
      className={cn(
        'inline-flex min-h-10 items-center gap-1.5 rounded-md px-2.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)]',
        active ? 'bg-[#121212] text-white' : 'text-[#666] hover:bg-white',
      )}
    >
      <Icon size={15} className="hidden sm:block" aria-hidden="true" />
      {label}
      {!!count && <span className={cn('rounded px-1 text-xs', active ? 'bg-white/20 text-white' : 'bg-[var(--vertex-attention-bg)] text-[var(--vertex-attention)]')} aria-hidden="true">{count}</span>}
    </button>
  )
}
