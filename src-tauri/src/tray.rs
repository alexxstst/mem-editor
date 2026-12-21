use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager,
};

const ID: &str = "mem-editor";

pub fn restore(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn install(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "tray-open", "Показать Mem Editor", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "tray-quit", "Выйти", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &separator, &quit])?;
    let Some(icon) = app.default_window_icon() else {
        return Ok(());
    };

    TrayIconBuilder::with_id(ID)
        .icon(icon.clone())
        .tooltip("Mem Editor")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                restore(tray.app_handle());
            }
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "tray-open" => restore(app),
            "tray-quit" => {
                // Возвращаем окно, чтобы диалог несохранённых правок был виден.
                // Решение о выходе принимает тот же обработчик, что и при закрытии окна.
                restore(app);
                let _ = app.emit("mem-editor-quit", ());
            }
            _ => {}
        })
        .build(app)?;
    Ok(())
}

// В Linux значок может зарегистрироваться в D-Bus даже без панели, которая его показывает.
#[cfg(target_os = "linux")]
async fn panel_available() -> bool {
    let probe = async {
        let bus = zbus::Connection::session().await?;
        let watcher = zbus::Proxy::new(
            &bus,
            "org.kde.StatusNotifierWatcher",
            "/StatusNotifierWatcher",
            "org.kde.StatusNotifierWatcher",
        )
        .await?;
        watcher
            .get_property::<bool>("IsStatusNotifierHostRegistered")
            .await
    };
    matches!(
        tokio::time::timeout(std::time::Duration::from_secs(2), probe).await,
        Ok(Ok(true))
    )
}

#[tauri::command]
pub async fn hide_to_tray(app: AppHandle) -> Result<(), String> {
    if app.tray_by_id(ID).is_none() {
        return Err("Не удалось создать значок в трее. Окно осталось открытым.".into());
    }
    #[cfg(target_os = "linux")]
    if !panel_available().await {
        return Err("Включите поддержку значков StatusNotifier в панели рабочего стола. Окно осталось открытым.".into());
    }
    app.get_webview_window("main")
        .ok_or("Окно не найдено")?
        .hide()
        .map_err(|e| e.to_string())
}

#[cfg(all(test, target_os = "windows"))]
#[test]
#[ignore = "Требуется интерактивная сессия Windows с системным треем"]
fn windows_tray_round_trip() {
    // Пустое окно с временным профилем. Тест не открывает хранилища пользователя.
    let mut context = tauri::generate_context!();
    context.config_mut().app.windows.clear();
    let tmp = tempfile::tempdir().unwrap();
    let data = tmp.path().to_owned();
    let app = tauri::Builder::default()
        .any_thread()
        .build(context)
        .unwrap();
    let code = app.run_return(move |app, event| {
        if let tauri::RunEvent::Ready = event {
            let window = tauri::WebviewWindowBuilder::new(
                app,
                "main",
                tauri::WebviewUrl::External("about:blank".parse().unwrap()),
            )
            .title("Mem Editor · Tray test")
            .visible(false)
            .data_directory(data.clone())
            .build()
            .unwrap();
            install(app).unwrap();
            assert!(app.tray_by_id(ID).is_some());
            restore(app);
            assert!(window.is_visible().unwrap());
            tauri::async_runtime::block_on(hide_to_tray(app.clone())).unwrap();
            assert!(!window.is_visible().unwrap());
            restore(app);
            assert!(window.is_visible().unwrap());
            window.destroy().unwrap();
            app.exit(0);
        }
    });
    assert_eq!(code, 0);
}
