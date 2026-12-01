import { z } from 'zod'

export const SLIDE_TYPES = {
  INVISIBLE: 'Invisível',
  TELESCOPIC: 'Telescópica normal',
  REINFORCED_TELESCOPIC: 'Telescópica reforçada',
  OTHER: 'Outro modelo',
} as const

export const HANDLE_TYPES = {
  PASSANTE: 'Passante',
  CAVA: 'Cava',
  PERFIL: 'Perfil',
  ALCA: 'Alça',
  TOQUE: 'Toque',
} as const

export const ENVIRONMENT_SHEET_LIMITS = { text: 100, location: 150, measure: 40, notes: 300 }

const sheetText = (max = ENVIRONMENT_SHEET_LIMITS.text) => z.string().trim().max(max)
const location = sheetText(ENVIRONMENT_SHEET_LIMITS.location)
const exterior = z.strictObject({
  color: sheetText(),
  material: sheetText(),
  location,
  sample: sheetText(),
})
const slideType = z.enum(Object.keys(SLIDE_TYPES) as (keyof typeof SLIDE_TYPES)[])
const handleType = z.enum(Object.keys(HANDLE_TYPES) as (keyof typeof HANDLE_TYPES)[])

export const projectEnvironmentSheetSchema = z.strictObject({
  date: z.union([z.iso.date(), z.literal('')]),
  exterior: z.tuple([exterior, exterior]),
  slides: z.strictObject({
    type: slideType.nullable(),
    otherType: sheetText(),
    damping: z.boolean().nullable(),
    location,
    size: sheetText(ENVIRONMENT_SHEET_LIMITS.measure),
  }).transform(slides => ({
    ...slides,
    otherType: slides.type === 'OTHER' ? slides.otherType : '',
  })),
  handles: z.strictObject({
    types: z.array(handleType).max(Object.keys(HANDLE_TYPES).length)
      .transform(types => Array.from(new Set(types))),
    colorSize: sheetText(),
    location,
  }),
  otherHardware: location,
  led: z.strictObject({ enabled: z.boolean().nullable(), location }).transform(led => ({
    ...led,
    location: led.enabled === false ? '' : led.location,
  })),
  notes: sheetText(ENVIRONMENT_SHEET_LIMITS.notes),
})

export type ProjectEnvironmentSheet = z.infer<typeof projectEnvironmentSheetSchema>

export function createProjectEnvironmentSheet(): ProjectEnvironmentSheet {
  return {
    date: '',
    exterior: [
      { color: '', material: '', location: '', sample: '' },
      { color: '', material: '', location: '', sample: '' },
    ],
    slides: { type: null, otherType: '', damping: null, location: '', size: '' },
    handles: { types: [], colorSize: '', location: '' },
    otherHardware: '',
    led: { enabled: null, location: '' },
    notes: '',
  }
}
