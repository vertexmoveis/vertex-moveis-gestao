import type { ClientAddressParts } from '@/lib/address'

const brazilianStates: Record<string, string> = {
  AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia', CE: 'Ceará',
  DF: 'Distrito Federal', ES: 'Espírito Santo', GO: 'Goiás', MA: 'Maranhão',
  MT: 'Mato Grosso', MS: 'Mato Grosso do Sul', MG: 'Minas Gerais', PA: 'Pará',
  PB: 'Paraíba', PR: 'Paraná', PE: 'Pernambuco', PI: 'Piauí', RJ: 'Rio de Janeiro',
  RN: 'Rio Grande do Norte', RS: 'Rio Grande do Sul', RO: 'Rondônia', RR: 'Roraima',
  SC: 'Santa Catarina', SP: 'São Paulo', SE: 'Sergipe', TO: 'Tocantins',
}

export type MapCoordinates = { lat: number; lon: number }

export type ClientMapAddress = {
  houseNumber: string
  zipCode: string
  neighborhood: string
  city: string
  state: string
}

export function normalizeMapPlace(value = '') {
  return value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ')
}

export function brazilianStateName(value = '') {
  const state = normalizeMapPlace(value).replace(/^br-/, '').replace(/^estado d[eo] /, '')
  return brazilianStates[state.toUpperCase()] ||
    Object.values(brazilianStates).find((name) => normalizeMapPlace(name) === state) || ''
}

export function getClientMapAddress(client: ClientAddressParts): ClientMapAddress {
  const legacy = client.address?.trim() || ''
  const legacyZip = /\b\d{5}-?\d{3}\b/.exec(legacy)?.[0] || ''
  const address = legacy.replace(legacyZip, '').replace(/\bCEP\s*:?\s*$/i, '')
  const parts = address.split(/\s+-\s+|[,/]/).map((part) => part.trim()).filter(Boolean)
  if (normalizeMapPlace(parts.at(-1)) === 'brasil') parts.pop()

  const state = parts.length >= 2 ? brazilianStateName(parts.at(-1)) : ''
  const legacyCity = state ? parts.at(-2) || '' : ''
  const legacyNeighborhood = state && parts.length >= 4 ? parts.at(-3) || '' : ''
  const streetPrefix = /^(rua|av\.?|avenida|estrada|rodovia|alameda|travessa|r\.|praça)\s+/i
  const legacyNumber = streetPrefix.test(legacy)
    ? address.match(/(?:,\s*|\s+n[º°]\s*)(\d{1,6}[a-z]?)(?=\s*(?:[,\-]|$))/i)?.[1] || ''
    : ''
  const houseNumber = client.street?.trim() ? client.number?.trim() || '' : legacyNumber
  const zip = client.zipCode?.trim() || legacyZip

  return {
    houseNumber: /^\d{1,6}[a-z]?$/i.test(houseNumber) ? houseNumber : '',
    zipCode: /^\d{5}-?\d{3}$/.test(zip) ? zip.replace('-', '') : '',
    neighborhood: client.neighborhood?.trim() || (
      streetPrefix.test(legacyNeighborhood) || /^\d/.test(legacyNeighborhood) ? '' : legacyNeighborhood
    ),
    city: client.city?.trim() || (streetPrefix.test(legacyCity) || /\d/.test(legacyCity) ? '' : legacyCity),
    state: brazilianStateName(client.state || '') || state,
  }
}

export function formatClientMapDistance(distance: number | null, approximate = false) {
  if (distance === null) return ''
  const formatted = distance < 1 ? `${Math.round(distance * 1000)} m` : `${distance.toFixed(distance < 10 ? 1 : 0)} km`
  return approximate ? `≈ ${formatted}` : formatted
}
