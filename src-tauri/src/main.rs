#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod connections;
mod dependencies;
mod library;
mod remote;
mod ssh;
#[cfg(test)]
mod tests;
mod tray;
mod update;

use connections::{Connections, Profile};
use library::{Change, Removal, Result, Roots, Store};
#[cfg(test)]
use library::{Library, Saved};
use mem_editor_core::{Catalog, Document, Edit, Format, Info, Page, Query};
use tokio::sync::Mutex;

#[derive(Default)]
struct Editor {
    machine: Option<Profile>,
    catalog: Catalog,
}

#[derive(serde::Serialize)]
struct Sources {
    roots: std::collections::BTreeMap<String, String>,
    warnings: Vec<String>,
}

#[derive(serde::Serialize)]
struct Receipt {
    id: String,
    version: String,
    backup: Option<String>,
}
#[cfg(test)]
use ssh::Machine;

#[tauri::command]
async fn load_library(
    state: tauri::State<'_, Connections>,
    machine: Option<Profile>,
    secret: Option<String>,
    editor: tauri::State<'_, Mutex<Editor>>,
) -> Result<Sources> {
    let mut editor = editor.lock().await;
    let mut library = state.load(machine.clone(), secret).await?;
    let sources = Sources {
        roots: std::mem::take(&mut library.roots),
        warnings: std::mem::take(&mut library.warnings),
    };
    *editor = Editor {
        machine,
        catalog: Catalog::new(library),
    };
    Ok(sources)
}

#[tauri::command]
async fn save_doc(
    state: tauri::State<'_, Connections>,
    machine: Option<Profile>,
    change: Change,
    editor: tauri::State<'_, Mutex<Editor>>,
) -> Result<Receipt> {
    let mut editor = editor.lock().await;
    if machine != editor.machine {
        return Err("Подключение изменилось. Обновите список.".into());
    }
    let saved = state.save(machine, change).await?;
    let receipt = Receipt {
        id: format!("{}/{}", saved.doc.store.name(), saved.doc.path),
        version: saved.doc.version.clone(),
        backup: saved.backup,
    };
    editor.catalog.update(saved.doc);
    Ok(receipt)
}

#[tauri::command]
async fn delete_doc(
    state: tauri::State<'_, Connections>,
    machine: Option<Profile>,
    target: Removal,
    editor: tauri::State<'_, Mutex<Editor>>,
) -> Result<Option<String>> {
    let mut editor = editor.lock().await;
    if machine != editor.machine {
        return Err("Подключение изменилось. Обновите список.".into());
    }
    editor.catalog.check_removal(&target)?;
    let copy = state.remove(machine, target.clone()).await?;
    editor.catalog.remove(&target);
    Ok(copy)
}

#[tauri::command]
async fn search(editor: tauri::State<'_, Mutex<Editor>>, query: Query) -> Result<Page> {
    Ok(editor.lock().await.catalog.search(query))
}

#[tauri::command]
async fn create_draft(
    editor: tauri::State<'_, Mutex<Editor>>,
    folder: String,
    title: String,
) -> Result<Document> {
    editor.lock().await.catalog.draft(&folder, &title)
}

#[tauri::command]
async fn preview(store: Store, path: String, text: String) -> Info {
    mem_editor_core::preview(store, &path, &text)
}

#[tauri::command]
async fn find_in_draft(
    text: String,
    query: String,
    index: usize,
) -> Result<mem_editor_core::Matches> {
    tokio::task::spawn_blocking(move || mem_editor_core::find_in_draft(&text, &query, index))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn format_text(text: String, start: usize, end: usize, format: Format) -> Result<Edit> {
    mem_editor_core::format_text(text, start, end, format)
}

#[tauri::command]
async fn recent_servers(
    state: tauri::State<'_, Connections>,
    forget: Option<Profile>,
) -> Result<Vec<Profile>> {
    state.list(forget).await
}

#[tauri::command]
async fn choose_identity(english: bool) -> Option<String> {
    let mut dialog = rfd::AsyncFileDialog::new().set_title(if english {
        "Choose an SSH private key"
    } else {
        "Выберите закрытый ключ SSH"
    });
    if let Ok(roots) = Roots::local() {
        dialog = dialog.set_directory(roots.home.join(".ssh"))
    }
    dialog
        .pick_file()
        .await
        .map(|file| file.path().to_string_lossy().to_string())
}

fn main() {
    #[cfg(windows)]
    update::cleanup_previous();
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            tray::restore(app)
        }))
        .manage(Connections::default())
        .manage(update::Updates::default())
        .manage(Mutex::new(Editor::default()))
        .setup(|app| {
            // Отсутствие системного трея не должно мешать работе редактора.
            if let Err(error) = tray::install(app.handle()) {
                eprintln!("Не удалось инициализировать трей: {error}");
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            update::check_update,
            update::download_update,
            update::apply_update,
            update::restart_updated,
            tray::set_tray_language,
            tray::hide_to_tray,
            tray::set_minimize_to_tray,
            load_library,
            save_doc,
            delete_doc,
            search,
            create_draft,
            preview,
            find_in_draft,
            format_text,
            recent_servers,
            dependencies::dependencies,
            choose_identity
        ])
        .run(tauri::generate_context!())
        .expect("Не удалось запустить Mem Editor");
}
