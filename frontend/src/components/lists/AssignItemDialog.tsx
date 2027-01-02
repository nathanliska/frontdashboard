import { Check } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ListItem } from '../../api/lists'
import { useDashboardMembers } from '../../resources/membersData'
import { cn } from '../../utils/shared/cn'
import { ParticipantDots } from '../calendar/ParticipantDots'
import { Dialog } from '../ui/Dialog'

/**
 * Picks who an item is for: one member, or nobody. Choosing saves and closes, and a refused save
 * leaves it open. Someone who has left shows while the item is still theirs, never to pick anew.
 */
export function AssignItemDialog({
  item,
  dashboardId,
  onAssign,
  onClose,
}: {
  item: ListItem
  dashboardId: string
  onAssign: (userId: string | null) => Promise<void>
  onClose: () => void
}) {
  const members = useDashboardMembers(dashboardId)
  const [saving, setSaving] = useState(false)
  const current = item.assignee
  const open = useRef(false)

  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
    }
  }, [])

  async function choose(userId: string | null) {
    if (userId === (current?.user_id ?? null)) return onClose()
    setSaving(true)
    try {
      await onAssign(userId)
      // Dismissed while saving: closing again would take focus, or shut another item's picker.
      if (open.current) onClose()
    } catch {
      // The store already toasted; stay open for another try.
      setSaving(false)
    }
  }

  const former =
    current && members.data && !members.data.some((member) => member.user_id === current.user_id)

  return (
    <Dialog title="Assign to" onClose={onClose} placement="sheet" maxWidth="sm:max-w-sm">
      <div className="max-h-[60vh] overflow-y-auto p-2">
        <p className="truncate px-3 pt-1 pb-2 text-xs text-zinc-400">{item.text}</p>
        {members.data ? (
          <>
            <Choice selected={!current} disabled={saving} onClick={() => void choose(null)}>
              <span
                aria-hidden="true"
                className="size-5 shrink-0 rounded-full border border-dashed border-zinc-600"
              />
              Nobody
            </Choice>
            {[...members.data, ...(former ? [current] : [])].map((person) => (
              <Choice
                key={person.user_id}
                selected={person.user_id === current?.user_id}
                disabled={saving}
                onClick={() => void choose(person.user_id)}
              >
                <span aria-hidden="true" className="flex shrink-0">
                  <ParticipantDots participants={[person]} />
                </span>
                <span className="truncate">
                  {former && person === current
                    ? `${person.display_name} (former)`
                    : person.display_name}
                </span>
              </Choice>
            ))}
          </>
        ) : members.error ? (
          <div className="px-3 pb-3 text-sm text-zinc-400">
            Could not load the people on this dashboard.{' '}
            <button
              type="button"
              onClick={() => void members.refetch()}
              className="text-sky-300 hover:underline"
            >
              Try again
            </button>
          </div>
        ) : (
          <p className="px-3 pb-3 text-sm text-zinc-400">Loading…</p>
        )}
      </div>
    </Dialog>
  )
}

function Choice({
  selected,
  disabled,
  onClick,
  children,
}: {
  selected: boolean
  disabled: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-sm transition-colors disabled:opacity-60 sm:py-2',
        selected ? 'bg-zinc-800 text-zinc-50' : 'text-zinc-300 enabled:hover:bg-zinc-800/60',
      )}
    >
      {children}
      {selected && <Check size={15} aria-hidden="true" className="ml-auto shrink-0" />}
    </button>
  )
}
