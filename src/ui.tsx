import { useEffect, useRef, type ReactNode } from 'react'
import { X, Check, Copy } from 'lucide-react'
import { useState } from 'react'
export function Dialog({
  title,
  close,
  children,
  full = false,
}: {
  title: string
  close?: () => void
  children: ReactNode
  full?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      className={full ? 'expanded' : ''}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close?.()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close?.()
      }}
      aria-label={title}
    >
      <div className="dialog-inner">
        {!full && (
          <header>
            <h2>{title}</h2>
            {close && (
              <button className="icon" onClick={close} aria-label="Close">
                <X size={20} />
              </button>
            )}
          </header>
        )}
        {children}
      </div>
    </dialog>
  )
}
export function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="icon"
      title={copied ? 'Copied' : label}
      aria-label={copied ? 'Copied' : label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
          setCopied(true)
          setTimeout(() => setCopied(false), 1600)
        } catch {
          window.prompt('Copy this value', value)
        }
      }}
    >
      {copied ? <Check size={15} /> : <Copy size={15} />}
    </button>
  )
}
export function StellarIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <g stroke="currentColor" strokeWidth="2">
        <path d="M3.4 14.65A9 9 0 0 1 18 5.3M20.6 9.35A9 9 0 0 1 6 18.7M.5 16 23.5 3.5M.5 20.5 23.5 8" />
      </g>
    </svg>
  )
}
export function errorText(e: unknown) {
  return e instanceof Error ? e.message : 'Something went wrong. Please try again.'
}
export const short = (hash: string) => hash.slice(0, 6) + '…' + hash.slice(-6)
