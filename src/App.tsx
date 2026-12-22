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
  Settings,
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
import { version } from '../package.json'
import { Locale, useLocale, type Language } from './locale'
import { UpdateSettings, useUpdates } from './Updates'
import { Reader } from './Reader'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

type Filter = 'all' | 'stars' | Agent | Kind
type DialogName = 'dependencies' | 'ssh' | 'new' | 'help' | 'discard' | 'warnings' | 'delete' | null
export type Start = {
  update?: boolean
  closePrompt?: boolean
  language?: 'ru' | 'en'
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
  const { t } = useLocale()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog.querySelector<HTMLButtonElement>('[data-default-action]')?.focus()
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
        <button aria-label={t('Закрыть')} onClick={close}>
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
  const [language, setLanguage] = useState<Language>(() =>
    start ? (start.language ?? 'ru') : localStorage.getItem('language') === 'en' ? 'en' : 'ru',
  )
  useEffect(() => {
    if (start) return
    document.documentElement.lang = language
    localStorage.setItem('language', language)
  }, [language, start])
  return (
    <Locale.Provider value={language}>
      <Workspace api={api} start={start} setLanguage={setLanguage} />
    </Locale.Provider>
  )
}

function Workspace({
  api,
  start,
  setLanguage,
}: {
  api: StorageApi
  start?: Start
  setLanguage: (language: Language) => void
}) {
  const { t, language, localError } = useLocale()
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
  const [closePrompt, setClosePrompt] = useState(!!start?.closePrompt)
  const [manualCheck, setManualCheck] = useState(false)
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
      ? t('Все записи')
      : filter === 'stars'
        ? t('Избранное')
        : filter in kinds
          ? t(kinds[filter as Kind])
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
          ? t('Сохранено. Предыдущая версия доступна внизу записи.')
          : fresh
            ? t('Заметка создана')
            : t('Сохранено без резервной копии'),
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
      notify(
        copy ? t('Заметка удалена. Копия сохранена в ') + copy : t('Заметка удалена без резервной копии'),
      )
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
  useEffect(() => {
    if (!start)
      void invoke('set_tray_language', { english: language === 'en' }).catch((e) => notify(String(e)))
  }, [language, start])
  useEffect(() => {
    if (!manualCheck || updates.working) return
    setManualCheck(false)
    if (updates.status.error) setError(updates.status.error)
    else if (updates.installed) notify(t('Обновление установлено. Можно перезапустить редактор.'))
    else if (updates.status.phase === 'current') notify(t('Установлена последняя версия.'))
  }, [manualCheck, updates.working, updates.installed, updates.status])
  function updateNow() {
    if (updates.installed) return beforeClose.current(true, true)
    if (updates.development) return notify(t('Обновление доступно в готовой сборке.'))
    setManualCheck(true)
    void updates.check(true, true)
  }
  async function minimizeToTray() {
    if (start) {
      setDemoHidden(true)
      return
    }
    try {
      await invoke('hide_to_tray')
    } catch (e) {
      if (dialog) setError(String(e))
      notify(String(e))
    }
  }
  const beforeClose = useRef((_forceExit: boolean, _restart?: boolean) => {})
  beforeClose.current = (forceExit, restart = false) => {
    if (updates.installing) return
    if (!forceExit) {
      setClosePrompt(true)
      return
    }
    setClosePrompt(false)
    if (start) setDemoHidden(false)
    if (busy) {
      notify(t('Дождитесь завершения операции'))
      return
    }
    const quit = async () => {
      if (restart && updates.installed) {
        if (start) {
          setDialog(null)
          notify(t('Демонстрация перезапуска. Storybook остаётся открытым.'))
        } else {
          setBusy(true)
          try {
            await invoke('restart_updated')
          } catch (e) {
            setBusy(false)
            setDialog(null)
            setError(String(e))
          }
        }
        return
      }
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
          notify(t('Демонстрация обновления. Storybook остаётся открытым.'))
          return
        }
      }
      if (start) {
        setDialog(null)
        notify(t('Демонстрация выхода. Storybook остаётся открытым.'))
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
      if (dialog || demoHidden || closePrompt || updates.installing) return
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
  const updateLabel = updates.installed
    ? t('Перезапустить')
    : updates.ready
      ? t('Установить обновление')
      : updates.working
        ? t('Проверяем обновления…')
        : t('Проверить обновления')
  const warning = error && (
    <div role="alert">
      <AlertCircle />
      {localError(error)}
      <button type="button" onClick={() => setError('')}>
        <X />
      </button>
    </div>
  )

  return (
    <div
      className="app"
      lang={language}
      data-theme={theme === 'system' ? (darkSystem ? 'dark' : 'light') : theme}
    >
      <aside>
        <div className="brand">
          <Logo />
          <div className="brand-title">
            Mem Editor<small>v{version}</small>
          </div>
          <button
            type="button"
            className={'check-update' + (updates.ready || updates.installed ? ' available' : '')}
            aria-label={updateLabel}
            title={updateLabel}
            aria-busy={updates.working}
            disabled={updates.working || busy}
            onClick={updateNow}
          >
            {updates.working ? (
              <LoaderCircle className="spin" />
            ) : updates.installed ? (
              <RefreshCw />
            ) : (
              <ArrowDownToLine />
            )}
          </button>
        </div>
        <button className="machine" onClick={() => guard(() => setDialog('ssh'))}>
          <span className="status">{machine ? <Server /> : <Laptop />}</span>
          <span>{machine ? machine.host : t('Этот компьютер')}</span>
          <ChevronDown />
        </button>
        <nav>
          <div className="label">{t('Библиотека')}</div>
          {nav('all', t('Все записи'), <Layers />)}
          {nav('stars', t('Избранное'), <Star />)}
          <div className="label sources">{t('Источники')}</div>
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
                    aria-label={(closed ? t('Развернуть ') : t('Свернуть ')) + agent}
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
                          <span>{t(kinds[f])}</span>
                          <small>{counts[agent + '/' + f]}</small>
                        </button>
                      ))}
                    {!count && (
                      <small className="unavailable">{busy ? t('Чтение…') : t('Нет записей')}</small>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </nav>
        {updates.installed && (
          <button className="update-ready" onClick={updateNow}>
            <RefreshCw />
            {t('Перезапустить · v')}
            {updates.status.version}
          </button>
        )}
        {updates.ready && (
          <button className="update-ready" onClick={() => setDialog('help')}>
            <ArrowDownToLine /> {t('Версия')} {updates.status.version} {t('готова')}
          </button>
        )}
        <div className="sidebar-bottom">
          <div className="theme">
            {(
              [
                ['light', Sun, t('Светлая')],
                ['dark', Moon, t('Тёмная')],
                ['system', Monitor, t('Системная')],
              ] as const
            ).map(([v, Icon, label]) => (
              <button
                key={v}
                title={label + t(' тема')}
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
          <button title={t('Зависимости')} disabled={busy} onClick={() => setDialog('dependencies')}>
            <PackageCheck />
          </button>
          <button
            title={t('Настройки и справка')}
            aria-label={t('Настройки')}
            onClick={() => setDialog('help')}
          >
            <Settings />
          </button>
        </div>
      </aside>
      <div className="workspace">
        {!dialog && warning}
        {library.warnings.length > 0 && (
          <button className="warn" onClick={() => setDialog('warnings')}>
            <AlertCircle />
            {t('Есть пропущенные файлы · Подробнее')}
          </button>
        )}
        <div className="columns">
          <section className="catalog">
            <div className="catalog-title">
              <h2>{heading}</h2>
              <small>{total}</small>
              <button title={t('Обновить')} disabled={busy} onClick={() => guard(() => void load(machine))}>
                <RefreshCw className={busy ? 'spin' : ''} />
              </button>
              <button
                title={t('Новая заметка')}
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
                placeholder={t('Поиск по памяти')}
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
                <button title={t('Очистить поиск')} onClick={() => guard(() => setQuery(''))}>
                  <X />
                </button>
              ) : (
                <kbd>Ctrl K</kbd>
              )}
            </div>
            <div className="sorting">
              <button onClick={() => guard(() => setAlpha(!alpha))}>
                {alpha ? <ArrowUpAZ /> : <ArrowDownWideNarrow />}
                {alpha ? t('По названию') : t('По дате')}
              </button>
              <label className={scope ? 'filtered' : ''}>
                <SlidersHorizontal />
                <span>{scope ? scopeName(scope, language) : t('Фильтр')}</span>
                <select
                  aria-label={t('Хранилище')}
                  value={scope}
                  onChange={(e) => {
                    const s = e.target.value
                    guard(() => {
                      setScope(s)
                      setSelection('')
                    })
                  }}
                >
                  <option value="">{t('Все хранилища')}</option>
                  {scopes.map((s) => (
                    <option key={s} value={s}>
                      {scopeName(s, language)}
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
                const date = dateLabel(doc.modified, language)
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
                      <span title={scopeName(doc.scope, language)}>{scopeName(doc.scope, language)}</span>
                      <i />
                      {date}
                    </span>
                  </button>
                )
              })}
              {total > limit && (
                <button className="more" onClick={() => setLimit(limit + 80)}>
                  {t('Показать ещё')}
                </button>
              )}
              {!total && (
                <div className="none">
                  {busy || searching ? <LoaderCircle className="spin" /> : <Inbox />}
                  {busy || searching
                    ? t('Читаем память…')
                    : counts.all
                      ? t('Нет совпадений')
                      : t('Нет записей')}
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
                      {t('Сбросить фильтры')}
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
              shortcuts={!dialog && !demoHidden && !closePrompt && !updates.installing}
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
                  ? t('Загружаем записи')
                  : counts.all
                    ? t('Записи не найдены')
                    : t('Память не найдена')}
              </h2>
              <p>
                {busy || searching
                  ? t('Подождите немного')
                  : counts.all
                    ? t('Попробуйте другой запрос или выберите другое хранилище.')
                    : t('Проверьте папки памяти или выберите компьютер с помощью SSH.')}
              </p>
            </section>
          )}
        </div>
      </div>
      {demoHidden && (
        <div className="demo-tray">
          <Logo />
          <h2>{t('Окно свёрнуто в трей')}</h2>
          <p>{t('В Storybook системный трей показан условно.')}</p>
          <div>
            <button className="btn primary" onClick={() => setDemoHidden(false)}>
              {t('Показать Mem Editor')}
            </button>
            <button className="btn" onClick={() => beforeClose.current(true)}>
              {t('Выйти')}
            </button>
          </div>
        </div>
      )}
      {toast && (
        <div className="toast" role="status">
          <Check />
          {localError(toast)}
          <button onClick={() => setToast('')}>
            <X />
          </button>
        </div>
      )}
      {dialog === 'ssh' && (
        <Modal title={t('Выбор компьютера')} close={close}>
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
        <Modal title={t('Зависимости')} close={close}>
          <DependenciesDialog api={api} demo={!!start} />
        </Modal>
      )}
      {dialog === 'delete' && active && (
        <Modal title={t('Удалить заметку?')} close={close}>
          <div className="delete-target">
            <strong>{active.info.title}</strong>
            <span>
              {active.agent} ·{' '}
              {machine ? machine.host + (machine.port ? ':' + machine.port : '') : t('Этот компьютер')}
            </span>
            <code>{displayPath(active, library.roots?.[active.store])}</code>
          </div>
          {active.kind === 'instructions' && (
            <p className="warn">{t('Это общие инструкции Claude для всех проектов.')}</p>
          )}
          {active.kind === 'registry' && (
            <p className="warn">{t('Это файл реестра. Отдельные заметки останутся на диске.')}</p>
          )}
          <label className="copy-option">
            <input
              type="checkbox"
              checked={deleteBackup}
              disabled={busy}
              onChange={(e) => setDeleteBackup(e.target.checked)}
            />
            {t('Сохранить резервную копию')}
          </label>
          <p>
            {deleteBackup
              ? t('Копия останется в ~/.mem-editor/backups/ на ') +
                (machine ? t('сервере.') : t('этом компьютере.')) +
                t(' Если копию создать не удастся, файл останется на месте.')
              : t('Файл будет удалён с диска без корзины и резервной копии. Отменить удаление нельзя.')}
          </p>
          {warning}
          <div className="actions">
            <button type="button" className="btn" disabled={busy} onClick={close}>
              {t('Отмена')}
            </button>
            <button type="button" className="btn danger" disabled={busy || searching} onClick={remove}>
              <Trash2 />
              {busy ? t('Удаляем…') : t('Удалить')}
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'new' && (
        <Modal title={t('Новая заметка')} close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              create()
            }}
          >
            <label>
              {t('Заголовок')}
              <input
                required
                maxLength={70}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('Например, правила для проекта')}
              />
            </label>
            <label>
              {t('Папка')}
              <select value={destination} onChange={(e) => setDestination(e.target.value)}>
                {destinations.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            {destination.startsWith('claude/') && (
              <p>{t('Если запись нужна в индексе Claude, добавьте ссылку на неё в MEMORY.md проекта.')}</p>
            )}
            {warning}
            <div className="actions">
              <button className="btn primary" disabled={busy || !name.trim()}>
                <FilePlus2 />
                {t('Создать черновик')}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {dialog === 'discard' && (
        <Modal title={t('Отменить правки?')} close={close}>
          <p>{t('Несохранённые изменения будут потеряны.')}</p>
          <div className="actions">
            <button className="btn" onClick={close}>
              {t('Продолжить правку')}
            </button>
            <button className="btn danger" onClick={() => pending.current()}>
              {t('Отменить правки')}
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'help' && (
        <Modal title={t('Настройки и справка')} close={close}>
          <label className="language-choice">
            {t('Язык интерфейса')}
            <select value={language} onChange={(e) => setLanguage(e.target.value === 'en' ? 'en' : 'ru')}>
              <option value="ru" lang="ru">
                {'Русский'}
              </option>
              <option value="en" lang="en">
                English
              </option>
            </select>
          </label>
          <hr />
          <UpdateSettings
            updates={updates}
            quit={() => beforeClose.current(true)}
            restart={() => beforeClose.current(true, true)}
            busy={busy}
          />
          <hr />
          <label className="tray-pref">
            <input
              type="checkbox"
              checked={trayOnMinimize}
              onChange={(e) => setMinimizeMode(e.target.checked)}
            />
            {t('Сворачивать в трей кнопкой «−»')}
          </label>
          <p>
            {t(
              'Ctrl+Shift+M скрывает окно. Нажмите на значок Mem Editor в трее или запустите программу ещё раз, чтобы вернуться к работе.',
            )}
          </p>
          <div className="window-actions">
            <button
              className="btn"
              onClick={() => {
                close()
                void minimizeToTray()
              }}
            >
              <ArrowDownToLine />
              {t('Свернуть в трей')}
            </button>
            {!updates.ready && (
              <button className="btn" onClick={() => beforeClose.current(true)}>
                <Power />
                {t('Выйти из приложения')}
              </button>
            )}
          </div>
          <hr />
          <p>
            {t(
              'Поиск работает по заголовкам, путям и содержимому Markdown в выбранном разделе. Для поиска по всему компьютеру выберите «Все записи».',
            )}
          </p>
          <p>
            {t(
              'Сводки и реестры могут обновляться агентом. Для новых правил создайте заметку через «+». Копии сохраняются на выбранном компьютере, только если поставить флажок перед операцией.',
            )}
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
              {t('По памяти')} <kbd>Ctrl K</kbd>
            </span>
            <span>
              {t('В тексте')} <kbd>Ctrl F</kbd>
            </span>
            <span>
              {t('Сохранить')} <kbd>Ctrl S</kbd>
            </span>
            <span>
              {t('Отмена')} <kbd>Esc</kbd>
            </span>
          </div>
        </Modal>
      )}
      {closePrompt && (
        <Modal title={t('Закрыть Mem Editor?')} close={() => setClosePrompt(false)}>
          <p>
            {t(
              'В трее редактор останется запущенным. Открытая заметка и несохранённые правки сохранятся в окне.',
            )}
          </p>
          {updates.ready && <p>{t('При выходе установится загруженное обновление.')}</p>}
          <div className="close-actions">
            <button
              className="btn"
              disabled={busy || updates.installing}
              onClick={() => beforeClose.current(true)}
            >
              <Power />
              {t('Выйти')}
            </button>
            <button
              className="btn primary"
              data-default-action
              onClick={() => {
                setClosePrompt(false)
                void minimizeToTray()
              }}
            >
              <ArrowDownToLine />
              {t('Свернуть в трей')}
            </button>
          </div>
        </Modal>
      )}
      {updates.installing && (
        <Modal title={t('Обновление Mem Editor')} close={() => {}}>
          <p>
            {t('Устанавливаем версию')} {updates.status.version}…
          </p>
        </Modal>
      )}
      {dialog === 'warnings' && (
        <Modal title={t('Пропущенные файлы')} close={close}>
          {library.warnings.map((w, i) => (
            <p key={i}>{localError(w)}</p>
          ))}
        </Modal>
      )}
    </div>
  )
}
