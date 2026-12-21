use crate::library::{
    decode, hash, Change, Library, Removal, Result, Saved, Store, CONFLICT, COUNT_LIMIT,
    FILE_LIMIT, TOTAL_LIMIT,
};
use futures_util::{stream, StreamExt};
use russh_sftp::{
    client::{error::Error, SftpSession},
    protocol::{FileAttributes, OpenFlags, StatusCode},
};
use std::time::Duration;
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt},
    process::Child,
    time::timeout,
};
use uuid::Uuid;

// Для системного OpenSSH дочерний процесс живёт ровно столько, сколько и канал SFTP.
pub struct Remote {
    fs: SftpSession,
    home: String,
    _child: Option<Child>,
}

fn error(e: impl std::fmt::Display) -> String {
    format!("SFTP · {e}")
}

fn rename_error(e: Error) -> String {
    format!("SFTP · {e}. Не удалось подтвердить запись. Скопируйте черновик и перечитайте файл перед повторной попыткой.")
}
fn attributes(mode: u32) -> FileAttributes {
    FileAttributes {
        permissions: Some(mode),
        ..Default::default()
    }
}

impl Remote {
    pub async fn connect<S: AsyncRead + AsyncWrite + Unpin + Send + 'static>(
        io: S,
        child: Option<Child>,
    ) -> Result<Self> {
        let fs = timeout(Duration::from_secs(25), SftpSession::new(io))
            .await
            .map_err(|_| "Сервер не ответил на запрос SFTP")?
            .map_err(|e| format!("Проверьте доступ к подсистеме SFTP · {e}"))?;
        fs.set_timeout(20);
        let home = fs
            .canonicalize(".")
            .await
            .map_err(error)?
            .into_string()
            .map_err(|_| "Путь должен быть в UTF-8")?;
        if !home.starts_with('/') {
            return Err("Не определён домашний каталог SFTP".into());
        }
        Ok(Self {
            fs,
            home: home.trim_end_matches('/').to_owned(),
            _child: child,
        })
    }

    async fn stat(&self, path: &str) -> Result<Option<FileAttributes>> {
        match self.fs.symlink_metadata(path).await {
            Ok(m) => Ok(Some(m)),
            Err(Error::Status(s)) if s.status_code == StatusCode::NoSuchFile => Ok(None),
            Err(e) => Err(error(e)),
        }
    }

    async fn dir(&self, path: &str, create: bool) -> Result<bool> {
        let mut meta = self.stat(path).await?;
        if meta.is_none() && create {
            self.fs.create_dir(path).await.map_err(error)?;
            self.fs
                .set_metadata(path, attributes(0o700))
                .await
                .map_err(error)?;
            meta = self.stat(path).await?;
        }
        match meta {
            Some(m) if m.is_dir() => Ok(true),
            None => Ok(false),
            _ => Err("Нужен обычный каталог без ссылок".into()),
        }
    }

    async fn root(&self, store: Store) -> Result<Option<String>> {
        let mut path = self.home.clone();
        let base = match store {
            Store::Claude => ".claude",
            Store::Grok => ".grok/memory-v2",
            Store::Codex => ".codex/memories",
            Store::CodexV2 => ".codex/memories_v2",
        };
        for part in base.split('/') {
            path.push('/');
            path.push_str(part);
            if !self.dir(&path, false).await? {
                return Ok(None);
            }
        }
        Ok(Some(path))
    }

    async fn read(&self, path: &str) -> Result<(FileAttributes, Vec<u8>)> {
        let m = self
            .stat(path)
            .await?
            .filter(|m| m.is_regular())
            .ok_or("Ожидался обычный файл")?;
        if m.len() > FILE_LIMIT as u64 {
            return Err("Больше 4 МиБ".into());
        }
        let mut bytes = Vec::new();
        self.fs
            .open(path)
            .await
            .map_err(error)?
            .take(FILE_LIMIT as u64 + 1)
            .read_to_end(&mut bytes)
            .await
            .map_err(error)?;
        if bytes.len() > FILE_LIMIT {
            return Err("Больше 4 МиБ".into());
        }
        Ok((m, bytes))
    }

    pub async fn load(&self) -> Result<Library> {
        let library = timeout(Duration::from_secs(180), self.scan())
            .await
            .map_err(|_| "Превышено время чтения SFTP")?;
        if library.stores.is_empty() && !library.warnings.is_empty() {
            return Err(library.warnings.join("\n"));
        }
        Ok(library)
    }

    async fn scan(&self) -> Library {
        let mut library = Library::default();
        let mut bytes = 0usize;
        for store in Store::ALL {
            let root = match self.root(store).await {
                Ok(Some(root)) => root,
                Ok(None) => continue,
                Err(e) => {
                    library.warnings.push(format!("{} · {e}", store.name()));
                    continue;
                }
            };
            library.stores.push(store);
            library.roots.insert(store.name().into(), root.clone());
            let mut dirs = vec![String::new()];
            while let Some(prefix) = dirs.pop() {
                let entries = match self.fs.read_dir(format!("{root}/{prefix}")).await {
                    Ok(d) => d,
                    Err(e) => {
                        library.warnings.push(format!("{root}/{prefix} · {e}"));
                        continue;
                    }
                };
                let mut paths = Vec::new();
                let mut scheduled = bytes as u64;
                for entry in entries {
                    let Ok(name) = entry.file_name().into_string() else {
                        continue;
                    };
                    if name.is_empty() || name.starts_with('.') || name.contains(['/', '\\']) {
                        continue;
                    }
                    let rel = format!("{prefix}{name}");
                    if entry.metadata().is_dir() && store.enter(&rel) {
                        dirs.push(format!("{rel}/"));
                    } else if entry.metadata().is_regular() && store.allows(&rel, false) {
                        let len = entry.metadata().len();
                        if len > FILE_LIMIT as u64 {
                            library.warnings.push(format!("{rel} · больше 4 МиБ"));
                        } else if library.docs.len() + paths.len() >= COUNT_LIMIT
                            || scheduled + len > TOTAL_LIMIT as u64
                        {
                            library
                                .warnings
                                .push(format!("{rel} · лимит 5000 файлов или 32 МиБ"));
                        } else {
                            scheduled += len;
                            paths.push(rel);
                        }
                    }
                }
                // Несколько файлов в полёте на одном канале. Перепроверяем суммарный размер после чтения.
                let mut files = stream::iter(paths)
                    .map(|rel| {
                        let path = format!("{root}/{rel}");
                        async move {
                            let doc = self.read(&path).await.and_then(|(m, raw)| {
                                decode(store, &rel, &raw, u64::from(m.mtime.unwrap_or(0)) * 1000)
                            });
                            (rel, doc)
                        }
                    })
                    .buffer_unordered(8);
                while let Some((rel, result)) = files.next().await {
                    match result {
                        Ok(doc) if bytes + doc.text.len() <= TOTAL_LIMIT => {
                            bytes += doc.text.len();
                            library.docs.push(doc);
                        }
                        Ok(_) => library.warnings.push(format!("{rel} · лимит 32 МиБ")),
                        Err(e) => library.warnings.push(format!("{rel} · {e}")),
                    }
                }
            }
        }
        library
    }

    async fn write_new(&self, path: &str, content: &[u8], mode: u32) -> Result<()> {
        let mut file = self
            .fs
            .open_with_flags_and_attributes(
                path,
                OpenFlags::CREATE | OpenFlags::EXCLUDE | OpenFlags::WRITE,
                attributes(0o600),
            )
            .await
            .map_err(error)?;
        let result = async {
            file.write_all(content).await.map_err(error)?;
            file.flush().await.map_err(error)?;
            if mode != 0o600 {
                file.set_metadata(attributes(mode)).await.map_err(error)?;
            }
            file.sync_all().await.map_err(error)?;
            file.shutdown().await.map_err(error)
        }
        .await;
        if result.is_err() {
            let _ = self.fs.remove_file(path).await;
        }
        result
    }

    async fn target(&self, store: Store, relative: &str, create: bool) -> Result<(String, String)> {
        let root = self.root(store).await?.ok_or("Хранилище недоступно")?;
        let mut dir = root.clone();
        let mut parts = relative.split('/').peekable();
        while let Some(part) = parts.next() {
            if parts.peek().is_none() {
                break;
            }
            dir.push('/');
            dir.push_str(part);
            if !self.dir(&dir, create && store != Store::Claude).await? {
                return Err("Каталог недоступен".into());
            }
        }
        Ok((dir, format!("{root}/{relative}")))
    }

    async fn backup(
        &self,
        store: Store,
        original: &[u8],
        requested: bool,
    ) -> Result<Option<String>> {
        if !requested {
            return Ok(None);
        }
        let storage = format!("{}/.mem-editor", self.home);
        self.dir(&storage, true).await?;
        self.dir(&format!("{storage}/backups"), true).await?;
        let path = format!("{storage}/backups/{}-{}.bak", store.name(), Uuid::new_v4());
        self.write_new(&path, original, 0o600).await?;
        Ok(Some(path))
    }

    pub async fn remove(&self, target: &Removal) -> Result<Option<String>> {
        target.validate()?;
        let (_, path) = self.target(target.store, &target.path, false).await?;
        let (m, original) = self.read(&path).await?;
        if hash(&original) != target.version {
            return Err(CONFLICT.into());
        }
        if m.permissions.unwrap_or(0) & 0o222 == 0 {
            return Err("Файл доступен только для чтения".into());
        }
        let backup = self.backup(target.store, &original, target.backup).await?;
        if self.read(&path).await?.1 != original {
            return Err(CONFLICT.into());
        }
        self.fs.remove_file(path).await.map_err(|e| {
            format!("SFTP · {e}. Не удалось подтвердить удаление. Обновите список.")
        })?;
        Ok(backup)
    }

    pub async fn save(&self, change: &Change) -> Result<Saved> {
        change.validate()?;
        let new = change.version.is_empty();
        let (dir, path) = self.target(change.store, &change.path, new).await?;
        let (original, mode) = if new {
            if self.stat(&path).await?.is_some() {
                return Err(CONFLICT.into());
            }
            (None, 0o600)
        } else {
            let (m, bytes) = self.read(&path).await?;
            if hash(&bytes) != change.version {
                return Err(CONFLICT.into());
            }
            let mode = m.permissions.unwrap_or(0) & 0o777;
            if mode & 0o222 == 0 {
                return Err("Файл доступен только для чтения".into());
            }
            (Some(bytes), mode)
        };
        let text = change.encode(original.as_deref())?;
        let id = Uuid::new_v4();
        let temp = format!("{dir}/.mem-editor-{id}.tmp");
        self.write_new(&temp, text.as_bytes(), mode).await?;
        let result = async {
            if let Some(old) = &original {
                let backup = self.backup(change.store, old, change.backup).await?;
                if self.read(&path).await?.1 != *old {
                    return Err(CONFLICT.to_owned());
                }
                // При отсутствии атомарной замены исходник остаётся на месте.
                if !self
                    .fs
                    .posix_rename(temp.as_str(), path.as_str())
                    .await
                    .map_err(rename_error)?
                {
                    return Err("Сервер SFTP не поддерживает posix-rename. Файл не изменён.".into());
                }
                Ok(backup)
            } else {
                self.fs
                    .rename(temp.as_str(), path.as_str())
                    .await
                    .map_err(rename_error)?;
                Ok(None)
            }
        }
        .await;
        if result.is_err() {
            let _ = self.fs.remove_file(temp).await;
        }
        let backup = result?;
        let modified = self
            .stat(&path)
            .await
            .ok()
            .flatten()
            .and_then(|m| m.mtime)
            .map(|s| u64::from(s) * 1000)
            .unwrap_or_else(|| chrono::Utc::now().timestamp_millis() as u64);
        Ok(Saved {
            doc: decode(change.store, &change.path, text.as_bytes(), modified)?,
            backup,
        })
    }
}
