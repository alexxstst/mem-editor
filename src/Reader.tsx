import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  Check,
  Bold,
  Italic,
  Code,
  List,
  Heading2,
  Quote,
  ChevronRight,
  Copy,
  Pencil,
  Trash2,
  Star,
  CalendarDays,
  FileText,
  History,
  Info,
  X,
  Save,
  ClipboardCopy,
  ChevronsUpDown,
} from 'lucide-react'
import {
  baseName,
  dateLabel,
  displayPath,
  kinds,
  scopeName,
  type Doc,
  type Format,
  type Info as Metadata,
  type StorageApi,
} from './model'
import { Brand, FileIcon } from './icons'

function CodeBlock({ children }: { children?: React.ReactNode }) {
  const block = useRef<HTMLPreElement>(null)
  const [copied, setCopied] = useState(false)
  return (
    <div className="code-block">
      <button
        aria-label="Скопировать код"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(block.current?.innerText || '')
          } catch {
            block.current?.focus()
            return
          }
          setCopied(true)
          setTimeout(() => setCopied(false), 1800)
        }}
      >
        {copied ? <Check /> : <Copy />}
      </button>
      <pre ref={block} tabIndex={0}>
        {children}
      </pre>
    </div>
  )
}

function Preview({ doc, query }: { doc: Doc; query: string }) {
  const ref = useRef<HTMLElement>(null)
  const [index, setIndex] = useState(0)
  const [hits, setHits] = useState(0)
  const info = doc.info
  const md = useMemo(
    () =>
      doc.text.length > 350000 ? (
        <div className="long-source">{doc.text}</div>
      ) : (
        <Markdown
          remarkPlugins={[remarkGfm]}
          skipHtml
          components={{
            pre: CodeBlock,
            a: ({ children }) => <span className="link">{children}</span>,
            img: ({ alt }) => <span>{alt}</span>,
          }}
        >
          {doc.text.slice(info.bodyStart)}
        </Markdown>
      ),
    [doc.text, info.bodyStart],
  )
  useEffect(() => {
    const root = ref.current!
    root.scrollTop = 0
    if (!query) return
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const nodes: Text[] = []
    while (walker.nextNode()) nodes.push(walker.currentNode as Text)
    const marks: HTMLElement[] = []
    const regex = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
    for (const node of nodes) {
      if (!node.data.toLowerCase().includes(query.toLowerCase())) continue
      const frag = document.createDocumentFragment()
      let offset = 0
      for (const m of node.data.matchAll(regex)) {
        const mark = document.createElement('mark')
        mark.textContent = m[0]
        frag.append(node.data.slice(offset, m.index), mark)
        offset = m.index + m[0].length
        marks.push(mark)
        if (marks.length >= 500) break
      }
      frag.append(node.data.slice(offset))
      node.replaceWith(frag)
      if (marks.length >= 500) break
    }
    setHits(marks.length)
    const first = marks[0]
    first?.classList.add('hit')
    if (first && first.getBoundingClientRect().top > root.clientHeight * 0.8)
      first.scrollIntoView({ block: 'center' })
  }, [query])
  function jump(direction: number) {
    const found = ref.current?.querySelectorAll('mark')
    if (!found?.length) return
    const next = (index + direction + found.length) % found.length
    found[index].classList.remove('hit')
    found[next].classList.add('hit')
    found[next].scrollIntoView({ block: 'center' })
    setIndex(next)
  }
  return (
    <>
      {hits > 0 && (
        <div className="hits">
          <span>
            Совпадение {index + 1} из {hits}
            {hits === 500 ? '+' : ''}
          </span>
          <button title="Предыдущее совпадение" onClick={() => jump(-1)}>
            <ChevronRight style={{ transform: 'rotate(-90deg)' }} />
          </button>
          <button title="Следующее совпадение" onClick={() => jump(1)}>
            <ChevronRight style={{ transform: 'rotate(90deg)' }} />
          </button>
        </div>
      )}
      <article ref={ref}>
        <div className="prose">
          <h1>{info.title}</h1>
          <div className="byline">
            <span>
              <Brand agent={doc.agent} />
              {doc.agent}
            </span>
            <i />
            <span>
              <FileIcon kind={doc.kind} />
              {kinds[doc.kind]}
            </span>
            <i />
            <span>
              <CalendarDays />
              {dateLabel(doc.modified, true)}
            </span>
          </div>
          {info.description && (
            <blockquote className="description">
              {info.type && <b>{info.type}</b>}
              {info.description}
            </blockquote>
          )}
          <div className="markdown">{md}</div>
        </div>
      </article>
    </>
  )
}

type Props = {
  api: StorageApi
  root?: string
  backup: { previous: string; path: string } | null
  doc: Doc
  query: string
  favorite: boolean
  busy: boolean
  draft: string | null
  setDraft: (v: string | null) => void
  toggle: () => void
  cancel: () => void
  remove: () => void
  saveBackup: boolean
  setSaveBackup: (value: boolean) => void
  save: () => void
  message: (s: string) => void
}

