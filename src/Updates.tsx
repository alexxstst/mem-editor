import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { ArrowDownToLine, CircleCheck, RefreshCw } from 'lucide-react'
import { version } from '../package.json'

type Phase = 'idle' | 'checking' | 'current' | 'available' | 'loading' | 'ready' | 'installing' | 'error'
type Status = { phase: Phase; version?: string; error?: string }
const delay = () => new Promise((resolve) => setTimeout(resolve, 350))

export function useUpdates(demo: boolean, example?: boolean) {
  const development = import.meta.env.DEV && !demo
  const [auto, setAuto] = useState(
    () => !development && (demo || localStorage.getItem('autoUpdates') !== 'false'),
  )
  const [status, set] = useState<Status>({ phase: 'idle' })
  const request = useRef(0)
  const running = useRef(false)
  const staged = useRef(false)
  const ready = status.phase === 'ready'
  const installing = status.phase === 'installing'

  function toggle(value: boolean) {
    ++request.current
    if (!demo) localStorage.setItem('autoUpdates', String(value))
    running.current = false
    staged.current = false
    setAuto(value)
    set({ phase: 'idle' })
  }

  async function check(download: boolean) {
    if (development || running.current || staged.current) return
    const id = ++request.current
    running.current = true
    set({ phase: 'checking' })
    try {
      const next = demo
        ? await delay().then(() => (example ? '1.0.0' : null))
        : await invoke<string | null>('check_update')
      if (request.current !== id) return
      if (!next) return set({ phase: 'current' })
      if (!download) return set({ phase: 'available', version: next })
      set({ phase: 'loading', version: next })
      if (demo) await delay()
      else await invoke('download_update', { version: next })
      if (request.current === id) {
        staged.current = true
        set({ phase: 'ready', version: next })
      }
    } catch (e) {
      if (request.current === id) set({ phase: 'error', error: String(e) })
    } finally {
      if (request.current === id) running.current = false
    }
  }

  useEffect(() => {
    if (!auto || (demo && !example)) return
    const first = setTimeout(() => void check(true), demo ? 100 : 4000)
    const timer = setInterval(() => void check(true), 6 * 60 * 60 * 1000)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [auto, demo, example])

  async function install() {
    if (!ready || running.current) return false
    running.current = true
    staged.current = false
    set({ ...status, phase: 'installing' })
    try {
      if (demo) {
        await delay()
        set({ phase: 'current' })
      } else {
        await invoke('apply_update', { version: status.version })
        set({ phase: 'current' })
      }
      return true
    } catch (e) {
      set({ phase: 'error', error: String(e) })
      return false
    } finally {
      running.current = false
    }
  }

  return { auto, check, toggle, ready, installing, install, status, development }
}

type Props = { updates: ReturnType<typeof useUpdates>; quit: () => void; busy: boolean }

export function UpdateSettings({ updates, quit, busy }: Props) {
  const { status, auto, toggle, check, ready, installing, development } = updates
  const looking = status.phase === 'checking' || status.phase === 'loading'
  const available = status.phase === 'available'
  const message = {
    idle: auto
      ? 'При запуске и каждые 6 часов. Новая версия установится при выходе из приложения.'
      : 'Автообновление выключено.',
    checking: 'Проверяем последнюю версию на GitHub…',
    loading: 'Загружаем и проверяем версию ' + status.version + '…',
    ready:
      'Версия ' +
      status.version +
      ' проверена. Обновление установится при выходе. Сворачивание в трей оставит редактор открытым.',
    current: 'Установлена последняя версия.',
    error: status.error,
    available: 'Доступна версия ' + status.version + '. После загрузки она установится при выходе.',
    installing: 'Устанавливаем обновление…',
  }[status.phase]
  return (
    <section className="updates" aria-label="Обновления">
      <h3>
        Mem Editor <span>v{version}</span>
        {ready && <CircleCheck />}
      </h3>
      <label className="tray-pref">
        <input
          type="checkbox"
          checked={auto}
          disabled={development || installing}
          onChange={(e) => toggle(e.target.checked)}
        />
        Обновлять автоматически с GitHub
      </label>
      <p role="status" className={status.error ? 'update-error' : ''}>
        {development ? 'Обновление доступно в готовой сборке.' : message}
      </p>
      {ready ? (
        <button className="btn primary" disabled={busy} onClick={quit}>
          <ArrowDownToLine />
          Установить и выйти
        </button>
      ) : (
        <button
          className="btn"
          disabled={development || looking || installing}
          onClick={() => void check(auto || available)}
        >
          {available ? <ArrowDownToLine /> : <RefreshCw className={looking ? 'spin' : ''} />}
          {available ? 'Загрузить обновление' : 'Проверить обновления'}
        </button>
      )}
    </section>
  )
}
