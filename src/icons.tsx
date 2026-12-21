import {
  Archive,
  BookOpen,
  Braces,
  Files,
  FileText,
  ScrollText,
  Library,
  MessagesSquare,
  NotebookPen,
  ScanEye,
  Sparkles,
} from 'lucide-react'
import type { Agent, Kind } from './model'

export function Brand({ agent }: { agent: Agent }) {
  if (agent === 'Claude')
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="#d57653"
        strokeWidth="2.9"
        strokeLinecap="round"
        aria-hidden="true"
      >
        {Array.from({ length: 12 }, (_, i) => (
          <path
            key={i}
            d={i % 3 === 0 ? 'M12 12V3' : 'M12 12V2'}
            transform={'rotate(' + (i * 30 + 7) + ' 12 12)'}
          />
        ))}
      </svg>
    )
  return agent === 'Grok' ? (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M22.8 1.1 12.5 14.5l-3.6.1L22.8 1.1Zm-2.1 6.1A9.9 9.9 0 0 1 6.4 20.3l2.4-2.4a6.95 6.95 0 0 0 9.7-8l2.2-2.7ZM1 23 4.3 18A9.9 9.9 0 0 1 17.6 3.6l-2.3 2.2A6.95 6.95 0 0 0 7 16.9L1 23Z" />
    </svg>
  ) : (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {[0, 60, 120, 180, 240, 300].map((deg) => (
        <path
          key={deg}
          transform={`rotate(${deg} 12 12)`}
          d="M9 10.27 15.2 6.7a4.9 4.9 0 0 1 6.03 7.6M9 10.27v3.46"
        />
      ))}
    </svg>
  )
}

export function Logo() {
  return (
    <svg viewBox="0 0 36 36" className="logo" aria-hidden="true">
      <rect width="36" height="36" rx="10" fill="#6055ef" />
      <path d="m6 22 12 6 12-6v3l-12 6-12-6z" fill="#a9a4ff" />
      <path d="m6 16 12 6 12-6v3l-12 6-12-6z" fill="#d2cfff" />
      <path d="m6 12 12-6 12 6-12 6z" fill="white" />
    </svg>
  )
}

const icons = {
  instructions: ScrollText,
  summary: Sparkles,
  registry: Library,
  sessions: MessagesSquare,
  notes: NotebookPen,
  skills: Braces,
  topics: BookOpen,
  observations: ScanEye,
  archive: Archive,
  other: FileText,
}
export function FileIcon({ kind }: { kind: Kind }) {
  const Icon = icons[kind] ?? Files
  return <Icon className={kind} />
}
