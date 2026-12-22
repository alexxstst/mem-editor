import { useLocale } from './locale'
import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { ArrowDownToLine, CircleCheck, RefreshCw } from 'lucide-react'
import { version } from '../package.json'

type Phase =
  'idle' | 'checking' | 'current' | 'available' | 'loading' | 'ready' | 'installing' | 'installed' | 'error'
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
  const installed = status.phase === 'installed'
  const working = installing || status.phase === 'checking' || status.phase === 'loading'

  function toggle(value: boolean) {
    if (installed || installing) return
    ++request.current
    if (!demo) localStorage.setItem('autoUpdates', String(value))
    running.current = false
    staged.current = false
    setAuto(value)
    set({ phase: 'idle' })
  }

  async function check(download: boolean, immediate = false) {
    if (development || running.current || installed) return
    if (staged.current) {
      if (immediate) await install()
      return
    }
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
        if (immediate) {
          running.current = false
          await install(next)
        } else {
          staged.current = true
          set({ phase: 'ready', version: next })
        }
      }
    } catch (e) {
      if (request.current === id) set({ phase: 'error', error: String(e) })
    } finally {
      if (request.current === id) running.current = false
    }
  }

  useEffect(() => {
    if (!auto || installed || (demo && !example)) return
    const first = setTimeout(() => void check(true), demo ? 100 : 4000)
    const timer = setInterval(() => void check(true), 6 * 60 * 60 * 1000)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [auto, demo, example, installed])

  async function install(next = status.version) {
    if (!next || running.current) return false
    running.current = true
    staged.current = false
    set({ version: next, phase: 'installing' })
    try {
      if (demo) await delay()
      else await invoke('apply_update', { version: next })
      set({ phase: 'installed', version: next })
      return true
    } catch (e) {
      set({ phase: 'error', error: String(e) })
      return false
    } finally {
      running.current = false
    }
  }

  return { auto, check, toggle, ready, installing, installed, working, install, status, development }
}

type Props = { updates: ReturnType<typeof useUpdates>; quit: () => void; restart: () => void; busy: boolean }

export function UpdateSettings({ updates, quit, restart, busy }: Props) {
  const { t, localError } = useLocale()
  const { status, auto, toggle, check, ready, installing, installed, development } = updates
  const looking = status.phase === 'checking' || status.phase === 'loading'
  const available = status.phase === 'available'
  const message = {
    idle: auto
      ? t('При запуске и каждые 6 часов. Новая версия установится при выходе из приложения.')
      : t('Автообновление выключено.'),
    checking: t('Проверяем последнюю версию на GitHub…'),
    loading: t('Загружаем и проверяем версию ') + status.version + '…',
    ready:
      t('Версия ') +
      status.version +
      t(' проверена. Обновление установится при выходе. Сворачивание в трей оставит редактор открытым.'),
    current: t('Установлена последняя версия.'),
    installed:
      t('Версия ') + status.version + t(' установлена. Перезапустите редактор, когда будете готовы.'),
    error: localError(status.error || ''),
    available: t('Доступна версия ') + status.version + t('. После загрузки она установится при выходе.'),
    installing: t('Устанавливаем обновление…'),
  }[status.phase]
  return (
    <section className="updates" aria-label={t('Обновления')}>
      <h3>
        Mem Editor <span>v{version}</span>
        {ready && <CircleCheck />}
      </h3>
      <label className="tray-pref">
        <input
          type="checkbox"
          checked={auto}
          disabled={development || installing || installed}
          onChange={(e) => toggle(e.target.checked)}
        />
        {t('Обновлять автоматически с GitHub')}
      </label>
      <p role="status" className={status.error ? 'update-error' : ''}>
        {development ? t('Обновление доступно в готовой сборке.') : message}
      </p>
      {installed ? (
        <button className="btn primary" disabled={busy} onClick={restart}>
          <RefreshCw />
          {t('Перезапустить')}
        </button>
      ) : ready ? (
        <button className="btn primary" disabled={busy} onClick={quit}>
          <ArrowDownToLine />
          {t('Установить и выйти')}
        </button>
      ) : (
        <button
          className="btn"
          disabled={development || looking || installing}
          onClick={() => void check(auto || available)}
        >
          {available ? <ArrowDownToLine /> : <RefreshCw className={looking ? 'spin' : ''} />}
          {available ? t('Загрузить обновление') : t('Проверить обновления')}
        </button>
      )}
    </section>
  )
}
