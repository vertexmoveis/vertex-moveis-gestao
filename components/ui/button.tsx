'use client'

import { cn } from '@/lib/utils'
import { forwardRef, ButtonHTMLAttributes } from 'react'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger'
  size?: 'sm' | 'md' | 'lg'
  loading?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', loading, children, disabled, ...props }, ref) => {
    const base = 'inline-flex items-center justify-center gap-2 font-medium rounded-lg transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-[var(--vertex-focus)] focus-visible:ring-offset-2 disabled:border-transparent disabled:bg-[var(--vertex-disabled-bg)] disabled:text-[var(--vertex-disabled-text)] disabled:cursor-not-allowed cursor-pointer'

    const variants = {
      primary: 'bg-[var(--vertex-action)] text-white hover:bg-[var(--vertex-action-hover)] active:bg-[var(--vertex-action-active)]',
      secondary: 'bg-[#121212] text-white hover:bg-[#2a2a2a] active:bg-[#333] focus-visible:ring-[#121212]',
      outline: 'border border-[var(--vertex-control-border)] bg-white text-[var(--vertex-text)] hover:bg-[var(--vertex-surface-subtle)] active:bg-[#E8E8E8]',
      ghost: 'text-[var(--vertex-text)] hover:bg-[var(--vertex-surface-subtle)] active:bg-[#E8E8E8]',
      danger: 'bg-[var(--vertex-danger)] text-white hover:bg-red-800 active:bg-red-900',
    }

    const sizes = {
      sm: 'text-xs px-3 py-1.5 h-8',
      md: 'text-sm px-4 py-2 min-h-10',
      lg: 'text-sm px-5 py-2.5 min-h-11',
    }

    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        className={cn(base, variants[variant], sizes[size], className)}
        {...props}
      >
        {loading && (
          <svg className="animate-spin h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
          </svg>
        )}
        {children}
      </button>
    )
  }
)

Button.displayName = 'Button'
