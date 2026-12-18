'use client'

import { useState, useCallback, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { Search, Bell, Plus, X, FolderOpen, UserRound, Calculator, Clock3, Check, type LucideIcon } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface HeaderProps {
  title: string
  subtitle?: string
  userName?: string
  action?: {
    label: string
    icon?: LucideIcon
    onClick: () => void
  }
}

type HeaderNotification = {
  id: string
  title: string
  body: string
  href: string
  tone?: 'danger' | 'warning' | 'info'
  fingerprint: string
  read?: boolean
}

type GlobalSearchResult = {
  id: string
  type: 'client' | 'project' | 'quote'
  title: string
  subtitle: string
  href: string
}

const NOTIFICATION_CACHE_MS = 60_000
let notificationCache: HeaderNotification[] | null = null
let notificationCacheTime = 0
let notificationRequest: Promise<HeaderNotification[]> | null = null

function loadNotifications() {
  if (notificationCache && Date.now() - notificationCacheTime < NOTIFICATION_CACHE_MS) {
    return Promise.resolve(notificationCache)
  }
  if (notificationRequest) return notificationRequest

  notificationRequest = fetch('/api/notifications')
    .then((response) => (response.ok ? response.json() : []))
    .then((items: HeaderNotification[]) => {
      notificationCache = Array.isArray(items) ? items : []
      notificationCacheTime = Date.now()
      return notificationCache
    })
    .catch(() => [])
    .finally(() => {
      notificationRequest = null
    })

  return notificationRequest
}

const searchTypeConfig = {
  client: { label: 'Cliente', icon: UserRound, color: 'bg-blue-50 text-blue-600' },
  project: { label: 'Projeto', icon: FolderOpen, color: 'bg-orange-50 text-[#FF6B00]' },
  quote: { label: 'Orçamento', icon: Calculator, color: 'bg-emerald-50 text-emerald-600' },
}

export function Header({ title, subtitle, userName, action }: HeaderProps) {
  const [searchOpen, setSearchOpen] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [notifications, setNotifications] = useState<HeaderNotification[]>([])
  const [notificationsLoading, setNotificationsLoading] = useState(false)
  const [notificationsLoaded, setNotificationsLoaded] = useState(false)
  const [searchResults, setSearchResults] = useState<GlobalSearchResult[]>([])
  const [searchLoading, setSearchLoading] = useState(false)
  const [query, setQuery] = useState('')
  const router = useRouter()
  const ActionIcon = action?.icon ?? Plus

  const updateNotificationState = useCallback(async (item: HeaderNotification, action: 'READ' | 'SNOOZE' | 'RESOLVE') => {
    if (action === 'READ') {
      setNotifications((current) => current.map((notification) => notification.id === item.id ? { ...notification, read: true } : notification))
    } else {
      setNotifications((current) => current.filter((notification) => notification.id !== item.id))
    }
    notificationCache = null
    notificationCacheTime = 0

    await fetch('/api/notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ alertId: item.id, fingerprint: item.fingerprint, action }),
    }).catch(() => undefined)
  }, [])

  const refreshNotifications = useCallback(async () => {
    setNotificationsLoading(true)
    const items = await loadNotifications()
    setNotifications(items)
    setNotificationsLoaded(true)
    setNotificationsLoading(false)
  }, [])

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      loadNotifications().then((items) => {
        if (!active) return
        setNotifications(items)
        setNotificationsLoaded(true)
      })
    }, 1200)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [])

  useEffect(() => {
    const cleanQuery = query.trim()

    if (!searchOpen || cleanQuery.length < 2) {
      return
    }

    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setSearchLoading(true)
      fetch(`/api/search?q=${encodeURIComponent(cleanQuery)}`, { signal: controller.signal })
        .then((response) => (response.ok ? response.json() : { results: [] }))
        .then((payload: { results?: GlobalSearchResult[] }) => {
          setSearchResults(Array.isArray(payload.results) ? payload.results : [])
        })
        .catch((error) => {
          if (error?.name !== 'AbortError') setSearchResults([])
        })
        .finally(() => setSearchLoading(false))
    }, 220)

    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [query, searchOpen])

  const handleSearch = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault()
      const cleanQuery = query.trim()
      if (cleanQuery) {
        const firstResult = searchResults[0]
        router.push(firstResult?.href || `/dashboard/projects?q=${encodeURIComponent(cleanQuery)}`)
        setSearchOpen(false)
        setQuery('')
      }
    },
    [query, router, searchResults]
  )

  const closeSearch = () => {
    setSearchOpen(false)
    setQuery('')
    setSearchResults([])
    setSearchLoading(false)
  }

  return (
    <header className="sticky top-0 z-30 grid min-h-[72px] grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-[var(--vertex-divider)] bg-white px-4 py-3 pl-[4.25rem] sm:flex sm:gap-3 sm:pr-6 lg:px-6">
      <div className="flex-1 min-w-0">
        <h1 className="break-words text-xl font-semibold leading-tight tracking-tight text-[var(--vertex-text)] sm:text-[26px]">{title}</h1>
        {subtitle && <p className="mt-0.5 break-words text-xs text-[var(--vertex-muted)] sm:text-sm">{subtitle}</p>}
      </div>

      <div className="flex items-center gap-1 sm:gap-2">
        {/* Search */}
        <div className={cn(
          'relative transition-all duration-200',
          searchOpen
            ? 'fixed left-3 right-3 top-3 z-[70] w-auto sm:relative sm:inset-auto sm:z-auto sm:w-96'
            : 'w-9',
        )}>
          {searchOpen ? (
            <form onSubmit={handleSearch} className="flex items-center">
              <input
                autoFocus
                aria-label="Buscar cliente, projeto ou orçamento"
                aria-controls="global-search-results"
                value={query}
                onChange={(e) => {
                  const value = e.target.value
                  setQuery(value)
                  if (value.trim().length < 2) {
                    setSearchResults([])
                    setSearchLoading(false)
                  }
                }}
                placeholder="Buscar cliente, projeto ou orçamento..."
                className="w-full text-sm bg-[#F5F5F5] border border-[#D9D9D9] rounded-lg pl-9 pr-9 py-2 focus:outline-none focus:ring-2 focus:ring-[#FF6B00] focus:border-transparent"
              />
              <Search size={15} className="absolute left-3 text-[var(--vertex-muted)]" />
              <button
                type="button"
                aria-label="Fechar busca"
                onClick={closeSearch}
                className="absolute right-2 text-[var(--vertex-muted)] hover:text-[#121212]"
              >
                <X size={14} />
              </button>
              {query.trim().length >= 2 && (
                <div id="global-search-results" className="absolute right-0 top-11 z-50 w-full overflow-hidden rounded-lg border border-[#E8E8E8] bg-white shadow-xl">
                  <div className="border-b border-[#F0F0F0] px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--vertex-muted)]">
                    Busca geral
                  </div>
                  {searchLoading ? (
                    <div className="space-y-2 p-3">
                      {[...Array(3)].map((_, index) => (
                        <div key={index} className="h-10 animate-pulse rounded-lg bg-[#F5F5F5]" />
                      ))}
                    </div>
                  ) : searchResults.length === 0 ? (
                    <div className="px-4 py-5 text-center">
                      <p className="text-sm font-medium text-[#121212]">Nada encontrado</p>
                      <p className="mt-1 text-xs text-[var(--vertex-muted)]">Tente buscar pelo nome do cliente, projeto ou orçamento.</p>
                    </div>
                  ) : (
                    <div className="max-h-80 overflow-y-auto p-1">
                      {searchResults.map((item) => {
                        const config = searchTypeConfig[item.type]
                        const Icon = config.icon

                        return (
                          <button
                            key={`${item.type}-${item.id}`}
                            type="button"
                            onClick={() => {
                              closeSearch()
                              router.push(item.href)
                            }}
                            className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-[#FAFAFA]"
                          >
                            <span className={cn('mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg', config.color)}>
                              <Icon size={15} />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-2">
                                <span className="truncate text-sm font-semibold text-[#121212]">{item.title}</span>
                                <span className="rounded-full bg-[#F5F5F5] px-2 py-0.5 text-[10px] font-semibold text-[var(--vertex-muted)]">{config.label}</span>
                              </span>
                              <span className="mt-0.5 block truncate text-xs text-[var(--vertex-muted)]">{item.subtitle}</span>
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}
            </form>
          ) : (
            <button
              type="button"
              aria-label="Abrir busca"
              aria-expanded={searchOpen}
              aria-controls="global-search-results"
              onClick={() => setSearchOpen(true)}
              className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-[#F5F5F5] text-[var(--vertex-muted)] hover:text-[#121212] transition-colors"
            >
              <Search size={18} />
            </button>
          )}
        </div>

        {/* Notifications */}
        <div className="relative">
          <button
            type="button"
            aria-label="Abrir notificações"
            aria-expanded={notificationsOpen}
            aria-controls="header-notifications"
            onClick={() => {
              const nextOpen = !notificationsOpen
              setNotificationsOpen(nextOpen)
              if (nextOpen && !notificationsLoaded && !notificationsLoading) void refreshNotifications()
            }}
            className={cn(
              'relative w-9 h-9 flex items-center justify-center rounded-lg hover:bg-[#F5F5F5] text-[var(--vertex-muted)] hover:text-[#121212] transition-colors',
              notificationsOpen && 'bg-[#F5F5F5] text-[#121212]'
            )}
          >
            <Bell size={18} />
            {notifications.length > 0 && (
              <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#FF6B00] px-1 text-[10px] font-bold text-white">
                {notifications.length}
              </span>
            )}
          </button>

          {notificationsOpen && (
            <div id="header-notifications" className="absolute right-0 top-11 z-50 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg border border-[#E8E8E8] bg-white shadow-xl">
              <div className="px-4 py-3 border-b border-[#E8E8E8] flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#121212]">Notificações</h2>
                <button
                  type="button"
                  aria-label="Fechar notificações"
                  onClick={() => setNotificationsOpen(false)}
                  className="w-7 h-7 flex items-center justify-center rounded-md text-[var(--vertex-muted)] hover:text-[#121212] hover:bg-[#F5F5F5]"
                >
                  <X size={14} />
                </button>
              </div>
              <div className="divide-y divide-[#F0F0F0]">
                {notificationsLoading && !notificationsLoaded ? (
                  <div className="space-y-2 p-4">
                    {[...Array(3)].map((_, index) => (
                      <div key={index} className="h-12 animate-pulse rounded-lg bg-[#F5F5F5]" />
                    ))}
                  </div>
                ) : notifications.length === 0 ? (
                  <div className="px-4 py-5 text-center">
                    <p className="text-sm font-medium text-[#121212]">Tudo em dia</p>
                    <p className="mt-1 text-xs text-[var(--vertex-muted)]">Nenhum alerta importante agora.</p>
                  </div>
                ) : (
                  notifications.map((item) => (
                    <div key={item.id} className={cn('flex items-start gap-1 px-2 py-2 transition-colors hover:bg-[#F7F7F7]', item.read && 'opacity-70')}>
                      <button
                        type="button"
                        onClick={() => {
                          void updateNotificationState(item, 'READ')
                          setNotificationsOpen(false)
                          router.push(item.href)
                        }}
                        className="min-w-0 flex-1 px-2 py-1 text-left"
                      >
                        <div className="flex items-start gap-2">
                        <span
                          className={cn(
                            'mt-1 h-2 w-2 flex-shrink-0 rounded-full',
                            item.tone === 'danger' ? 'bg-red-500' : item.tone === 'warning' ? 'bg-amber-500' : 'bg-[#FF6B00]'
                          )}
                        />
                        <div>
                          <p className="text-sm font-medium text-[#121212]">{item.title}</p>
                          <p className="mt-1 text-xs text-[var(--vertex-muted)]">{item.body}</p>
                        </div>
                        </div>
                      </button>
                      <button type="button" title="Adiar por 1 dia" aria-label="Adiar por 1 dia" onClick={() => void updateNotificationState(item, 'SNOOZE')} className="mt-1 flex h-8 w-8 items-center justify-center rounded-md text-[var(--vertex-muted)] hover:bg-white hover:text-[#121212]">
                        <Clock3 size={14} />
                      </button>
                      <button type="button" title="Marcar como resolvido" aria-label="Marcar como resolvido" onClick={() => void updateNotificationState(item, 'RESOLVE')} className="mt-1 flex h-8 w-8 items-center justify-center rounded-md text-[var(--vertex-muted)] hover:bg-white hover:text-emerald-600">
                        <Check size={14} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Action button */}
        {/* Avatar */}
        {userName && (
          <div className="ml-1 hidden sm:block">
            <Avatar name={userName} size="sm" />
          </div>
        )}
      </div>
      {action && (
        <Button aria-label={action.label} onClick={action.onClick} className="col-span-2 justify-self-start gap-2 max-sm:min-h-11 sm:shrink-0">
          <ActionIcon size={16} aria-hidden="true" />
          {action.label}
        </Button>
      )}
    </header>
  )
}
