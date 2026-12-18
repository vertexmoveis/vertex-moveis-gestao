'use client'

import { cn } from '@/lib/utils'
import { InputHTMLAttributes, TextareaHTMLAttributes, forwardRef, useId } from 'react'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
  helperText?: string
  icon?: React.ReactNode
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, error, helperText, icon, ...props }, ref) => {
    const generatedId = useId()
    const inputId = props.id || generatedId
    const messageId = inputId + '-description'
    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label htmlFor={inputId} className="text-sm font-medium text-[#121212]">{label}</label>
        )}
        <div className="relative">
          {icon && (
            <div className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--vertex-muted)]">
              {icon}
            </div>
          )}
          <input
            ref={ref}
            className={cn(
              'min-h-10 w-full min-w-0 bg-white border border-[var(--vertex-control-border)] rounded-lg px-3 py-2 text-sm text-[var(--vertex-text)] placeholder:text-[var(--vertex-muted)]',
              'focus:border-[var(--vertex-action)] focus:outline-2 focus:outline-offset-1 focus:outline-[var(--vertex-focus)]',
              'disabled:border-[var(--vertex-divider)] disabled:bg-[var(--vertex-disabled-bg)] disabled:text-[var(--vertex-disabled-text)] disabled:cursor-not-allowed',
              'transition-all duration-150',
              icon && 'pl-9',
              error && 'border-[var(--vertex-danger)] focus:outline-[var(--vertex-danger)]',
              className
            )}
            {...props}
            id={inputId}
            aria-invalid={error ? true : props['aria-invalid']}
            aria-describedby={[props['aria-describedby'], (error || helperText) && messageId].filter(Boolean).join(' ') || undefined}
          />
        </div>
        {error && <p id={messageId} className="text-xs text-[var(--vertex-danger)]">{error}</p>}
        {!error && helperText && <p id={messageId} className="text-xs text-[var(--vertex-muted)]">{helperText}</p>}
      </div>
    )
  }
)
Input.displayName = 'Input'

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string
  error?: string
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, label, error, ...props }, ref) => {
    const generatedId = useId()
    const inputId = props.id || generatedId
    const messageId = inputId + '-description'
    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label htmlFor={inputId} className="text-sm font-medium text-[#121212]">{label}</label>
        )}
        <textarea
          ref={ref}
          className={cn(
            'w-full min-w-0 bg-white border border-[var(--vertex-control-border)] rounded-lg px-3 py-2 text-sm text-[var(--vertex-text)] placeholder:text-[var(--vertex-muted)]',
            'focus:border-[var(--vertex-action)] focus:outline-2 focus:outline-offset-1 focus:outline-[var(--vertex-focus)]',
            'disabled:border-[var(--vertex-divider)] disabled:bg-[var(--vertex-disabled-bg)] disabled:text-[var(--vertex-disabled-text)] disabled:cursor-not-allowed resize-none',
            'transition-all duration-150',
            error && 'border-[var(--vertex-danger)] focus:outline-[var(--vertex-danger)]',
            className
          )}
          rows={3}
          {...props}
          id={inputId}
          aria-invalid={error ? true : props['aria-invalid']}
          aria-describedby={[props['aria-describedby'], error && messageId].filter(Boolean).join(' ') || undefined}
        />
        {error && <p id={messageId} className="text-xs text-[var(--vertex-danger)]">{error}</p>}
      </div>
    )
  }
)
Textarea.displayName = 'Textarea'

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string
  error?: string
  options: { value: string; label: string }[]
  placeholder?: string
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, label, error, options, placeholder, ...props }, ref) => {
    const generatedId = useId()
    const inputId = props.id || generatedId
    const messageId = inputId + '-description'
    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label htmlFor={inputId} className="text-sm font-medium text-[#121212]">{label}</label>
        )}
        <select
          ref={ref}
          className={cn(
            'min-h-10 w-full min-w-0 bg-white border border-[var(--vertex-control-border)] rounded-lg px-3 py-2 text-sm text-[var(--vertex-text)]',
            'focus:border-[var(--vertex-action)] focus:outline-2 focus:outline-offset-1 focus:outline-[var(--vertex-focus)]',
            'disabled:border-[var(--vertex-divider)] disabled:bg-[var(--vertex-disabled-bg)] disabled:text-[var(--vertex-disabled-text)] disabled:cursor-not-allowed',
            'transition-all duration-150',
            error && 'border-[var(--vertex-danger)] focus:outline-[var(--vertex-danger)]',
            className
          )}
          {...props}
          id={inputId}
          aria-invalid={error ? true : props['aria-invalid']}
          aria-describedby={[props['aria-describedby'], error && messageId].filter(Boolean).join(' ') || undefined}
        >
          {placeholder && <option value="">{placeholder}</option>}
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        {error && <p id={messageId} className="text-xs text-[var(--vertex-danger)]">{error}</p>}
      </div>
    )
  }
)
Select.displayName = 'Select'
