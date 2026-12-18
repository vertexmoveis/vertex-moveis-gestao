'use client'

import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { signOut } from 'next-auth/react'
import {
  Calendar,
  Calculator,
  ChevronDown,
  FolderOpen,
  HeartHandshake,
  FileSignature,
  Kanban,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShoppingCart,
  TrendingUp,
  Truck,
  Users,
  Wallet,
  Warehouse,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { cn } from '@/lib/utils'
import { workshopStockRoles } from '@/lib/workshop-stock'
import type { Role } from '@/types'

type SidebarNavItem = {
  href: string
  label: string
  icon: LucideIcon
  allowedRoles?: readonly Role[]
}

const SIDEBAR_STORAGE_KEY = 'vertex:sidebar-collapsed'
const SIDEBAR_CHANGE_EVENT = 'vertex:sidebar-change'

const navSections: Array<{ label: string; items: SidebarNavItem[] }> = [
  {
    label: 'Geral',
    items: [
      { href: '/dashboard', label: 'Visão geral', icon: LayoutDashboard },
    ],
  },
  {
    label: 'Comercial',
    items: [
      { href: '/dashboard/clients', label: 'Clientes', icon: Users },
      { href: '/dashboard/quotes', label: 'Orçamentos', icon: Calculator },
      { href: '/dashboard/sales', label: 'Fechamentos', icon: TrendingUp },
    ],
  },
  {
    label: 'Operação',
    items: [
      { href: '/dashboard/projects', label: 'Projetos', icon: FolderOpen },
      { href: '/dashboard/production', label: 'Produção', icon: Kanban },
      { href: '/dashboard/installation', label: 'Instalação', icon: Truck },
      { href: '/dashboard/calendar', label: 'Agenda operacional', icon: Calendar },
    ],
  },
  {
    label: 'Gestão',
    items: [
      { href: '/dashboard/financeiro', label: 'Financeiro', icon: Wallet, allowedRoles: ['ADMIN', 'MANAGER'] },
      { href: '/dashboard/stock', label: 'Estoque', icon: Warehouse, allowedRoles: workshopStockRoles },
      { href: '/dashboard/purchases', label: 'Compras', icon: ShoppingCart, allowedRoles: ['ADMIN'] },
      { href: '/dashboard/contracts', label: 'Contratos', icon: FileSignature },
      { href: '/dashboard/post-sale', label: 'Pós-venda', icon: HeartHandshake },
    ],
  },
]

const bottomItems = [
  { href: '/dashboard/settings', label: 'Configurações', icon: Settings },
]

function subscribeToSidebarPreference(onStoreChange: () => void) {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === SIDEBAR_STORAGE_KEY) onStoreChange()
  }
  window.addEventListener('storage', handleStorage)
  window.addEventListener(SIDEBAR_CHANGE_EVENT, onStoreChange)
  return () => {
    window.removeEventListener('storage', handleStorage)
    window.removeEventListener(SIDEBAR_CHANGE_EVENT, onStoreChange)
  }
}

function getSidebarPreference() {
  return localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true'
}

interface SidebarProps {
  userName?: string
  userEmail?: string
  userRole?: string
}

