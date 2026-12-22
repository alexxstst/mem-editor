use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager,
};

const ID: &str = "mem-editor";

pub struct MinimizeToTray(AtomicBool);

#[tauri::command]
pub fn set_minimize_to_tray(state: tauri::State<'_, MinimizeToTray>, enabled: bool) {
    state.0.store(enabled, Ordering::Relaxed);
}

// Системная кнопка сворачивания приходит через менеджер окон, минуя WebView.
fn minimized(app: &AppHandle) {
    if !app.state::<MinimizeToTray>().0.load(Ordering::Relaxed) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if app.tray_by_id(ID).is_none() {
            return;
        }
        #[cfg(target_os = "linux")]
        if !panel_available().await {
            // Обычное сворачивание остаётся доступным на рабочем столе без панели трея.
            return;
        }
        // За время проверки панели пользователь уже мог развернуть приложение.
        if let Some(window) = app.get_webview_window("main") {
            if app.state::<MinimizeToTray>().0.load(Ordering::Relaxed)
                && window.is_minimized().unwrap_or(false)
            {
                let _ = window.hide();
            }
        }
    });
}

fn watch_minimize(app: &AppHandle) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    let handle = app.clone();
    #[cfg(target_os = "linux")]
    {
        use gtk::{gdk::WindowState, glib::Propagation, prelude::WidgetExt};
        window
            .gtk_window()?
            .connect_window_state_event(move |_, event| {
                if event.changed_mask().contains(WindowState::ICONIFIED)
                    && event.new_window_state().contains(WindowState::ICONIFIED)
                {
                    minimized(&handle);
                }
                Propagation::Proceed
            });
    }
    #[cfg(not(target_os = "linux"))]
    window.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Resized(size) if size.width == 0 || size.height == 0)
        {
            minimized(&handle);
        }
    });
    Ok(())
}

pub fn restore(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        // GTK повторно присылает ICONIFIED, если показать ещё свёрнутое окно.
        #[cfg(target_os = "linux")]
        let _ = window.unminimize();
        let _ = window.show();
        #[cfg(not(target_os = "linux"))]
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

struct TrayLabels {
    open: MenuItem<tauri::Wry>,
    quit: MenuItem<tauri::Wry>,
}

#[tauri::command]
pub fn set_tray_language(app: AppHandle, english: bool) -> Result<(), String> {
    let Some(items) = app.try_state::<TrayLabels>() else {
        return Ok(());
    };
    let (open, quit) = if english {
        ("Show Mem Editor", "Quit")
    } else {
        ("Показать Mem Editor", "Выйти")
    };
    items.open.set_text(open).map_err(|e| e.to_string())?;
    items.quit.set_text(quit).map_err(|e| e.to_string())
}

pub fn install(app: &AppHandle) -> tauri::Result<()> {
    app.manage(MinimizeToTray(AtomicBool::new(true)));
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
    app.manage(TrayLabels { open, quit });
    watch_minimize(app)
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
            // Оставляем цикл обработки системных событий свободным для WM_SIZE.
            let handle = app.clone();
            std::thread::spawn(move || {
                let check = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    let wait = |condition: &dyn Fn() -> bool| {
                        for _ in 0..60 {
                            if condition() {
                                return;
                            }
                            std::thread::sleep(std::time::Duration::from_millis(50));
                        }
                        panic!("Окно не перешло в ожидаемое состояние");
                    };
                    window.minimize().unwrap();
                    wait(&|| !window.is_visible().unwrap());
                    restore(&handle);
                    wait(&|| window.is_visible().unwrap() && !window.is_minimized().unwrap());
                    set_minimize_to_tray(handle.state(), false);
                    window.minimize().unwrap();
                    wait(&|| window.is_minimized().unwrap());
                    std::thread::sleep(std::time::Duration::from_millis(200));
                    assert!(window.is_visible().unwrap());
                }));
                handle.exit(if check.is_ok() { 0 } else { 1 });
            });
        }
    });
    assert_eq!(code, 0);
}
