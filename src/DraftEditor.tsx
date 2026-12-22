import { useLocale } from './locale'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Search, X } from 'lucide-react'
import type { Format, Matches, StorageApi } from './model'

type Props = {
  api: StorageApi
  editor: RefObject<HTMLTextAreaElement | null>
  text: string
  change: (value: string) => void
  format: (action: Format) => void
  busy: boolean
  shortcuts: boolean
  request: number
  close: () => void
  initial: string
}

type Result = Matches & { source: string; term: string }

export function DraftEditor({
  api,
  editor,
  text,
  change,
  format,
  busy,
  shortcuts,
  request,
  close,
  initial,
}: Props) {
  const { t, localError } = useLocale()
  const input = useRef<HTMLInputElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const navigate = useRef(false)
  const origin = useRef<{ start: number; end: number; scroll: number } | null>(null)
  const [term, setTerm] = useState(initial)
  const [index, setIndex] = useState(0)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState('')
  const open = request > 0
  const hits = open && term && result?.term === term && result.source === text ? result : null
  const current = hits?.ranges[index - hits.first]

  function search(value: string) {
    navigate.current = true
    setTerm(value)
    setIndex(0)
    setError('')
  }

  useLayoutEffect(() => {
    if (!request) {
      setResult(null)
      origin.current = null
      return
    }
    const area = editor.current
    if (area && !origin.current)
      origin.current = { start: area.selectionStart, end: area.selectionEnd, scroll: area.scrollTop }
    const selected = area?.value.slice(area.selectionStart, area.selectionEnd)
    if (selected && selected.length <= 512 && !selected.includes('\n')) search(selected)
    else navigate.current = true
    input.current?.focus()
    input.current?.select()
  }, [request, editor])

  useEffect(() => {
    if (!open || !term || current || hits?.total === 0) return
    let cancelled = false
    const timer = setTimeout(
      () => {
        void api
          .find(text, term, index)
          .then((next) => {
            if (cancelled) return
            if (index >= next.total && index !== 0) setIndex(0)
            setResult({ ...next, source: text, term })
            setError('')
          })
          .catch((e) => {
            if (!cancelled) setError(String(e))
          })
      },
      hits ? 0 : text.length > 100000 ? 130 : 35,
    )
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [api, open, text, term, index, current, hits])

  function jump(direction: number) {
    if (!hits?.total) return
    navigate.current = true
    setIndex((i) => (i + direction + hits.total) % hits.total)
    if (hits.total === 1) reveal()
  }
  function dismiss() {
    close()
    editor.current?.focus({ preventScroll: true })
  }
  useEffect(() => {
    if (!open || !shortcuts) return
    function key(e: KeyboardEvent) {
      if (e.isComposing) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        dismiss()
      } else if (e.key === 'F3' || (e.key === 'Enter' && e.target === input.current)) {
        e.preventDefault()
        e.stopPropagation()
        jump(e.shiftKey ? -1 : 1)
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })

  function syncScroll() {
    const area = editor.current,
      layer = overlay.current
    if (area && layer) {
      layer.scrollTop = area.scrollTop
      layer.scrollLeft = area.scrollLeft
    }
  }

  // Фон повторяет переносы textarea с учётом ширины полосы прокрутки.
  // Текст и история отмены остаются в одном и том же поле ввода.
  useLayoutEffect(() => {
    const area = editor.current,
      layer = overlay.current
    if (!area || !layer) return
    const sync = () => {
      layer.style.width = area.clientWidth + 'px'
      syncScroll()
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(area)
    return () => observer.disconnect()
  }, [editor, !!hits?.ranges.length])

  function reveal() {
    const area = editor.current,
      layer = overlay.current
    const mark = layer?.querySelector<HTMLElement>('.current-match')
    if (!area || !layer || !current || !mark) return
    navigate.current = false
    layer.style.width = area.clientWidth + 'px'
    area.setSelectionRange(current[0], current[1])
    const top = mark.offsetTop
    if (top < area.scrollTop + 6 || top + mark.offsetHeight > area.scrollTop + area.clientHeight - 6) {
      area.scrollTop = Math.max(0, top - area.clientHeight / 2)
    }
    syncScroll()
  }

  useLayoutEffect(() => {
    if (navigate.current && current) reveal()
    else if (navigate.current && (!term || hits?.total === 0) && origin.current && editor.current) {
      const area = editor.current
      const { start, end, scroll } = origin.current
      area.setSelectionRange(start, end)
      area.scrollTop = scroll
      navigate.current = false
    } else syncScroll()
  }, [current, request, index, text, term, hits, editor])

  const highlights: ReactNode[] = []
  if (hits?.ranges.length) {
    let from = 0
    hits.ranges.forEach(([start, end], i) => {
      highlights.push(
        text.slice(from, start),
        <mark key={start} className={hits.first + i === index ? 'current-match' : undefined}>
          {text.slice(start, end)}
        </mark>,
      )
      from = end
    })
    highlights.push(text.slice(from), text.endsWith('\n') ? '\n' : '')
  }

  return (
    <>
      {open && (
        <div className="draft-find" role="search" aria-label={t('Поиск в черновике')}>
          <div className="draft-field">
            <Search />
            <input
              ref={input}
              value={term}
              maxLength={512}
              placeholder={t('Найти в тексте')}
              aria-label={t('Найти в тексте')}
              onChange={(event) => search(event.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
            <span aria-live="polite" className={term && hits?.total === 0 ? 'no-matches' : ''}>
              {localError(error) ||
                (!term
                  ? ''
                  : !hits
                    ? '…'
                    : hits.total === 0
                      ? t('Не найдено')
                      : index + 1 + t(' из ') + hits.total)}
            </span>
          </div>
          <button
            title={t('Предыдущее совпадение (Shift+Enter)')}
            disabled={!hits?.total}
            onClick={() => jump(-1)}
          >
            <ArrowUp />
          </button>
          <button title={t('Следующее совпадение (Enter)')} disabled={!hits?.total} onClick={() => jump(1)}>
            <ArrowDown />
          </button>
          <button title={t('Закрыть поиск (Esc)')} onClick={dismiss}>
            <X />
          </button>
        </div>
      )}
      <div className="editor-surface">
        {highlights.length > 0 && (
          <div className="draft-highlights" ref={overlay} aria-hidden="true">
            {highlights}
          </div>
        )}
        <textarea
          ref={editor}
          className="editor"
          aria-label={t('Текст Markdown')}
          autoFocus
          spellCheck={false}
          readOnly={busy}
          value={text}
          onScroll={syncScroll}
          onPointerDown={() => {
            navigate.current = false
          }}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && (event.code === 'KeyB' || event.code === 'KeyI')) {
              event.preventDefault()
              format(event.code === 'KeyB' ? 'bold' : 'italic')
            }
          }}
          onChange={(event) => {
            navigate.current = false
            if (open) {
              const area = event.currentTarget
              origin.current = { start: area.selectionStart, end: area.selectionEnd, scroll: area.scrollTop }
            }
            setIndex(0)
            change(event.target.value)
          }}
        />
      </div>
    </>
  )
}
