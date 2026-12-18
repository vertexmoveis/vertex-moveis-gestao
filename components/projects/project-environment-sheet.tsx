'use client'

import { FileText, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input, Textarea } from '@/components/ui/input'
import {
  createProjectEnvironmentSheet,
  ENVIRONMENT_SHEET_LIMITS as limits,
  HANDLE_TYPES,
  SLIDE_TYPES,
  type ProjectEnvironmentSheet,
} from '@/lib/project-environment-sheet'

type Exterior = ProjectEnvironmentSheet['exterior'][0]
type SlideType = NonNullable<ProjectEnvironmentSheet['slides']['type']>
type HandleType = ProjectEnvironmentSheet['handles']['types'][number]
type SheetResponse = { sheet?: ProjectEnvironmentSheet | null; error?: string }

const slideOptions = Object.entries(SLIDE_TYPES) as [SlideType, string][]
const handleOptions = Object.entries(HANDLE_TYPES) as [HandleType, string][]
const groupClass = 'min-w-0 space-y-3 rounded-lg border border-[var(--vertex-divider)] p-3 sm:p-4'
const legendClass = 'px-1 text-sm font-semibold text-[#121212]'
const optionClass = 'inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-[var(--vertex-control-border)] px-2.5 text-sm has-[:checked]:border-[var(--vertex-action)] has-[:checked]:bg-orange-50 has-[:checked]:font-medium'
const controlClass = 'size-4 shrink-0 accent-[var(--vertex-action)] focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)] focus-visible:ring-offset-1'

function RadioChoice({ name, label, checked, onChange }: {
  name: string
  label: string
  checked: boolean
  onChange: () => void
}) {
  return (
    <label className={optionClass}>
      <input type="radio" name={name} checked={checked} onChange={onChange} className={controlClass} />
      {label}
    </label>
  )
}

