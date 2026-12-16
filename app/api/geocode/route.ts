import { NextRequest, NextResponse } from 'next/server'
import { getClientIp, requireAuth, serviceUnavailable } from '@/lib/security'
import { rateLimit, RateLimitUnavailableError } from '@/lib/rate-limit'
import { brazilianStateName, normalizeMapPlace } from '@/lib/client-map-location'

type Coordinates = {
  lat: number
  lon: number
}

type NominatimResult = {
  lat?: string
  lon?: string
  display_name?: string
  address?: { house_number?: string }
}

type PhotonFeature = {
  properties?: {
    name?: string
    street?: string
    district?: string
    city?: string
    state?: string
    country?: string
    countrycode?: string
    housenumber?: string
    postcode?: string
  }
  geometry?: { coordinates?: [number, number] }
}

const DEFAULT_VERTEX_COORDINATES = { lat: -23.5957009, lon: -46.9297487 }

function removeAccents(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

function normalizeAddress(address: string) {
  return address
    .replace(/\bN(ú|u)mero:\s*/gi, '')
    .replace(/\bN[ºo°]?\s*(\d+)/gi, '$1')
    .replace(/\bComplemento:\s*/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function isDefaultVertexAddress(address: string) {
  const normalized = removeAccents(normalizeAddress(address)).toLowerCase()
  return normalized.includes('rua saturno') && normalized.includes('cotia')
}

function hasCityOrState(address: string) {
  const normalized = removeAccents(address).toLowerCase()
  return /\b(sp|sao paulo|cotia|itapevi|barueri|osasco)\b/.test(normalized)
}

function buildQueries(address: string) {
  const normalized = normalizeAddress(address)
  const queries = new Set<string>([normalized])

  if (!hasCityOrState(normalized)) {
    queries.add(`${normalized}, Cotia, SP`)
    queries.add(`${normalized}, São Paulo, SP`)
  }

  queries.add(`${normalized}, Brasil`)
  return [...queries]
}

async function fetchJson<T>(url: string, revalidate?: number): Promise<T | null> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 8000)

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'VertexMoveisGestao/1.0',
      },
      ...(revalidate ? { next: { revalidate } } : { cache: 'no-store' }),
    })

    if (!response.ok) return null
    return (await response.json()) as T
  } catch {
    return null
  } finally {
    clearTimeout(timeout)
  }
}

function toCoordinates(lat: unknown, lon: unknown): Coordinates | null {
  if (lat == null || lon == null || lat === '' || lon === '') return null
  const parsedLat = Number(lat)
  const parsedLon = Number(lon)

  if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLon) ||
    Math.abs(parsedLat) > 90 || Math.abs(parsedLon) > 180) return null
  return { lat: parsedLat, lon: parsedLon }
}

function scorePhotonFeature(feature: PhotonFeature, query: string) {
  const values = [
    feature.properties?.name,
    feature.properties?.street,
    feature.properties?.district,
    feature.properties?.city,
    feature.properties?.state,
    feature.properties?.postcode,
  ]
    .filter(Boolean)
    .join(' ')
  const normalizedValues = removeAccents(values).toLowerCase()
  const normalizedQuery = removeAccents(query).toLowerCase()

  let score = 0
  for (const token of normalizedQuery.split(/[,\s]+/).filter((part) => part.length > 2)) {
    if (normalizedValues.includes(token)) score += 1
  }
  if (normalizedValues.includes('cotia')) score += 3
  if (normalizedValues.includes('sao paulo')) score += 1

  return score
}

async function geocodeWithNominatim(query: string, houseNumber: string) {
  const params = new URLSearchParams({
    q: query,
    format: 'jsonv2',
    limit: houseNumber ? '5' : '1',
    countrycodes: 'br',
  })
  if (houseNumber) params.set('addressdetails', '1')
  const data = await fetchJson<NominatimResult[]>(`https://nominatim.openstreetmap.org/search?${params.toString()}`)
  const result = houseNumber
    ? data?.find((item) => normalizeMapPlace(item.address?.house_number) === houseNumber)
    : data?.[0]
  const coordinates = toCoordinates(result?.lat, result?.lon)

  return coordinates ? { coordinates, label: result?.display_name || query } : null
}

