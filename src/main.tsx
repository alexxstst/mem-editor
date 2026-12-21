import { createRoot } from 'react-dom/client'
import { invoke } from '@tauri-apps/api/core'
import { App } from './App'
import './style.css'

createRoot(document.getElementById('root')!).render(
  <App
    api={{
      load: (machine) => invoke('load_library', { machine }),
      save: (machine, change) => invoke('save_doc', { machine, change }),
    }}
  />,
)
