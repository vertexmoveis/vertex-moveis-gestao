'use client'

import { CUSTOMER_SITE_PAUSE_LABEL, isEnvironmentCompleted } from '@/lib/production-pause'
import { formatDateOnly } from '@/lib/date-only'

import { useState } from 'react'
import { FileText, Pencil, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ProjectEnvironmentSheetDialog } from '@/components/projects/project-environment-sheet'
import { PRODUCTION_STAGE_DESCRIPTIONS, PRODUCTION_STAGE_FLOW, PRODUCTION_STAGE_LABELS, type ProductionStage, type ProjectEnvironmentData } from '@/types'
import { environmentWorkflowLabel, environmentWorkflowTone, getEnvironmentWorkflowStage } from '@/lib/environment-workflow'

export function ProjectEnvironmentWorkflow({ projectId, environments, canWrite, onUpdated }: {
  projectId: string; environments: ProjectEnvironmentData[]; canWrite: boolean; onUpdated: (environment: ProjectEnvironmentData) => void
}) {
  const [pending, setPending] = useState<Set<string>>(() => new Set())
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [newName, setNewName] = useState('')
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState('')
  const [editingName, setEditingName] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const [sheetEnvironmentId, setSheetEnvironmentId] = useState<string | null>(null)
  const sheetEnvironment = environments.find(environment => environment.id === sheetEnvironmentId)
  async function add() {
    if (!canWrite || adding || !newName.trim()) return
    setAdding(true); setAddError('')
    try {
      const response = await fetch(`/api/projects/${projectId}/environments`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: newName.trim() }) })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.error || 'Não foi possível adicionar o ambiente.')
      onUpdated(data); setNewName('')
    } catch (error) { setAddError(error instanceof Error ? error.message : 'Não foi possível adicionar o ambiente.') }
    finally { setAdding(false) }
  }
  async function update(environment: ProjectEnvironmentData, dataToSave: { workflowStage?: ProductionStage; name?: string }) {
    if (!canWrite || pending.has(environment.id) || (dataToSave.workflowStage && getEnvironmentWorkflowStage(environment) === dataToSave.workflowStage)) return
    setPending(current => new Set(current).add(environment.id))
    setErrors(current => ({ ...current, [environment.id]: '' }))
    try {
      const response = await fetch(`/api/projects/${projectId}/environments/${environment.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dataToSave) })
      const data = await response.json().catch(() => null)
      if (!response.ok || data?.id !== environment.id) throw new Error(data?.error || 'Não foi possível atualizar este ambiente.')
      onUpdated(data)
      if (dataToSave.name !== undefined) setEditingName(null)
    } catch (error) { setErrors(current => ({ ...current, [environment.id]: error instanceof Error ? error.message : 'Não foi possível atualizar este ambiente.' })) }
    finally { setPending(current => { const next = new Set(current); next.delete(environment.id); return next }) }
  }
  return (
    <section id="ambientes" aria-label="Etapas dos ambientes" className="scroll-mt-4 overflow-hidden rounded-xl border border-[var(--vertex-divider)] bg-white">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--vertex-divider)] p-4 sm:px-6">
        <div>
          <h2 className="text-lg font-semibold">Ambientes</h2>
          <p className="mt-1 text-sm text-[var(--vertex-muted)]">{environments.length} {environments.length === 1 ? 'ambiente' : 'ambientes'} no projeto</p>
        </div>
        {canWrite && (
          <form className="flex w-full flex-wrap items-end gap-2 sm:w-auto" onSubmit={event => { event.preventDefault(); void add() }}>
            <label className="min-w-[9rem] flex-1 text-xs font-medium text-[var(--vertex-muted)]">
              Novo ambiente
              <input value={newName} onChange={event => setNewName(event.target.value)} maxLength={120} placeholder="Ex.: Cozinha" disabled={adding} className="mt-1 block min-h-11 w-full rounded-lg border border-[var(--vertex-control-border)] px-3 text-sm" />
            </label>
            <Button type="submit" variant="outline" disabled={!newName.trim()} loading={adding} className="min-h-11">Adicionar ambiente</Button>
          </form>
        )}
      </div>
      {addError && <p role="alert" className="m-4 text-sm text-[var(--vertex-danger)]">{addError}</p>}
      {environments.length === 0 ? (
        <p className="p-5 text-sm text-[var(--vertex-muted)]">Nenhum ambiente cadastrado.</p>
      ) : (
        <div className="divide-y divide-[var(--vertex-divider)]">
          {environments.map(environment => {
            const stage = getEnvironmentWorkflowStage(environment)
            const printUrl = '/api/projects/' + encodeURIComponent(projectId) + '/environments/' + encodeURIComponent(environment.id) + '/sheet?format=pdf'
            return (
              <article key={environment.id} aria-label={`Ambiente ${environment.name}`} aria-busy={pending.has(environment.id)} className="grid min-w-0 items-start gap-3 p-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(11rem,0.8fr)_auto]">
                <div className="min-w-0">
                  <h3 className="break-words text-base font-semibold">{environment.name}</h3>
                  <span className={`mt-1 inline-block rounded-md px-2 py-1 text-xs font-medium ${environmentWorkflowTone(environment)}`}>{environmentWorkflowLabel(environment)}</span>
                  {stage && <p className="mt-1 text-xs leading-5 text-[var(--vertex-muted)]">{PRODUCTION_STAGE_DESCRIPTIONS[stage]}</p>}
                  {environment.productionPause && !isEnvironmentCompleted(environment.status) && (
                    <div className="mt-2 rounded-lg bg-[var(--vertex-external-bg)] px-3 py-2 text-xs text-[var(--vertex-external)]">
                      <p className="font-semibold">{CUSTOMER_SITE_PAUSE_LABEL}</p>
                      {environment.productionPause.note && <p className="break-words">{environment.productionPause.note}</p>}
                      {environment.productionPause.reviewDate && <p>Confirmar liberação em {formatDateOnly(environment.productionPause.reviewDate)}</p>}
                    </div>
                  )}
                  {editingName === environment.id && (
                    <form className="mt-3 space-y-2" onSubmit={event => { event.preventDefault(); void update(environment, { name: draftName.trim() }) }}>
                      <label className="block text-xs font-medium">
                        Nome do ambiente
                        <input value={draftName} onChange={event => setDraftName(event.target.value)} maxLength={120} className="mt-1 min-h-11 w-full rounded-lg border border-[var(--vertex-control-border)] px-3 text-sm" />
                      </label>
                      <div className="flex gap-2">
                        <Button type="submit" size="sm" disabled={!draftName.trim() || pending.has(environment.id)}>Salvar nome</Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setEditingName(null)}>Cancelar</Button>
                      </div>
                    </form>
                  )}
                </div>
                <div className="min-w-0">
                  {canWrite && (
                    <label className="block text-xs font-medium text-[var(--vertex-muted)]">
                      Etapa de {environment.name}
                      <select value={stage || ''} disabled={pending.has(environment.id)} onChange={event => void update(environment, { workflowStage: event.target.value as ProductionStage })} className="mt-1 block min-h-11 w-full rounded-lg border border-[var(--vertex-control-border)] bg-white px-3 text-sm text-[var(--vertex-text)]">
                        <option value="" disabled>Escolha a etapa deste ambiente</option>
                        {PRODUCTION_STAGE_FLOW.map(value => <option key={value} value={value}>{PRODUCTION_STAGE_LABELS[value]}</option>)}
                      </select>
                    </label>
                  )}
                  {pending.has(environment.id) && <p role="status" className="mt-1 text-xs text-[var(--vertex-action)]">Salvando…</p>}
                  {errors[environment.id] && <p role="alert" className="mt-1 text-xs text-[var(--vertex-danger)]">{errors[environment.id]}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-1 lg:justify-end lg:pt-4">
                  <Button type="button" variant="outline" className="min-h-11" aria-haspopup="dialog" onClick={() => setSheetEnvironmentId(environment.id)}>
                    <FileText size={15} aria-hidden="true" /> Ficha do ambiente
                  </Button>
                  <a href={printUrl} target="_blank" rel="noopener noreferrer" aria-label={`Imprimir ficha de ${environment.name} em PDF`} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-[var(--vertex-action)] hover:bg-[var(--vertex-surface-subtle)]">
                    <Printer size={15} aria-hidden="true" /> PDF
                  </a>
                  {canWrite && editingName !== environment.id && (
                    <Button type="button" variant="ghost" className="min-h-11 px-2" aria-label={`Renomear ${environment.name}`} onClick={() => { setEditingName(environment.id); setDraftName(environment.name) }}>
                      <Pencil size={15} aria-hidden="true" />
                    </Button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}
      {sheetEnvironment && (
        <ProjectEnvironmentSheetDialog key={sheetEnvironment.id} projectId={projectId} environmentId={sheetEnvironment.id}
          name={sheetEnvironment.name} canWrite={canWrite} onClose={() => setSheetEnvironmentId(null)} />
      )}
    </section>
  )
}
