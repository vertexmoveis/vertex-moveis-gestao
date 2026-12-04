import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getPublicProjectPhaseIndex,
  summarizePublicProjectProgress,
} from '../lib/project-portal-progress'
import { PRODUCTION_STAGE_FLOW, type ProductionStage } from '../types'

function room(workflowStage: ProductionStage) {
  return { status: 'PENDING', workflowStage }
}

test('mantém o agrupamento das fases do portal em toda a sequência de produção', () => {
  assert.deepEqual(
    PRODUCTION_STAGE_FLOW.map(getPublicProjectPhaseIndex),
    [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 3],
  )
})

test('três ambientes em produção formam maioria com um ambiente ainda em projeto', () => {
  const progress = summarizePublicProjectProgress([
    { status: 'IN_PROGRESS' },
    { status: 'IN_PROGRESS' },
    room('PRODUCTION'),
    { status: 'IN_PROGRESS', workflowStage: 'DESIGN' },
  ], 'DESIGN')

  assert.deepEqual(progress, {
    total: 4,
    untracked: 0,
    phaseCounts: [1, 3, 0, 0],
    stageCounts: { PRODUCTION: 3, DESIGN: 1 },
    differsFromProject: true,
    majority: { phaseIndex: 1, count: 3, inPhase: 3, exactStage: 'PRODUCTION', exactCount: 3 },
  })
})

test('conta os ambientes que chegaram à fabricação e os que já passaram dela', () => {
  const progress = summarizePublicProjectProgress([
    room('DESIGN'),
    room('PRODUCTION'),
    { status: 'READY' },
    room('INSTALLATION'),
    { status: 'INSTALLED' },
  ], 'DESIGN')

  assert.deepEqual(progress.phaseCounts, [1, 2, 1, 1])
  assert.deepEqual(progress.majority,
    { phaseIndex: 1, count: 4, inPhase: 2, exactStage: null, exactCount: 0 },
  )
})

test('separa a contagem da etapa exata da contagem acumulada', () => {
  const progress = summarizePublicProjectProgress([
    room('PRODUCTION'),
    room('PRODUCTION'),
    room('PRODUCTION'),
    room('INSTALLATION'),
    room('DESIGN'),
  ], 'DESIGN')

  assert.deepEqual(progress.majority,
    { phaseIndex: 1, count: 4, inPhase: 3, exactStage: 'PRODUCTION', exactCount: 3 },
  )
})

test('preserva o resumo geral quando as etapas coincidem ou faltam registros', () => {
  const matching = summarizePublicProjectProgress([room('DESIGN'), room('DESIGN')], 'DESIGN')
  assert.equal(matching.differsFromProject, false)
  assert.deepEqual(matching.phaseCounts, [2, 0, 0, 0])

  const empty = summarizePublicProjectProgress([], 'PRODUCTION')
  assert.deepEqual(empty, {
    total: 0, untracked: 0, phaseCounts: [0, 0, 0, 0], stageCounts: {}, differsFromProject: false, majority: null,
  })

  const unknown = summarizePublicProjectProgress([{ status: 'PENDING' }], 'PRODUCTION')
  assert.equal(unknown.untracked, 1)
  assert.equal(unknown.differsFromProject, false)
  assert.equal(unknown.majority, null)
})

test('empate ou etapas sem registro não viram maioria artificial', () => {
  const tied = summarizePublicProjectProgress([
    room('DESIGN'), room('DESIGN'), room('PRODUCTION'), room('PRODUCTION'),
  ], 'DESIGN')
  assert.equal(tied.majority, null)

  const unknown = summarizePublicProjectProgress([
    room('PRODUCTION'), room('PRODUCTION'), { status: 'PENDING' }, { status: 'PENDING' },
  ], 'PRODUCTION')
  assert.equal(unknown.untracked, 2)
  assert.equal(unknown.majority, null)
  assert.equal(unknown.differsFromProject, true)
})

test('distingue maioria concluída de um projeto inteiro concluído', () => {
  const progress = summarizePublicProjectProgress([
    { status: 'INSTALLED' },
    room('COMPLETED'),
    room('PRODUCTION'),
  ], 'PRODUCTION')

  assert.deepEqual(progress.phaseCounts, [0, 1, 0, 2])
  assert.deepEqual(progress.majority,
    { phaseIndex: 3, count: 2, inPhase: 2, exactStage: 'COMPLETED', exactCount: 2 },
  )
  assert.equal(progress.differsFromProject, true)
})
