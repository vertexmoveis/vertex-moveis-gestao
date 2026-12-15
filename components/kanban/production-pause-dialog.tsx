'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { CUSTOMER_SITE_PAUSE_LABEL, isEnvironmentCompleted } from '@/lib/production-pause'
import type { ProductionPauseData, ProjectData } from '@/types'

const WHOLE_PROJECT = 'project'

export function ProductionPauseDialog({ project, onClose, onSaved }: {
  project: ProjectData
  onClose: () => void
  onSaved: (environmentId: string | null, pause: ProductionPauseData | null) => void
}) {
  const environments = (project.environments ?? []).filter(environment =>
    environment.productionPause || !isEnvironmentCompleted(environment.status),
  )
  const existing = environments.filter(environment => environment.productionPause)
  const initialScope = project.productionPause || environments.length === 0 ? WHOLE_PROJECT
    : existing.length === 1 ? existing[0].id
    : environments.length === 1 ? environments[0].id : ''
  const pauseFor = (scope: string) => scope === WHOLE_PROJECT ? project.productionPause
    : environments.find(environment => environment.id === scope)?.productionPause

  const [scope, setScope] = useState(initialScope)
  const [note, setNote] = useState(pauseFor(initialScope)?.note ?? '')
  const [reviewDate, setReviewDate] = useState(pauseFor(initialScope)?.reviewDate ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = Boolean(pauseFor(scope))

  async function save(resume = false) {
    if (!scope || busy) return
    setBusy(true)
    setError('')
    const environmentId = scope === WHOLE_PROJECT ? null : scope
    try {
      const response = await fetch(`/api/projects/${project.id}/production-pause`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ environmentId, pause: resume ? null : { note: note.trim() || null, reviewDate: reviewDate || null } }),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || 'Não foi possível salvar a pausa.')
      onSaved(environmentId, payload.productionPause)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Não foi possível salvar a pausa.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open title={CUSTOMER_SITE_PAUSE_LABEL} onClose={() => { if (!busy) onClose() }}>
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); void save() }}>
        <p className="text-sm text-[#555]">{project.name}</p>
        <label className="block text-sm font-medium">
          Aplicar pausa em
          <select
            required
            autoFocus
            disabled={busy}
            value={scope}
            onChange={event => {
              const next = event.target.value
              setScope(next)
              setNote(pauseFor(next)?.note ?? '')
              setReviewDate(pauseFor(next)?.reviewDate ?? '')
              setError('')
            }}
            className="mt-1 block min-h-10 w-full rounded-md border border-[#D9D9D9] bg-white px-2"
          >
            <option value="" disabled>Selecione o ambiente ou o projeto inteiro</option>
            {environments.map(environment => (
              <option key={environment.id} value={environment.id}>
                {environment.name}{environment.productionPause ? ' — em pausa' : ''}
              </option>
            ))}
            <option value={WHOLE_PROJECT}>Projeto inteiro{project.productionPause ? ' — em pausa' : ''}</option>
          </select>
        </label>
        <label className="block text-sm font-medium">
          Observação (opcional)
          <textarea
            disabled={busy}
            maxLength={500}
            rows={3}
            value={note}
            onChange={event => setNote(event.target.value)}
            placeholder="Ex.: retomar a medição assim que o local estiver liberado."
            className="mt-1 block w-full rounded-md border border-[#D9D9D9] p-2"
          />
        </label>
        <label className="block text-sm font-medium">
          Confirmar liberação em (opcional)
          <input
            type="date"
            disabled={busy}
            value={reviewDate}
            onChange={event => setReviewDate(event.target.value)}
            className="mt-1 block min-h-10 w-full rounded-md border border-[#D9D9D9] bg-white px-2"
          />
        </label>
        {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
        <div className="flex flex-wrap justify-end gap-2">
          {active ? <Button type="button" variant="outline" disabled={busy} onClick={() => void save(true)}>Retomar</Button> : null}
          <Button type="submit" disabled={!scope || busy}>{busy ? 'Salvando…' : active ? 'Salvar pausa' : 'Registrar pausa'}</Button>
        </div>
      </form>
    </Modal>
  )
}
