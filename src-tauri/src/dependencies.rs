use crate::library::Result;
use serde::{Deserialize, Serialize};
use std::process::Command;

#[derive(Debug, Serialize, Deserialize)]
pub struct Dependency {
    name: String,
    installed: bool,
    package: String,
    optional: bool,
}

// Обе версии вызывают тот же проверенный при сборке сценарий, что и в архиве.
// Команда и пакеты фиксированы. Из WebView приходит только выбор действия.
#[cfg(windows)]
fn command(install: bool) -> Command {
    use std::os::windows::process::CommandExt;
    let mut cmd = Command::new("powershell.exe");
    let mode = if install { "-Install" } else { "-Check" };
    cmd.creation_flags(0x08000000)
        .args(["-NoProfile", "-NonInteractive", "-Command"])
        .arg(format!(
            "& {{\n{}\n}} {mode} -Json",
            include_str!("../../scripts/dependencies.ps1")
        ));
    cmd
}
#[cfg(not(windows))]
fn command(install: bool) -> Command {
    let mut cmd = Command::new("/bin/sh");
    cmd.args([
        "-c",
        include_str!("../../scripts/dependencies.sh"),
        "mem-editor",
        "--json",
        if install { "--install" } else { "--check" },
    ]);
    cmd
}

fn probe(install: bool) -> Result<Vec<Dependency>> {
    let result = command(install).output().map_err(|e| e.to_string())?;
    if !result.status.success() {
        let text = String::from_utf8_lossy(&result.stderr);
        return Err(format!(
            "Не удалось выполнить операцию. {}",
            text.lines()
                .rev()
                .take(4)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect::<Vec<_>>()
                .join(" ")
        ));
    }
    serde_json::from_slice(&result.stdout)
        .map_err(|_| "Не удалось прочитать результат проверки".into())
}

#[tauri::command]
pub async fn dependencies(install: bool) -> Result<Vec<Dependency>> {
    tauri::async_runtime::spawn_blocking(move || probe(install))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
#[test]
fn runtime_probe_is_read_only() {
    let packages = probe(false).unwrap();
    assert!(packages
        .iter()
        .any(|d| d.name == "OpenSSH Client" && d.optional));
    assert!(packages.iter().any(|d| !d.optional));
}
