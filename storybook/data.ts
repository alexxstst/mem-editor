import type { Doc, StorageApi, Machine, Store } from '../src/model'
import type { Start } from '../src/App'
import { mockDoc, mockSearch, mockFormat, metadata } from './mock'

const item = (store: Store, path: string, age: number, text: string): Doc =>
  mockDoc({ store, path, text, version: 'demo' }, Date.now() - age * 60_000)

const docs = [
  item(
    'memories',
    'extensions/ad_hoc/notes/atlas-architecture.md',
    4,
    `# Архитектура проекта Atlas

Atlas — настольное приложение для работы с картами. Слои и маршруты хранятся на устройстве, поэтому карты доступны даже без сети.

## Технологический стек

- **Интерфейс** — React, TypeScript и Vite
- **Ядро** — Rust и Tauri 2
- **Хранилище** — SQLite с расширением SpatiaLite

## Структура проекта

Компоненты карты лежат в \`src/map\`. За чтение тайлов и построение маршрутов отвечает модуль \`atlas-core\`.

\`\`\`text
atlas/
├── src/           Интерфейс приложения
├── src-tauri/     Команды Tauri
└── crates/        Модули на Rust
\`\`\`

> Перед изменением формата карт проверь совместимость с офлайн-режимом.

## Запуск

Выполни \`npm run desktop\` из корневой папки. Для тестов маршрутизации используй набор локальных карт.`,
  ),
  item(
    'memory-v2',
    'workspaces/atlas/topics/components.md',
    46,
    `# Правила для компонентов

Общие компоненты интерфейса храним в пакете UI. Каждый компонент должен поддерживать обе темы и навигацию с клавиатуры.

## Соглашения

- Используем именованный экспорт.
- Стили подключаем из соседнего CSS-файла.
- Для новых состояний добавляем пример в Storybook.

## Тестирование

Проверяем поведение на ширине от 960 пикселей и с системным масштабом 125%.

> При смене темы карта должна сохранять центр и масштаб.`,
  ),
  item(
    'memories_v2',
    'memory_summary.md',
    140,
    `# Профиль пользователя

Основной язык общения — русский. В примерах кода сохранять исходные имена функций и переменных.

## Рабочее окружение

- Редактор кода — VS Code
- Сборка — Cargo и npm
- Базы данных — SQLite и PostgreSQL`,
  ),
  item(
    'memories',
    'rollout_summaries/tiles-cache.md',
    340,
    `# Кеширование тайлов

Разобрали стратегию кеширования карт для офлайн-режима. Добавили ограничение размера кеша и очистку старых фрагментов.

## Результат

Повторное открытие карты больше не требует доступа к сети.`,
  ),
  item(
    'memory-v2',
    'global/observations/_inbox/shortcuts.md',
    660,
    '---\nschema_version: 2\ntype: user\ntopic_hint: "Клавиатура"\nkeywords: ["поиск", "правки"]\n---\n\n# Горячие клавиши\n\nПользователь предпочитает запускать поиск через Ctrl + K, а сохранять изменения через Ctrl + S.',
  ),
  item(
    'memories',
    'extensions/ad_hoc/notes/review.md',
    1200,
    '# Проверка изменений\n\nПеред публикацией запустить тесты, проверить сборку и кратко описать изменения в журнале версий.',
  ),
  item(
    'memories',
    'MEMORY.md',
    1660,
    '# Реестр проектов\n\n## Atlas\n\nИнструменты для работы с картами и геоданными.\n\n## Orbit\n\nКомпоненты аналитической панели.',
  ),
  item('memory-v2', 'global/MEMORY.md', 1920, '# Общая память Grok\n\nСписок тем рабочего окружения.'),
  item(
    'memories',
    'skills/maps/SKILL.md',
    2230,
    '# Импорт геоданных\n\nПроверить систему координат и корректность контуров перед загрузкой.',
  ),
  item(
    'memories_v2',
    'rollout_summaries/win.md',
    3100,
    '# Сборка под Windows\n\nПроверили запуск приложения без установки дополнительных пакетов.',
  ),
  item(
    'memory-v2',
    'workspaces/atlas/topics/theme.md',
    4300,
    '# Палитра карты\n\nНочные цвета карты настраиваются отдельно от темы приложения.',
  ),
  item(
    'memory-v2',
    'workspaces/atlas/archive/batch_1/notes.md',
    5900,
    '# Прототип фильтров\n\nФильтр по категориям сохранён в левой панели.',
  ),
  item(
    'memories',
    'memory_summary.md',
    7900,
    '# Рабочие проекты\n\nAtlas и Orbit используют общий набор пиктограмм.',
  ),
  item(
    'memory-v2',
    'workspaces/orbit/topics/charts.md',
    8100,
    '# Визуализация данных\n\nГрафики принимают временные метки в UTC.',
  ),
  item(
    'claude',
    'projects/atlas/memory/review.md',
    74,
    '---\nname: Проверка маршрута\ndescription: Как проверять экспорт перед публикацией.\ntype: project\n---\n\n## Экспорт GPX\n\nСравниваем координаты начала и конца пути после повторного импорта.\n\n- Проверить высоту точек\n- Сохранить время в UTC',
  ),
  item('claude', 'projects/atlas/memory/MEMORY.md', 600, '# Память Atlas\n\n[Проверка маршрута](review.md)'),
  item(
    'claude',
    'projects/orbit/memory/format.md',
    350,
    '# Часовые пояса\n\nДата отчёта всегда включает часовой пояс.',
  ),
  item('claude', 'CLAUDE.md', 580, '# Общие инструкции Claude\n\nОбъясняйте изменения на русском языке.'),
  item('memories_v2', 'rollout_summaries/routes.md', 9000, '# Экспорт маршрутов\n\nДобавили экспорт в GPX.'),
]

