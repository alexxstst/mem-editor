import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  AlertCircle,
  Trash2,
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
  agents,
  displayPath,
  dateLabel,
  kinds,
  scopeName,
  type Page,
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
import { UpdateSettings, useUpdates } from './Updates'
import { Reader } from './Reader'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

type Filter = 'all' | 'stars' | Agent | Kind
type DialogName = 'dependencies' | 'ssh' | 'new' | 'help' | 'discard' | 'warnings' | 'delete' | null
export type Start = {
  update?: boolean
  empty?: boolean
  theme?: Theme
  query?: string
  stars?: string[]
  filter?: Filter
  edit?: boolean
  dialog?: DialogName
  machine?: Machine
}
const empty: Page = { hits: [], total: 0, counts: {}, scopes: [], destinations: [] }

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
  const updates = useUpdates(!!start, start?.update)
  const [library, setLibrary] = useState<Library>({ warnings: [] })
  const [page, setPage] = useState<Page>(empty)
  const [searching, setSearching] = useState(false)
  const initialEdit = useRef(start?.edit)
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
  const [draft, setDraft] = useState<string | null>(null)
  const [trayOnClose, setTrayOnClose] = useState(
    () => !start && localStorage.getItem('trayOnClose') === 'true',
  )
  const [trayOnMinimize, setTrayOnMinimize] = useState(
    () => !!start || localStorage.getItem('trayOnMinimize') !== 'false',
  )
  const [demoHidden, setDemoHidden] = useState(false)
  const [dialog, setDialog] = useState<DialogName>(start?.dialog ?? null)
  const [busy, setBusy] = useState(!start)
  const [error, setError] = useState('')
  const [saveBackup, setSaveBackup] = useState(false)
  const [deleteBackup, setDeleteBackup] = useState(false)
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
  const { counts, scopes, destinations, total, hits } = page
  const q = query.trim()
  const active = fresh || page.active
  const dirty = draft !== null && (!!fresh || draft !== active?.text)
  const [limit, setLimit] = useState(80)
  useEffect(() => setLimit(80), [filter, scope, q, activeAgent, alpha, machineId])
  useEffect(() => {
    if (busy) return
    let current = true
    setSearching(true)
    const request = async () => {
      try {
        const result = await api.search({ filter, scope, q, activeAgent, alpha, favorites, selection, limit })
        if (!current) return
        if (scope && !result.scopes.includes(scope)) {
          setScope('')
          return
        }
        setPage(result)
        if (initialEdit.current && result.active) {
          initialEdit.current = false
          setDraft(result.active.text)
        }
      } catch (e) {
        if (current) setError(String(e))
      } finally {
        if (current) setSearching(false)
      }
    }
    const timer = setTimeout(() => void request(), q ? 65 : 0)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [api, busy, library, filter, scope, q, alpha, starred, machineId, activeAgent, selection, limit])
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
      setSaveBackup(false)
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
    const id = d.id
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
      }
      setPage(empty)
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
      const { id, version, backup } = await api.save(machine, {
        store: active.store,
        path: active.path,
        version: active.version,
        backup: !!active.version && saveBackup,
        text: draft,
      })
      setSelection(id)
      setLibrary({ ...library })
      setSaveBackup(false)
      setDraft(null)
      setQuery('')
      if (fresh) {
        setFilter('all')
        setScope('')
        setFresh(null)
      }
      setBackup(backup ? { id, version, path: backup, previous: active.text } : null)
      notify(
        backup
          ? 'Сохранено. Предыдущая версия доступна внизу записи.'
          : fresh
            ? 'Заметка создана'
            : 'Сохранено без резервной копии',
      )
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }
  async function remove() {
    if (busy || searching || !active?.version || draft !== null || dialog !== 'delete') return
    setBusy(true)
    setError('')
    try {
      const copy = await api.remove(machine, {
        store: active.store,
        path: active.path,
        version: active.version,
        backup: deleteBackup,
      })
      setDialog(null)
      setDeleteBackup(false)
      setSelection('')
      setPage(empty)
      setLibrary({ ...library })
      if (backup?.id === active.id) setBackup(null)
      if (favorites.includes(active.id)) toggleStar(active)
      notify(copy ? 'Заметка удалена. Копия сохранена в ' + copy : 'Заметка удалена без резервной копии')
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }
  async function create() {
    if (busy) return
    setBusy(true)
    try {
      const doc = await api.draft(destination, name)
      setFresh(doc)
      setSaveBackup(false)
      setDraft(doc.text)
      setDialog(null)
      setName('')
      setError('')
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (start) return
    void invoke('set_minimize_to_tray', { enabled: trayOnMinimize }).catch((e) => notify(String(e)))
  }, [trayOnMinimize, start])
  function setMinimizeMode(value: boolean) {
    setTrayOnMinimize(value)
    if (!start) localStorage.setItem('trayOnMinimize', String(value))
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
    if (updates.installing) return
    if (!forceExit && trayOnClose) {
      void minimizeToTray()
      return
    }
    if (start) setDemoHidden(false)
    if (busy) {
      notify('Дождитесь завершения операции')
      return
    }
    const quit = async () => {
      if (updates.ready) {
        setDialog(null)
        setBusy(true)
        const installed = await updates.install()
        setBusy(false)
        if (!installed) {
          setDialog('help')
          return
        }
        if (start) {
          notify('Демонстрация обновления. Storybook остаётся открытым.')
          return
        }
      }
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
        if (e.code === 'KeyK' || (e.code === 'KeyF' && draft === null)) {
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
    const count = counts[f] ?? 0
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
            const count = counts[agent] ?? 0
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
                    <small>{count}</small>
                  </button>
                </div>
                {!closed && (
                  <div className="branch">
                    {(Object.keys(kinds) as Kind[])
                      .filter((f) => counts[agent + '/' + f])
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
                          <small>{counts[agent + '/' + f]}</small>
                        </button>
                      ))}
                    {!count && <small className="unavailable">{busy ? 'Чтение…' : 'Нет записей'}</small>}
                  </div>
                )}
              </div>
            )
          })}
        </nav>
        {updates.ready && (
          <button className="update-ready" onClick={() => setDialog('help')}>
            <ArrowDownToLine /> Версия {updates.status.version} готова
          </button>
        )}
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
              <small>{total}</small>
              <button title="Обновить" disabled={busy} onClick={() => guard(() => void load(machine))}>
                <RefreshCw className={busy ? 'spin' : ''} />
              </button>
              <button
                title="Новая заметка"
                disabled={!destinations.length || busy}
                onClick={() =>
                  guard(() => {
                    setDestination(active?.destination || destinations[0])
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
                if (el.scrollHeight - el.scrollTop - el.clientHeight < 350 && limit < total)
                  setLimit(limit + 80)
              }}
            >
              {hits.map((doc) => {
                const { id, title, excerpt } = doc
                const date = dateLabel(doc.modified)
                return (
                  <button
                    className={'entry ' + (!fresh && active?.id === id ? 'current' : '')}
                    key={id}
                    onClick={() => {
                      if (active?.id !== id) guard(() => setSelection(id))
                    }}
                  >
                    <span className="entry-top">
                      <span className={'tile ' + doc.kind}>
                        <FileIcon kind={doc.kind} />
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
                      <Brand agent={doc.agent} />
                      <span title={scopeName(doc.scope)}>{scopeName(doc.scope)}</span>
                      <i />
                      {date}
                    </span>
                  </button>
                )
              })}
              {total > limit && (
                <button className="more" onClick={() => setLimit(limit + 80)}>
                  Показать ещё
                </button>
              )}
              {!total && (
                <div className="none">
                  {busy || searching ? <LoaderCircle className="spin" /> : <Inbox />}
                  {busy || searching ? 'Читаем память…' : counts.all ? 'Нет совпадений' : 'Нет записей'}
                  {!!counts.all && (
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
              key={active.id + active.version}
              api={api}
              doc={active}
              root={library.roots?.[active.store]}
              backup={backup?.id === active.id && backup.version === active.version ? backup : null}
              query={q}
              shortcuts={!dialog && !demoHidden}
              favorite={favorites.includes(active.id)}
              toggle={() => toggleStar(active)}
              busy={busy || searching}
              draft={draft}
              setDraft={setDraft}
              save={save}
              saveBackup={saveBackup}
              setSaveBackup={setSaveBackup}
              remove={() => {
                setDeleteBackup(false)
                setError('')
                setToast('')
                setDialog('delete')
              }}
              cancel={() => guard(() => {})}
              message={notify}
            />
          ) : (
            <section className="none blank">
              <Layers />
              <h2>
                {busy || searching
                  ? 'Загружаем записи'
                  : counts.all
                    ? 'Записи не найдены'
                    : 'Память не найдена'}
              </h2>
              <p>
                {busy || searching
                  ? 'Подождите немного'
                  : counts.all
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
      {dialog === 'delete' && active && (
        <Modal title="Удалить заметку?" close={close}>
          <div className="delete-target">
            <strong>{active.info.title}</strong>
            <span>
              {active.agent} ·{' '}
              {machine ? machine.host + (machine.port ? ':' + machine.port : '') : 'Этот компьютер'}
            </span>
            <code>{displayPath(active, library.roots?.[active.store])}</code>
          </div>
          {active.kind === 'instructions' && (
            <p className="warn">Это общие инструкции Claude для всех проектов.</p>
          )}
          {active.kind === 'registry' && (
            <p className="warn">Это файл реестра. Отдельные заметки останутся на диске.</p>
          )}
          <label className="copy-option">
            <input
              type="checkbox"
              checked={deleteBackup}
              disabled={busy}
              onChange={(e) => setDeleteBackup(e.target.checked)}
            />
            Сохранить резервную копию
          </label>
          <p>
            {deleteBackup
              ? 'Копия останется в ~/.mem-editor/backups/ на ' +
                (machine ? 'сервере.' : 'этом компьютере.') +
                ' Если копию создать не удастся, файл останется на месте.'
              : 'Файл будет удалён с диска без корзины и резервной копии. Отменить удаление нельзя.'}
          </p>
          {warning}
          <div className="actions">
            <button type="button" className="btn" disabled={busy} onClick={close}>
              Отмена
            </button>
            <button type="button" className="btn danger" disabled={busy || searching} onClick={remove}>
              <Trash2 />
              {busy ? 'Удаляем…' : 'Удалить'}
            </button>
          </div>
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
              <button className="btn primary" disabled={busy || !name.trim()}>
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
          <UpdateSettings updates={updates} quit={() => beforeClose.current(true)} busy={busy} />
          <hr />
          <label className="tray-pref">
            <input type="checkbox" checked={trayOnClose} onChange={(e) => setCloseMode(e.target.checked)} />
            Сворачивать в трей при закрытии окна
          </label>
          <label className="tray-pref">
            <input
              type="checkbox"
              checked={trayOnMinimize}
              onChange={(e) => setMinimizeMode(e.target.checked)}
            />
            Сворачивать в трей кнопкой «−»
          </label>
          <p>
            Ctrl+Shift+M скрывает окно. Нажмите на значок Mem Editor в трее или запустите программу ещё раз,
            чтобы вернуться к работе.
          </p>
          {!updates.ready && (
            <button className="btn" onClick={() => beforeClose.current(true)}>
              <Power />
              Выйти из приложения
            </button>
          )}
          <hr />
          <p>
            Поиск работает по заголовкам, путям и содержимому Markdown в выбранном разделе. Для поиска по
            всему компьютеру выберите «Все записи».
          </p>
          <p>
            Сводки и реестры могут обновляться агентом. Для новых правил создайте заметку через «+». Копии
            сохраняются на выбранном компьютере, только если поставить флажок перед операцией.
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
              По памяти <kbd>Ctrl K</kbd>
            </span>
            <span>
              В тексте <kbd>Ctrl F</kbd>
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
      {updates.installing && (
        <Modal title="Обновление Mem Editor" close={() => {}}>
          <p>Устанавливаем версию {updates.status.version}…</p>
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
