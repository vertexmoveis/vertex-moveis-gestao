import { HardHat, ReceiptText } from 'lucide-react'
import { formatDateOnly } from '@/lib/date-only'
import { BOLETO_PAYMENT_PAUSE_LABEL, CUSTOMER_SITE_PAUSE_LABEL, isEnvironmentCompleted } from '@/lib/production-pause'
import type { ProjectData } from '@/types'

export function ProductionPauseSummary({ project }: { project: ProjectData }) {
  const pauses = [
    { id: project.id, name: 'Projeto inteiro', pause: project.productionPause },
    ...(project.environments ?? [])
      .filter(environment => !isEnvironmentCompleted(environment.status))
      .map(environment => ({ id: environment.id, name: environment.name, pause: environment.productionPause })),
  ].filter(item => item.pause)
  if (!pauses.length) return null

  return (
    <div className="rounded-md bg-[var(--vertex-external-bg)] px-2 py-1.5 text-xs leading-4 text-[var(--vertex-external)]">
      <p className="flex items-center gap-1.5 font-semibold"><HardHat size={13} aria-hidden="true" /> {CUSTOMER_SITE_PAUSE_LABEL}</p>
      <ul className="mt-0.5 space-y-1">
        {pauses.map(({ id, name, pause }) => (
          <li key={id} className="break-words">
            <span className="font-medium">{name}</span>{pause?.note ? ` · ${pause.note}` : ''}
            {pause?.reviewDate ? <span className="block">Confirmar liberação em {formatDateOnly(pause.reviewDate)}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function BoletoPaymentPauseSummary({ note }: { note?: string | null }) {
  return (
    <div className="rounded-md bg-[var(--vertex-external-bg)] px-2 py-1.5 text-xs leading-4 text-[var(--vertex-external)]">
      <p className="flex items-center gap-1.5 font-semibold"><ReceiptText size={13} aria-hidden="true" /> {BOLETO_PAYMENT_PAUSE_LABEL}</p>
      {note && note !== BOLETO_PAYMENT_PAUSE_LABEL ? <p className="break-words">{note}</p> : null}
    </div>
  )
}
