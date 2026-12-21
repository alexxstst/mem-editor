export type Agent = 'Codex' | 'Grok' | 'Claude'
export type Store = 'memories' | 'memories_v2' | 'memory-v2' | 'claude'
export type Auth = 'auto' | 'key' | 'password'
export type ServerProfile = { host: string; port?: number; auth?: Auth; keyPath?: string }
export type Machine = ServerProfile | null
export type Dependency = { name: string; installed: boolean; package: string; optional: boolean }
export type Theme = 'light' | 'dark' | 'system'
export type Doc = {
  store: Store
  path: string
  text: string
  version: string
  modified: number
}
export type Library = {
  docs: Doc[]
  warnings: string[]
  stores: Store[]
  roots?: Partial<Record<Store, string>>
}
export type Change = Pick<Doc, 'store' | 'path' | 'version' | 'text'>
export interface StorageApi {
  load(machine: Machine, secret?: string): Promise<Library>
  recent(forget?: ServerProfile): Promise<ServerProfile[]>
  pickKey(): Promise<string | null>
  dependencies(install: boolean): Promise<Dependency[]>
  save(machine: Machine, change: Change): Promise<{ doc: Doc; backup?: string }>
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
}
export type Kind = keyof typeof kinds
export const agents: Agent[] = ['Codex', 'Grok', 'Claude']
export const agentOf = (d: Doc): Agent =>
  d.store === 'claude' ? 'Claude' : d.store === 'memory-v2' ? 'Grok' : 'Codex'
export const idOf = (d: Doc) => d.store + '/' + d.path
export const baseName = (path: string) => path.split('/').pop()!
export function displayPath(d: Doc, root?: string) {
  if (!root && d.store === 'claude') return '~/.claude/' + d.path
  if (!root) return (agentOf(d) === 'Codex' ? '$CODEX_HOME/' : '~/.grok/') + idOf(d)
  return root.includes('\\') ? root + '\\' + d.path.replaceAll('/', '\\') : root + '/' + d.path
}
export const scopeOf = (d: Doc) =>
  d.store === 'claude'
    ? d.path.startsWith('projects/')
      ? 'claude/' + d.path.split('/')[1]
      : 'claude'
    : d.store !== 'memory-v2'
      ? d.store
      : d.path.startsWith('workspaces/')
        ? d.path.split('/')[1]
        : 'global'
export const scopeName = (s: string) =>
  s === 'claude'
    ? 'Claude · Глобальная'
    : s.startsWith('claude/')
      ? 'Claude · ' + s.slice(7)
      : (
          { memories: 'Codex v1', memories_v2: 'Codex v2', global: 'Grok · Глобальная' } as Record<
            string,
            string
          >
        )[s] || 'Grok · ' + s

export function kindOf(d: Doc): Kind {
  if (d.store === 'claude')
    return d.path === 'CLAUDE.md' ? 'instructions' : baseName(d.path) === 'MEMORY.md' ? 'registry' : 'notes'
  const p = '/' + d.path
  if (p.includes('/rollout_summaries/')) return 'sessions'
  if (p.includes('/extensions/ad_hoc/notes/')) return 'notes'
  if (p.includes('/skills/')) return 'skills'
  if (p.includes('/topics/')) return 'topics'
  if (p.includes('/observations/')) return 'observations'
  if (p.includes('/archive/')) return 'archive'
  if (p.endsWith('/memory_summary.md')) return 'summary'
  if (/\/(MEMORY|raw_memories)\.md$/i.test(p)) return 'registry'
  return 'other'
}

export function noteInfo(d: Doc) {
  const metadata = d.store === 'claude' ? d.text.match(/^---\n([\s\S]*?)\n---(?:\n|$)/) : null
  const get = (name: string) =>
    metadata?.[1]
      .split('\n')
      .find((line) => line.startsWith(name + ':'))
      ?.slice(name.length + 1)
      .trim()
      .replace(/^(['"])(.*)\1$/, '$2')
  return {
    body: metadata ? d.text.slice(metadata[0].length).trimStart() : d.text,
    name: get('name'),
    description: get('description'),
    type: get('type'),
  }
}

export function titleOf(d: Doc) {
  return (
    noteInfo(d).name ||
    noteInfo(d)
      .body.match(/^#\s+(.+)$/m)?.[1]
      ?.replace(/^Task Group:\s*/i, '')
      .trim() ||
    baseName(d.path).replace(/\.md$/i, '').replace(/[_-]/g, ' ')
  )
}
export function snippet(d: Doc, query: string) {
  const info = noteInfo(d)
  const clean = ((info.description ? info.description + ' ' : '') + info.body)
    .replace(/^# .+$/m, '')
    .replace(/[*#`>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!query) return clean.slice(0, 200)
  const i = clean.toLowerCase().indexOf(query.toLowerCase())
  if (i < 0 && idOf(d).toLowerCase().includes(query.toLowerCase())) return idOf(d)
  return (i > 38 ? '…' : '') + clean.slice(i > 38 ? i - 30 : 0, Math.max(i, 0) + 160)
}
export function dateLabel(ms: number, full = false) {
  const date = new Date(ms)
  const time = date.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })
  const now = new Date()
  const today = now.toDateString() === date.toDateString()
  now.setDate(now.getDate() - 1)
  const day = today
    ? 'Сегодня'
    : now.toDateString() === date.toDateString()
      ? 'Вчера'
      : date.toLocaleDateString('ru', {
          day: 'numeric',
          month: full ? 'long' : 'short',
          year: full ? 'numeric' : undefined,
        })
  return full ? day + ', ' + time : today ? time : day
}
