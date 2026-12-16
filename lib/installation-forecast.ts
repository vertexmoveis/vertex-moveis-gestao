import type { Prisma } from '@prisma/client'

const forecastHeading = 'Previsão de montagem:'
const forecastPrefixes = [
  forecastHeading,
  'Montagem pendente. Previsão de início em ',
  'Montagem em agendamento.',
  'Montagem prevista para ',
]

export const installationForecastNotes = {
  where: {
    OR: forecastPrefixes.map((startsWith) => ({ content: { startsWith, mode: 'insensitive' } })),
  },
  orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  take: 1,
  select: { content: true },
} satisfies Prisma.Project$notesArgs

export function installationForecastFromNote(content?: string | null) {
  const text = content?.trim()
  if (!text) return null

  const normalized = text.toLocaleLowerCase('pt-BR')
  const prefix = forecastPrefixes.find((candidate) => normalized.startsWith(candidate.toLocaleLowerCase('pt-BR')))
  if (!prefix) return null

  return (prefix === forecastHeading ? text.slice(prefix.length).trim() : text) || null
}
