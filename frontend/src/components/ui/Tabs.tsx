import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { cn } from '../../lib/utils'

export interface TabItem {
  value: string
  label: string
}

interface TabsProps {
  items: TabItem[]
  value: string
  onChange: (value: string) => void
  className?: string
  ariaLabel?: string
  idPrefix?: string
  manualActivation?: boolean
}

export function getTabValueForKey(items: TabItem[], currentValue: string, key: string): string | null {
  if (items.length === 0) return null
  const currentIndex = Math.max(0, items.findIndex((item) => item.value === currentValue))
  if (key === 'Home') return items[0].value
  if (key === 'End') return items[items.length - 1].value
  if (key === 'ArrowRight') return items[(currentIndex + 1) % items.length].value
  if (key === 'ArrowLeft') return items[(currentIndex + items.length - 1) % items.length].value
  return null
}

export function Tabs({
  items,
  value,
  onChange,
  className,
  ariaLabel = 'Tabs',
  idPrefix,
  manualActivation = false,
}: TabsProps) {
  const selectedValue = items.some((item) => item.value === value) ? value : items[0]?.value ?? ''
  const [focusedValue, setFocusedValue] = useState(selectedValue)
  const tabRefs = useRef(new Map<string, HTMLButtonElement>())
  const previousSelectedValue = useRef(selectedValue)

  useEffect(() => {
    if (selectedValue !== previousSelectedValue.current) {
      previousSelectedValue.current = selectedValue
      const focusIsInTabs = [...tabRefs.current.values()].some((tab) => tab === document.activeElement)
      if (!focusIsInTabs || !items.some((item) => item.value === focusedValue)) setFocusedValue(selectedValue)
    }
    if (selectedValue && selectedValue !== value) onChange(selectedValue)
  }, [focusedValue, items, onChange, selectedValue, value])

  useLayoutEffect(() => {
    if (items.some((item) => item.value === focusedValue)) return
    const restoreFocus = typeof document !== 'undefined' && document.activeElement === document.body
    setFocusedValue(selectedValue)
    if (restoreFocus && selectedValue) tabRefs.current.get(selectedValue)?.focus()
  }, [focusedValue, items, selectedValue])

  return (
    <div className={cn('tabs', className)} role="tablist" aria-label={ariaLabel}>
      {items.map((item) => (
        <button
          key={item.value}
          ref={(element) => {
            if (element) tabRefs.current.set(item.value, element)
            else tabRefs.current.delete(item.value)
          }}
          id={idPrefix ? `${idPrefix}-tab-${item.value}` : undefined}
          aria-controls={idPrefix ? `${idPrefix}-panel` : undefined}
          type="button"
          role="tab"
          aria-selected={item.value === selectedValue}
          tabIndex={item.value === focusedValue ? 0 : -1}
          className={cn('tab', item.value === selectedValue && 'is-active')}
          onClick={() => {
            setFocusedValue(item.value)
            onChange(item.value)
          }}
          onKeyDown={(event) => {
            const nextValue = getTabValueForKey(items, focusedValue, event.key)
            if (!nextValue) return
            event.preventDefault()
            setFocusedValue(nextValue)
            const nextTab = tabRefs.current.get(nextValue)
            nextTab?.focus()
            nextTab?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
            if (!manualActivation) onChange(nextValue)
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}
