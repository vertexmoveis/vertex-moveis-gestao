'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ExternalLink, LocateFixed, MapPin, RefreshCw, Route, Save } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { InteractiveClientMap } from '@/components/dashboard/interactive-client-map'
import {
  brazilianStateName, formatClientMapDistance, normalizeMapPlace,
  type ClientMapAddress, type MapCoordinates,
} from '@/lib/client-map-location'

export type ClientMapClient = {
  id: string
  name: string
  address: string | null
  mapAddress: ClientMapAddress
  latitude?: number | null
  longitude?: number | null
  projectsCount: number
  relationshipStage?: string
}

type LocatedClient = ClientMapClient & {
  coordinates: MapCoordinates | null
  status: 'ready' | 'approximate' | 'missing-address' | 'not-found' | 'loading'
  areaLabel?: string
}

const SAVED_VERTEX_LOCATION_KEY = 'vertex:dashboard-map-origin'
const DEFAULT_VERTEX_ADDRESS = process.env.NEXT_PUBLIC_VERTEX_ADDRESS || 'Rua Saturno 6, Cotia, SP, 06702-170'
const DEFAULT_VERTEX_COORDINATES = { lat: -23.5957009, lon: -46.9297487 }

function normalizeAddress(address: string) {
  return address
    .replace(/\bN[uú]mero:\s*/gi, '')
    .replace(/\bN[ºo°]?\s*(\d+)/gi, '$1')
    .replace(/\bComplemento:\s*/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function isDefaultVertexAddress(address: string) {
  const normalized = normalizeAddress(address).toLowerCase()
  return normalized.includes('rua saturno') && normalized.includes('cotia')
}

function distanceKm(from: MapCoordinates, to: MapCoordinates) {
  const radiusKm = 6371
  const toRad = (value: number) => (value * Math.PI) / 180
  const dLat = toRad(to.lat - from.lat)
  const dLon = toRad(to.lon - from.lon)
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(from.lat)) * Math.cos(toRad(to.lat)) * Math.sin(dLon / 2) * Math.sin(dLon / 2)

  return radiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

async function geocodeAddress(address: string, houseNumber = '', signal?: AbortSignal): Promise<MapCoordinates | null> {
  const normalizedAddress = normalizeAddress(address)

  if (!houseNumber && isDefaultVertexAddress(normalizedAddress)) {
    return DEFAULT_VERTEX_COORDINATES
  }

  const query = new URLSearchParams({ q: normalizedAddress })
  if (houseNumber) query.set('houseNumber', houseNumber)
  const response = await fetch(`/api/geocode?${query}`, { signal })
  if (!response.ok) return null

  const data = (await response.json()) as {
    coordinates?: MapCoordinates | null
  }

  const { lat, lon } = data.coordinates || {}
  if (lat === undefined || lon === undefined) return null

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  return { lat, lon }
}

async function locateClient(client: LocatedClient, signal: AbortSignal): Promise<LocatedClient> {
  const { houseNumber, zipCode } = client.mapAddress
  let { neighborhood, city, state } = client.mapAddress
  if (houseNumber && client.address && (zipCode || (city && state))) {
    const coordinates = await geocodeAddress(client.address, houseNumber, signal).catch(() => null)
    if (coordinates) return { ...client, status: 'ready', coordinates }
  }

  if (zipCode && (!neighborhood || !city || !state)) {
    const cep = await fetch(`/api/cep?cep=${zipCode}`, { signal })
      .then(async (response) => response.ok ? await response.json() as Partial<ClientMapAddress> : null)
      .catch(() => null)
    const cepState = brazilianStateName(cep?.state)
    if (cep?.city && cepState &&
      (!city || normalizeMapPlace(cep.city) === normalizeMapPlace(city)) &&
      (!state || cepState === state)) {
      city ||= cep.city
      state ||= cepState
      neighborhood ||= cep.neighborhood || ''
    }
  }

  if (city && state) {
    const query = new URLSearchParams({ city, state, neighborhood })
    const region = await fetch(`/api/geocode?${query}`, { signal })
      .then(async (response) => response.ok ? await response.json() as {
        coordinates: MapCoordinates | null
        label?: string
      } : null)
      .catch(() => null)
    if (region?.coordinates) {
      return { ...client, status: 'approximate', coordinates: region.coordinates, areaLabel: region.label }
    }
  }

  return { ...client, status: 'not-found' }
}

async function saveClientCoordinates(clientId: string, coordinates: MapCoordinates) {
  await fetch(`/api/clients/${clientId}/coordinates`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(coordinates),
  }).catch(() => null)
}

function cachedClientCoordinates(client: ClientMapClient): MapCoordinates | null {
  return Number.isFinite(client.latitude) && Number.isFinite(client.longitude)
    ? { lat: Number(client.latitude), lon: Number(client.longitude) }
    : null
}

function initializeClient(client: ClientMapClient): LocatedClient {
  const coordinates = cachedClientCoordinates(client)
  const { houseNumber, zipCode, city, state } = client.mapAddress
  const canLocate = Boolean(zipCode || (city && state))
  let status: LocatedClient['status'] = canLocate ? 'loading' : 'missing-address'
  if (coordinates) status = houseNumber ? 'ready' : 'approximate'
  return {
    ...client,
    coordinates,
    status,
  }
}

export function ClientMap({ clients }: { clients: ClientMapClient[] }) {
  const [vertexAddress, setVertexAddress] = useState(DEFAULT_VERTEX_ADDRESS)
  const [addressDraft, setAddressDraft] = useState(DEFAULT_VERTEX_ADDRESS)
  const [vertexLocation, setVertexLocation] = useState<MapCoordinates | null>(DEFAULT_VERTEX_COORDINATES)
  const [locatedClients, setLocatedClients] = useState(() => clients.map(initializeClient))
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    const saved = window.localStorage.getItem(SAVED_VERTEX_LOCATION_KEY)
    if (!saved) return

    try {
      const parsed = JSON.parse(saved) as { address?: string; coordinates?: MapCoordinates }
      window.setTimeout(() => {
        if (parsed.address) {
          setVertexAddress(parsed.address)
          setAddressDraft(parsed.address)
        }
        if (parsed.coordinates) setVertexLocation(parsed.coordinates)
      }, 0)
    } catch {
      window.localStorage.removeItem(SAVED_VERTEX_LOCATION_KEY)
    }
  }, [])

  useEffect(() => {
    if (vertexLocation || !vertexAddress.trim()) return

    let cancelled = false
    geocodeAddress(vertexAddress)
      .then((coordinates) => {
        if (!cancelled && coordinates) setVertexLocation(coordinates)
      })
      .catch(() => {
        if (!cancelled && isDefaultVertexAddress(vertexAddress)) setVertexLocation(DEFAULT_VERTEX_COORDINATES)
      })

    return () => {
      cancelled = true
    }
  }, [vertexAddress, vertexLocation])

  useEffect(() => {
    const controller = new AbortController()

    async function locateClients() {
      const initialized = clients.map(initializeClient)
      const pending = initialized.filter((client) => client.status === 'loading')
      setLocatedClients(initialized)
      setLoading(pending.length > 0)

      for (const [index, client] of pending.entries()) {
        if (controller.signal.aborted) return
        const located = await locateClient(client, controller.signal)
        if (controller.signal.aborted) return
        if (located.status === 'ready' && located.coordinates) void saveClientCoordinates(client.id, located.coordinates)

        setLocatedClients((current) => current.map((item) => item.id === client.id ? located : item))

        if (index < pending.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 1600))
        }
      }

      if (!controller.signal.aborted) setLoading(false)
    }

    locateClients()

    return () => {
      controller.abort()
    }
  }, [clients])

  const sortedClients = useMemo(
    () => locatedClients
      .map((client) => ({
        ...client,
        distanceKm: client.coordinates && vertexLocation ? distanceKm(vertexLocation, client.coordinates) : null,
      }))
      .sort((a, b) => (a.distanceKm ?? Number.MAX_VALUE) - (b.distanceKm ?? Number.MAX_VALUE)),
    [locatedClients, vertexLocation]
  )

  const mappedClients = useMemo(() => sortedClients.filter((client) => client.coordinates), [sortedClients])
  const approximateCount = mappedClients.filter((client) => client.status === 'approximate').length
  const unresolvedCount = locatedClients.filter((client) => client.status === 'missing-address' || client.status === 'not-found').length

  const saveVertexAddress = async () => {
    const address = addressDraft.trim()
    if (!address) {
      setMessage('Digite o endereço da Vertex.')
      return
    }

    setMessage('Buscando endereço da Vertex...')
    const coordinates = await geocodeAddress(address)
    if (!coordinates) {
      setMessage('Não encontrei esse endereço. Tente rua, número, bairro e cidade.')
      return
    }

    window.localStorage.setItem(SAVED_VERTEX_LOCATION_KEY, JSON.stringify({ address, coordinates }))
    setVertexAddress(address)
    setVertexLocation(coordinates)
    setMessage('Endereço da Vertex salvo neste computador.')
  }

  const routeHref = useCallback((client: Pick<LocatedClient, 'coordinates' | 'address'>) => {
    const origin = vertexLocation ? `${vertexLocation.lat},${vertexLocation.lon}` : vertexAddress
    const destination = client.coordinates ? `${client.coordinates.lat},${client.coordinates.lon}` : client.address || ''
    return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}`
  }, [vertexAddress, vertexLocation])

  return (
    <div className="grid grid-cols-1 gap-5 xl:h-[620px] xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)] xl:items-stretch">
      <InteractiveClientMap
        vertexAddress={vertexAddress}
        vertexLocation={vertexLocation || DEFAULT_VERTEX_COORDINATES}
        clients={mappedClients}
        routeHref={routeHref}
      />

      <div className="flex min-h-[420px] flex-col xl:min-h-0 xl:overflow-hidden">
        <div className="mb-3 flex gap-2">
          <input
            type="text"
            value={addressDraft}
            onChange={(event) => setAddressDraft(event.target.value)}
            placeholder="Endereço da Vertex"
            className="min-w-0 flex-1 rounded-lg border border-[#D9D9D9] bg-white px-3 py-2 text-sm text-[#121212] outline-none transition-all focus:border-transparent focus:ring-2 focus:ring-[#FF6B00]"
          />
          <Button type="button" variant="outline" className="px-3" onClick={saveVertexAddress} title="Salvar endereço da Vertex">
            <Save size={15} />
          </Button>
        </div>

        <div className="mb-3 grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" className="justify-center" onClick={saveVertexAddress}>
            <LocateFixed size={15} />
            Usar endereço
          </Button>
          <Button type="button" variant="outline" className="justify-center" onClick={() => window.location.reload()}>
            <RefreshCw size={15} />
            Atualizar
          </Button>
        </div>

        <div className="mb-3 rounded-lg border border-[#E8E8E8] bg-[#FAFAFA] p-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6B7280]" role="status">
            <span>{mappedClients.length} no mapa</span>
            {approximateCount > 0 && (
              <span className="inline-flex items-center gap-1 font-medium text-blue-800">
                <span className="h-2 w-2 rounded-full bg-blue-700" aria-hidden="true" />
                {approximateCount} com localização aproximada
              </span>
            )}
            {unresolvedCount > 0 && <span>{unresolvedCount} sem ponto no mapa</span>}
            {loading && <span>Localizando clientes…</span>}
          </div>
          {message && <p className="mt-1 text-xs font-medium text-[#FF6B00]">{message}</p>}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-[#E8E8E8]">
          {locatedClients.length === 0 ? (
            <div className="p-5 text-center text-sm text-[#9E9E9E]">Nenhum cliente cadastrado.</div>
          ) : (
            <div className="divide-y divide-[#F0F0F0]">
              {sortedClients
                .map((client, index) => (
                  <div key={client.id} className="flex items-start gap-3 p-3">
                    <div
                      className={cn(
                        'mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold',
                        client.status === 'ready' && 'bg-[#121212] text-white',
                        client.status === 'approximate' && 'bg-blue-700 text-white',
                        !client.coordinates && 'bg-[#F0F0F0] text-[#6B7280]'
                      )}
                    >
                      {client.coordinates ? index + 1 : <MapPin size={13} />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-semibold text-[#121212]">{client.name}</p>
                        <span className="flex-shrink-0 text-xs font-semibold text-[#FF6B00]">
                          {formatClientMapDistance(client.distanceKm, client.status === 'approximate')}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-xs text-[#6B7280]">
                        {client.status === 'approximate' && client.areaLabel
                          ? client.areaLabel
                          : client.address || 'Sem endereço cadastrado'}
                      </p>
                      {client.status === 'approximate' && (
                        <p className="mt-1 text-xs font-medium text-blue-800">Localização aproximada</p>
                      )}
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[#9E9E9E]">
                          {client.projectsCount} projeto{client.projectsCount !== 1 ? 's' : ''}
                        </span>
                        {client.status === 'ready' ? <a
                          href={routeHref(client)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#FF6B00] hover:underline"
                        >
                          <Route size={13} />
                          Rota
                          <ExternalLink size={11} />
                        </a> : client.status === 'loading' ? (
                          <span className="text-xs text-[#6B7280]">Localizando…</span>
                        ) : (
                          <Link
                            href={`/dashboard/clients/${encodeURIComponent(client.id)}`}
                            className="text-xs font-medium text-blue-800 hover:underline"
                          >
                            Ver cadastro
                          </Link>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
