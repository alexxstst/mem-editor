#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod connections;
mod dependencies;
mod library;
mod ssh;
#[cfg(test)]
mod tests;

use connections::{Connections, Profile};
use library::{Change, Library, Result, Roots, Saved};
#[cfg(test)]
use ssh::Machine;

#[tauri::command]
async fn load_library(
    state: tauri::State<'_, Connections>,
    machine: Option<Profile>,
    secret: Option<String>,
) -> Result<Library> {
    state.load(machine, secret).await
}

#[tauri::command]
async fn save_doc(
    state: tauri::State<'_, Connections>,
    machine: Option<Profile>,
    change: Change,
) -> Result<Saved> {
    state.save(machine, change).await
}

#[tauri::command]
async fn recent_servers(
    state: tauri::State<'_, Connections>,
    forget: Option<Profile>,
) -> Result<Vec<Profile>> {
    state.list(forget).await
}

#[tauri::command]
async fn choose_identity() -> Option<String> {
    let mut dialog = rfd::AsyncFileDialog::new().set_title("Выберите закрытый ключ SSH");
    if let Ok(roots) = Roots::local() {
        dialog = dialog.set_directory(roots.home.join(".ssh"))
    }
    dialog
        .pick_file()
        .await
        .map(|file| file.path().to_string_lossy().to_string())
}

fn main() {
    tauri::Builder::default()
        .manage(Connections::default())
        .invoke_handler(tauri::generate_handler![
            load_library,
            save_doc,
            recent_servers,
            dependencies::dependencies,
            choose_identity
        ])
        .run(tauri::generate_context!())
        .expect("Не удалось запустить Mem Editor");
}
