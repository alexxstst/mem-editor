export type Agent = 'Codex' | 'Grok' | 'Claude'
export type Store = 'memories' | 'memories_v2' | 'memory-v2' | 'claude'
export type Auth = 'auto' | 'key' | 'password'
export type ServerProfile = { host: string; port?: number; auth?: Auth; keyPath?: string }
export type Machine = ServerProfile | null
export type Dependency = { name: string; installed: boolean; package: string; optional: boolean }
export type Theme = 'light' | 'dark' | 'system'

export type Entry = {
  id: string
  agent: Agent
  scope: string
  destination?: string
  kind: Kind
  modified: number
}
export type Info = {
  title: string
  headerEnd: number
  topic?: string
  bodyStart: number
  description?: string
  type?: string
}
export type Change = { store: Store; path: string; text: string; version: string }
export type Doc = Change & Entry & { info: Info }
export type Library = { warnings: string[]; roots?: Partial<Record<Store, string>> }
export type Query = {
  filter: string
  activeAgent: Agent
  scope: string
  q: string
  alpha: boolean
  favorites: string[]
  selection: string
  limit: number
}
export type Page = {
  hits: (Entry & { title: string; excerpt: string })[]
  total: number
  counts: Record<string, number>
  scopes: string[]
  destinations: string[]
  active?: Doc
}
export type Format = 'heading' | 'bold' | 'italic' | 'code' | 'list' | 'quote'
export type Edit = { text: string; start: number; end: number }
export type Matches = { total: number; first: number; ranges: [number, number][] }
export interface StorageApi {
  find(text: string, query: string, index: number): Promise<Matches>
  load(machine: Machine, secret?: string): Promise<Library>
  search(query: Query): Promise<Page>
  draft(folder: string, title: string): Promise<Doc>
  preview(store: Store, path: string, text: string): Promise<Info>
  format(edit: Edit, format: Format): Promise<Edit>
  recent(forget?: ServerProfile): Promise<ServerProfile[]>
  pickKey(english: boolean): Promise<string | null>
  dependencies(install: boolean): Promise<Dependency[]>
  remove(machine: Machine, target: Omit<Change, 'text'> & { backup: boolean }): Promise<string | null>
  save(
    machine: Machine,
    change: Change & { backup: boolean },
  ): Promise<{ id: string; version: string; backup?: string }>
}

export const kinds = {
  instructions: 'Инструкции',
  summary: 'Сводки',
  registry: 'Реестры',
  sessions: 'Сессии',
  notes: 'Заметки',
  skills: 'Навыки',
  topics: 'Темы',
  observations: 'Наблюдения',
  archive: 'Архив',
  other: 'Прочее',
} as const
export type Kind = keyof typeof kinds
export const agents: Agent[] = ['Codex', 'Grok', 'Claude']
export const baseName = (path: string) => path.split('/').pop()!
export function displayPath(d: Doc, root?: string) {
  if (!root && d.store === 'claude') return '~/.claude/' + d.path
  if (!root) return (d.agent === 'Codex' ? '$CODEX_HOME/' : '~/.grok/') + d.id
  return root.includes('\\') ? root + '\\' + d.path.replaceAll('/', '\\') : root + '/' + d.path
}
export const scopeName = (s: string, language = 'ru') =>
  s === 'claude'
    ? language === 'en'
      ? 'Claude · Global'
      : 'Claude · Глобальная'
    : s.startsWith('claude/')
      ? 'Claude · ' + s.slice(7)
      : (
          {
            memories: 'Codex v1',
            memories_v2: 'Codex v2',
            global: language === 'en' ? 'Grok · Global' : 'Grok · Глобальная',
          } as Record<string, string>
        )[s] || 'Grok · ' + s.replace(/^grok\//, '')

export function dateLabel(ms: number, language: string, full = false) {
  const date = new Date(ms)
  const time = date.toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' })
  const now = new Date()
  const today = now.toDateString() === date.toDateString()
  now.setDate(now.getDate() - 1)
  const day = today
    ? language === 'en'
      ? 'Today'
      : 'Сегодня'
    : now.toDateString() === date.toDateString()
      ? language === 'en'
        ? 'Yesterday'
        : 'Вчера'
      : date.toLocaleDateString(language, {
          day: 'numeric',
          month: full ? 'long' : 'short',
          year: full ? 'numeric' : undefined,
        })
  return full ? day + ', ' + time : today ? time : day
}
