import { Check } from 'lucide-react'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import type { CalendarTag } from '../../api/calendar'
import { createCalendarTag, useCalendarTags } from '../../resources/calendarTags'
import { nextTagColor, tagTone } from '../../utils/calendar/tagPalette'
import { cn } from '../../utils/shared/cn'
import { ErrorMessage } from '../ui/ErrorMessage'
import { OWN_ESCAPE } from './CalendarEditorDialog'
import { CalendarTagsDialog } from './CalendarTagsDialog'
import { EDITOR_LABEL_CLASS, editorInputClass } from './calendarEditorStyles'
import { TagColorPicker } from './TagColorPicker'

const LINK_CLASS = 'py-1 text-xs text-zinc-400 transition-colors hover:text-zinc-200'

/**
 * The editor's tag row: pick one of the dashboard's tags, create one, or open the list to edit it.
 *
 * Hidden until the tags load, and if they fail to: the draft's tag passes through untouched.
 */
export function CalendarEditorTagSection({
  dashboardId,
  selected,
  onChange,
}: {
  dashboardId: string | null
  selected: string | null
  onChange: (tagId: string | null) => void
}) {
  const tags = useCalendarTags(dashboardId).data
  const [creating, setCreating] = useState(false)
  const [managing, setManaging] = useState(false)
  // The new-tag form takes focus with it when it closes; the button that opened it takes it back.
  const returnFocus = useRef(false)

  // A picked tag that leaves the list was deleted, by anyone, and would refuse the save. One never
  // listed is left alone: the event may wear a tag this list has yet to hear of.
  const listed = useRef(tags)
  useEffect(() => {
    if (!tags) return
    const has = (list: CalendarTag[] | null) => list?.some((tag) => tag.id === selected)
    if (has(listed.current) && !has(tags)) onChange(null)
    listed.current = tags
  }, [tags, selected, onChange])

  if (!dashboardId || !tags) return null

  function closeNewTag() {
    returnFocus.current = true
    setCreating(false)
  }

  return (
    <fieldset className="flex min-w-0 items-start gap-2">
      <legend className="sr-only">Tag</legend>
      <span aria-hidden="true" className={cn(EDITOR_LABEL_CLASS, 'pt-1.5')}>
        Tag
      </span>
      <div className="grid min-w-0 flex-1 gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {tags.map((tag) => {
            const isSelected = tag.id === selected
            const tone = tagTone(tag)
            return (
              <button
                key={tag.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onChange(isSelected ? null : tag.id)}
                className={cn(
                  'inline-flex min-w-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors',
                  isSelected
                    ? cn('border-zinc-500', tone.pill)
                    : 'border-zinc-800 bg-zinc-900/50 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200',
                )}
              >
                {/* The check takes the dot's place, so selecting never changes the chip's width. */}
                <span className="inline-flex size-3 shrink-0 items-center justify-center">
                  {isSelected ? (
                    <Check size={12} strokeWidth={3} aria-hidden="true" />
                  ) : (
                    <span className={cn('size-2 rounded-full', tone.solid)} />
                  )}
                </span>
                <span className="truncate">{tag.name}</span>
              </button>
            )
          })}
          {!creating && (
            <button
              ref={(element) => {
                if (!element || !returnFocus.current) return
                returnFocus.current = false
                element.focus()
              }}
              type="button"
              onClick={() => setCreating(true)}
              className={cn(LINK_CLASS, 'px-1')}
            >
              + New tag
            </button>
          )}
          {tags.length > 0 && (
            <button
              type="button"
              onClick={() => setManaging(true)}
              className={cn(LINK_CLASS, 'px-1')}
            >
              Edit tags
            </button>
          )}
        </div>
        {creating && (
          <NewTag
            dashboardId={dashboardId}
            tags={tags}
            onCreated={(tag) => {
              onChange(tag.id)
              closeNewTag()
            }}
            onCancel={closeNewTag}
          />
        )}
      </div>
      {managing && (
        <CalendarTagsDialog
          dashboardId={dashboardId}
          tags={tags}
          onClose={() => setManaging(false)}
        />
      )}
    </fieldset>
  )
}

/**
 * Not a `form`: it sits inside the event's, which its Enter key must not submit. A name typed but
 * not added holds the event's own submit back, or saving would silently drop it.
 */
function NewTag({
  dashboardId,
  tags,
  onCreated,
  onCancel,
}: {
  dashboardId: string
  tags: CalendarTag[]
  onCreated: (tag: CalendarTag) => void
  onCancel: () => void
}) {
  const [name, setName] = useState('')
  const [color, setColor] = useState(() => nextTagColor(tags))
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function save() {
    if (saving) return
    if (!name.trim()) {
      setError('Name the tag.')
      return
    }
    setSaving(true)
    try {
      onCreated(await createCalendarTag(dashboardId, { name: name.trim(), color }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Failed to create tag.')
      setSaving(false)
    }
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: hears Escape from the controls inside it
    <div
      className="grid gap-2"
      {...OWN_ESCAPE}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onCancel()
      }}
    >
      <input
        ref={(element) =>
          element?.setCustomValidity(name.trim() ? 'Add the new tag, or cancel it.' : '')
        }
        onInvalid={(event) => {
          event.preventDefault()
          setError(event.currentTarget.validationMessage)
          event.currentTarget.focus()
        }}
        // biome-ignore lint/a11y/noAutofocus: opened by the person's own click on "New tag"
        autoFocus
        value={name}
        maxLength={40}
        onChange={(event) => {
          setName(event.target.value)
          setError(null)
        }}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
          if (event.key !== 'Enter') return
          event.preventDefault()
          void save()
        }}
        aria-label="Tag name"
        placeholder="Tag name"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'new-tag-error' : undefined}
        className={cn(editorInputClass(Boolean(error)), 'w-full')}
      />
      <ErrorMessage id="new-tag-error">{error}</ErrorMessage>
      <TagColorPicker label="Tag color" value={color} onChange={setColor} />
      <div className="flex gap-3">
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving}
          className="rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-950 hover:bg-white disabled:opacity-50"
        >
          Add tag
        </button>
        <button type="button" onClick={onCancel} className={LINK_CLASS}>
          Cancel tag
        </button>
      </div>
    </div>
  )
}
