'use client'
import { deliveryForecastMonthLabel, isDeliveryForecastMonthOverdue } from '@/lib/delivery-forecast'

import { useState, useEffect, useCallback } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useSearchParams, useRouter } from 'next/navigation'
import { Search, FolderOpen, Plus, ShieldCheck, ChevronRight } from 'lucide-react'
import { Header } from '@/components/layout/header'
import { Modal } from '@/components/ui/modal'
import { StatusBadge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { formatDate, formatCurrency } from '@/lib/utils'
import { businessDaysBetween } from '@/lib/business-days'
import { PROJECT_STATUS_LABELS, PRODUCTION_STAGE_FLOW, PRODUCTION_STAGE_LABELS, type ProjectData } from '@/types'

const LazyProjectForm = dynamic(
  () => import('@/components/projects/project-form').then((module) => module.ProjectForm),
  { loading: () => <div className="h-64 animate-pulse rounded-xl bg-[#F5F5F5]" /> }
)

export default function ProjectsPage() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const [projects, setProjects] = useState<ProjectData[]>([])
  const [clients, setClients] = useState<{ id: string; name: string }[]>([])
  const [managers, setManagers] = useState<{ id: string; name: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [search, setSearch] = useState(searchParams.get('q') || '')
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') || '')
  const [stageFilter, setStageFilter] = useState(searchParams.get('stage') || '')
  const [warrantyFilter, setWarrantyFilter] = useState(searchParams.get('warranty') === 'open')
  const [page, setPage] = useState(Math.max(Number(searchParams.get('page') || 1), 1))
  const [totalProjects, setTotalProjects] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [modalOpen, setModalOpen] = useState(false)
  const [formOptionsLoaded, setFormOptionsLoaded] = useState(false)
  const [formOptionsLoading, setFormOptionsLoading] = useState(false)
  const [formOptionsError, setFormOptionsError] = useState('')

  const fetchProjects = useCallback(async (signal?: AbortSignal) => {
    setLoading(true)
    setLoadError('')
    const params = new URLSearchParams({ paged: '1', page: String(page), pageSize: '20' })
    if (search) params.set('q', search)
    if (statusFilter) params.set('status', statusFilter)
    if (stageFilter) params.set('stage', stageFilter)
    if (warrantyFilter) params.set('warranty', 'open')

    try {
      const res = await fetch(`/api/projects?${params}`, { signal })
      if (!res.ok) throw new Error('Não foi possível carregar os projetos.')
      const data = await res.json()
      setProjects(Array.isArray(data) ? data : data.items || [])
      setTotalProjects(Array.isArray(data) ? data.length : data.total || 0)
      setTotalPages(Array.isArray(data) ? 1 : data.totalPages || 1)
    } catch {
      if (!signal?.aborted) setLoadError('Não foi possível carregar os projetos.')
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [page, search, stageFilter, statusFilter, warrantyFilter])

  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => void fetchProjects(controller.signal), 300)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [fetchProjects])

  useEffect(() => {
    const params = new URLSearchParams()
    if (search.trim()) params.set('q', search.trim())
    if (statusFilter) params.set('status', statusFilter)
    if (stageFilter) params.set('stage', stageFilter)
    if (warrantyFilter) params.set('warranty', 'open')
    if (page > 1) params.set('page', String(page))

    const queryString = params.toString()
    const currentString = searchParams.toString()
    if (queryString !== currentString) {
      router.replace(`/dashboard/projects${queryString ? `?${queryString}` : ''}`, { scroll: false })
    }
  }, [page, router, search, searchParams, stageFilter, statusFilter, warrantyFilter])

  const loadFormOptions = useCallback(async () => {
    if (formOptionsLoaded || formOptionsLoading) return
    setFormOptionsLoading(true)
    setFormOptionsError('')

    try {
      const [clientsResponse, usersResponse] = await Promise.all([
        fetch('/api/clients?options=1'),
        fetch('/api/users'),
      ])
      if (!clientsResponse.ok || !usersResponse.ok) throw new Error('Não foi possível carregar o formulário.')
      const [clientOptions, userOptions] = await Promise.all([clientsResponse.json(), usersResponse.json()])
      setClients(Array.isArray(clientOptions) ? clientOptions : [])
      setManagers(Array.isArray(userOptions) ? userOptions : [])
      setFormOptionsLoaded(true)
    } catch (error) {
      setFormOptionsError(error instanceof Error ? error.message : 'Não foi possível carregar o formulário.')
    } finally {
      setFormOptionsLoading(false)
    }
  }, [formOptionsLoaded, formOptionsLoading])

  const openCreateModal = useCallback(() => {
    setModalOpen(true)
    void loadFormOptions()
  }, [loadFormOptions])

  const handleCreate = async (data: Record<string, string>) => {
    const response = await fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
    if (!response.ok) {
      const error = await response.json().catch(() => null)
      throw new Error(error?.error || 'Não foi possível criar o projeto.')
    }
    setModalOpen(false)
    await fetchProjects()
  }

  const statusOptions = [
    { value: '', label: 'Todos os status' },
    ...Object.entries(PROJECT_STATUS_LABELS).map(([v, l]) => ({ value: v, label: l })),
  ]
  const stageOptions = [
    { value: '', label: 'Todas as etapas' },
    ...PRODUCTION_STAGE_FLOW.map((value) => ({ value, label: PRODUCTION_STAGE_LABELS[value] })),
  ]

  return (
    <div className="flex min-h-full flex-col">
      <Header
        title="Projetos"
        subtitle={`${totalProjects} projeto${totalProjects !== 1 ? 's' : ''} encontrado${totalProjects !== 1 ? 's' : ''}`}
        action={{ label: 'Novo Projeto', onClick: openCreateModal }}
      />

      <div className="mx-auto w-full max-w-[1600px] flex-1 space-y-4 p-4 sm:p-6">
        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--vertex-divider)] bg-white p-3">
          <div className="relative min-w-full flex-1 sm:min-w-56">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--vertex-muted)]" />
            <input
              type="search"
              aria-label="Buscar projeto ou cliente"
              placeholder="Buscar por projeto ou cliente..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
              }}
              className="w-full pl-9 pr-4 py-2.5 text-sm bg-white border border-[var(--vertex-control-border)] min-h-11 rounded-lg focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)]"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value)
              setPage(1)
            }}
            aria-label="Filtrar por status"
            className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--vertex-control-border)] bg-white px-3 text-sm focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)] sm:flex-none sm:px-4"
          >
            {statusOptions.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <select
            value={stageFilter}
            onChange={(e) => {
              setStageFilter(e.target.value)
              setPage(1)
            }}
            aria-label="Filtrar por etapa"
            className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--vertex-control-border)] bg-white px-3 text-sm focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)] sm:flex-none sm:px-4"
          >
            {stageOptions.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-[var(--vertex-control-border)] bg-white px-3 text-xs font-semibold text-[#444] shadow-sm">
            <input
              type="checkbox"
              checked={warrantyFilter}
              onChange={(event) => {
                setWarrantyFilter(event.target.checked)
                setPage(1)
              }}
              className="h-4 w-4 accent-[#FF6B00]"
            />
            <ShieldCheck size={14} />
            Garantias abertas
          </label>
        </div>

        {loadError && !loading && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--vertex-danger-bg)] p-4 text-sm text-[var(--vertex-danger)]">
            {loadError}<Button type="button" variant="outline" onClick={() => void fetchProjects()}>Tentar novamente</Button>
          </div>
        )}

        {/* Loading */}
        {loading && (
          <div role="status" aria-label="Carregando projetos" className="space-y-3">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="bg-white rounded-xl border border-[#E8E8E8] h-20 animate-pulse" />
            ))}
          </div>
        )}

        {/* Empty state */}
        {!loading && !loadError && projects.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-[var(--vertex-muted)]">
            <FolderOpen size={48} className="mb-3 opacity-20" />
            <p className="text-base font-medium">Nenhum projeto encontrado</p>
            <p className="text-sm mt-1">
              {search || statusFilter || stageFilter || warrantyFilter ? 'Tente outros filtros' : 'Comece criando seu primeiro projeto'}
            </p>
            {!search && !statusFilter && !stageFilter && !warrantyFilter && (
              <Button className="mt-4" onClick={openCreateModal}>
                <Plus size={16} />
                Criar Projeto
              </Button>
            )}
          </div>
        )}

        {!loading && !loadError && projects.length > 0 && (
          <section aria-label="Projetos encontrados" className="overflow-hidden rounded-xl border border-[var(--vertex-divider)] bg-white">
            <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1.6fr)_minmax(0,1.12fr)_minmax(0,1fr)_minmax(0,.9fr)_minmax(0,.75fr)_20px] gap-4 border-b border-[var(--vertex-divider)] bg-[var(--vertex-surface-subtle)] px-5 py-3 text-xs font-semibold text-[var(--vertex-muted)] xl:grid">
              <span>Projeto</span><span>Andamento</span><span>Entrega</span><span>Financeiro</span><span>Responsável</span>
            </div>
            <ul className="divide-y divide-[var(--vertex-divider)]">
              {projects.map(project => {
                const monthForecast = deliveryForecastMonthLabel(project.deliveryForecastMonth)
                const deliveryDate = monthForecast ? null : project.deliveryDeadlineDate || project.estimatedEndDate
                const isDelayed = project.stage !== 'COMPLETED' && Boolean(deliveryDate && new Date(deliveryDate) < new Date() || isDeliveryForecastMonthOverdue(project.deliveryForecastMonth))
                const businessDaysLeft = project.deliveryDeadlineDate && !monthForecast && project.stage !== 'COMPLETED'
                  ? businessDaysBetween(new Date(), project.deliveryDeadlineDate) : null
                const returnQuery = searchParams.toString()
                const href = { pathname: '/dashboard/projects/' + project.id, query: returnQuery ? { voltar: returnQuery } : undefined }

                return (
                  <li key={project.id} className="relative grid min-w-0 grid-cols-2 gap-x-4 gap-y-3 px-4 py-4 transition-colors hover:bg-[#FAFAF9] focus-within:bg-[#FAFAF9] sm:px-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1.12fr)_minmax(0,1fr)_minmax(0,.9fr)_minmax(0,.75fr)_20px] xl:items-start">
                    <div className="col-span-2 min-w-0 pr-6 xl:col-span-1 xl:pr-0">
                      <Link href={href} className="break-words text-sm font-semibold text-[var(--vertex-text)] after:absolute after:inset-0 hover:text-[var(--vertex-action)] focus-visible:after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-[var(--vertex-focus)]">
                        {project.name}
                      </Link>
                      <p className="mt-0.5 break-words text-sm text-[var(--vertex-muted)]">{project.client.name}</p>
                      {project.room && <p className="mt-0.5 break-words text-xs text-[var(--vertex-muted)]">{project.room}</p>}
                      {!!project.environmentSummary?.total && (
                        <p className="mt-1 text-xs text-[var(--vertex-muted)]">{project.environmentSummary.completed}/{project.environmentSummary.total} ambientes concluídos</p>
                      )}
                    </div>
                    <div className="min-w-0 space-y-1">
                      <p className="text-xs font-medium text-[var(--vertex-muted)] xl:sr-only">Andamento</p>
                      <p className="break-words text-sm font-medium">{PRODUCTION_STAGE_LABELS[project.stage]}</p>
                      <StatusBadge status={project.status} />
                      {project.productionBlockedAt && project.stage !== 'COMPLETED' && (
                        <p className="break-words text-xs font-medium text-[var(--vertex-external)]">{project.productionBlockReason || 'Impedimento registrado'}</p>
                      )}
                    </div>
                    <div className="min-w-0 space-y-1">
                      <p className="text-xs font-medium text-[var(--vertex-muted)] xl:sr-only">Entrega</p>
                      <p className={isDelayed ? 'text-sm font-semibold text-[var(--vertex-danger)]' : 'text-sm'}>{monthForecast || (deliveryDate ? formatDate(deliveryDate) : 'A definir')}</p>
                      {businessDaysLeft !== null && <p className="text-xs text-[var(--vertex-muted)]">{businessDaysLeft < 0 ? `${Math.abs(businessDaysLeft)} dias úteis de atraso` : `${businessDaysLeft} dias úteis`}</p>}
                    </div>
                    {project.value != null ? (
                      <div className="space-y-1">
                        <p className="text-xs font-medium text-[var(--vertex-muted)] xl:sr-only">Financeiro</p>
                        <p className="text-sm font-semibold">{formatCurrency(project.value)}</p>
                        <p className="text-xs text-[var(--vertex-muted)]">Entrada {formatCurrency(project.downPayment || 0)}{project.installmentCount ? ` + ${project.installmentCount}x` : ''}</p>
                      </div>
                    ) : <span className="hidden text-sm text-[var(--vertex-muted)] xl:block">—</span>}
                    <div className="min-w-0 space-y-1">
                      <p className="text-xs font-medium text-[var(--vertex-muted)] xl:sr-only">Responsável</p>
                      <p className="break-words text-sm">{project.manager?.name || 'A definir'}</p>
                    </div>
                    <ChevronRight size={17} aria-hidden="true" className="absolute right-4 top-4 text-[var(--vertex-muted)] xl:static xl:mt-1" />
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        {!loading && !loadError && totalPages > 1 && (
          <div className="flex items-center justify-between rounded-xl border border-[#E8E8E8] bg-white px-4 py-3 text-sm">
            <span className="text-[#6B7280]">
              Página {page} de {totalPages}
            </span>
            <div className="flex gap-2">
              <Button type="button" variant="outline" disabled={page <= 1} onClick={() => setPage((value) => Math.max(value - 1, 1))}>
                Anterior
              </Button>
              <Button type="button" variant="outline" disabled={page >= totalPages} onClick={() => setPage((value) => Math.min(value + 1, totalPages))}>
                Próxima
              </Button>
            </div>
          </div>
        )}
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Novo Projeto" size="lg">
        {formOptionsLoading && <div className="h-64 animate-pulse rounded-xl bg-[#F5F5F5]" />}
        {!formOptionsLoading && formOptionsError && (
          <div className="flex min-h-48 flex-col items-center justify-center gap-3 text-center">
            <p className="text-sm text-red-600">{formOptionsError}</p>
            <Button type="button" variant="outline" onClick={() => void loadFormOptions()}>Tentar novamente</Button>
          </div>
        )}
        {formOptionsLoaded && !formOptionsLoading && (
          <LazyProjectForm
            clients={clients}
            managers={managers}
            onSubmit={handleCreate}
            onCancel={() => setModalOpen(false)}
          />
        )}
      </Modal>
    </div>
  )
}
