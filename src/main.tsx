import { createRoot } from 'react-dom/client'
import { invoke } from '@tauri-apps/api/core'
import { App } from './App'
import './style.css'

createRoot(document.getElementById('root')!).render(
  <App
    api={{
      load: (machine, secret) => invoke('load_library', { machine, secret }),
      recent: (forget) => invoke('recent_servers', { forget }),
      pickKey: () => invoke('choose_identity'),
      dependencies: (install) => invoke('dependencies', { install }),
      save: (machine, change) => invoke('save_doc', { machine, change }),
    }}
  />,
)
