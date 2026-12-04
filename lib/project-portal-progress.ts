import {
  getEnvironmentWorkflowStage,
  type EnvironmentWorkflowInput,
} from '@/lib/environment-workflow'
import {
  getProjectMacroPhase,
  getProjectMacroPhaseIndex,
  PROJECT_MACRO_PHASES,
} from '@/lib/project-phases'
import { PRODUCTION_STAGE_FLOW, type ProductionStage } from '@/types'

type MajorityProgress = {
  phaseIndex: number
  count: number
  inPhase: number
  exactStage: ProductionStage | null
  exactCount: number
}

export function getPublicProjectPhaseIndex(stage: ProductionStage): number {
  return getProjectMacroPhaseIndex(getProjectMacroPhase(stage))
}

export function summarizePublicProjectProgress(
  environments: readonly EnvironmentWorkflowInput[],
  projectStage: ProductionStage,
) {
  const total = environments.length
  const phaseCounts = PROJECT_MACRO_PHASES.map(() => 0)
  const stageCounts: Partial<Record<ProductionStage, number>> = {}
  let untracked = 0

  for (const environment of environments) {
    const stage = getEnvironmentWorkflowStage(environment)
    if (!stage) {
      untracked += 1
      continue
    }
    phaseCounts[getPublicProjectPhaseIndex(stage)] += 1
    stageCounts[stage] = (stageCounts[stage] ?? 0) + 1
  }

  const half = total / 2
  let reached = 0
  let majority: MajorityProgress | null = null
  for (let phaseIndex = phaseCounts.length - 1; phaseIndex >= 0; phaseIndex -= 1) {
    const inPhase = phaseCounts[phaseIndex]
    reached += inPhase
    // For the first phase, reaching it only means being tracked.
    if (reached <= half || (phaseIndex === 0 && inPhase <= half)) continue

    const exactStage = PRODUCTION_STAGE_FLOW.find(stage =>
      (stageCounts[stage] ?? 0) > half && getPublicProjectPhaseIndex(stage) === phaseIndex
    ) ?? null
    const exactCount = exactStage ? stageCounts[exactStage] ?? 0 : 0
    majority = { phaseIndex, count: reached, inPhase, exactStage, exactCount }
    break
  }

  return {
    total,
    untracked,
    phaseCounts,
    stageCounts,
    differsFromProject: untracked < total && (stageCounts[projectStage] ?? 0) !== total,
    majority,
  }
}
