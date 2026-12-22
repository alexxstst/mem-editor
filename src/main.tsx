import { createRoot } from 'react-dom/client'
import { invoke } from '@tauri-apps/api/core'
import { App } from './App'
import './style.css'

createRoot(document.getElementById('root')!).render(
  <App
    api={{
      load: (machine, secret) => invoke('load_library', { machine, secret }),
      search: (query) => invoke('search', { query }),
      draft: (folder, title) => invoke('create_draft', { folder, title }),
      preview: (store, path, text) => invoke('preview', { store, path, text }),
      find: (text, query, index) => invoke('find_in_draft', { text, query, index }),
      format: (edit, format) => invoke('format_text', { ...edit, format }),
      recent: (forget) => invoke('recent_servers', { forget }),
      pickKey: (english) => invoke('choose_identity', { english }),
      dependencies: (install) => invoke('dependencies', { install }),
      remove: (machine, target) => invoke('delete_doc', { machine, target }),
      save: (machine, change) => invoke('save_doc', { machine, change }),
    }}
  />,
)