export const starred = [docs[0].id, docs[2].id, docs[5].id]
export function demoApi(start: Partial<Start>): StorageApi {
  let history: NonNullable<Machine>[] = [
    { host: 'dev@atlas.local', auth: 'key', keyPath: '/home/dev/.ssh/id_ed25519' },
    { host: 'qa@orbit.local', port: 2200, auth: 'password' },
  ]
  let installed = false

  const sources = new Map<string, Doc[]>()
  const key = (machine: Machine) => JSON.stringify(machine)
  let current = start.empty ? [] : docs
  return {
    async find(text, query, index) {
      const first = Math.floor(index / 500) * 500
      const ranges: [number, number][] = []
      const regex = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')
      let total = 0
      if (query)
        for (const match of text.matchAll(regex)) {
          if (total++ >= first && ranges.length < 500)
            ranges.push([match.index, match.index + match[0].length])
        }
      return { total, first, ranges }
    },
    async search(query) {
      return mockSearch(current, query)
    },
    async draft(folder, title) {
      const [store, ...parts] = folder.split('/')
      const text =
        store === 'claude'
          ? '---\nname: ' + title + '\ndescription: ' + title + '\ntype: project\n---\n\n'
          : '# ' + title + '\n\n'
      return mockDoc({
        store: store as Store,
        path: parts.join('/') + '/' + title + '.md',
        text,
        version: '',
      })
    },
    async preview(store, _, text) {
      return metadata(store, text)
    },
    format: mockFormat,
    async recent(forget) {
      if (forget) history = history.filter((p) => p.host !== forget.host || p.port !== forget.port)
      return [...history]
    },
    async pickKey() {
      return '/home/demo/.ssh/id_ed25519'
    },
    async dependencies(install) {
      if (install) installed = true
      return [
        {
          name: 'WebView2 Runtime',
          installed: true,
          package: 'Microsoft.EdgeWebView2Runtime',
          optional: false,
        },
        { name: 'OpenSSH Client', installed, package: 'OpenSSH.Client', optional: true },
      ]
    },
    async load(machine, secret) {
      if (machine && secret !== undefined)
        history = [machine, ...history.filter((p) => p.host !== machine.host || p.port !== machine.port)]
      current = sources.get(key(machine)) ?? (machine ? docs.slice(1, 8) : docs)
      return { warnings: [] }
    },
    async remove(machine, target) {
      const doc = current.find(
        (d) => d.store === target.store && d.path === target.path && d.version === target.version,
      )
      if (!doc) throw new Error('Запись изменилась. Обновите список.')
      current = current.filter((d) => d !== doc)
      sources.set(key(machine), current)
      return target.backup ? 'demo/backups/' + doc.path + '.bak' : null
    },
    async save(machine, change) {
      const doc = mockDoc({ ...change, version: String(Date.now()) })
      current = [doc, ...current.filter((d) => d.id !== doc.id)]
      sources.set(key(machine), current)
      return {
        id: doc.id,
        version: doc.version,
        backup: change.version && change.backup ? 'demo/backups/' + doc.path : undefined,
      }
    },
  }
}
