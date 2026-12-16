'use client'

import { useEffect, useRef, useState } from 'react'
import type * as Leaflet from 'leaflet'
import 'leaflet/dist/leaflet.css'

type Coordinates = {
  lat: number
  lon: number
}

type MapClient = {
  id: string
  name: string
  address: string | null
  projectsCount: number
  coordinates: Coordinates | null
  distanceKm: number | null
  status: 'ready' | 'missing-address' | 'not-found' | 'loading'
}

type InteractiveClientMapProps = {
  vertexAddress: string
  vertexLocation: Coordinates
  clients: MapClient[]
  routeHref: (client: MapClient) => string
}

function formatDistance(value: number | null) {
  if (value === null) return 'Sem km'
  if (value < 1) return `${Math.round(value * 1000)} m`
  return `${value.toFixed(value < 10 ? 1 : 0)} km`
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;',
  })[character] || character)
}

export function InteractiveClientMap({
  vertexAddress,
  vertexLocation,
  clients,
  routeHref,
}: InteractiveClientMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<Leaflet.Map | null>(null)
  const dataLayerRef = useRef<Leaflet.LayerGroup | null>(null)
  const [mapError, setMapError] = useState(false)

  useEffect(() => {
    let disposed = false

    async function renderMap() {
      const leaflet = await import('leaflet')
      // MarkerCluster extends the Leaflet object, which bundlers can wrap in an import namespace.
      const L = (leaflet as typeof Leaflet & { default?: typeof Leaflet }).default ?? leaflet
      await import('leaflet.markercluster').catch((error: unknown) => {
        console.warn('Não foi possível carregar o agrupamento dos marcadores.', error)
      })

      if (disposed || !containerRef.current) return

      if (!mapRef.current) {
        mapRef.current = L.map(containerRef.current, {
          center: [vertexLocation.lat, vertexLocation.lon],
          zoom: 13,
          zoomControl: true,
          scrollWheelZoom: true,
        })

        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap',
          maxZoom: 19,
        }).addTo(mapRef.current)
      }

      const map = mapRef.current
      if (dataLayerRef.current) map.removeLayer(dataLayerRef.current)
      const dataLayer = L.layerGroup().addTo(map)
      dataLayerRef.current = dataLayer

      const vertexIcon = L.divIcon({
        className: 'vertex-map-marker',
        html: '<div class="vertex-map-marker__pin vertex-map-marker__pin--origin">V</div>',
        iconSize: [42, 42],
        iconAnchor: [21, 21],
      })

      L.marker([vertexLocation.lat, vertexLocation.lon], { icon: vertexIcon, autoPanOnFocus: false })
        .bindPopup(`<strong>Vertex Móveis</strong><br>${escapeHtml(vertexAddress)}`)
        .addTo(dataLayer)

      const bounds = L.latLngBounds([[vertexLocation.lat, vertexLocation.lon]])
      const clientLayer = typeof L.markerClusterGroup === 'function'
        ? L.markerClusterGroup({
          showCoverageOnHover: false,
          maxClusterRadius: 46,
          iconCreateFunction: (cluster) => L.divIcon({
            className: 'vertex-map-cluster',
            html: `<div class="vertex-map-cluster__pin">${cluster.getChildCount()}</div>`,
            iconSize: [40, 40],
            iconAnchor: [20, 20],
          }),
        })
        : L.layerGroup()
      clientLayer.addTo(dataLayer)

      clients.forEach((client, index) => {
        if (!client.coordinates) return

        const clientLatLng: [number, number] = [client.coordinates.lat, client.coordinates.lon]
        const markerIcon = L.divIcon({
          className: 'vertex-map-marker',
          html: `<div class="vertex-map-marker__pin">${index + 1}</div>`,
          iconSize: [34, 34],
          iconAnchor: [17, 17],
        })

        L.marker(clientLatLng, {
          icon: markerIcon,
          title: client.name,
          alt: client.name,
          // Keep the pin under the pointer until the click opens and positions its popup.
          autoPanOnFocus: false,
        })
          .bindPopup(
            `<strong>${escapeHtml(client.name)}</strong><br>${escapeHtml(client.address || 'Sem endereço cadastrado')}<br><span>${formatDistance(client.distanceKm)}</span><br><a href="${escapeHtml(routeHref(client))}" target="_blank" rel="noreferrer">Abrir rota</a>`
          )
          .addTo(clientLayer)

        bounds.extend(clientLatLng)
      })

      map.invalidateSize({ pan: false })
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [42, 42], maxZoom: 15, animate: false })
      }
      setMapError(false)
    }

    void renderMap().catch((error: unknown) => {
      if (disposed) return
      console.error('Não foi possível abrir o mapa de clientes.', error)
      setMapError(true)
    })

    return () => {
      disposed = true
    }
  }, [clients, routeHref, vertexAddress, vertexLocation])

  useEffect(() => {
    const container = containerRef.current
    const resize = new ResizeObserver(() => mapRef.current?.invalidateSize({ pan: false }))
    if (container) resize.observe(container)

    return () => {
      resize.disconnect()
      dataLayerRef.current = null
      mapRef.current?.remove()
      mapRef.current = null
    }
  }, [])

  return (
    <div className="relative h-full min-h-[430px] overflow-hidden rounded-lg border border-[#E8E8E8]">
      <div ref={containerRef} className="h-full min-h-[430px] w-full" />
      {mapError ? (
        <p role="status" className="absolute inset-x-3 bottom-3 z-[500] rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Não foi possível abrir o mapa. Feche e abra novamente para tentar.
        </p>
      ) : (
        <div className="pointer-events-none absolute right-3 top-3 z-[500] max-w-[calc(100%-4rem)] rounded-lg border border-[#E8E8E8] bg-white/95 px-3 py-2 shadow-sm">
          <p className="text-[11px] font-semibold uppercase text-[#9E9E9E]">Origem</p>
          <p className="max-w-[260px] truncate text-xs font-semibold text-[#121212]">{vertexAddress}</p>
        </div>
      )}
    </div>
  )
}
