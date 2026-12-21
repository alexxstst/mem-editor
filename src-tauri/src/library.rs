pub use mem_editor_core::{
    Change, Doc, Library, Removal, Result, Saved, Store, CONFLICT, COUNT_LIMIT, FILE_LIMIT,
    TOTAL_LIMIT,
};
use sha2::{Digest, Sha256};
use std::fs::{self, File, Metadata};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tempfile::NamedTempFile;

pub struct Roots {
    pub home: PathBuf,
    pub codex: PathBuf,
    pub claude: PathBuf,
}

impl Roots {
    pub fn local() -> Result<Self> {
        let home = dirs::home_dir().ok_or("Нет домашнего каталога")?;
        let codex = std::env::var_os("CODEX_HOME")
            .filter(|s| !s.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join(".codex"));
        let claude = std::env::var_os("CLAUDE_CONFIG_DIR")
            .filter(|s| !s.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join(".claude"));
        Ok(Self {
            home,
            codex,
            claude,
        })
    }

    fn root(&self, store: Store) -> PathBuf {
        if store == Store::Claude {
            return self.claude.clone();
        }
        if store == Store::Grok {
            self.home.join(".grok")
        } else {
            self.codex.clone()
        }
        .join(store.name())
    }

    pub fn load(&self) -> Library {
        let mut library = Library::default();
        let mut bytes = 0;
        for store in Store::ALL {
            let root = self.root(store);
            match fs::symlink_metadata(&root) {
                Ok(m) if m.is_dir() && !linked(&m) => {
                    library.stores.push(store);
                    library
                        .roots
                        .insert(store.name().into(), root.to_string_lossy().into_owned());
                    scan(store, &root, "", &mut bytes, &mut library);
                }
                Err(e) if e.kind() == io::ErrorKind::NotFound => (),
                _ => library
                    .warnings
                    .push(format!("{} · нет доступа или это ссылка", store.name())),
            }
        }
        library
    }

    fn target(&self, store: Store, relative: &str, create: bool) -> Result<(PathBuf, PathBuf)> {
        let root = self.root(store);
        let mut dir = checked_dir(&root, false)?;
        let mut parts = relative.split('/').peekable();
        while let Some(part) = parts.next() {
            if parts.peek().is_none() {
                break;
            }
            dir = checked_dir(&dir.join(part), create && store != Store::Claude)?;
        }
        Ok((dir, root.join(relative)))
    }

    fn backup(&self, store: Store, original: &[u8], requested: bool) -> Result<Option<String>> {
        if !requested {
            return Ok(None);
        }
        let storage = checked_dir(&self.home.join(".mem-editor"), true)?;
        let dir = checked_dir(&storage.join("backups"), true)?;
        let mut backup = tempfile::Builder::new()
            .prefix(store.name())
            .suffix(".bak")
            .tempfile_in(dir)
            .map_err(message)?;
        backup.write_all(original).map_err(message)?;
        backup.as_file().sync_all().map_err(message)?;
        let (_, backup_path) = backup.keep().map_err(message)?;
        Ok(Some(backup_path.to_string_lossy().into_owned()))
    }

    pub fn remove(&self, target: &Removal) -> Result<Option<String>> {
        target.validate()?;
        let (_, path) = self.target(target.store, &target.path, false)?;
        let original = read(&path).map_err(|_| CONFLICT)?;
        if hash(&original) != target.version {
            return Err(CONFLICT.into());
        }
        if fs::symlink_metadata(&path)
            .map_err(message)?
            .permissions()
            .readonly()
        {
            return Err("Файл доступен только для чтения".into());
        }
        let backup = self.backup(target.store, &original, target.backup)?;
        if read(&path).ok().as_ref() != Some(&original) {
            return Err(CONFLICT.into());
        }
        fs::remove_file(&path).map_err(message)?;
        Ok(backup)
    }

    pub fn save(&self, change: Change) -> Result<Saved> {
        change.validate()?;
        let new_file = change.version.is_empty();
        let (dir, path) = self.target(change.store, &change.path, new_file)?;
        let old = if new_file {
            None
        } else {
            let prior = read(&path).map_err(|_| CONFLICT)?;
            if hash(&prior) != change.version {
                return Err(CONFLICT.into());
            }
            Some(prior)
        };
        let text = change.encode(old.as_deref())?;
        let mut tmp = NamedTempFile::new_in(&dir).map_err(message)?;
        tmp.write_all(text.as_bytes()).map_err(message)?;
        if !new_file {
            let permissions = fs::symlink_metadata(&path).map_err(message)?.permissions();
            if permissions.readonly() {
                return Err("Файл доступен только для чтения".into());
            }
            tmp.as_file()
                .set_permissions(permissions)
                .map_err(message)?;
        }
        tmp.as_file().sync_all().map_err(message)?;
        let backup = if let Some(original) = &old {
            let copy = self.backup(change.store, original, change.backup)?;
            if read(&path).ok().as_ref() != Some(original) {
                return Err(CONFLICT.into());
            }
            tmp.persist(&path).map_err(message)?;
            copy
        } else {
            tmp.persist_noclobber(&path).map_err(|e| {
                if e.error.kind() == io::ErrorKind::AlreadyExists {
                    CONFLICT.to_string()
                } else {
                    message(e)
                }
            })?;
            None
        };
        let doc = document(change.store, &change.path, &path, text.as_bytes())?;
        Ok(Saved { doc, backup })
    }
}