async function photonFeatures(query: string, layers: string[] = []) {
  const params = new URLSearchParams({
    q: query,
    limit: '5',
    countrycode: 'BR',
  })
  for (const layer of layers) params.append('layer', layer)
  const data = await fetchJson<{ features?: PhotonFeature[] }>(
    `https://photon.komoot.io/api/?${params.toString()}`, layers.length ? 86400 : undefined,
  )
  return data?.features ?? []
}

async function geocodeWithPhoton(query: string, houseNumber: string) {
  const features = await photonFeatures(query)
  const best = features
    .filter(({ properties }) => !houseNumber || (
      properties?.countrycode?.toUpperCase() === 'BR' &&
      normalizeMapPlace(properties.housenumber) === houseNumber
    ))
    .map((feature) => ({ feature, score: scorePhotonFeature(feature, query) }))
    .sort((a, b) => b.score - a.score)[0]?.feature
  const coordinates = toCoordinates(best?.geometry?.coordinates?.[1], best?.geometry?.coordinates?.[0])

  if (!coordinates) return null

  const label = [
    best?.properties?.name || best?.properties?.street,
    best?.properties?.district,
    best?.properties?.city,
    best?.properties?.state,
  ].filter(Boolean).join(', ')

  return { coordinates, label: label || query }
}

async function geocodeRegion(search: URLSearchParams) {
  const city = search.get('city')?.trim().slice(0, 100) || ''
  const state = brazilianStateName(search.get('state')?.slice(0, 50))
  const neighborhood = search.get('neighborhood')?.trim().slice(0, 100) || ''
  if (!city || !state) return null

  const normalizedCity = normalizeMapPlace(city)
  const areas = neighborhood
    ? [
        { name: neighborhood, precision: 'neighborhood' as const, layers: ['district', 'locality'] },
        { name: city, precision: 'city' as const, layers: ['city'] },
      ]
    : [{ name: city, precision: 'city' as const, layers: ['city'] }]

  for (const area of areas) {
    const query = [area.precision === 'neighborhood' ? area.name : '', city, state].filter(Boolean).join(', ')
    const features = await photonFeatures(query, area.layers)
    const match = features.find(({ properties }) =>
      properties?.countrycode?.toUpperCase() === 'BR' &&
      brazilianStateName(properties.state) === state &&
      normalizeMapPlace(properties.name) === normalizeMapPlace(area.name) &&
      (area.precision === 'city' || normalizeMapPlace(properties.city) === normalizedCity)
    )
    const [lon, lat] = match?.geometry?.coordinates || []
    const coordinates = toCoordinates(lat, lon)
    if (coordinates) return { coordinates, label: query, precision: area.precision }
  }

  return null
}

export async function GET(req: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  const limited = await rateLimit(`api:geocode:${auth.user.id}:${getClientIp(req)}`, 40, 60 * 1000).catch((error) => {
    if (error instanceof RateLimitUnavailableError) return null
    throw error
  })
  if (!limited) return serviceUnavailable()
  if (!limited.allowed) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })

  const search = req.nextUrl.searchParams
  if (search.has('city')) {
    return NextResponse.json((await geocodeRegion(search)) || { coordinates: null })
  }

  const q = (search.get('q') || '').trim().slice(0, 240)
  const houseNumber = normalizeMapPlace(search.get('houseNumber')?.slice(0, 8))
  if (!q) return NextResponse.json({ coordinates: null })

  if (!houseNumber && isDefaultVertexAddress(q)) {
    return NextResponse.json({
      coordinates: DEFAULT_VERTEX_COORDINATES,
      label: 'Rua Saturno, 6, Recanto Vista Alegre, Cotia, SP',
      source: 'vertex-default',
    })
  }

  for (const query of buildQueries(q)) {
    const nominatim = await geocodeWithNominatim(query, houseNumber)
    if (nominatim) return NextResponse.json({ ...nominatim, source: 'nominatim' })

    const photon = await geocodeWithPhoton(query, houseNumber)
    if (photon) return NextResponse.json({ ...photon, source: 'photon' })
  }

  return NextResponse.json({ coordinates: null })
}
