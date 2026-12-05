import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { searchArticles } from '../lib/articlePairs'
import type { ArticleOption } from '../types'

interface ArticleSelectProps {
  label: string
  options: ArticleOption[]
  value: number | null
  onChange: (id: number | null) => void
  placeholder?: string
  hint?: string
}

export function ArticleSelect({
  label,
  options,
  value,
  onChange,
  placeholder = 'Search articles…',
  hint,
}: ArticleSelectProps) {
  const generatedId = useId()
  const inputId = `${generatedId}-input`
  const listId = `${generatedId}-list`
  const containerRef = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)

  useEffect(() => {
    const selected = value === null ? null : options.find((option) => option.id === value) ?? null
    setQuery(selected?.label ?? '')
  }, [options, value])

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [])

  const results = useMemo(() => searchArticles(options, query), [options, query])

  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  function select(option: ArticleOption) {
    onChange(option.id)
    setQuery(option.label)
    setOpen(false)
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setOpen(true)
      setActiveIndex((index) => Math.min(index + 1, Math.max(results.length - 1, 0)))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
      setActiveIndex((index) => Math.max(index - 1, 0))
    } else if (event.key === 'Enter') {
      const option = results[activeIndex]
      if (open && option) {
        event.preventDefault()
        select(option)
      }
    } else if (event.key === 'Escape') {
      setOpen(false)
    }
  }

  const selected = value === null ? null : options.find((option) => option.id === value) ?? null

  return (
    <div className="article-select" ref={containerRef}>
      <label className="field-label" htmlFor={inputId}>{label}</label>
      <div className="combobox-wrap">
        <input
          id={inputId}
          className="combobox-input"
          type="text"
          role="combobox"
          value={query}
          placeholder={placeholder}
          autoComplete="off"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && results[activeIndex] ? `${listId}-${activeIndex}` : undefined}
          onChange={(event) => {
            setQuery(event.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeyDown}
        />
        {selected ? (
          <button
            type="button"
            className="combobox-clear"
            aria-label={`Clear ${label.toLowerCase()}`}
            onClick={() => {
              onChange(null)
              setQuery('')
              setOpen(false)
            }}
          >
            ×
          </button>
        ) : null}
      </div>
      {open ? (
        <ul className="combobox-list" id={listId} role="listbox">
          {results.length === 0 ? (
            <li className="combobox-empty">No matching articles</li>
          ) : results.map((option, index) => (
            <li
              key={option.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={option.id === value}
              className={index === activeIndex ? 'combobox-option is-active' : 'combobox-option'}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(option)}
            >
              <span>{option.label}</span>
              <code>{option.identifier}</code>
            </li>
          ))}
        </ul>
      ) : null}
      {hint ? <p className="field-hint">{hint}</p> : null}
    </div>
  )
}