export function Reader({
  api,
  doc,
  root,
  backup,
  query,
  favorite,
  toggle,
  busy,
  draft,
  setDraft,
  cancel,
  remove,
  saveBackup,
  setSaveBackup,
  save,
  message,
}: Props) {
  const editor = useRef<HTMLTextAreaElement>(null)
  async function format(action: Format) {
    const area = editor.current
    if (!area || draft === null || busy) return
    const start = area.selectionStart
    const end = area.selectionEnd
    try {
      const result = await api.format({ text: draft, start, end }, action)
      if (
        editor.current !== area ||
        area.value !== draft ||
        area.selectionStart !== start ||
        area.selectionEnd !== end
      )
        return
      flushSync(() => setDraft(result.text))
      area.focus()
      area.setSelectionRange(result.start, result.end)
    } catch (e) {
      message(String(e))
    }
  }
  const editing = draft !== null
  const [preview, setPreview] = useState<Metadata | null>(null)
  async function togglePreview() {
    if (preview || draft === null) {
      setPreview(null)
      return
    }
    const area = editor.current
    try {
      const meta = await api.preview(doc.store, doc.path, draft)
      if (area && editor.current === area && area.value === draft) setPreview(meta)
    } catch (e) {
      message(String(e))
    }
  }
  const path = displayPath(doc, root)
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      message('Скопировано в буфер обмена')
    } catch {
      message('Нет доступа к буферу обмена')
    }
  }
  return (
    <section className="reader">
      <header className="toolbar">
        <div className="crumbs" title={path}>
          <Brand agent={doc.agent} />
          <b>{scopeName(doc.scope)}</b>
          <ChevronRight />
          <span>{baseName(doc.path)}</span>
        </div>
        <div className="tools">
          {editing ? (
            <>
              <button className="btn" onClick={cancel} disabled={busy}>
                <X />
                Отмена
              </button>
              <button
                className="btn primary"
                onClick={save}
                disabled={busy || (doc.version !== '' && draft === doc.text)}
              >
                <Save />
                Сохранить
              </button>
            </>
          ) : (
            <>
              <button
                className={favorite ? 'starred' : ''}
                title={favorite ? 'Убрать из избранного' : 'В избранное'}
                onClick={toggle}
              >
                <Star />
              </button>
              <button title="Скопировать Markdown" onClick={() => copy(doc.text)}>
                <Copy />
              </button>
              <span className="sep" />
              <button type="button" className="btn delete-button" onClick={remove} disabled={busy}>
                <Trash2 />
                Удалить
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  setPreview(null)
                  setDraft(doc.text)
                }}
                disabled={busy}
              >
                <Pencil />
                Изменить
              </button>
            </>
          )}
        </div>
      </header>
      {editing && (
        <div className="edit-options">
          <button onClick={togglePreview}>
            <ChevronsUpDown />
            {preview ? 'К исходнику' : 'Предпросмотр'}
          </button>
          {doc.version && (
            <label className="copy-option">
              <input
                type="checkbox"
                checked={saveBackup}
                disabled={busy}
                onChange={(e) => setSaveBackup(e.target.checked)}
              />
              Сохранить резервную копию
            </label>
          )}
          {!['notes', 'topics'].includes(doc.kind) && (
            <span>
              <Info />
              {doc.kind === 'instructions'
                ? 'Правила для всех проектов Claude'
                : 'Агент может перезаписать этот файл'}
            </span>
          )}
        </div>
      )}
      {editing && !preview ? (
        <>
          <div className="format" role="toolbar" aria-label="Форматирование">
            {(
              [
                ['Заголовок', Heading2, 'heading'],
                ['Полужирный', Bold, 'bold'],
                ['Курсив', Italic, 'italic'],
                ['Код', Code, 'code'],
                ['Список', List, 'list'],
                ['Цитата', Quote, 'quote'],
              ] as const
            ).map(([label, Icon, action]) => (
              <button
                type="button"
                disabled={busy}
                title={label}
                key={label}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => void format(action)}
              >
                <Icon />
              </button>
            ))}
            <small>{draft.split('\n').length} стр.</small>
          </div>
          <textarea
            ref={editor}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyB' || e.code === 'KeyI')) {
                e.preventDefault()
                void format(e.code === 'KeyB' ? 'bold' : 'italic')
              }
            }}
            className="editor"
            aria-label="Текст Markdown"
            autoFocus
            spellCheck={false}
            readOnly={busy}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
        </>
      ) : (
        <Preview
          key={doc.id + doc.version + '#' + query}
          doc={editing && preview ? { ...doc, text: draft, info: preview } : doc}
          query={editing ? '' : query}
        />
      )}
      {backup && !editing && (
        <div className="backup">
          <button title={backup.path} onClick={() => copy(backup.path)}>
            <Copy />
            Путь к копии
          </button>
          <button
            onClick={() => {
              setPreview(null)
              setDraft(backup.previous)
            }}
            disabled={busy}
          >
            <History />
            Вернуть в редактор
          </button>
        </div>
      )}
      <footer>
        <button title={'Скопировать путь · ' + path} onClick={() => copy(path)}>
          <FileText />
          <span>{path}</span>
          <ClipboardCopy />
        </button>
        <span>UTF-8</span>
      </footer>
    </section>
  )
}