export function Sidebar({ userName, userEmail, userRole }: SidebarProps) {
  const pathname = usePathname()
  const collapsed = useSyncExternalStore(subscribeToSidebarPreference, getSidebarPreference, () => false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const menuTrigger = useRef<HTMLButtonElement>(null)
  const drawer = useRef<HTMLElement>(null)
  const closeTrigger = useRef<HTMLButtonElement>(null)
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(() => (
    Object.fromEntries(navSections.map((section) => [section.label, true]))
  ))
  const expanded = !collapsed || mobileOpen
  const initials = (userName || userEmail || 'VM')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')

  const closeMobileMenu = () => setMobileOpen(false)
  const toggleCollapsed = () => {
    localStorage.setItem(SIDEBAR_STORAGE_KEY, String(!collapsed))
    window.dispatchEvent(new Event(SIDEBAR_CHANGE_EVENT))
  }
  const toggleSection = (label: string) => {
    setOpenSections((current) => ({ ...current, [label]: !current[label] }))
  }

  useEffect(() => {
    if (!mobileOpen) return
    const desktop = window.matchMedia('(min-width: 1024px)')
    const main = document.getElementById('conteudo-principal')
    const trigger = menuTrigger.current
    const wasInert = main?.inert ?? false
    if (main) main.inert = true
    closeTrigger.current?.focus()

    function handleKeys(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setMobileOpen(false)
      }
      if (event.key !== 'Tab') return
      const items = Array.from(drawer.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') ?? [])
        .filter(element => element.getClientRects().length > 0)
      const first = items[0]
      const last = items.at(-1)
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last?.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first?.focus()
      }
    }
    function closeOnDesktop() {
      if (desktop.matches) setMobileOpen(false)
    }
    document.addEventListener('keydown', handleKeys)
    desktop.addEventListener('change', closeOnDesktop)
    return () => {
      document.removeEventListener('keydown', handleKeys)
      desktop.removeEventListener('change', closeOnDesktop)
      if (main) main.inert = wasInert
      if (!desktop.matches) trigger?.focus({ preventScroll: true })
    }
  }, [mobileOpen])

  return (
    <>
      <button
        type="button"
        ref={menuTrigger}
        aria-label="Abrir menu"
        aria-expanded={mobileOpen}
        aria-controls="main-navigation"
        onClick={() => setMobileOpen(true)}
        className={cn('fixed left-3 top-3 z-[60] inline-flex size-11 items-center justify-center rounded-lg border border-[var(--vertex-divider)] bg-white text-[var(--vertex-text)] hover:bg-[var(--vertex-surface-subtle)] lg:hidden', mobileOpen && 'invisible')}
      >
        <Menu size={18} />
      </button>

      {mobileOpen && (
        <button
          type="button"
          aria-hidden="true"
          tabIndex={-1}
          onClick={closeMobileMenu}
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
        />
      )}

      <aside
        ref={drawer}
        id="main-navigation"
        role={mobileOpen ? 'dialog' : undefined}
        aria-modal={mobileOpen || undefined}
        aria-label="Navegação principal"
        className={cn(
          'vertex-nav fixed inset-y-0 left-0 z-50 flex h-full min-h-0 w-[280px] max-w-[85vw] shrink-0 -translate-x-full flex-col border-r border-white/10 bg-[#121212] shadow-2xl transition-[transform,width] duration-300 ease-in-out lg:relative lg:inset-auto lg:z-auto lg:max-w-none lg:translate-x-0 lg:shadow-none',
          mobileOpen ? 'visible translate-x-0' : 'invisible lg:visible',
          collapsed ? 'lg:w-[68px]' : 'lg:w-60'
        )}
      >
        <div className={cn(
          'flex shrink-0 border-b border-white/10',
          expanded ? 'h-[72px] items-center gap-2 px-3 max-lg:pr-14' : 'h-24 flex-col items-center justify-center gap-2 px-2',
        )}>
          <div className={cn('flex min-w-0 items-center', expanded ? 'flex-1 gap-2.5' : 'justify-center')}>
            <div className={cn('flex shrink-0 items-center justify-center', expanded ? 'h-10 w-9' : 'h-8 w-10')}>
              <Image
                src="/vertex-symbol.png"
                alt="Vertex Móveis"
                width={64}
                height={44}
                className={cn('h-auto drop-shadow-sm', expanded ? 'w-10' : 'w-8')}
                priority
              />
            </div>
            {expanded && (
              <div className="min-w-0">
                <span className="block truncate text-sm font-bold leading-tight text-white">Vertex Móveis</span>
                <span className="block truncate text-xs font-medium tracking-tight text-[#FF8A38]">Gestão de marcenaria</span>
              </div>
            )}
          </div>
          <button
            type="button"
            aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}
            aria-expanded={!collapsed}
            title={collapsed ? 'Expandir menu' : 'Recolher menu'}
            onClick={toggleCollapsed}
            className={cn(
              'hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/55 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)] lg:flex',
              expanded ? 'ml-auto' : 'ml-0',
            )}
          >
            {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
        </div>

        <button
          ref={closeTrigger}
          type="button"
          aria-label="Fechar menu"
          onClick={closeMobileMenu}
          className="absolute right-3 top-3 inline-flex size-11 items-center justify-center rounded-lg text-white/70 transition-colors hover:bg-white/10 hover:text-white lg:hidden"
        >
          <X size={18} />
        </button>

        <nav aria-label="Menu principal" className="flex-1 overflow-y-auto px-2 py-3 scrollbar-none">
          {navSections.map((section, sectionIndex) => {
            const visibleItems = section.items.filter((item) => (
              !item.allowedRoles || item.allowedRoles.some((role) => role === userRole)
            ))
            if (!visibleItems.length) return null
            const hasActiveItem = visibleItems.some((item) => item.href === '/dashboard' ? pathname === '/dashboard' : pathname.startsWith(item.href))
            const sectionOpen = openSections[section.label] !== false || hasActiveItem

            return (
              <div key={section.label} className={cn(sectionIndex > 0 && (expanded ? 'mt-4' : 'mt-2 border-t border-white/10 pt-2'))}>
                {expanded && (
                  <button
                    type="button"
                    onClick={() => toggleSection(section.label)}
                    aria-expanded={sectionOpen}
                    className="mb-1 flex h-7 w-full items-center justify-between px-3 text-xs font-semibold uppercase text-white/60 transition-colors hover:text-white/75"
                  >
                    {section.label}
                    <ChevronDown size={13} className={cn('transition-transform', sectionOpen ? '' : '-rotate-90')} />
                  </button>
                )}
                <div className={cn('space-y-0.5', expanded && !sectionOpen && 'hidden')}>
                  {visibleItems.map((item) => {
                    const isActive = item.href === '/dashboard' ? pathname === '/dashboard' : pathname.startsWith(item.href)
                    const Icon = item.icon

                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        aria-label={!expanded ? item.label : undefined}
                        title={!expanded ? item.label : undefined}
                        aria-current={isActive ? 'page' : undefined}
                        onClick={closeMobileMenu}
                        className={cn(
                          'flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)]',
                          !expanded && 'mx-auto h-10 w-10 justify-center px-0',
                          isActive
                            ? 'bg-[var(--vertex-brand)] text-[var(--vertex-on-brand)]'
                            : 'text-white/75 hover:bg-[var(--vertex-nav-hover)] hover:text-white'
                        )}
                      >
                        <Icon size={18} strokeWidth={1.8} className="shrink-0" />
                        {expanded && <span className="truncate">{item.label}</span>}
                      </Link>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </nav>

        <div className="shrink-0 space-y-2 border-t border-white/10 bg-black/10 px-2 py-3">
          {bottomItems.map((item) => {
            const Icon = item.icon
            const isActive = pathname.startsWith(item.href)
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-label={!expanded ? item.label : undefined}
                title={!expanded ? item.label : undefined}
                aria-current={isActive ? 'page' : undefined}
                onClick={closeMobileMenu}
                className={cn(
                  'flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)]',
                  !expanded && 'mx-auto h-10 w-10 justify-center px-0',
                  isActive ? 'bg-[var(--vertex-brand)] text-[var(--vertex-on-brand)]' : 'text-white/75 hover:bg-[var(--vertex-nav-hover)] hover:text-white'
                )}
              >
                <Icon size={18} strokeWidth={1.8} className="shrink-0" />
                {expanded && <span className="truncate">{item.label}</span>}
              </Link>
            )
          })}

          <div className={cn(
            'border-t border-white/10 pt-3',
            expanded ? '' : 'flex flex-col items-center gap-2',
          )}>
            <div className={cn(
              'flex items-center',
              expanded ? 'gap-2 rounded-lg bg-white/[0.04] p-2' : 'flex-col gap-2',
            )}>
              <div
                title={!expanded ? userName || userEmail : undefined}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--vertex-brand)] text-xs font-bold text-[var(--vertex-on-brand)]"
              >
                {initials}
              </div>
              {expanded && (
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-white">{userName}</p>
                  <p className="truncate text-xs text-white/60">{userEmail}</p>
                </div>
              )}
              <button
                type="button"
                onClick={() => signOut({ callbackUrl: '/login' })}
                title="Sair"
                aria-label="Sair"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/50 transition-colors hover:bg-red-500/10 hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
              >
                <LogOut size={17} strokeWidth={1.8} />
              </button>
            </div>
          </div>
        </div>
      </aside>
    </>
  )
}
