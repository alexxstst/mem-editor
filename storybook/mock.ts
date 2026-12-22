// Имитация ответов Tauri только для вымышленных историй. В настольную сборку не входит.
import type { Change, Doc, Edit, Format, Page, Query, Store, Kind } from '../src/model'

export function metadata(store: Store, text: string) {
  const header =
    store === 'claude' || store === 'memory-v2' ? text.match(/^---\n[\s\S]*?\n---\n\s*/)?.[0] : ''
  const title = header?.match(/^name: (.*)$/m)?.[1] || text.match(/^# (.*)$/m)?.[1] || 'Заметка'
  const body = text.slice(header?.length ?? 0)
  return {
    title,
    headerEnd: header?.length ?? 0,
    topic: header?.match(/^topic_hint: (.*)$/m)?.[1]?.replaceAll('"', ''),
    description: header?.match(/^description: (.*)$/m)?.[1],
    type: header?.match(/^type: (.*)$/m)?.[1],
    bodyStart: text.length - body.length + (body.startsWith('# ' + title + '\n') ? title.length + 3 : 0),
  }
}

export function mockDoc(change: Change, modified = Date.now()): Doc {
  const { store, path, text } = change
  const [first, project] = path.split('/')
  const agent = store === 'claude' ? 'Claude' : store === 'memory-v2' ? 'Grok' : 'Codex'
  const scope =
    first === 'projects'
      ? 'claude/' + project
      : first === 'workspaces'
        ? 'grok/' + project
        : first === 'global'
          ? 'global'
          : store
  const destination =
    agent === 'Codex'
      ? store + '/extensions/ad_hoc/notes'
      : agent === 'Grok'
        ? 'memory-v2/' + (first === 'global' ? 'global' : 'workspaces/' + project) + '/topics'
        : project
          ? 'claude/projects/' + project + '/memory'
          : undefined
  const kind: Kind =
    path === 'CLAUDE.md'
      ? 'instructions'
      : path.endsWith('MEMORY.md')
        ? 'registry'
        : path.includes('memory_summary')
          ? 'summary'
          : first === 'skills'
            ? 'skills'
            : first === 'rollout_summaries'
              ? 'sessions'
              : path.includes('/topics/')
                ? 'topics'
                : path.includes('/archive/')
                  ? 'archive'
                  : path.includes('/observations/')
                    ? 'observations'
                    : 'notes'
  return {
    ...change,
    modified,
    kind,
    id: store + '/' + path,
    scope,
    destination,
    agent,
    info: metadata(store, text),
  }
}

export function mockSearch(docs: Doc[], query: Query): Page {
  const { scope, filter, activeAgent, alpha, favorites, q, selection, limit } = query
  const counts: Record<string, number> = { all: docs.length }
  const results = docs
    .filter((d) => {
      const star = favorites.includes(d.id)
      for (const k of [d.agent, d.agent + '/' + d.kind, ...(star ? ['stars'] : [])])
        counts[k] = (counts[k] || 0) + 1
      return (
        (!scope || scope === d.scope) &&
        (filter === 'all' ||
          filter === d.agent ||
          (filter === 'stars' && star) ||
          (d.agent === activeAgent && d.kind === filter)) &&
        (d.id + '\n' + d.text).toLowerCase().includes(q.toLowerCase())
      )
    })
    .sort((a, b) => (alpha ? a.info.title.localeCompare(b.info.title, 'ru') : b.modified - a.modified))
  const hits = results.slice(0, limit).map((d) => ({
    ...d,
    title: d.info.title,
    excerpt: (
      (d.info.description || (d.text.slice(d.info.bodyStart).trim() ? '' : d.info.topic) || '') +
      ' ' +
      d.text.slice(d.info.bodyStart)
    )
      .replace(/[*#`>]/g, '')
      .trim()
      .slice(0, 200),
  }))
  return {
    hits,
    total: results.length,
    active: results.find((d) => d.id === selection) || results[0],
    counts,
    scopes: [...new Set(docs.map((d) => d.scope))],
    destinations: [...new Set(docs.flatMap((d) => (d.destination ? [d.destination] : [])))],
  }
}

export async function mockFormat({ text, start, end }: Edit, format: Format) {
  const prefix = { heading: '## ', bold: '**', italic: '*', code: '`', list: '- ', quote: '> ' }[format]
  const suffix = ['bold', 'italic', 'code'].includes(format) ? prefix : ''
  if (!suffix) start = text.lastIndexOf('\n', start - 1) + 1
  const value = prefix + text.slice(start, end).replace(/\n/g, suffix ? '\n' : '\n' + prefix) + suffix
  return {
    text: text.slice(0, start) + value + text.slice(end),
    start: start + prefix.length,
    end: start + value.length - suffix.length,
  }
}
