import { useEffect } from 'react'
import { X } from 'lucide-react'

export default function Modal({ open, onClose, title, children, footer }) {
  useEffect(() => {
    if (!open) return

    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }

    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'

    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 overflow-y-auto">

      {/* Background overlay */}
      <div
        className="fixed inset-0 bg-ink/40 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Modal panel */}
      <div
        className="
          relative
          w-full
          max-w-lg
          my-auto
          modal-panel
          rounded-card
          shadow-card
          dark:shadow-card-dark
          max-h-[calc(100dvh-1.5rem)]
          flex
          flex-col
          overflow-hidden
        "
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
      >

        {/* Header */}
        <div className="estate-card-header shrink-0 flex items-center justify-between">

          <h3
            id="modal-title"
            className="font-display text-lg text-ink"
          >
            {title}
          </h3>

          <button
            type="button"
            onClick={onClose}
            className="btn-ghost p-1.5"
            aria-label="Close"
          >
            <X size={18} />
          </button>

        </div>

        {/* Scrollable content */}
        <div className="px-5 sm:px-6 py-5 overflow-y-auto min-h-0 flex-1">

          {children}

        </div>

        {/* Optional footer */}
        {footer ? (
          <div className="px-5 sm:px-6 py-4 border-t border-line flex justify-end gap-2 shrink-0">

            {footer}

          </div>
        ) : null}

      </div>

    </div>
  )
}