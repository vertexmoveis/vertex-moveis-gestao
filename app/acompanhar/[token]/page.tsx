import type { Metadata } from 'next'
import Image from 'next/image'
import { notFound } from 'next/navigation'
import { ArrowDown, Armchair, CalendarDays, Check, CheckCircle2, ChevronDown, Hammer, Layers3, MapPin, PencilRuler, ShieldCheck, Truck } from 'lucide-react'
import { prisma } from '@/lib/db'
import { formatDateOnly } from '@/lib/date-only'
import { deliveryForecastMonthLabel } from '@/lib/delivery-forecast'
import { environmentWorkflowLabel, environmentWorkflowTone, getEnvironmentWorkflowStage } from '@/lib/environment-workflow'
import { hashProjectPortalToken } from '@/lib/project-portal'
import { getPublicProjectPhaseIndex, summarizePublicProjectProgress } from '@/lib/project-portal-progress'
import { PublicInstallationActions } from '@/components/projects/public-installation-actions'
import { PublicProjectSupport } from '@/components/projects/public-project-support'
import { canOpenPublicWarranty, warrantyDeadline } from '@/lib/project-portal-support'
import {
  normalizeProductionStage,
  PRODUCTION_STAGE_FLOW,
  PRODUCTION_STAGE_DESCRIPTIONS,
  PRODUCTION_STAGE_LABELS,
  type ProductionStage,
} from '@/types'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Acompanhe seu projeto | Vertex Móveis',
  robots: { index: false, follow: false },
}

const phases = [
  {
    label: 'Projeto',
    icon: PencilRuler,
    image: '/portal/projeto.webp',
    alt: 'Mãos digitando em um notebook com o desenho de uma cozinha planejada',
  },
  {
    label: 'Fabricação',
    icon: Hammer,
    image: '/portal/fabricacao.webp',
    alt: 'Marceneiro montando a estrutura de um armário na bancada',
  },
  {
    label: 'Entrega e instalação',
    icon: Truck,
    image: '/portal/instalacao.webp',
    alt: 'Instalador ajustando a dobradiça de um armário',
  },
  {
    label: 'Concluído',
    icon: CheckCircle2,
    image: '/portal/concluido.webp',
    alt: 'Cozinha com armários de madeira e frentes claras já instalados',
  },
] as const

const stepAppearance = {
  complete: {
    label: 'Concluída',
    marker: 'border-[#CFE0C4] bg-[#EAF3E4] text-[#456239]',
    status: 'text-[#456239]',
    line: 'bg-[#B7CEA9]',
  },
  active: {
    label: 'Em andamento',
    marker: 'border-[#F0A573] bg-[#FFCAA4] text-[#70330E]',
    status: 'text-[#9F4515]',
    line: 'bg-[#DED8CD]',
  },
  next: {
    label: 'Próxima',
    marker: 'border-[#DED8CD] bg-[#F9F7F2] text-[#61594D]',
    status: 'text-[#61594D]',
    line: 'bg-[#DED8CD]',
  },
  occupied: {
    label: 'Com ambientes',
    marker: 'border-[#E8D5B9] bg-[#F7EDDF] text-[#664C35]',
    status: 'text-[#664C35]',
    line: 'bg-[#DED8CD]',
  },
  upcoming: {
    label: 'A seguir',
    marker: 'border-[#E7E2D9] bg-[#FBFAF7] text-[#766D60]',
    status: 'text-[#696257]',
    line: 'bg-[#DED8CD]',
  },
} as const

function getStepAppearance(index: number, currentIndex: number, projectFinished: boolean) {
  if (index < currentIndex || (index === currentIndex && projectFinished)) return 'complete'
  if (index === currentIndex) return 'active'
  return index === currentIndex + 1 ? 'next' : 'upcoming'
}

function getRoomStepAppearance(index: number, count: number, highlight: number | null, finalIndex: number) {
  if (count > 0 && index === finalIndex) return 'complete'
  if (index === highlight) return 'active'
  return count > 0 ? 'occupied' : 'upcoming'
}

function roomCount(count: number) {
  return `${count} ${count === 1 ? 'ambiente' : 'ambientes'}`
}

function safeStage(value: string): ProductionStage {
  return PRODUCTION_STAGE_FLOW.includes(value as ProductionStage)
    ? normalizeProductionStage(value as ProductionStage)
    : 'PENDING_START'
}

