export type Agent = 'Codex' | 'Grok'
export type Store = 'memories' | 'memories_v2' | 'memory-v2'
export type Machine = { host: string; port?: number } | null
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
  load(machine: Machine): Promise<Library>
  save(machine: Machine, change: Change): Promise<{ doc: Doc; backup?: string }>
}

export const kinds = {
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
export const agents: Agent[] = ['Codex', 'Grok']
export const agentOf = (d: Doc): Agent => (d.store === 'memory-v2' ? 'Grok' : 'Codex')
export const idOf = (d: Doc) => d.store + '/' + d.path
export const baseName = (path: string) => path.split('/').pop()!
export function displayPath(d: Doc, root?: string) {
  if (!root) return (agentOf(d) === 'Codex' ? '$CODEX_HOME/' : '~/.grok/') + idOf(d)
  return root.includes('\\') ? root + '\\' + d.path.replaceAll('/', '\\') : root + '/' + d.path
}
export const scopeOf = (d: Doc) =>
  d.store !== 'memory-v2' ? d.store : d.path.startsWith('workspaces/') ? d.path.split('/')[1] : 'global'
export const scopeName = (s: string) =>
  (
    ({ memories: 'Codex v1', memories_v2: 'Codex v2', global: 'Grok · Глобальная' }) as Record<string, string>
  )[s] || 'Grok · ' + s

export function kindOf(d: Doc): Kind {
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

export function titleOf(d: Doc) {
  return (
    d.text
      .match(/^#\s+(.+)$/m)?.[1]
      ?.replace(/^Task Group:\s*/i, '')
      .trim() || baseName(d.path).replace(/\.md$/i, '').replace(/[_-]/g, ' ')
  )
}
export function snippet(d: Doc, query: string) {
  const clean = d.text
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