export function ProjectEnvironmentSheetDialog({ projectId, environmentId, name, canWrite, onClose }: {
  projectId: string
  environmentId: string
  name: string
  canWrite: boolean
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const headingId = useId()
  const formId = useId()
  const [draft, setDraft] = useState<ProjectEnvironmentSheet | null>(null)
  const [savedSheet, setSavedSheet] = useState<ProjectEnvironmentSheet | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [hasStoredSheet, setHasStoredSheet] = useState(false)
  const finishesRef = useRef<HTMLElement>(null)
  const hardwareRef = useRef<HTMLElement>(null)
  const notesRef = useRef<HTMLElement>(null)
  const endpoint = '/api/projects/' + encodeURIComponent(projectId) + '/environments/' + encodeURIComponent(environmentId) + '/sheet'
  const dirty = JSON.stringify(draft) !== JSON.stringify(savedSheet)

  useEffect(() => {
    const dialog = dialogRef.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])

  useEffect(() => {
    const controller = new AbortController()

    async function load() {
      try {
        const response = await fetch(endpoint, { cache: 'no-store', signal: controller.signal })
        const data = await response.json().catch(() => null) as SheetResponse | null
        if (!response.ok || data?.sheet === undefined) {
          throw new Error(data?.error || 'Não foi possível carregar a ficha.')
        }
        if (controller.signal.aborted) return
        const sheet = data.sheet ?? createProjectEnvironmentSheet()
        setDraft(sheet)
        setSavedSheet(sheet)
        setHasStoredSheet(Boolean(data.sheet))
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error && cause.message !== 'Failed to fetch'
            ? cause.message
            : 'Não foi possível carregar a ficha. Tente novamente.')
        }
      }
    }

    void load()
    return () => controller.abort()
  }, [endpoint, loadAttempt])

  function change<Key extends keyof ProjectEnvironmentSheet>(key: Key, value: ProjectEnvironmentSheet[Key]) {
    setDraft(current => current && { ...current, [key]: value })
    setSaved(false)
  }

  function changeExterior(index: 0 | 1, key: keyof Exterior, value: string) {
    setDraft(current => {
      if (!current) return current
      const exterior: ProjectEnvironmentSheet['exterior'] = [...current.exterior]
      exterior[index] = { ...exterior[index], [key]: value }
      return { ...current, exterior }
    })
    setSaved(false)
  }

  function close() {
    if (saving || (dirty && !window.confirm('Fechar a ficha e descartar as alterações desta edição?'))) return
    dialogRef.current?.close()
    onClose()
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft || !canWrite || saving || !dirty) return
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      const response = await fetch(endpoint, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      })
      const data = await response.json().catch(() => null) as SheetResponse | null
      if (!response.ok || !data?.sheet) {
        throw new Error(data?.error || 'Não foi possível salvar a ficha.')
      }
      setDraft(data.sheet)
      setSavedSheet(data.sheet)
      setHasStoredSheet(true)
      setSaved(true)
    } catch (cause) {
      setError(cause instanceof Error && cause.message !== 'Failed to fetch'
        ? cause.message
        : 'Não foi possível salvar a ficha. Tente novamente.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      onCancel={event => { event.preventDefault(); close() }}
      className="m-auto w-[calc(100%-1rem)] max-w-4xl max-h-[calc(100dvh-1rem)] rounded-xl border border-[var(--vertex-divider)] bg-white p-0 text-[var(--vertex-text)] shadow-xl backdrop:bg-black/45"
    >
      <div className="flex max-h-[calc(100dvh-1rem-2px)] flex-col">
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[#E5E5E5] p-4 sm:px-6">
          <div className="min-w-0">
            <h2 id={headingId} className="break-words text-lg font-semibold">Ficha do ambiente · {name}</h2>
            {draft && <p className="mt-1 text-xs text-[var(--vertex-muted)]">{hasStoredSheet ? 'Ficha cadastrada' : 'Ficha ainda não preenchida'}</p>}
          </div>
          <Button type="button" variant="ghost" size="sm" className="size-11 shrink-0 p-0" aria-label="Fechar ficha" disabled={saving} onClick={close}>
            <X size={18} aria-hidden="true" />
          </Button>
        </div>
        {draft && (
          <nav aria-label="Seções da ficha" className="flex flex-wrap gap-1 border-b border-[var(--vertex-divider)] px-3 sm:px-5">
            <Button type="button" variant="ghost" className="min-h-11 px-2" onClick={() => finishesRef.current?.scrollIntoView()}>Acabamentos</Button>
            <Button type="button" variant="ghost" className="min-h-11 px-2" onClick={() => hardwareRef.current?.scrollIntoView()}>Ferragens</Button>
            <Button type="button" variant="ghost" className="min-h-11 px-2" onClick={() => notesRef.current?.scrollIntoView()}>LED e notas</Button>
          </nav>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6">
          {!draft ? (
            error ? (
              <div className="space-y-3">
                <p role="alert" className="text-sm text-red-700">{error}</p>
                <Button type="button" variant="outline" onClick={() => { setError(''); setLoadAttempt(attempt => attempt + 1) }}>
                  Tentar novamente
                </Button>
              </div>
            ) : <p role="status" className="text-sm text-[#595959]">Carregando ficha…</p>
          ) : (
            <form id={formId} onSubmit={save} aria-label="Escolhas do ambiente" aria-busy={saving}>
              <fieldset disabled={!canWrite || saving} className="min-w-0 space-y-5">
                <section ref={finishesRef} aria-label="Acabamentos" className="space-y-3">
                  <h3 className="text-base font-semibold">Acabamentos</h3>
                  <div className="grid items-start gap-3 sm:grid-cols-2">
                    <Input label="Data do atendimento" type="date" value={draft.date} onChange={event => change('date', event.target.value)} />
                    <p className="space-y-1 rounded-lg bg-[#F5F5F5] px-3 py-2 text-sm">
                      <strong className="block font-medium">Acabamento interno</strong>
                      <span className="block text-[#595959]">Padrão da marcenaria</span>
                    </p>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    {([0, 1] as const).map(index => (
                      <fieldset key={index} className={groupClass}>
                        <legend className={legendClass}>{index === 0 ? 'Acabamento externo 1' : 'Acabamento externo 2 (se houver)'}</legend>
                        <Input label="Cor / padrão" value={draft.exterior[index].color} maxLength={limits.text} onChange={event => changeExterior(index, 'color', event.target.value)} />
                        <Input label="Material / acabamento" value={draft.exterior[index].material} maxLength={limits.text} onChange={event => changeExterior(index, 'material', event.target.value)} />
                        <Input label="Onde vai neste ambiente" value={draft.exterior[index].location} maxLength={limits.location} onChange={event => changeExterior(index, 'location', event.target.value)} />
                        <Input label="Referência da amostra" value={draft.exterior[index].sample} maxLength={limits.text} onChange={event => changeExterior(index, 'sample', event.target.value)} />
                      </fieldset>
                    ))}
                  </div>
                </section>
                <section ref={hardwareRef} aria-label="Ferragens" className="space-y-3">
                  <h3 className="text-base font-semibold">Ferragens</h3>
                  <div className="grid gap-3 md:grid-cols-2">
                    <fieldset className={groupClass}>
                      <legend className={legendClass}>Corrediças</legend>
                      <fieldset className="flex flex-wrap gap-2">
                        <legend className="mb-1.5 text-sm font-medium">Modelo</legend>
                        {slideOptions.map(([value, label]) => (
                          <RadioChoice key={value} name="slide-type" label={label} checked={draft.slides.type === value}
                            onChange={() => change('slides', { ...draft.slides, type: value })} />
                        ))}
                        <RadioChoice name="slide-type" label="A definir" checked={draft.slides.type === null}
                          onChange={() => change('slides', { ...draft.slides, type: null })} />
                      </fieldset>
                      {draft.slides.type === 'OTHER' && (
                        <Input label="Outro modelo de corrediça" value={draft.slides.otherType} maxLength={limits.text}
                          onChange={event => change('slides', { ...draft.slides, otherType: event.target.value })} />
                      )}
                      <fieldset className="flex flex-wrap gap-2">
                        <legend className="mb-1.5 text-sm font-medium">Amortecedor</legend>
                        <RadioChoice name="slide-damping" label="Com amortecedor" checked={draft.slides.damping === true}
                          onChange={() => change('slides', { ...draft.slides, damping: true })} />
                        <RadioChoice name="slide-damping" label="Sem amortecedor" checked={draft.slides.damping === false}
                          onChange={() => change('slides', { ...draft.slides, damping: false })} />
                        <RadioChoice name="slide-damping" label="A definir" checked={draft.slides.damping === null}
                          onChange={() => change('slides', { ...draft.slides, damping: null })} />
                      </fieldset>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Input label="Gaveta ou módulo" value={draft.slides.location} maxLength={limits.location}
                          onChange={event => change('slides', { ...draft.slides, location: event.target.value })} />
                        <Input label="Medida (opcional)" value={draft.slides.size} maxLength={limits.measure}
                          onChange={event => change('slides', { ...draft.slides, size: event.target.value })} />
                      </div>
                    </fieldset>
                    <fieldset className={groupClass}>
                      <legend className={legendClass}>Puxadores</legend>
                      <div className="flex flex-wrap gap-2">
                        {handleOptions.map(([value, label]) => (
                          <label key={value} className={optionClass}>
                            <input type="checkbox" className={controlClass} checked={draft.handles.types.includes(value)}
                              onChange={event => {
                                const types = event.target.checked
                                  ? [...draft.handles.types, value]
                                  : draft.handles.types.filter(type => type !== value)
                                change('handles', { ...draft.handles, types })
                              }} />
                            {label}
                          </label>
                        ))}
                      </div>
                      <Input label="Cor / medida" value={draft.handles.colorSize} maxLength={limits.text}
                        onChange={event => change('handles', { ...draft.handles, colorSize: event.target.value })} />
                      <Input label="Onde vão os puxadores" value={draft.handles.location} maxLength={limits.location}
                        onChange={event => change('handles', { ...draft.handles, location: event.target.value })} />
                    </fieldset>
                  </div>
                  <Input label="Outras ferragens (tipo / modelo)" value={draft.otherHardware} maxLength={limits.location}
                    onChange={event => change('otherHardware', event.target.value)} />
                </section>
                <section ref={notesRef} aria-label="LED e observações" className="space-y-3">
                  <h3 className="text-base font-semibold">LED e observações</h3>
                  <fieldset className={groupClass}>
                    <legend className={legendClass}>LED frio</legend>
                    <div className="flex flex-wrap gap-2">
                      <RadioChoice name="led" label="Sim" checked={draft.led.enabled === true}
                        onChange={() => change('led', { ...draft.led, enabled: true })} />
                      <RadioChoice name="led" label="Não" checked={draft.led.enabled === false}
                        onChange={() => change('led', { ...draft.led, enabled: false })} />
                      <RadioChoice name="led" label="A definir" checked={draft.led.enabled === null}
                        onChange={() => change('led', { ...draft.led, enabled: null })} />
                    </div>
                    <Input label="Onde vai o LED" value={draft.led.location} maxLength={limits.location} disabled={draft.led.enabled === false}
                      onChange={event => change('led', { ...draft.led, location: event.target.value })} />
                  </fieldset>
                  <Textarea label="Observações / outras escolhas" value={draft.notes} maxLength={limits.notes}
                    onChange={event => change('notes', event.target.value)} />
                </section>
              </fieldset>
            </form>
          )}
        </div>
        {draft && (
          <div className="shrink-0 space-y-2 border-t border-[#E5E5E5] px-4 py-3 sm:px-6">
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            {saved && <p role="status" className="text-sm font-medium text-green-800">Ficha salva.</p>}
            {dirty && !saving && !error && <p className="text-xs text-[#595959]">Salve as alterações para imprimir a ficha atualizada.</p>}
            <div className="flex flex-wrap justify-end gap-2">
              {dirty || saving ? (
                <Button type="button" variant="outline" disabled>
                  <FileText size={16} aria-hidden="true" /> Imprimir ficha (PDF)
                </Button>
              ) : (
                <a href={endpoint + '?format=pdf'} target="_blank" rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[var(--vertex-control-border)] bg-white px-4 text-sm font-medium text-[#121212] hover:bg-[#F5F5F5] focus-visible:outline-2 focus-visible:outline-offset-2">
                  <FileText size={16} aria-hidden="true" /> Imprimir ficha (PDF)
                </a>
              )}
              {canWrite && (
                <Button type="submit" form={formId} disabled={!dirty} loading={saving}
                  className="min-h-11">
                  {saving ? 'Salvando…' : 'Salvar ficha'}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </dialog>
  )
}
