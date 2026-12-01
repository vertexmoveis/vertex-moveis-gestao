import {
  Document,
  Font,
  Image as PdfImage,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from '@react-pdf/renderer'
import {
  HANDLE_TYPES,
  SLIDE_TYPES,
  type ProjectEnvironmentSheet,
} from '@/lib/project-environment-sheet'

export type ProjectEnvironmentSheetPdfInput = {
  projectName: string
  clientName?: string | null
  environmentName: string
  logoDataUrl?: string
  sheet: ProjectEnvironmentSheet
}

const colors = {
  ink: '#151A20',
  muted: '#48535F',
  rule: '#9099A3',
  band: '#F1F3F5',
}
const pagePadding = 34
const pageContentWidth = 595.28 - pagePadding * 2
const pageHeight = 841.89
const sectionPadding = 11
const sectionWidth = pageContentWidth - sectionPadding * 2
const gap = 14
const exteriorFieldWidth = (sectionWidth - gap) / 2
const slideWidth = 259
const handleWidth = sectionWidth - slideWidth - gap
const valueFont = { fontFamily: 'Helvetica' }

const styles = StyleSheet.create({
  page: {
    minHeight: pageHeight,
    maxHeight: pageHeight,
    paddingHorizontal: pagePadding,
    paddingVertical: 29,
    ...valueFont,
    fontSize: 10,
    color: colors.ink,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 21 },
  logo: { width: 29, height: 21, objectFit: 'contain' },
  brandName: { fontFamily: 'Helvetica-Bold', fontSize: 10.5 },
  header: { marginTop: 7, paddingBottom: 8, borderBottom: `0.6pt solid ${colors.rule}` },
  title: { fontFamily: 'Helvetica-Bold', fontSize: 24 },
  subtitle: { color: colors.muted, marginTop: 4 },
  identity: { marginTop: 9 },
  row: { flexDirection: 'row', gap },
  field: { borderBottom: `0.6pt solid ${colors.rule}`, paddingTop: 2 },
  fieldLabel: { color: colors.muted, fontFamily: 'Helvetica-Bold', fontSize: 9, marginBottom: 2 },
  fieldValue: { lineHeight: 1.13 },
  section: { marginTop: 7 },
  band: { backgroundColor: colors.band, paddingHorizontal: sectionPadding, paddingVertical: 6 },
  bandTitle: { fontFamily: 'Helvetica-Bold', fontSize: 11.5 },
  inlineBand: { flexDirection: 'row', alignItems: 'center', gap },
  bandValue: { color: colors.muted },
  inset: { paddingHorizontal: sectionPadding, paddingTop: 4 },
  optionRow: { flexDirection: 'row', alignItems: 'center', minHeight: 18, gap: 10 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  box: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 9,
    height: 9,
    border: `0.65pt solid ${colors.ink}`,
  },
  checkedMark: { width: 5, height: 5, backgroundColor: colors.ink },
  optionLabel: { fontSize: 9 },
  fieldGroup: { marginTop: 4 },
  notes: { marginTop: 8 },
  blankNoteLine: { borderBottom: `0.6pt solid ${colors.rule}`, height: 19 },
})

function wrapLines(value: string, fits: (line: string) => boolean) {
  const lines: string[] = []

  for (const paragraph of value.split('\n')) {
    let line = ''

    for (const word of paragraph.trim().split(/\s+/u)) {
      const nextLine = line ? `${line} ${word}` : word
      if (fits(nextLine)) {
        line = nextLine
        continue
      }

      if (line) lines.push(line)
      line = ''
      for (const character of word) {
        if (line && !fits(line + character)) {
          lines.push(line)
          line = ''
        }
        line += character
      }
    }

    lines.push(line)
  }

  return lines
}

function fitValue(value: string, width: number, height: number) {
  const font = Font.getFont(valueFont).data
  const paragraphs = value.replace(/\r\n?/g, '\n').trim()
  const continuous = paragraphs.replace(/\s+/gu, ' ')

  // Keep room for the line metrics and fit long, uninterrupted sample codes.
  for (let fontSize = 10.5; fontSize >= 4; fontSize -= 0.5) {
    const fits = (line: string) => {
      const advance = font?.layout(line).advanceWidth ?? line.length * 950
      return advance * fontSize / 1_000 <= width - 2
    }
    const maxLines = Math.floor(height / (fontSize * 1.17))
    const lines = wrapLines(paragraphs, fits)
    if (lines.length <= maxLines) return { text: lines.join('\n'), fontSize }

    if (continuous !== paragraphs) {
      const compact = wrapLines(continuous, fits)
      if (compact.length <= maxLines) return { text: compact.join('\n'), fontSize }
    }
  }

  return { text: continuous, fontSize: 4 }
}

function Field({ label, value, width, height = 39 }: {
  label: string
  value?: string | null
  width: number
  height?: number
}) {
  const fitted = value?.trim() ? fitValue(value, width, height - 17) : null

  return (
    <View style={[styles.field, { width, height }]}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {fitted && (
        <Text style={[styles.fieldValue, { fontSize: fitted.fontSize }]}>{fitted.text}</Text>
      )}
    </View>
  )
}

function Option({ label, selected }: { label: string; selected: boolean }) {
  return (
    <View style={styles.option}>
      <View style={styles.box}>{selected && <View style={styles.checkedMark} />}</View>
      <Text style={styles.optionLabel}>{label}</Text>
    </View>
  )
}

function Exterior({ title, finish }: {
  title: string
  finish: ProjectEnvironmentSheet['exterior'][number]
}) {
  return (
    <View style={styles.section}>
      <View style={styles.band}><Text style={styles.bandTitle}>{title}</Text></View>
      <View style={styles.inset}>
        <View style={styles.row}>
          <Field label="Cor / padrão" value={finish.color} width={exteriorFieldWidth} />
          <Field label="Material / acabamento" value={finish.material} width={exteriorFieldWidth} />
        </View>
        <View style={[styles.row, styles.fieldGroup]}>
          <Field
            label="Onde vai neste ambiente"
            value={finish.location}
            width={285}
            height={43}
          />
          <Field
            label="Referência da amostra"
            value={finish.sample}
            width={sectionWidth - gap - 285}
            height={43}
          />
        </View>
      </View>
    </View>
  )
}

function Hardware({ sheet }: { sheet: ProjectEnvironmentSheet }) {
  const { slides, handles } = sheet

  return (
    <View style={styles.section}>
      <View style={[styles.band, styles.row]}>
        <Text style={[styles.bandTitle, { width: slideWidth }]}>Corrediças</Text>
        <Text style={styles.bandTitle}>Puxadores</Text>
      </View>
      <View style={[styles.inset, styles.row]}>
        <View style={{ width: slideWidth }}>
          <View style={styles.optionRow}>
            <Option label={SLIDE_TYPES.INVISIBLE} selected={slides.type === 'INVISIBLE'} />
            <Option label={SLIDE_TYPES.TELESCOPIC} selected={slides.type === 'TELESCOPIC'} />
          </View>
          <View style={styles.optionRow}>
            <Option label={SLIDE_TYPES.REINFORCED_TELESCOPIC} selected={slides.type === 'REINFORCED_TELESCOPIC'} />
            <Option label={SLIDE_TYPES.OTHER} selected={slides.type === 'OTHER'} />
          </View>
          <View style={styles.optionRow}>
            <Option label="Com amortecedor" selected={slides.damping === true} />
            <Option label="Sem amortecedor" selected={slides.damping === false} />
          </View>
          <View style={[styles.row, styles.fieldGroup]}>
            <Field label="Qual modelo?" value={slides.otherType} width={154} height={37} />
            <Field label="Medida (opcional)" value={slides.size} width={slideWidth - gap - 154} height={37} />
          </View>
          <Field label="Gaveta ou módulo" value={slides.location} width={slideWidth} height={39} />
        </View>

        <View style={{ width: handleWidth }}>
          <View style={styles.optionRow}>
            <Option label={HANDLE_TYPES.PASSANTE} selected={handles.types.includes('PASSANTE')} />
            <Option label={HANDLE_TYPES.CAVA} selected={handles.types.includes('CAVA')} />
            <Option label={HANDLE_TYPES.PERFIL} selected={handles.types.includes('PERFIL')} />
          </View>
          <View style={styles.optionRow}>
            <Option label={HANDLE_TYPES.ALCA} selected={handles.types.includes('ALCA')} />
            <Option label={HANDLE_TYPES.TOQUE} selected={handles.types.includes('TOQUE')} />
          </View>
          <View style={{ marginTop: 22 }}>
            <Field label="Cor / medida" value={handles.colorSize} width={handleWidth} height={37} />
            <Field label="Onde vão os puxadores" value={handles.location} width={handleWidth} height={39} />
          </View>
        </View>
      </View>
      <View style={[styles.inset, styles.fieldGroup]}>
        <Field label="Outras ferragens (tipo / modelo)" value={sheet.otherHardware} width={sectionWidth} height={33} />
      </View>
    </View>
  )
}

function formatDate(date: string) {
  if (!date) return ''
  const [year, month, day] = date.split('-')
  return `${day}/${month}/${year}`
}

function EnvironmentDocument({ input }: { input: ProjectEnvironmentSheetPdfInput }) {
  const { sheet } = input
  const identityWidth = (pageContentWidth - gap) / 2

  return (
    <Document title={`Ficha de ambiente - ${input.environmentName}`} author="Vertex Móveis" language="pt-BR">
      <Page size="A4" style={styles.page} wrap={false}>
        <View style={styles.brand}>
          {input.logoDataUrl && <PdfImage style={styles.logo} src={input.logoDataUrl} />}
          <Text style={styles.brandName}>VERTEX MÓVEIS</Text>
        </View>
        <View style={styles.header}>
          <Text style={styles.title}>Cores e acabamentos do ambiente</Text>
          <Text style={styles.subtitle}>Escolhas do cliente</Text>
        </View>

        <View style={styles.identity}>
          <View style={styles.row}>
            <Field label="Cliente" value={input.clientName} width={identityWidth} height={35} />
            <Field label="Projeto / obra" value={input.projectName} width={identityWidth} height={35} />
          </View>
          <View style={[styles.row, styles.fieldGroup]}>
            <Field label="Ambiente" value={input.environmentName} width={identityWidth} height={35} />
            <Field label="Data" value={formatDate(sheet.date)} width={identityWidth} height={35} />
          </View>
        </View>

        <View style={[styles.section, styles.band, styles.inlineBand]}>
          <Text style={styles.bandTitle}>Acabamento interno</Text>
          <Text style={styles.bandValue}>Padrão da marcenaria</Text>
        </View>

        <Exterior title="Acabamento externo 1" finish={sheet.exterior[0]} />
        <Exterior title="Acabamento externo 2 (se houver)" finish={sheet.exterior[1]} />
        <Hardware sheet={sheet} />

        <View style={styles.section}>
          <View style={[styles.band, styles.inlineBand]}>
            <Text style={styles.bandTitle}>LED frio</Text>
            <Option label="Sim" selected={sheet.led.enabled === true} />
            <Option label="Não" selected={sheet.led.enabled === false} />
          </View>
          <View style={styles.inset}>
            <Field label="Onde vai o LED" value={sheet.led.location} width={sectionWidth} height={33} />
          </View>
        </View>

        <View style={styles.notes}>
          {sheet.notes ? (
            <Field label="Observações / outras escolhas" value={sheet.notes} width={pageContentWidth} height={57} />
          ) : (
            <>
              <Text style={styles.fieldLabel}>Observações / outras escolhas</Text>
              <View style={styles.blankNoteLine} />
              <View style={styles.blankNoteLine} />
            </>
          )}
        </View>
      </Page>
    </Document>
  )
}

export async function renderProjectEnvironmentSheetPdf(input: ProjectEnvironmentSheetPdfInput): Promise<Buffer> {
  await Font.load(valueFont)
  return renderToBuffer(<EnvironmentDocument input={input} />)
}
