use crate::library::Result;
use reqwest::Client;
use ring::signature;
use semver::Version;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::io::{Cursor, Read, Write};
use std::path::Path;
use std::time::Duration;
use tokio::sync::Mutex;

const RELEASES: &str = "https://github.com/alexxstst/mem-editor/releases";
const PIN: &str = include_str!("../update.pub");
const BAD_SIGNATURE: &str = "Не удалось проверить подпись обновления. Установка отменена.";
const BAD_PACKAGE: &str = "Повреждён пакет обновления. Установка отменена.";
const MAX_ARCHIVE: usize = 64 * 1024 * 1024;
const MAX_BINARY: u64 = 128 * 1024 * 1024;

#[derive(Deserialize)]
struct Envelope {
    payload: String,
    signature: String,
}

#[derive(Deserialize)]
struct Manifest {
    version: Version,
    windows: String,
    linux: String,
}

struct Release {
    version: String,
    name: &'static str,
    sha256: [u8; 32],
    // Verified bytes stay in this process until the normal quit flow completes.
    archive: Option<Vec<u8>>,
}

#[derive(Default)]
pub struct Updates(Mutex<Option<Release>>, std::sync::atomic::AtomicBool);

#[tauri::command]
pub fn restart_updated(app: tauri::AppHandle, state: tauri::State<'_, Updates>) -> Result<()> {
    if !state.1.load(std::sync::atomic::Ordering::Acquire) {
        return Err("Обновление ещё не установлено.".into());
    }
    app.request_restart();
    Ok(())
}

fn verified(bytes: &[u8], key: &[u8], current: &Version, os: &str) -> Result<Option<Release>> {
    let envelope: Envelope = serde_json::from_slice(bytes).map_err(|_| BAD_SIGNATURE)?;
    let signature = hex::decode(envelope.signature).map_err(|_| BAD_SIGNATURE)?;
    signature::UnparsedPublicKey::new(&signature::ED25519, key)
        .verify(
            format!("mem-editor-update-v1\n{}", envelope.payload).as_bytes(),
            &signature,
        )
        .map_err(|_| BAD_SIGNATURE)?;
    let release: Manifest = serde_json::from_str(&envelope.payload).map_err(|_| BAD_SIGNATURE)?;
    if !release.version.pre.is_empty()
        || !release.version.build.is_empty()
        || release.version <= *current
    {
        return Ok(None);
    }
    let (name, digest) = match os {
        "windows" => ("mem-editor-windows-x64.zip", release.windows),
        "linux" => ("mem-editor-linux-x64.tar.gz", release.linux),
        _ => return Err("Для этой системы нет пакета обновления.".into()),
    };
    let mut sha256 = [0; 32];
    hex::decode_to_slice(digest, &mut sha256).map_err(|_| BAD_SIGNATURE)?;
    Ok(Some(Release {
        version: release.version.to_string(),
        name,
        sha256,
        archive: None,
    }))
}

