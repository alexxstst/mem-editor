import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { App, type Start } from '../src/App'
import { demoApi, starred } from './data'

function Demo(props: Partial<Start>) {
  const [api] = useState(() => demoApi(props))
  return <App api={api} start={{ stars: starred, ...props }} />
}

export default { title: 'Mem Editor', component: Demo } satisfies Meta<typeof Demo>
type Story = StoryObj<typeof Demo>
export const Light: Story = { name: 'Светлая тема' }
export const Dark: Story = { name: 'Тёмная тема', args: { theme: 'dark' } }
export const Grok: Story = { name: 'Память Grok', args: { filter: 'Grok' } }
export const Search: Story = { name: 'Поиск', args: { query: 'карты' } }
export const Editor: Story = { name: 'Редактор', args: { edit: true } }
export const Ssh: Story = { name: 'Подключение по SSH', args: { dialog: 'ssh' } }
export const Remote: Story = {
  name: 'Удалённый Linux',
  args: { machine: { host: 'dev@atlas.local' }, theme: 'dark', filter: 'Grok' },
}
export const Empty: Story = { name: 'Нет записей', args: { empty: true } }
export const Claude: Story = { name: 'Заметки Claude Code', args: { filter: 'Claude' } }
export const Dependencies: Story = { name: 'Зависимости', args: { dialog: 'dependencies' } }
export const Tray: Story = { name: 'Настройки трея', args: { dialog: 'help' } }
export const Delete: Story = { name: 'Удаление заметки', args: { dialog: 'delete' } }
export const Observation: Story = {
  name: 'Наблюдение Grok',
  args: { theme: 'dark', filter: 'Grok', query: 'Горячие клавиши' },
}
export const Update: Story = {
  name: 'Обновление с GitHub',
  args: { dialog: 'help', update: true },
}
export const English: Story = {
  name: 'English',
  args: { language: 'en', theme: 'light' },
}
export const Close: Story = {
  name: 'Выход или трей',
  args: { closePrompt: true, edit: true, theme: 'dark' },
}
export const ManualUpdate: Story = {
  name: 'Установка из боковой панели',
  args: { update: true, edit: true },
}
