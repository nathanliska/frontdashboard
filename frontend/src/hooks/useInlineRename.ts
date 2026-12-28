import { type ChangeEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react'

/**
 * State for renaming something in place: open, type, then Save (or Enter) or Cancel (or Escape).
 *
 * An empty name is refused here rather than by the caller, so the message sits on the field.
 * `onSave` rejecting keeps the editor open with the draft intact; reporting the failure is the
 * caller's. Spread `inputProps` on the input and render `error` with `ErrorMessage id={errorId}`.
 */
export function useInlineRename({
  value,
  errorId,
  emptyMessage,
  onSave,
}: {
  value: string
  errorId: string
  emptyMessage: string
  onSave: (name: string) => Promise<void>
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!editing) return
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [editing])

  function start() {
    setDraft(value)
    setError(null)
    setEditing(true)
  }

  function cancel() {
    setDraft(value)
    setError(null)
    setEditing(false)
  }

  async function submit() {
    if (!draft.trim()) {
      setError(emptyMessage)
      inputRef.current?.focus()
      return
    }
    setError(null)
    try {
      await onSave(draft)
      setEditing(false)
    } catch {
      // keep the editor open so the user can retry
    }
  }

  return {
    editing,
    error,
    start,
    cancel,
    submit,
    inputProps: {
      ref: inputRef,
      value: draft,
      'aria-invalid': error ? true : undefined,
      'aria-describedby': error ? errorId : undefined,
      onChange: (event: ChangeEvent<HTMLInputElement>) => {
        setDraft(event.target.value)
        if (error) setError(null)
      },
      // The keys are the rename's alone: Escape must not also close a drawer the field sits in.
      onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        if (event.key === 'Enter') void submit()
        else cancel()
      },
    },
  }
}
