'use client'

import { useCallback, useEffect, useState } from 'react'
import { Download, ShieldCheck } from 'lucide-react'
import { useSession } from 'next-auth/react'
import { Button } from '@/components/ui/button'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Select, Textarea } from '@/components/ui/input'
import { formatDate } from '@/lib/utils'

type PrivacyRequest = {
  id: string
  type: 'EXPORT' | 'CORRECTION' | 'ANONYMIZE' | 'DELETE'
  status: 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'REJECTED'
  notes: string
  createdAt: string
  createdBy: { name: string }
}

const TYPE_LABELS = { EXPORT: 'Exportação', CORRECTION: 'Correção', ANONYMIZE: 'Anonimização', DELETE: 'Exclusão' } as const
const STATUS_LABELS = { OPEN: 'Aberta', IN_PROGRESS: 'Em análise', COMPLETED: 'Concluída', REJECTED: 'Recusada' } as const
const REQUEST_TYPE_OPTIONS = [
  { value: 'CORRECTION', label: 'Correção de dados' },
  { value: 'EXPORT', label: 'Exportação de dados' },
  { value: 'ANONYMIZE', label: 'Anonimização de dados' },
  { value: 'DELETE', label: 'Exclusão de dados' },
]

export function ClientPrivacyCard({ clientId }: { clientId: string }) {
  const { data: session } = useSession()
  const role = (session?.user as { role?: string } | undefined)?.role
  const canCreateRequest = role === 'ADMIN' || role === 'MANAGER'
  const [requests, setRequests] = useState<PrivacyRequest[]>([])
  const [type, setType] = useState<PrivacyRequest['type']>('CORRECTION')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [loadError, setLoadError] = useState('')

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(`/api/clients/${clientId}/privacy`, { cache: 'no-store', signal })
      if (!response.ok) throw new Error('Falha ao consultar solicitações.')
      const payload: PrivacyRequest[] = await response.json()
      if (signal?.aborted) return
      setRequests(payload)
      setLoadError('')
    } catch {
      if (!signal?.aborted) setLoadError('Não foi possível carregar as solicitações.')
    }
  }, [clientId])
  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => void load(controller.signal), 0)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [load])

  const create = async () => {
    if (notes.trim().length < 3) return setMessage('Explique brevemente a solicitação.')
    setBusy(true)
    setMessage('')
    try {
      const response = await fetch(`/api/clients/${clientId}/privacy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, notes }),
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok) return setMessage(payload?.error || 'Não foi possível registrar a solicitação.')
      setNotes('')
      setMessage('Solicitação registrada para análise.')
      await load()
    } catch {
      setMessage('Não foi possível registrar a solicitação.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader><h3 className="flex items-center gap-2 text-xs font-semibold uppercase text-[#777]"><ShieldCheck size={15} className="text-[#FF6B00]" /> Privacidade e dados</h3></CardHeader>
      <CardBody className="space-y-3">
        {role === 'ADMIN' && (
          <a href={`/api/clients/${clientId}/privacy?export=1`} className="inline-flex h-9 w-full items-center justify-center gap-2 border border-[#D9D9D9] px-3 text-xs font-semibold hover:bg-[#F7F7F7]"><Download size={14} aria-hidden="true" /> Baixar dados do cliente</a>
        )}
        {canCreateRequest && (
          <>
            <Select label="Tipo de solicitação" options={REQUEST_TYPE_OPTIONS} value={type} disabled={busy}
              onChange={(event) => setType(event.target.value as PrivacyRequest['type'])} />
            <Textarea label="Motivo" rows={2} maxLength={1000} value={notes} disabled={busy} onChange={(event) => setNotes(event.target.value)} />
            <Button type="button" size="sm" className="w-full" loading={busy} onClick={() => void create()}>Registrar solicitação</Button>
          </>
        )}
        {message ? <p role="status" className="text-xs text-[#666]">{message}</p> : null}
        {loadError ? (
          <div className="space-y-1.5">
            <p role="alert" className="text-xs text-red-700">{loadError}</p>
            <Button type="button" size="sm" variant="outline" onClick={() => void load()}>Tentar novamente</Button>
          </div>
        ) : null}
        {requests.length > 0 ? <div className="divide-y divide-[#EEE] border-t border-[#EEE] pt-1">{requests.slice(0, 5).map((request) => <div key={request.id} className="py-2"><div className="flex items-center justify-between gap-2 text-xs"><strong>{TYPE_LABELS[request.type]}</strong><span className="text-[#FF6B00]">{STATUS_LABELS[request.status]}</span></div><p className="mt-1 text-[10px] text-[#888]">{formatDate(request.createdAt)} · {request.createdBy.name}</p></div>)}</div> : null}
      </CardBody>
    </Card>
  )
}
