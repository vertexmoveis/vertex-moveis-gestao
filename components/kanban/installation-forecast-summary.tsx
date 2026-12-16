import { CalendarClock } from 'lucide-react'

export function InstallationForecastSummary({ forecast }: { forecast?: string | null }) {
  if (!forecast) return null

  return (
    <div className="rounded-md border border-violet-100 bg-violet-50 px-2 py-1.5 text-xs leading-4 text-violet-950">
      <p className="flex items-center gap-1.5 font-semibold">
        <CalendarClock size={14} aria-hidden="true" className="shrink-0" />
        Previsão de montagem
      </p>
      <p className="mt-1 whitespace-pre-line break-words">{forecast}</p>
    </div>
  )
}
