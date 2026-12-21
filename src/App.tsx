import { useEffect, useRef, useState, useMemo, type ReactNode } from 'react'
import {
  AlertCircle,
  ArrowDownToLine,
  Power,
  ArrowDownWideNarrow,
  ArrowUpAZ,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  FilePlus2,
  Inbox,
  Laptop,
  Layers,
  LoaderCircle,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Server,
  SlidersHorizontal,
  Star,
  Sun,
  PackageCheck,
  X,
} from 'lucide-react'
import {
  agentOf,
  agents,
  dateLabel,
  idOf,
  kindOf,
  kinds,
  scopeName,
  scopeOf,
  snippet,
  titleOf,
  type Agent,
  type Doc,
  type Kind,
  type Library,
  type Machine,
  type StorageApi,
  type Theme,
} from './model'
import { ConnectionsDialog, DependenciesDialog } from './Settings'
import { Brand, FileIcon, Logo } from './icons'
import { Reader } from './Reader'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

type Filter = 'all' | 'stars' | Agent | Kind
type DialogName = 'dependencies' | 'ssh' | 'new' | 'help' | 'discard' | 'warnings' | null
export type Start = {
  library: Library
  theme?: Theme
  query?: string
  stars?: string[]
  filter?: Filter
  edit?: boolean
  dialog?: DialogName
  machine?: Machine
}
const empty: Library = { docs: [], warnings: [], stores: [] }

function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <div className="dialog-title">
        <h2>{title}</h2>
        <button aria-label="Закрыть" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  )
}

function Highlight({ text, q }: { text: string; q: string }) {
  const i = text.toLowerCase().indexOf(q.toLowerCase())
  if (i < 0 || !q) return <>{text}</>
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  )
}

