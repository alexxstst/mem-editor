#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod library;
mod ssh;
#[cfg(test)]
mod tests;

use library::{Change, Library, Result, Roots, Saved};
use ssh::Machine;
use std::sync::Mutex;

static WRITER: Mutex<()> = Mutex::new(());

#[tauri::command]
async fn load_library(machine: Option<Machine>) -> Result<Library> {
    tauri::async_runtime::spawn_blocking(move || match machine {
        Some(ssh) => ssh.request(None),
        None => Ok(Roots::local()?.load()),
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn save_doc(machine: Option<Machine>, change: Change) -> Result<Saved> {
    tauri::async_runtime::spawn_blocking(move || {
        change.validate()?;
        let _lock = WRITER
            .lock()
            .map_err(|_| "Повторите сохранение после перезапуска")?;
        match machine {
            Some(ssh) => ssh.request(Some(&change)),
            None => Roots::local()?.save(change),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![load_library, save_doc])
        .run(tauri::generate_context!())
        .expect("Не удалось запустить Mem Editor");
}