export default async function ProjectTrackingPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!token || token.length < 32 || token.length > 100) notFound()

  const access = await prisma.projectPortalAccess.findFirst({
    where: {
      tokenHash: hashProjectPortalToken(token),
      revokedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      project: { archivedAt: null },
    },
    include: {
      project: {
        select: {
          id: true,
          name: true,
          room: true,
          stage: true,
          deliveryDeadlineDate: true,
          deliveryForecastMonth: true,
          estimatedEndDate: true,
          actualEndDate: true,
          warrantyEndsAt: true,
          satisfactionRating: true,
          updatedAt: true,
          client: { select: { name: true } },
          environments: {
            orderBy: { position: 'asc' },
            select: { id: true, name: true, status: true, workflowStage: true, updatedAt: true },
          },
          installationSchedules: {
            where: { status: { in: ['SCHEDULED', 'CONFIRMED', 'ON_ROUTE', 'IN_PROGRESS'] } },
            orderBy: { scheduledStart: 'asc' },
            take: 1,
            select: { id: true, scheduledStart: true, status: true },
          },
          warrantyTickets: {
            orderBy: { openedAt: 'desc' },
            take: 10,
            select: { id: true, title: true, status: true, openedAt: true, resolution: true },
          },
        },
      },
    },
  })
  if (!access) notFound()

  await prisma.projectPortalAccess.update({
    where: { id: access.id },
    data: { lastViewedAt: new Date() },
  }).catch(() => undefined)

  const project = access.project
  const stage = safeStage(project.stage)
  const stageIndex = PRODUCTION_STAGE_FLOW.indexOf(stage)
  const projectFinished = stage === 'COMPLETED'
  const roomProgress = summarizePublicProjectProgress(project.environments, stage)
  const showRoomProgress = roomProgress.differsFromProject
  const majority = showRoomProgress ? roomProgress.majority : null
  const nextStage = showRoomProgress ? undefined : PRODUCTION_STAGE_FLOW[stageIndex + 1]
  const completedEnvironments = roomProgress.stageCounts.COMPLETED ?? 0
  const deadline = project.deliveryDeadlineDate || project.estimatedEndDate
  const installation = project.installationSchedules[0]
  const warrantyEnd = warrantyDeadline(project)
  const lastUpdated = new Date(Math.max(project.updatedAt.getTime(), ...project.environments.map(environment => environment.updatedAt.getTime())))
  const forecast = deliveryForecastMonthLabel(project.deliveryForecastMonth) || (deadline ? formatDateOnly(deadline) : 'A confirmar')
  const projectPhase = getPublicProjectPhaseIndex(stage)
  const highlightedPhase = showRoomProgress ? majority?.phaseIndex ?? null : projectPhase
  const highlightedStep = showRoomProgress
    ? (majority?.exactStage ? PRODUCTION_STAGE_FLOW.indexOf(majority.exactStage) : null)
    : stageIndex
  const phase = phases[(projectFinished ? projectPhase : highlightedPhase) ?? projectPhase]
  const PhaseIcon = phase.icon
  let summaryLabel = 'Etapa atual'
  let summaryTitle = projectFinished ? 'Projeto concluído' : PRODUCTION_STAGE_LABELS[stage]
  let summaryDescription = PRODUCTION_STAGE_DESCRIPTIONS[stage]

  if (showRoomProgress && !projectFinished) {
    summaryLabel = 'Andamento dos ambientes'
    summaryTitle = 'Ambientes em fases diferentes'
    summaryDescription = 'Confira quantos ambientes estão em cada fase.'

    if (majority) {
      const hasExactMajority = majority.exactStage !== null
      const inPhaseMajority = majority.inPhase * 2 > roomProgress.total
      const count = hasExactMajority ? majority.exactCount : inPhaseMajority ? majority.inPhase : majority.count
      const total = `${count} de ${roomCount(roomProgress.total)}`
      summaryLabel = count < roomProgress.total ? 'Avanço da maioria' : 'Andamento dos ambientes'
      if (majority.exactStage === 'COMPLETED') {
        summaryTitle = 'Ambientes concluídos'
      } else {
        summaryTitle = majority.exactStage ? PRODUCTION_STAGE_LABELS[majority.exactStage] : phase.label
      }
      if (hasExactMajority) {
        summaryDescription = `${total} nesta etapa.`
      } else if (inPhaseMajority) {
        summaryDescription = `${total} nesta fase.`
      } else {
        summaryDescription = `${total} já chegaram a esta fase.`
      }
    }
  }

  return (
    <main className="min-h-screen bg-[#F7F5F0] text-[#24231E]">
      <a href="#seu-projeto" className="skip-link">Ir para o acompanhamento</a>
      <header className="border-b border-[#E8E5DE] bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-5 sm:px-8 sm:py-6">
          <div className="flex items-center gap-3.5">
            <Image src="/vertex-symbol.png" alt="Vertex Móveis" width={54} height={38} priority className="h-auto w-10 sm:w-12" />
            <div>
              <p className="text-sm font-bold tracking-tight sm:text-base">Vertex Móveis</p>
              <p className="mt-0.5 text-[11px] text-[#73796C] sm:text-xs">Móveis planejados</p>
            </div>
          </div>
          <span className="flex items-center gap-2 rounded-full border border-[#E8E5DE] px-3 py-2 text-[11px] font-medium text-[#656C5F] sm:px-4 sm:text-xs"><ShieldCheck size={14} aria-hidden="true" /><span>Área do cliente</span></span>
        </div>
      </header>

      <div id="seu-projeto" className="mx-auto max-w-6xl scroll-mt-6 space-y-5 px-4 pb-8 pt-5 sm:space-y-6 sm:px-8 sm:pb-12 sm:pt-8">
        <section aria-label="Seu projeto" className="rounded-[28px] bg-[#25231E] p-5 text-white shadow-sm sm:p-8">
          <div className="grid items-center gap-5 md:grid-cols-[minmax(0,1.22fr)_minmax(0,1fr)] md:gap-8 lg:gap-12">
            <div className="min-w-0">
              <p className="break-words text-sm text-[#D8D0C3]">Olá, {project.client.name}</p>
              <h1 className="mt-2 break-words font-serif text-[clamp(2rem,4.6vw,3.5rem)] leading-[1.08] tracking-tight">{project.name}</h1>
              <div className="mt-5 flex items-start gap-3 border-t border-white/15 pt-4 sm:mt-6 sm:pt-5">
                <span className="mt-0.5 grid size-10 shrink-0 place-items-center rounded-xl bg-[#FF7B24]/15 text-[#FFBD8E]">
                  <PhaseIcon size={19} aria-hidden="true" />
                </span>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#FFBD8E]">{summaryLabel}</p>
                  <h2 className="mt-1 text-xl font-semibold leading-snug tracking-tight sm:text-2xl">
                    {summaryTitle}
                  </h2>
                  <p className="mt-1.5 max-w-md text-sm leading-5 text-[#DBD5CB]">{summaryDescription}</p>
                </div>
              </div>
            </div>
            <figure className="relative h-36 overflow-hidden rounded-2xl bg-[#574736] sm:h-48 md:h-52 lg:h-60">
              <Image src={phase.image} alt={phase.alt} fill unoptimized loading="eager" className="object-cover" />
              <figcaption className="absolute bottom-2.5 right-2.5 rounded-md bg-[#24231E]/90 px-2 py-1.5 text-[11px] leading-none text-white">Imagem ilustrativa</figcaption>
            </figure>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-4 border-t border-white/15 pt-4 sm:mt-6 sm:pt-5">
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <CalendarDays size={20} className="mt-0.5 shrink-0 text-[#FFBD8E]" aria-hidden="true" />
              <div>
                <p className="text-xs text-[#D8D0C3]">{project.actualEndDate ? 'Entrega realizada' : 'Previsão de entrega'}</p>
                <p className="mt-1 text-base font-semibold leading-snug text-white">
                  {project.actualEndDate ? formatDateOnly(project.actualEndDate) : forecast}
                </p>
              </div>
            </div>
            {project.environments.length > 0 ? (
              <a href="#ambientes" className="inline-flex min-h-11 w-full shrink-0 items-center justify-between gap-3 rounded-xl bg-[#FF8C3E] px-4 py-2.5 text-sm font-semibold text-[#28221A] transition-colors hover:bg-[#FFAA68] sm:w-auto">
                Ver meus ambientes<ArrowDown size={16} aria-hidden="true" />
              </a>
            ) : null}
          </div>
        </section>

        <section aria-labelledby="andamento-titulo" className="rounded-3xl border border-[#E8E5DE] bg-white p-5 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <h2 id="andamento-titulo" className="text-xl font-semibold tracking-tight">Andamento geral</h2>
            <p className="text-xs text-[#69645B]">Atualizado em {formatDateOnly(lastUpdated)}</p>
          </div>
          <ul className="mt-5 grid sm:grid-cols-4" aria-label="Fases do pedido">
            {phases.map((phase, index) => {
              const Icon = phase.icon
              const count = roomProgress.phaseCounts[index] ?? 0
              const state = showRoomProgress
                ? getRoomStepAppearance(index, count, highlightedPhase, phases.length - 1)
                : getStepAppearance(index, projectPhase, projectFinished)
              const appearance = stepAppearance[state]
              return (
                <li key={phase.label} aria-current={index === highlightedPhase ? 'step' : undefined} className="relative flex min-w-0 items-start gap-3 pb-3 last:pb-0 sm:block sm:pb-0 sm:pr-3 sm:last:pr-0">
                  {index < phases.length - 1 ? (
                    <span aria-hidden="true" className={`absolute bottom-0 left-[19px] top-10 w-0.5 sm:bottom-auto sm:left-12 sm:right-2 sm:top-[19px] sm:h-0.5 sm:w-auto ${appearance.line}`} />
                  ) : null}
                  <span aria-hidden="true" className={`relative grid size-10 shrink-0 place-items-center rounded-full border ${appearance.marker}`}>
                    {state === 'complete' ? <Check size={18} /> : <Icon size={18} />}
                  </span>
                  <div className={`min-w-0 flex-1 rounded-xl px-3 py-2 sm:mt-2 sm:px-2.5 ${state === 'active' ? 'bg-[#FFF1E5]' : ''}`}>
                    <p className="text-sm font-semibold leading-snug">{phase.label}</p>
                    <p className={`mt-0.5 text-xs font-medium ${appearance.status}`}>
                      {showRoomProgress ? roomCount(count) : state === 'next' ? 'Próxima fase' : appearance.label}
                    </p>
                  </div>
                </li>
              )
            })}
          </ul>
          {showRoomProgress && roomProgress.untracked > 0 ? (
            <p className="mt-3 text-xs text-[#696257]">
              {roomCount(roomProgress.untracked)} com {roomProgress.untracked === 1 ? 'etapa a definir' : 'etapas a definir'}
            </p>
          ) : null}
          <details className="group mt-5 rounded-2xl border border-[#EAE5DC] bg-[#FCFAF6]">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-3 py-3 text-sm font-semibold text-[#3E342A] hover:bg-[#F6F1E8] focus-visible:outline-offset-4 sm:px-4 [&::-webkit-details-marker]:hidden">
              <span className="min-w-0">
                <span className="block">Ver todas as etapas</span>
                {nextStage ? (
                  <span className="mt-1 block text-xs font-normal text-[#655C51]">
                    Próxima etapa · <strong className="font-semibold">{PRODUCTION_STAGE_LABELS[nextStage]}</strong>
                  </span>
                ) : showRoomProgress ? (
                  <span className="mt-1 block text-xs font-normal text-[#655C51]">Ambientes por etapa</span>
                ) : null}
              </span>
              <span className="grid size-8 shrink-0 place-items-center rounded-full border border-[#EAE5DC] bg-white">
                <ChevronDown size={16} aria-hidden="true" className="transition-transform group-open:rotate-180 motion-reduce:transition-none" />
              </span>
            </summary>
            <ol aria-label="Etapas detalhadas" className="mx-3 border-t border-[#EAE5DC] py-3 sm:mx-4">
              {PRODUCTION_STAGE_FLOW.map((flowStage, index) => {
                const count = roomProgress.stageCounts[flowStage] ?? 0
                const state = showRoomProgress
                  ? getRoomStepAppearance(index, count, highlightedStep, PRODUCTION_STAGE_FLOW.length - 1)
                  : getStepAppearance(index, stageIndex, projectFinished)
                const appearance = stepAppearance[state]
                const showStatus = showRoomProgress
                  ? count > 0
                  : state === 'active' || state === 'next' || (projectFinished && index === stageIndex)
                return (
                  <li key={flowStage} aria-current={index === highlightedStep ? 'step' : undefined} className="relative flex min-w-0 items-start gap-2.5 py-1">
                    {index < PRODUCTION_STAGE_FLOW.length - 1 ? (
                      <span aria-hidden="true" className={`absolute left-[13px] top-8 -bottom-1 w-0.5 ${appearance.line}`} />
                    ) : null}
                    <span aria-hidden="true" className={`relative grid size-7 shrink-0 place-items-center rounded-full border ${appearance.marker}`}>
                      {state === 'complete' ? <Check size={14} /> : <span className={`size-2 rounded-full border border-current ${state === 'active' ? 'bg-current' : ''}`} />}
                    </span>
                    <div className={`flex min-h-7 min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-lg px-2 py-1 text-sm sm:px-3 ${state === 'active' ? 'bg-[#FFE6D4] font-semibold text-[#65301A]' : 'text-[#4F463B]'}`}>
                      <span>{PRODUCTION_STAGE_LABELS[flowStage]}</span>
                      <span className={showStatus ? `text-xs font-semibold ${appearance.status}` : 'sr-only'}>
                        {showRoomProgress ? roomCount(count) : state === 'active' ? 'Atual' : appearance.label}
                      </span>
                    </div>
                  </li>
                )
              })}
            </ol>
          </details>
        </section>

        {installation ? (
          <section className="rounded-3xl border border-[#DCE7D4] bg-[#F8FBF5] p-5 sm:p-8">
            <div className="flex items-start gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#E8F1E0] text-[#587443]"><MapPin size={20} aria-hidden="true" /></span>
              <div>
                <h2 className="text-lg font-semibold tracking-tight">Instalação agendada</h2>
                <p className="mt-2 text-sm text-[#555]">
                  {new Intl.DateTimeFormat('pt-BR', {
                    dateStyle: 'full',
                    timeStyle: 'short',
                    timeZone: 'America/Sao_Paulo',
                  }).format(installation.scheduledStart)}
                </p>
              </div>
            </div>
            <PublicInstallationActions token={token} status={installation.status} />
          </section>
        ) : null}

        {project.environments.length > 0 ? (
          <section id="ambientes" aria-labelledby="ambientes-titulo" className="scroll-mt-6 rounded-3xl border border-[#E8E5DE] bg-white p-5 sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <h2 id="ambientes-titulo" className="text-xl font-semibold tracking-tight">Ambientes</h2>
              <span className="inline-flex items-center gap-2 rounded-full bg-[#F4F3EE] px-3 py-2 text-xs font-medium text-[#59624F]">
                <Layers3 size={14} aria-hidden="true" />{completedEnvironments} de {project.environments.length} {project.environments.length === 1 ? 'ambiente concluído' : 'ambientes concluídos'}
              </span>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {project.environments.map(environment => {
                const roomStage = getEnvironmentWorkflowStage(environment)
                return (
                  <article key={environment.id} className="flex min-w-0 items-start gap-3 rounded-2xl border border-[#EAE7E0] bg-[#FBFAF7] p-3.5 sm:p-4">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-[#E8E5DE] bg-white text-[#656F59]">
                      <Armchair size={17} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="break-words text-sm font-semibold leading-5">{environment.name}</h3>
                      <span className={`mt-2 inline-flex max-w-full items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold ${environmentWorkflowTone(environment)}`}>{roomStage === 'COMPLETED' ? <Check size={13} className="shrink-0" aria-hidden="true" /> : <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-70" />}{environmentWorkflowLabel(environment)}</span>
                      <p className="mt-2 text-xs leading-5 text-[#666E60]">{roomStage ? PRODUCTION_STAGE_DESCRIPTIONS[roomStage] : 'A equipe vai informar a etapa deste ambiente por aqui.'}</p>
                    </div>
                  </article>
                )
              })}
            </div>
          </section>
        ) : null}

        <PublicProjectSupport
          token={token}
          canOpenWarranty={canOpenPublicWarranty(project)}
          warrantyLabel={warrantyEnd ? `Garantia até ${formatDateOnly(warrantyEnd)}` : null}
          tickets={project.warrantyTickets.map((ticket) => ({
            ...ticket,
            openedAt: ticket.openedAt.toISOString(),
          })) as Parameters<typeof PublicProjectSupport>[0]['tickets']}
          canRate={Boolean(project.actualEndDate && !project.satisfactionRating)}
          satisfactionRating={project.satisfactionRating}
        />

        <footer className="flex flex-col items-center px-4 pb-2 pt-3 text-center text-xs leading-5 text-[#687160]">
          <p className="max-w-md">Este link é pessoal. Em caso de dúvida, fale diretamente com a Vertex Móveis.</p>
        </footer>
      </div>
    </main>
  )
}