fn message(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn linked(meta: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        meta.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    {
        meta.is_symlink()
    }
}

pub(crate) fn checked_dir(dir: &Path, create: bool) -> Result<PathBuf> {
    if create {
        let mut builder = fs::DirBuilder::new();
        builder.recursive(false);
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        if let Err(e) = builder.create(dir) {
            if e.kind() != io::ErrorKind::AlreadyExists {
                return Err(message(e));
            }
        }
    }
    let m = fs::symlink_metadata(dir).map_err(message)?;
    if linked(&m) || !m.is_dir() {
        return Err("Ссылки и точки перенаправления запрещены".into());
    }
    Ok(dir.to_owned())
}

pub(crate) fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn read(path: &Path) -> Result<Vec<u8>> {
    let m = fs::symlink_metadata(path).map_err(message)?;
    if linked(&m) || !m.is_file() {
        return Err("Ожидался обычный файл".into());
    }
    let mut buffer = Vec::new();
    File::open(path)
        .map_err(message)?
        .take((FILE_LIMIT + 1) as u64)
        .read_to_end(&mut buffer)
        .map_err(message)?;
    if buffer.len() > FILE_LIMIT {
        return Err("Больше 4 МиБ".into());
    }
    Ok(buffer)
}

fn document(store: Store, relative: &str, path: &Path, bytes: &[u8]) -> Result<Doc> {
    let modified = fs::metadata(path)
        .and_then(|m| m.modified())
        .map_err(message)?
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
    decode(store, relative, bytes, modified)
}

pub(crate) fn decode(store: Store, relative: &str, bytes: &[u8], modified: u64) -> Result<Doc> {
    let text = std::str::from_utf8(bytes).map_err(|_| "Нужна кодировка UTF-8")?;
    if text.contains('\0') {
        return Err("Двоичный файл".into());
    }
    Ok(Doc {
        store,
        path: relative.into(),
        text: text.trim_start_matches('\u{feff}').replace("\r\n", "\n"),
        version: hash(bytes),
        modified,
    })
}

fn scan(store: Store, dir: &Path, prefix: &str, bytes: &mut usize, library: &mut Library) {
    let entries = match fs::read_dir(dir) {
        Ok(v) => v,
        Err(e) => {
            library
                .warnings
                .push(format!("{} / {prefix} · {e}", store.name()));
            return;
        }
    };
    for entry in entries {
        let entry = match entry {
            Ok(v) => v,
            Err(e) => {
                library.warnings.push(message(e));
                continue;
            }
        };
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if name.starts_with('.') || name.contains('\\') {
            continue;
        }
        // В Claude обходим только папки памяти. Каталоги с диалогами и инструментами пропускаем.
        if store == Store::Claude {
            match prefix.matches('/').count() {
                0 if name != "projects" && name != "CLAUDE.md" => continue,
                2 if name != "memory" => continue,
                _ => {}
            }
        }
        let path = entry.path();
        let rel = format!("{prefix}{name}");
        let m = match fs::symlink_metadata(&path) {
            Ok(m) => m,
            Err(e) => {
                library.warnings.push(format!("{rel} · {e}"));
                continue;
            }
        };
        if linked(&m) {
            continue;
        }
        if m.is_dir() && store.enter(&rel) {
            scan(store, &path, &format!("{rel}/"), bytes, library);
        } else if m.is_file() && store.allows(&rel, false) {
            if library.docs.len() >= COUNT_LIMIT || *bytes as u64 + m.len() > TOTAL_LIMIT as u64 {
                library
                    .warnings
                    .push(format!("{rel} · лимит 5000 файлов или 32 МиБ"));
                continue;
            }
            match read(&path).and_then(|raw| document(store, &rel, &path, &raw)) {
                Ok(doc) => {
                    *bytes += doc.text.len();
                    library.docs.push(doc);
                }
                Err(e) => library.warnings.push(format!("{rel} · {e}")),
            }
        }
    }
}