async fn get(url: String, limit: usize, timeout: u64) -> Result<Vec<u8>> {
    let offline = "Не удалось связаться с GitHub. Проверьте подключение и повторите попытку.";
    let mut response = Client::builder()
        .https_only(true)
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(timeout))
        .user_agent(concat!("Mem-Editor/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|_| offline)?
        .get(url)
        .header("Cache-Control", "no-cache")
        .send()
        .await
        .map_err(|_| offline)?
        .error_for_status()
        .map_err(|_| "GitHub не вернул файл обновления. Повторите попытку позже.")?;
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| offline)? {
        if chunk.len() > limit - bytes.len() {
            return Err("Размер обновления превышает допустимый.".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

async fn latest(current: &str) -> Result<Option<Release>> {
    if !cfg!(target_arch = "x86_64") {
        return Err("Автообновление доступно только для x64.".into());
    }
    // GitHub can cache the latest-release redirect even with Cache-Control: no-cache.
    // Use a fresh URL for the small signed manifest. Archives keep their versioned URLs.
    let now = chrono::Utc::now().timestamp();
    let bytes = get(
        format!("{RELEASES}/latest/download/update.json?check={now}"),
        8192,
        25,
    )
    .await?;
    let key = hex::decode(PIN.trim()).map_err(|_| BAD_SIGNATURE)?;
    let current = Version::parse(current).map_err(|_| "Неизвестная версия программы.")?;
    verified(&bytes, &key, &current, std::env::consts::OS)
}

impl Release {
    async fn fetch(&self) -> Result<Vec<u8>> {
        let url = format!("{RELEASES}/download/v{}/{}", self.version, self.name);
        let bytes = get(url, MAX_ARCHIVE, 180).await?;
        self.validate(&bytes)?;
        Ok(bytes)
    }

    fn validate(&self, bytes: &[u8]) -> Result<()> {
        if bytes.is_empty() || Sha256::digest(bytes)[..] != self.sha256 {
            return Err(BAD_PACKAGE.into());
        }
        Ok(())
    }
}

#[tauri::command]
pub async fn check_update(state: tauri::State<'_, Updates>) -> Result<Option<String>> {
    // Tauri CLI enables tauri/custom-protocol directly, without enabling
    // this crate's optional feature of the same name.
    if tauri::is_dev() {
        return Err("Для проверки нужна готовая сборка.".into());
    }
    let mut slot = state.0.lock().await;
    if state.1.load(std::sync::atomic::Ordering::Acquire) {
        return Err("Перезапустите редактор, чтобы продолжить.".into());
    }
    *slot = latest(env!("CARGO_PKG_VERSION")).await?;
    Ok(slot.as_ref().map(|r| r.version.clone()))
}

#[tauri::command]
pub async fn download_update(state: tauri::State<'_, Updates>, version: String) -> Result<()> {
    let mut slot = state.0.lock().await;
    let release = slot
        .as_mut()
        .filter(|r| r.version == version)
        .ok_or("Повторите проверку версии.")?;
    release.archive = Some(release.fetch().await?);
    Ok(())
}

#[tauri::command]
pub async fn apply_update(state: tauri::State<'_, Updates>, version: String) -> Result<()> {
    let mut slot = state.0.lock().await;
    let archive = slot
        .as_mut()
        .filter(|r| r.version == version)
        .and_then(|r| r.archive.take())
        .ok_or("Нужно заново загрузить обновление.")?;
    tokio::task::spawn_blocking(move || {
        let exe = std::env::current_exe().map_err(|_| "Не найден файл программы.")?;
        install(&exe, &archive, &version)
    })
    .await
    .map_err(|_| "Не удалось завершить установку.")??;
    state.1.store(true, std::sync::atomic::Ordering::Release);
    Ok(())
}

// Never extract an archive into the application directory. Read only the expected binary.
#[cfg(windows)]
fn unpack(bytes: &[u8], out: &mut std::fs::File) -> std::io::Result<u64> {
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes))?;
    let file = zip.by_name("mem-editor.exe")?;
    if !file.is_file() || file.is_symlink() {
        return Err(std::io::ErrorKind::InvalidData.into());
    }
    let mut limited = file.take(MAX_BINARY + 1);
    std::io::copy(&mut limited, out)
}

#[cfg(target_os = "linux")]
fn unpack(bytes: &[u8], out: &mut std::fs::File) -> std::io::Result<u64> {
    let data = flate2::read::GzDecoder::new(Cursor::new(bytes)).take(MAX_BINARY + 8 * 1024 * 1024);
    let mut tar = tar::Archive::new(data);
    for entry in tar.entries()? {
        let file = entry?;
        if file.header().entry_type().is_file() && file.path()?.as_ref() == Path::new("mem-editor")
        {
            return std::io::copy(&mut file.take(MAX_BINARY + 1), out);
        }
    }
    Err(std::io::ErrorKind::InvalidData.into())
}

// Windows keeps the previous image locked until the process has exited.
// Use a dedicated, versioned directory beside this executable. Never remove
// a file whose name, type or hash does not match the previous image.
#[cfg(windows)]
fn retired_dir(exe: &Path, version: &str) -> std::path::PathBuf {
    let mut name = exe.as_os_str().to_owned();
    name.push(format!(".update-{version}"));
    name.into()
}

#[cfg(windows)]
fn digest(exe: &Path) -> std::io::Result<String> {
    let mut hash = Sha256::new();
    std::io::copy(&mut std::fs::File::open(exe)?, &mut hash)?;
    Ok(hex::encode(hash.finalize()))
}

#[cfg(windows)]
fn cleanup(exe: &Path, version: &str) -> std::io::Result<()> {
    use std::os::windows::fs::MetadataExt;
    let dir = retired_dir(exe, version);
    let meta = dir.symlink_metadata()?;
    const REPARSE: u32 = 0x400;
    if !meta.is_dir() || meta.file_attributes() & REPARSE != 0 {
        return Ok(());
    }
    let mut entries = std::fs::read_dir(&dir)?;
    if let Some(entry) = entries.next() {
        let path = entry?.path();
        let meta = path.symlink_metadata()?;
        if entries.next().is_some()
            || !meta.is_file()
            || meta.file_attributes() & REPARSE != 0
            || meta.len() > MAX_BINARY
            || path.extension().is_none_or(|ext| ext != "old")
            || path.file_stem().is_none_or(|name| name.len() != 64)
        {
            return Ok(());
        }
        let expected = dir.join(format!("{}.old", digest(&path)?));
        if expected != path {
            return Ok(());
        }
        std::fs::remove_file(path)?;
    }
    std::fs::remove_dir(dir)
}

#[cfg(windows)]
pub fn cleanup_previous() {
    if let Ok(exe) = std::env::current_exe() {
        let _ = cleanup(&exe, env!("CARGO_PKG_VERSION"));
    }
}

fn install(exe: &Path, archive: &[u8], _version: &str) -> Result<()> {
    let permission =
        "Не удалось заменить программу. Проверьте права на запись в её папку и свободное место.";
    let folder = exe.parent().ok_or(permission)?;
    let mut next = tempfile::Builder::new()
        .prefix(".mem-editor-")
        .tempfile_in(folder)
        .map_err(|_| permission)?;
    let size = unpack(archive, next.as_file_mut()).map_err(|_| BAD_PACKAGE)?;
    if size == 0 || size > MAX_BINARY {
        return Err(BAD_PACKAGE.into());
    }
    next.flush().map_err(|_| permission)?;
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(exe)
            .map_err(|_| permission)?
            .permissions()
            .mode();
        next.as_file()
            .set_permissions(std::fs::Permissions::from_mode(mode & 0o777))
            .map_err(|_| permission)?;
    }
    next.as_file().sync_all().map_err(|_| permission)?;
    let path = next.into_temp_path();
    #[cfg(target_os = "linux")]
    path.persist(exe).map_err(|_| permission)?;
    #[cfg(windows)]
    {
        // Windows locks the running image. Move it only once the next image is on disk.
        let dir = retired_dir(exe, _version);
        let previous = dir.join(format!("{}.old", digest(exe).map_err(|_| permission)?));
        std::fs::create_dir(&dir).map_err(|_| permission)?;
        if std::fs::rename(exe, &previous).is_err() {
            let _ = std::fs::remove_dir(dir);
            return Err(permission.into());
        }
        if path.persist_noclobber(exe).is_err() {
            std::fs::rename(&previous, exe).map_err(|_| {
                format!(
                    "Не удалось вернуть предыдущую версию. Её файл остался в {}",
                    previous.display()
                )
            })?;
            let _ = std::fs::remove_dir(dir);
            return Err(permission.into());
        }
        if std::fs::remove_file(previous).is_ok() {
            let _ = std::fs::remove_dir(dir);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use ring::signature::KeyPair;
    use std::fs;

    #[test]
    fn only_signed_new_stable_releases_for_this_platform() {
        let random = ring::rand::SystemRandom::new();
        let private = signature::Ed25519KeyPair::generate_pkcs8(&random).unwrap();
        let pair = signature::Ed25519KeyPair::from_pkcs8(private.as_ref()).unwrap();
        let key = pair.public_key().as_ref();
        let current = Version::new(0, 9, 0);
        let signed = |version: &str| {
            let payload = serde_json::json!({
                "version": version,
                "windows": hex::encode(Sha256::digest(b"windows")),
                "linux": hex::encode(Sha256::digest(b"linux"))
            })
            .to_string();
            let sig = pair.sign(format!("mem-editor-update-v1\n{payload}").as_bytes());
            serde_json::json!({"payload": payload, "signature": hex::encode(sig)}).to_string()
        };
        for version in ["0.8.9", "0.9.0", "0.10.0-beta.1", "1.0.0+build"] {
            assert!(verified(signed(version).as_bytes(), key, &current, "linux")
                .unwrap()
                .is_none());
        }
        let data = signed("0.10.0");
        for os in ["windows", "linux"] {
            let release = verified(data.as_bytes(), key, &current, os)
                .unwrap()
                .unwrap();
            assert!(release.name.contains(os));
            release.validate(os.as_bytes()).unwrap();
            assert!(release.validate(b"corrupt").is_err());
        }
        assert!(verified(
            data.replace("0.10.0", "9.99.0").as_bytes(),
            key,
            &current,
            "windows"
        )
        .is_err());
        assert!(verified(data.as_bytes(), &[0u8; 32], &current, "windows").is_err());
        assert!(verified(b"invalid", key, &current, "windows").is_err());
    }

    #[test]
    fn corrupt_archive_keeps_original() {
        let temp = tempfile::tempdir().unwrap();
        let exe = temp.path().join("editor");
        fs::write(&exe, b"old version").unwrap();
        assert!(install(&exe, b"broken zip", "0.1.0").is_err());
        assert_eq!(fs::read(&exe).unwrap(), b"old version");
        assert_eq!(fs::read_dir(temp.path()).unwrap().count(), 1);
    }

    #[cfg(windows)]
    #[test]
    fn cleanup_preserves_unrelated_files() {
        let temp = tempfile::tempdir().unwrap();
        let exe = temp.path().join("editor.exe");
        let dir = retired_dir(&exe, "1.0.0");
        fs::create_dir(&dir).unwrap();
        let unrelated = dir.join(format!("{}.old", "0".repeat(64)));
        fs::write(&unrelated, b"unchanged").unwrap();
        cleanup(&exe, "1.0.0").unwrap();
        assert_eq!(fs::read(unrelated).unwrap(), b"unchanged");
    }

    // Only the child of the package test waits here, keeping a real executable in use.
    #[test]
    fn portable_child() {
        if std::env::var_os("MEM_EDITOR_UPDATE_CHILD").is_some() {
            std::thread::sleep(Duration::from_secs(2));
        }
    }

    #[tokio::test]
    #[ignore = "Requires signed release assets. Run in an isolated temporary directory."]
    async fn portable_package() {
        let (release, bytes) = if let Some(dir) = std::env::var_os("MEM_EDITOR_TEST_RELEASE") {
            let dir = Path::new(&dir);
            let manifest = fs::read(dir.join("update.json")).unwrap();
            let release = verified(
                &manifest,
                &hex::decode(PIN.trim()).unwrap(),
                &Version::new(0, 0, 0),
                std::env::consts::OS,
            )
            .unwrap()
            .unwrap();
            let bytes = fs::read(dir.join(release.name)).unwrap();
            (release, bytes)
        } else {
            let release = latest("0.0.0").await.unwrap().unwrap();
            let bytes = release.fetch().await.unwrap();
            (release, bytes)
        };
        assert_eq!(release.version, env!("CARGO_PKG_VERSION"));
        release.validate(&bytes).unwrap();
        let temp = tempfile::tempdir().unwrap();
        let exe = temp.path().join("editor.exe");
        fs::copy(std::env::current_exe().unwrap(), &exe).unwrap();
        let mut child = std::process::Command::new(&exe)
            .args(["--exact", "update::tests::portable_child"])
            .env("MEM_EDITOR_UPDATE_CHILD", "1")
            .current_dir(temp.path())
            .spawn()
            .unwrap();
        install(&exe, &bytes, &release.version).unwrap();
        assert!(child.wait().unwrap().success());
        #[cfg(windows)]
        if retired_dir(&exe, &release.version).exists() {
            cleanup(&exe, &release.version).unwrap();
        }
        let installed = fs::read(&exe).unwrap();
        let expected = fs::read(std::env::var_os("MEM_EDITOR_TEST_BINARY").unwrap()).unwrap();
        assert_eq!(Sha256::digest(&installed), Sha256::digest(&expected));
        assert_eq!(fs::read_dir(temp.path()).unwrap().count(), 1);
    }
}
