import type { Metadata } from 'next'
import Image from 'next/image'
import { notFound } from 'next/navigation'
import { ArrowDown, Armchair, CalendarDays, Check, CheckCircle2, ChevronDown, Hammer, Layers3, MapPin, PencilRuler, ShieldCheck, Truck } from 'lucide-react'
import { prisma } from '@/lib/db'
import { formatDateOnly } from '@/lib/date-only'
import { deliveryForecastMonthLabel } from '@/lib/delivery-forecast'
import { environmentWorkflowLabel, environmentWorkflowTone, getEnvironmentWorkflowStage } from '@/lib/environment-workflow'
import { hashProjectPortalToken } from '@/lib/project-portal'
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
    lastStage: 'SENDING_TO_PRODUCTION',
    image: '/portal/projeto.webp',
    alt: 'Mãos digitando em um notebook com o desenho de uma cozinha planejada',
  },
  {
    label: 'Fabricação',
    icon: Hammer,
    lastStage: 'PRODUCTION_READY',
    image: '/portal/fabricacao.webp',
    alt: 'Marceneiro montando a estrutura de um armário na bancada',
  },
  {
    label: 'Entrega e instalação',
    icon: Truck,
    lastStage: 'INSTALLATION',
    image: '/portal/instalacao.webp',
    alt: 'Instalador ajustando a dobradiça de um armário',
  },
  {
    label: 'Concluído',
    icon: CheckCircle2,
    lastStage: 'COMPLETED',
    image: '/portal/concluido.webp',
    alt: 'Cozinha com armários de madeira e frentes claras já instalados',
  },
] as const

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
  const completedEnvironments = project.environments.filter((environment) => (
    environment.status === 'COMPLETED' || environment.status === 'INSTALLED'
  )).length
  const deadline = project.deliveryDeadlineDate || project.estimatedEndDate
  const installation = project.installationSchedules[0]
  const warrantyEnd = warrantyDeadline(project)
  const lastUpdated = new Date(Math.max(project.updatedAt.getTime(), ...project.environments.map(environment => environment.updatedAt.getTime())))
  const forecast = deliveryForecastMonthLabel(project.deliveryForecastMonth) || (deadline ? formatDateOnly(deadline) : 'A confirmar')
  const currentPhase = phases.findIndex(phase => stageIndex <= PRODUCTION_STAGE_FLOW.indexOf(phase.lastStage))
  const phase = phases[currentPhase]
  const PhaseIcon = phase.icon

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
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#FFBD8E]">Etapa atual</p>
                  <h2 className="mt-1 text-xl font-semibold leading-snug tracking-tight sm:text-2xl">
                    {stage === 'COMPLETED' ? 'Projeto concluído' : PRODUCTION_STAGE_LABELS[stage]}
                  </h2>
                  <p className="mt-1.5 max-w-md text-sm leading-5 text-[#DBD5CB]">{PRODUCTION_STAGE_DESCRIPTIONS[stage]}</p>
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
          <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3" aria-label="Fases do pedido">
            {phases.map((phase, index) => {
              const Icon = phase.icon
              const previous = index < currentPhase
              const current = index === currentPhase
              const finished = previous || (current && stage === 'COMPLETED')
              return (
                <li key={phase.label} aria-current={current ? 'step' : undefined} className={`rounded-xl border p-3 sm:p-4 ${current ? 'border-[#E8B28B] bg-[#FFF2E6]' : 'border-[#E9E5DC] bg-[#FCFBF8]'}`}>
                  <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 ${current ? 'text-[#9A4616]' : finished ? 'text-[#456038]' : 'text-[#6D665C]'}`}>
                    {finished ? <Check size={17} aria-hidden="true" /> : <Icon size={17} aria-hidden="true" />}
                    <span className="text-xs font-medium">{finished ? 'Finalizada' : current ? 'Agora' : 'A seguir'}</span>
                  </div>
                  <p className="mt-2 text-sm font-semibold leading-snug">{phase.label}</p>
                </li>
              )
            })}
          </ul>
          <details className="group mt-4 border-t border-[#ECE9E2] pt-1">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-lg py-2 text-sm font-semibold text-[#424C38] focus-visible:outline-offset-4 [&::-webkit-details-marker]:hidden">Ver todas as etapas<ChevronDown size={17} aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" /></summary>
            <ol className="mt-3 grid gap-x-6 pb-2 sm:grid-cols-2">
              {PRODUCTION_STAGE_FLOW.map((flowStage, index) => {
                const previous = index < stageIndex
                const current = index === stageIndex
                return <li key={flowStage} aria-current={current ? 'step' : undefined} className={`flex items-center gap-3 border-b border-[#EFEEE8] py-3 text-xs ${current ? 'font-bold text-[#AE4905]' : previous ? 'text-[#587443]' : 'text-[#6F7866]'}`}><span aria-hidden="true" className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-[10px] font-semibold tabular-nums ${current ? 'bg-[#FF7B24] text-[#1C211B]' : previous ? 'bg-[#EDF3E7] text-[#587443]' : 'bg-[#F0F1EC] text-[#78816F]'}`}>{previous || (current && stage === 'COMPLETED') ? <Check size={13} /> : String(index + 1).padStart(2, '0')}</span><span>{PRODUCTION_STAGE_LABELS[flowStage]}</span>{current ? <span className="ml-auto rounded-full bg-[#FFF0E2] px-2 py-1 text-[10px] font-medium">Atual</span> : null}</li>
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
