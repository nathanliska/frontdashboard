import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { Check, ChevronDown } from 'lucide-react'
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

// The menu's own value for an event without one; a tag's id is a UUID, so the two never meet.
const NO_TAG = 'none'

const LINK_CLASS = 'py-1 text-xs text-zinc-400 transition-colors hover:text-zinc-200'

const MENU_ITEM_CLASS =
  'flex cursor-pointer items-center gap-2.5 rounded-md px-3 py-2.5 text-sm text-zinc-300 outline-none data-highlighted:bg-zinc-800 data-highlighted:text-zinc-100 sm:py-2'

/**
 * The editor's tag row, one menu: pick one of the dashboard's tags, create one, or open the list
 * to edit it.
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
  const triggerRef = useRef<HTMLButtonElement>(null)
  // Run as the menu hands focus back: opened from its item, a step would lose focus along with it.
  const afterMenu = useRef<(() => void) | null>(null)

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

  const current = tags.find((tag) => tag.id === selected)

  function closeNewTag() {
    setCreating(false)
    triggerRef.current?.focus()
  }

  return (
    <div className="flex min-w-0 items-start gap-2">
      <span aria-hidden="true" className={cn(EDITOR_LABEL_CLASS, 'flex h-9 items-center')}>
        Tag
      </span>
      <div className="grid min-w-0 flex-1 grid-cols-1 gap-2">
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button
              ref={triggerRef}
              type="button"
              aria-label={`Tag: ${current?.name ?? 'No tag'}`}
              className={cn(
                editorInputClass(),
                'flex max-w-full items-center gap-2 justify-self-start focus-visible:border-zinc-500',
              )}
            >
              <TagDot tag={current} />
              <span className="truncate">{current?.name ?? 'No tag'}</span>
              <ChevronDown size={14} className="shrink-0 text-zinc-500" />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="start"
              sideOffset={4}
              collisionPadding={8}
              onCloseAutoFocus={() => {
                afterMenu.current?.()
                afterMenu.current = null
              }}
              className="z-50 flex max-h-[min(20rem,var(--radix-dropdown-menu-content-available-height))] w-64 flex-col rounded-lg border border-zinc-800 bg-zinc-900 p-1 shadow-2xl"
            >
              {/* Only the tags scroll, so the ways to change the list stay in reach below them. */}
              <DropdownMenu.RadioGroup
                value={current?.id ?? NO_TAG}
                onValueChange={(value) => onChange(value === NO_TAG ? null : value)}
                className="min-h-0 overflow-y-auto"
              >
                <TagOption value={NO_TAG} name="No tag" />
                {tags.map((tag) => (
                  <TagOption key={tag.id} value={tag.id} name={tag.name} tag={tag} />
                ))}
              </DropdownMenu.RadioGroup>
              <DropdownMenu.Separator className="mx-1 my-1 h-px shrink-0 bg-zinc-800" />
              <DropdownMenu.Item
                className={cn(MENU_ITEM_CLASS, 'shrink-0')}
                onSelect={() => {
                  afterMenu.current = () => setCreating(true)
                }}
              >
                New tag
              </DropdownMenu.Item>
              {tags.length > 0 && (
                <DropdownMenu.Item
                  className={cn(MENU_ITEM_CLASS, 'shrink-0')}
                  onSelect={() => {
                    afterMenu.current = () => setManaging(true)
                  }}
                >
                  Edit tags
                </DropdownMenu.Item>
              )}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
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
    </div>
  )
}

function TagOption({ value, name, tag }: { value: string; name: string; tag?: CalendarTag }) {
  return (
    <DropdownMenu.RadioItem value={value} className={MENU_ITEM_CLASS}>
      <TagDot tag={tag} />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <DropdownMenu.ItemIndicator>
        <Check size={14} aria-hidden="true" />
      </DropdownMenu.ItemIndicator>
    </DropdownMenu.RadioItem>
  )
}

/** A tag's color, or an empty ring for none, so that "no tag" is not mistaken for a gray one. */
function TagDot({ tag }: { tag?: CalendarTag }) {
  return (
    <span
      className={cn(
        'size-2 shrink-0 rounded-full',
        tag ? tagTone(tag).solid : 'border border-zinc-500',
      )}
    />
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