export function App({ api, start }: { api: StorageApi; start?: Start }) {
  const [library, setLibrary] = useState(start?.library ?? empty)
  const [machine, setMachine] = useState<Machine>(start?.machine ?? null)
  const [darkSystem, setDarkSystem] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  const [theme, setTheme] = useState<Theme>(
    start?.theme || (start ? 'light' : localStorage.theme || 'system'),
  )
  const [filter, setFilter] = useState<Filter>(start?.filter || 'all')
  const [activeAgent, setActiveAgent] = useState<Agent>('Codex')
  const [scope, setScope] = useState('')
  const [collapsed, setCollapsed] = useState<Agent[]>([])
  const [query, setQuery] = useState(start?.query || '')
  const [alpha, setAlpha] = useState(false)
  const [selection, setSelection] = useState('')
  const [fresh, setFresh] = useState<Doc | null>(null)
  const [draft, setDraft] = useState<string | null>(start?.edit ? start.library.docs[0].text : null)
  const [trayOnClose, setTrayOnClose] = useState(
    () => !start && localStorage.getItem('trayOnClose') === 'true',
  )
  const [demoHidden, setDemoHidden] = useState(false)
  const [dialog, setDialog] = useState<DialogName>(start?.dialog ?? null)
  const [busy, setBusy] = useState(!start)
  const [error, setError] = useState('')
  const [backup, setBackup] = useState<{
    id: string
    version: string
    path: string
    previous: string
  } | null>(null)
  const [toast, setToast] = useState('')
  const [destination, setDestination] = useState('')
  const [name, setName] = useState('')
  const [starred, setStarred] = useState<Record<string, string[]>>(() =>
    start ? { local: start.stars || [] } : JSON.parse(localStorage.starred || '{}'),
  )
  const search = useRef<HTMLInputElement>(null)
  const pending = useRef<() => void>(() => {})
  const machineId = machine ? JSON.stringify({ host: machine.host, port: machine.port }) : 'local'
  const favorites = starred[machineId] || []
  const docs = library.docs
  const scopes = [...new Set(docs.map(scopeOf))]
  const destinations = [
    ...library.stores
      .filter((s) => s === 'memories' || s === 'memories_v2')
      .map((s) => s + '/extensions/ad_hoc/notes'),
    ...(library.stores.includes('memory-v2')
      ? [
          'memory-v2/global/topics',
          ...new Set(
            docs
              .filter((d) => d.store === 'memory-v2' && d.path.startsWith('workspaces/'))
              .map((d) => 'memory-v2/workspaces/' + scopeOf(d) + '/topics'),
          ),
        ]
      : []),
    ...scopes.filter((s) => s.startsWith('claude/')).map((s) => 'claude/projects/' + s.slice(7) + '/memory'),
  ]
  const q = query.trim()
  const matches = (d: Doc, f: Filter) =>
    f === 'all' ||
    (f === 'stars'
      ? favorites.includes(idOf(d))
      : agentOf(d) === f || (kindOf(d) === f && activeAgent === agentOf(d)))
  const results = useMemo(() => {
    const text = q.toLowerCase()
    return docs
      .filter(
        (d) =>
          matches(d, filter) &&
          (!scope || scopeOf(d) === scope) &&
          (!text || idOf(d).toLowerCase().includes(text) || d.text.toLowerCase().includes(text)),
      )
      .sort((a, b) => (alpha ? titleOf(a).localeCompare(titleOf(b), 'ru') : b.modified - a.modified))
  }, [docs, filter, scope, q, alpha, starred, machineId, activeAgent])
  const active = fresh || results.find((d) => idOf(d) === selection) || results[0]
  const dirty = draft !== null && (fresh || draft !== active?.text)
  const [limit, setLimit] = useState(80)
  useEffect(() => setLimit(80), [filter, scope, q, activeAgent, alpha, machineId])
  const catalog = useMemo(
    () =>
      results.slice(0, limit).map((doc) => ({
        doc,
        title: titleOf(doc),
        excerpt: snippet(doc, q),
        date: dateLabel(doc.modified),
      })),
    [results, q, limit],
  )
  const heading =
    filter === 'all'
      ? 'Все записи'
      : filter === 'stars'
        ? 'Избранное'
        : filter in kinds
          ? kinds[filter as Kind]
          : filter
  function guard(action: () => void) {
    if (busy) return
    const next = () => {
      setFresh(null)
      setDraft(null)
      setDialog(null)
      setError('')
      action()
    }
    if (dirty) {
      pending.current = next
      setDialog('discard')
    } else next()
  }
  function choose(f: Filter) {
    guard(() => {
      setScope('')
      setFilter(f)
      setSelection('')
    })
  }
  function toggleStar(d: Doc) {
    const id = idOf(d)
    const next = {
      ...starred,
      [machineId]: favorites.includes(id) ? favorites.filter((x) => x !== id) : [...favorites, id],
    }
    setStarred(next)
    if (!start) localStorage.starred = JSON.stringify(next)
  }
  function notify(s: string) {
    setToast(s)
  }
  async function load(target: Machine, secret?: string) {
    setBusy(true)
    setError('')
    try {
      const library = await api.load(target, secret)
      if (JSON.stringify(target) !== JSON.stringify(machine)) {
        setFilter('all')
        setQuery('')
        setSelection('')
        setScope('')
        setBackup(null)
        setToast('')
      } else if (!library.docs.some((d) => scopeOf(d) === scope)) setScope('')
      setMachine(target)
      setLibrary(library)
      setDialog(null)
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }
  async function save() {
    if (!active || draft === null || !dirty || busy) return
    setBusy(true)
    setError('')
    try {
      const { doc, backup } = await api.save(machine, {
        store: active.store,
        path: active.path,
        version: active.version,
        text: draft,
      })
      setLibrary({ ...library, docs: [doc, ...docs.filter((d) => idOf(d) !== idOf(doc))] })
      setSelection(idOf(doc))
      setDraft(null)
      setQuery('')
      if (fresh) {
        setFilter('all')
        setScope('')
        setFresh(null)
      }
      setBackup(backup ? { id: idOf(doc), version: doc.version, path: backup, previous: active.text } : null)
      notify(backup ? 'Сохранено. Предыдущая версия доступна внизу записи.' : 'Заметка создана')
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }
  function create() {
    const [store, ...folders] = destination.split('/')
    const prefix =
      store === 'memory-v2' || store === 'claude' ? '' : new Date().toISOString().replace(/[:.]/g, '-') + '-'
    const path = folders.join('/') + '/' + prefix + name.trim().replace(/[\\/:*?"<>|\x00-\x1f]/g, '-') + '.md'
    if (docs.some((d) => idOf(d).toLowerCase() === (store + '/' + path).toLowerCase())) {
      setError('Такой файл уже есть')
      return
    }
    const text =
      store === 'claude'
        ? '---\nname: ' +
          JSON.stringify(name.trim()) +
          '\ndescription: ' +
          JSON.stringify(name.trim()) +
          '\ntype: project\n---\n\n'
        : '# ' + name.trim() + '\n\n'
    setFresh({ store: store as Doc['store'], path, text, modified: Date.now(), version: '' })
    setDraft(text)
    setDialog(null)
    setName('')
    setError('')
  }

  function setCloseMode(value: boolean) {
    setTrayOnClose(value)
    if (!start) localStorage.setItem('trayOnClose', String(value))
  }
  async function minimizeToTray() {
    if (start) {
      setDemoHidden(true)
      return
    }
    try {
      await invoke('hide_to_tray')
    } catch (e) {
      // Не оставляем пользователя без возможности закрыть приложение на рабочем столе без трея.
      if (trayOnClose) setCloseMode(false)
      notify(String(e))
    }
  }
  const beforeClose = useRef((_forceExit: boolean) => {})
  beforeClose.current = (forceExit) => {
    if (!forceExit && trayOnClose) {
      void minimizeToTray()
      return
    }
    if (start) setDemoHidden(false)
    if (busy) {
      notify('Дождитесь завершения операции')
      return
    }
    const quit = () => {
      if (start) {
        setDialog(null)
        notify('Демонстрация выхода. Storybook остаётся открытым.')
        return
      }
      void getCurrentWindow()
        .destroy()
        .catch((e) => notify(String(e)))
    }
    if (dirty) {
      pending.current = quit
      setDialog('discard')
    } else quit()
  }
  useEffect(() => {
    const scheme = matchMedia('(prefers-color-scheme: dark)')
    const sync = () => setDarkSystem(scheme.matches)
    scheme.addEventListener('change', sync)
    const stop = start
      ? null
      : getCurrentWindow().onCloseRequested((event) => {
          event.preventDefault()
          beforeClose.current(false)
        })
    const quitListener = start ? null : listen('mem-editor-quit', () => beforeClose.current(true))
    if (!start) void load(null)
    return () => {
      scheme.removeEventListener('change', sync)
      void stop?.then((fn) => fn())
      void quitListener?.then((fn) => fn())
    }
  }, [])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(''), 5500)
    return () => clearTimeout(timer)
  }, [toast])
  useEffect(() => {
    function handle(e: KeyboardEvent) {
      if (dialog || demoHidden) return
      if (e.ctrlKey && e.shiftKey && e.code === 'KeyM') {
        e.preventDefault()
        void minimizeToTray()
        return
      }
      if (busy) return
      if (e.ctrlKey || e.metaKey) {
        if (e.code === 'KeyK' || e.code === 'KeyF') {
          e.preventDefault()
          search.current?.focus()
          search.current?.select()
        }
        if (e.code === 'KeyS') {
          e.preventDefault()
          void save()
        }
      }
      if (e.key === 'Escape') {
        if (draft !== null) guard(() => {})
        else if (query) setQuery('')
      }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  })
  const nav = (f: Filter, label: string, icon: ReactNode) => {
    const count = docs.filter((d) => matches(d, f)).length
    return (
      <button key={f} className={'nav ' + (f === filter ? 'selected' : '')} onClick={() => choose(f)}>
        {icon}
        <span>{label}</span>
        <small>{count}</small>
      </button>
    )
  }
  const close = () => {
    if (!busy) {
      setDialog(null)
      setError('')
    }
  }
  const warning = error && (
    <div role="alert">
      <AlertCircle />
      {error}
      <button type="button" onClick={() => setError('')}>
        <X />
      </button>
    </div>
  )

  return (
    <div className="app" data-theme={theme === 'system' ? (darkSystem ? 'dark' : 'light') : theme}>
      <aside>
        <div className="brand">
          <Logo />
          Mem Editor
          <button
            type="button"
            className="hide-tray"
            aria-label="Свернуть в трей"
            aria-keyshortcuts="Control+Shift+M"
            title="Свернуть в трей (Ctrl+Shift+M)"
            onClick={() => void minimizeToTray()}
          >
            <ArrowDownToLine />
          </button>
        </div>
        <button className="machine" onClick={() => guard(() => setDialog('ssh'))}>
          <span className="status">{machine ? <Server /> : <Laptop />}</span>
          <span>{machine ? machine.host : 'Этот компьютер'}</span>
          <ChevronDown />
        </button>
        <nav>
          <div className="label">Библиотека</div>
          {nav('all', 'Все записи', <Layers />)}
          {nav('stars', 'Избранное', <Star />)}
          <div className="label sources">Источники</div>
          {agents.map((agent) => {
            const closed = collapsed.includes(agent)
            const items = docs.filter((d) => agentOf(d) === agent)
            return (
              <div key={agent} className="source">
                <div className="source-title">
                  <button
                    onClick={() =>
                      setCollapsed(closed ? collapsed.filter((a) => a !== agent) : [...collapsed, agent])
                    }
                    aria-label={(closed ? 'Развернуть ' : 'Свернуть ') + agent}
                  >
                    {closed ? <ChevronRight /> : <ChevronDown />}
                  </button>
                  <button className={filter === agent ? 'selected' : ''} onClick={() => choose(agent)}>
                    <Brand agent={agent} />
                    {agent}
                    <small>{items.length}</small>
                  </button>
                </div>
                {!closed && (
                  <div className="branch">
                    {(Object.keys(kinds) as Kind[])
                      .filter((f) => items.some((d) => kindOf(d) === f))
                      .map((f) => (
                        <button
                          key={f}
                          className={'nav ' + (filter === f && activeAgent === agent ? 'selected' : '')}
                          onClick={() => {
                            guard(() => {
                              setActiveAgent(agent)
                              setFilter(f)
                              setScope('')
                              setSelection('')
                            })
                          }}
                        >
                          <FileIcon kind={f} />
                          <span>{kinds[f]}</span>
                          <small>{items.filter((d) => kindOf(d) === f).length}</small>
                        </button>
                      ))}
                    {!items.length && (
                      <small className="unavailable">{busy ? 'Чтение…' : 'Нет записей'}</small>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="theme">
            {(
              [
                ['light', Sun, 'Светлая'],
                ['dark', Moon, 'Тёмная'],
                ['system', Monitor, 'Системная'],
              ] as const
            ).map(([v, Icon, label]) => (
              <button
                key={v}
                title={label + ' тема'}
                aria-pressed={theme === v}
                onClick={() => {
                  setTheme(v)
                  if (!start) localStorage.theme = v
                }}
              >
                <Icon />
              </button>
            ))}
          </div>
          <button title="Зависимости" disabled={busy} onClick={() => setDialog('dependencies')}>
            <PackageCheck />
          </button>
          <button title="Настройки и справка" onClick={() => setDialog('help')}>
            <CircleHelp />
          </button>
        </div>
      </aside>
      <div className="workspace">
        {!dialog && warning}
        {library.warnings.length > 0 && (
          <button className="warn" onClick={() => setDialog('warnings')}>
            <AlertCircle />
            Есть пропущенные файлы · Подробнее
          </button>
        )}
        <div className="columns">
          <section className="catalog">
            <div className="catalog-title">
              <h2>{heading}</h2>
              <small>{results.length}</small>
              <button title="Обновить" disabled={busy} onClick={() => guard(() => void load(machine))}>
                <RefreshCw className={busy ? 'spin' : ''} />
              </button>
              <button
                title="Новая заметка"
                disabled={!destinations.length || busy}
                onClick={() =>
                  guard(() => {
                    const preferred =
                      active &&
                      (active.store === 'claude' && active.path.startsWith('projects/')
                        ? 'claude/projects/' + active.path.split('/')[1] + '/'
                        : agentOf(active) === 'Grok'
                          ? active.path.startsWith('global/')
                            ? 'memory-v2/global/'
                            : 'memory-v2/workspaces/' + scopeOf(active) + '/'
                          : active.store + '/')
                    setDestination(
                      destinations.find((s) => preferred && s.startsWith(preferred)) || destinations[0],
                    )
                    setDialog('new')
                  })
                }
              >
                <Plus />
              </button>
            </div>
            <div className="search">
              <Search />
              <input
                ref={search}
                maxLength={200}
                placeholder="Поиск по памяти"
                value={query}
                readOnly={draft !== null || busy}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setSelection('')
                }}
                onFocus={() => {
                  if (draft !== null) {
                    search.current?.blur()
                    guard(() => search.current?.focus())
                  }
                }}
              />
              {query ? (
                <button title="Очистить поиск" onClick={() => guard(() => setQuery(''))}>
                  <X />
                </button>
              ) : (
                <kbd>Ctrl K</kbd>
              )}
            </div>
            <div className="sorting">
              <button onClick={() => guard(() => setAlpha(!alpha))}>
                {alpha ? <ArrowUpAZ /> : <ArrowDownWideNarrow />}
                {alpha ? 'По названию' : 'По дате'}
              </button>
              <label className={scope ? 'filtered' : ''}>
                <SlidersHorizontal />
                <span>{scope ? scopeName(scope) : 'Фильтр'}</span>
                <select
                  aria-label="Хранилище"
                  value={scope}
                  onChange={(e) => {
                    const s = e.target.value
                    guard(() => {
                      setScope(s)
                      setSelection('')
                    })
                  }}
                >
                  <option value="">Все хранилища</option>
                  {scopes.map((s) => (
                    <option key={s} value={s}>
                      {scopeName(s)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div
              className="results"
              key={filter + scope + q + alpha + activeAgent + machineId}
              onScroll={(e) => {
                const el = e.currentTarget
                if (el.scrollHeight - el.scrollTop - el.clientHeight < 350 && limit < results.length)
                  setLimit(limit + 80)
              }}
            >
              {catalog.map(({ doc, title, excerpt, date }) => {
                const id = idOf(doc)
                return (
                  <button
                    className={'entry ' + (!fresh && active === doc ? 'current' : '')}
                    key={id}
                    onClick={() => {
                      if (active !== doc) guard(() => setSelection(id))
                    }}
                  >
                    <span className="entry-top">
                      <span className={'tile ' + kindOf(doc)}>
                        <FileIcon kind={kindOf(doc)} />
                      </span>
                      <strong>
                        <Highlight text={title} q={q} />
                      </strong>
                      {favorites.includes(id) && <Star className="gold" />}
                    </span>
                    <span className="excerpt">
                      <Highlight text={excerpt} q={q} />
                    </span>
                    <span className="entry-meta">
                      <Brand agent={agentOf(doc)} />
                      <span title={scopeName(scopeOf(doc))}>{scopeName(scopeOf(doc))}</span>
                      <i />
                      {date}
                    </span>
                  </button>
                )
              })}
              {results.length > limit && (
                <button className="more" onClick={() => setLimit(limit + 80)}>
                  Показать ещё
                </button>
              )}
              {!results.length && (
                <div className="none">
                  {busy ? <LoaderCircle className="spin" /> : <Inbox />}
                  {busy ? 'Читаем память…' : docs.length ? 'Нет совпадений' : 'Нет записей'}
                  {!!docs.length && (
                    <button
                      onClick={() =>
                        guard(() => {
                          setFilter('all')
                          setScope('')
                          setQuery('')
                        })
                      }
                    >
                      Сбросить фильтры
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>
          {active ? (
            <Reader
              key={idOf(active) + active.version}
              doc={active}
              root={library.roots?.[active.store]}
              backup={backup?.id === idOf(active) && backup.version === active.version ? backup : null}
              query={q}
              favorite={favorites.includes(idOf(active))}
              toggle={() => toggleStar(active)}
              busy={busy}
              draft={draft}
              setDraft={setDraft}
              save={save}
              cancel={() => guard(() => {})}
              message={notify}
            />
          ) : (
            <section className="none blank">
              <Layers />
              <h2>{busy ? 'Загружаем записи' : docs.length ? 'Записи не найдены' : 'Память не найдена'}</h2>
              <p>
                {busy
                  ? 'Подождите немного'
                  : docs.length
                    ? 'Попробуйте другой запрос или выберите другое хранилище.'
                    : 'Проверьте папки памяти или выберите компьютер с помощью SSH.'}
              </p>
            </section>
          )}
        </div>
      </div>
      {demoHidden && (
        <div className="demo-tray">
          <Logo />
          <h2>Окно свёрнуто в трей</h2>
          <p>В Storybook системный трей показан условно.</p>
          <div>
            <button className="btn primary" onClick={() => setDemoHidden(false)}>
              Показать Mem Editor
            </button>
            <button className="btn" onClick={() => beforeClose.current(true)}>
              Выйти
            </button>
          </div>
        </div>
      )}
      {toast && (
        <div className="toast" role="status">
          <Check />
          {toast}
          <button onClick={() => setToast('')}>
            <X />
          </button>
        </div>
      )}
      {dialog === 'ssh' && (
        <Modal title="Выбор компьютера" close={close}>
          <ConnectionsDialog
            api={api}
            machine={machine}
            busy={busy}
            demo={!!start}
            load={load}
            close={close}
            warning={warning}
          />
        </Modal>
      )}
      {dialog === 'dependencies' && (
        <Modal title="Зависимости" close={close}>
          <DependenciesDialog api={api} demo={!!start} />
        </Modal>
      )}
      {dialog === 'new' && (
        <Modal title="Новая заметка" close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              create()
            }}
          >
            <label>
              Заголовок
              <input
                required
                maxLength={70}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Например, правила для проекта"
              />
            </label>
            <label>
              Папка
              <select value={destination} onChange={(e) => setDestination(e.target.value)}>
                {destinations.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            {destination.startsWith('claude/') && (
              <p>Если запись нужна в индексе Claude, добавьте ссылку на неё в MEMORY.md проекта.</p>
            )}
            {warning}
            <div className="actions">
              <button className="btn primary" disabled={!name.trim()}>
                <FilePlus2 />
                Создать черновик
              </button>
            </div>
          </form>
        </Modal>
      )}
      {dialog === 'discard' && (
        <Modal title="Отменить правки?" close={close}>
          <p>Несохранённые изменения будут потеряны.</p>
          <div className="actions">
            <button className="btn" onClick={close}>
              Продолжить правку
            </button>
            <button className="btn danger" onClick={() => pending.current()}>
              Отменить правки
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'help' && (
        <Modal title="Настройки и справка" close={close}>
          <label className="tray-pref">
            <input type="checkbox" checked={trayOnClose} onChange={(e) => setCloseMode(e.target.checked)} />
            Сворачивать в трей при закрытии окна
          </label>
          <p>
            Ctrl+Shift+M скрывает окно. Нажмите на значок Mem Editor в трее или запустите программу ещё раз,
            чтобы вернуться к работе.
          </p>
          <button className="btn" onClick={() => beforeClose.current(true)}>
            <Power />
            Выйти из приложения
          </button>
          <hr />
          <p>
            Поиск работает по заголовкам, путям и содержимому Markdown в выбранном разделе. Для поиска по
            всему компьютеру выберите «Все записи».
          </p>
          <p>
            Сводки и реестры могут обновляться агентом. Для новых правил создайте заметку через «+». Копии
            изменённых файлов остаются на выбранном компьютере.
          </p>
          {library.roots &&
            Object.entries(library.roots).map(([id, path]) => (
              <p key={id}>
                <strong>{id}</strong>
                <br />
                {path}
              </p>
            ))}
          <div className="shortcuts">
            <span>
              Поиск <kbd>Ctrl K</kbd>
            </span>
            <span>
              Сохранить <kbd>Ctrl S</kbd>
            </span>
            <span>
              Отмена <kbd>Esc</kbd>
            </span>
          </div>
        </Modal>
      )}
      {dialog === 'warnings' && (
        <Modal title="Пропущенные файлы" close={close}>
          {library.warnings.map((w, i) => (
            <p key={i}>{w}</p>
          ))}
        </Modal>
      )}
    </div>
  )
}
