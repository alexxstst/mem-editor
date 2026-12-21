import { useEffect, useState, type ReactNode } from 'react'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleDashed,
  Download,
  FolderOpen,
  KeyRound,
  Laptop,
  LockKeyhole,
  RefreshCw,
  Server,
  Terminal,
  X,
} from 'lucide-react'
import type { Auth, Dependency, Machine, ServerProfile, StorageApi } from './model'

const methods = [
  ['auto', 'OpenSSH', Terminal],
  ['key', 'Ключ', KeyRound],
  ['password', 'Пароль', LockKeyhole],
] as const

type Props = {
  api: StorageApi
  machine: Machine
  demo: boolean
  busy: boolean
  close: () => void
  warning: ReactNode
  load: (target: Machine, secret?: string) => Promise<void>
}

export function ConnectionsDialog({ api, machine, demo, busy, close, warning, load }: Props) {
  const [recent, setRecent] = useState<ServerProfile[]>([])
  const [host, setHost] = useState('')
  const [port, setPort] = useState('')
  const [login, setLogin] = useState('')
  const [auth, setAuth] = useState<Auth>('auto')
  const [identity, setIdentity] = useState('')
  const [secret, setSecret] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    void api
      .recent()
      .then(setRecent)
      .catch((e) => setError(String(e)))
  }, [api])
  function select(profile: ServerProfile) {
    const [username, address] = profile.host.includes('@') ? profile.host.split('@') : ['', profile.host]
    setLogin(username)
    setHost(address)
    setPort(profile.port?.toString() || '')
    setSecret('')
    setAuth(profile.auth || 'auto')
    setIdentity(profile.keyPath || '')
  }
  async function pick() {
    try {
      const file = await api.pickKey()
      if (file) {
        setSecret('')
        setIdentity(file)
      }
    } catch (e) {
      setError(String(e))
    }
  }
  async function forget(p: ServerProfile) {
    try {
      setRecent(await api.recent(p))
    } catch (e) {
      setError(String(e))
    }
  }
  const enabled =
    !!host.trim() &&
    (auth === 'auto' ||
      ((!!login.trim() || host.includes('@')) && (auth === 'key' ? !!identity.trim() : !!secret)))
  return (
    <>
      <button className="local-choice" disabled={busy} onClick={() => (machine ? load(null) : close())}>
        <Laptop />
        Этот компьютер{!machine && <Check />}
      </button>
      {!!recent.length && (
        <div className="recent">
          <h4>Недавние серверы</h4>
          <div>
            {recent.map((p) => (
              <div key={p.host + ':' + p.port}>
                <button disabled={busy} onClick={() => select(p)}>
                  <Server />
                  <span>
                    {p.host}
                    {p.port ? ':' + p.port : ''}
                  </span>
                  <small>{methods.find(([id]) => id === (p.auth || 'auto'))?.[1]}</small>
                  <ChevronRight />
                </button>
                <button title={'Забыть ' + p.host} disabled={busy} onClick={() => forget(p)}>
                  <X />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
      <form
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault()
          if (!enabled || busy) return
          const target: ServerProfile = {
            host: login.trim() ? login.trim() + '@' + host.trim() : host.trim(),
            auth,
          }
          if (port) target.port = Number(port)
          if (auth === 'key') target.keyPath = identity.trim()
          setSecret('')
          setError('')
          void load(target, secret)
        }}
      >
        <fieldset disabled={busy}>
          <h3>Linux по SSH</h3>
          <div className="auth-methods">
            {methods.map(([id, label, Icon]) => (
              <button
                type="button"
                key={id}
                aria-pressed={id === auth}
                onClick={() => {
                  setSecret('')
                  setAuth(id)
                }}
              >
                <Icon />
                {label}
              </button>
            ))}
          </div>
          <div className="fields">
            <label>
              {auth === 'auto' ? 'Адрес или алиас SSH' : 'Адрес сервера'}
              <input
                required
                value={host}
                onChange={(e) => {
                  setSecret('')
                  setHost(e.target.value)
                }}
                placeholder={auth === 'auto' ? 'user@server' : 'server.example.com'}
                spellCheck={false}
              />
            </label>
            <label>
              Порт
              <input
                type="number"
                min="1"
                max="65535"
                value={port}
                onChange={(e) => {
                  setSecret('')
                  setPort(e.target.value)
                }}
                placeholder={auth === 'auto' ? 'Авто' : '22'}
              />
            </label>
          </div>
          {!host.includes('@') && (
            <label>
              Логин
              <input
                autoComplete="off"
                value={login}
                onChange={(e) => {
                  setSecret('')
                  setLogin(e.target.value)
                }}
                required={auth !== 'auto'}
                placeholder={auth === 'auto' ? 'Из конфигурации SSH' : 'Имя пользователя'}
                spellCheck={false}
              />
            </label>
          )}
          {auth === 'key' && (
            <label>
              Закрытый ключ
              <div className="key-picker">
                <input
                  value={identity}
                  required
                  placeholder="Полный путь к ключу"
                  onChange={(e) => {
                    setIdentity(e.target.value)
                    setSecret('')
                  }}
                />
                <button type="button" title="Выбрать файл" onClick={pick}>
                  <FolderOpen />
                </button>
              </div>
            </label>
          )}
          {auth !== 'auto' && (
            <label>
              {auth === 'key' ? 'Пароль ключа' : 'Пароль сервера'}
              <input
                key={auth}
                type="password"
                autoComplete="new-password"
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                required={auth === 'password'}
                placeholder={auth === 'key' ? 'Если ключ зашифрован' : 'Введите пароль'}
              />
            </label>
          )}
          <p>
            {demo
              ? 'Демонстрация на тестовых записях. Не вводите реальные пароли.'
              : auth === 'auto'
                ? 'Используется OpenSSH с настройками и ключами текущего пользователя.'
                : 'Используйте адрес сервера и логин. Пароли в истории не сохраняются.'}
          </p>
          {!demo && (
            <p>Для подключения нужен проверенный ключ сервера в known_hosts и подсистема SFTP на Linux.</p>
          )}
          {error && <div role="alert">{error}</div>}
          {warning}
          <div className="actions">
            <button type="button" className="btn" onClick={close}>
              Отмена
            </button>
            <button className="btn primary" disabled={!enabled || busy}>
              {busy ? 'Подключаемся…' : 'Подключиться'}
            </button>
          </div>
        </fieldset>
      </form>
    </>
  )
}

export function DependenciesDialog({ api, demo }: { api: StorageApi; demo: boolean }) {
  const [data, setData] = useState<Dependency[]>([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  async function run(install = false) {
    setBusy(true)
    setError('')
    setConfirm(false)
    try {
      setData(await api.dependencies(install))
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    void run()
  }, [])
  const missing = data.filter((item) => !item.installed)
  return (
    <>
      <h3>
        <Laptop />
        Этот компьютер
      </h3>
      <div className="dependencies">
        {data.map((item) => (
          <div key={item.name}>
            {item.installed ? <CheckCircle2 className="ok" /> : <CircleDashed />}
            <span>
              {item.name}
              {item.optional && <small>Только для режима OpenSSH</small>}
            </span>
            <small>{item.installed ? 'Есть' : 'Нет'}</small>
          </div>
        ))}
      </div>
      {busy && <p>Выполняется проверка или установка…</p>}
      {error && (
        <div role="alert">
          <AlertCircle />
          {error}
        </div>
      )}
      {!!missing.length && <p>Для установки выбраны {missing.map((d) => d.package).join(', ')}.</p>}
      {confirm && (
        <p>
          Системный установщик загрузит указанные пакеты. Может потребоваться подтверждение прав
          администратора.
        </p>
      )}
      <p>
        {demo
          ? 'Демонстрация. Системные пакеты не меняются.'
          : 'Для удалённого Linux запустите на сервере скрипт dependencies.sh с параметрами --server --check или --server --install.'}
      </p>
      <div className="actions">
        {confirm ? (
          <button className="btn" onClick={() => setConfirm(false)}>
            Отмена
          </button>
        ) : (
          <button disabled={busy} className="btn" onClick={() => run()}>
            <RefreshCw />
            Проверить
          </button>
        )}
        {!!missing.length && (
          <button
            disabled={busy}
            className="btn primary"
            onClick={() => (confirm ? run(true) : setConfirm(true))}
          >
            <Download />
            {confirm ? 'Подтвердить установку' : 'Установить'}
          </button>
        )}
      </div>
    </>
  )
}
