use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, File, Metadata};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tempfile::NamedTempFile;

const FILE_LIMIT: usize = 4 * 1024 * 1024;
const TOTAL_LIMIT: usize = 32 * 1024 * 1024;
const COUNT_LIMIT: usize = 5000;
const CONFLICT: &str = "Файл изменился на диске. Скопируйте свой черновик и обновите список.";
pub type Result<T> = std::result::Result<T, String>;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub enum Store {
    #[serde(rename = "memories")]
    Codex,
    #[serde(rename = "memories_v2")]
    CodexV2,
    #[serde(rename = "memory-v2")]
    Grok,
    #[serde(rename = "claude")]
    Claude,
}

impl Store {
    fn name(self) -> &'static str {
        match self {
            Self::Codex => "memories",
            Self::CodexV2 => "memories_v2",
            Self::Grok => "memory-v2",
            Self::Claude => "claude",
        }
    }

    // Не показываем инструкции расширений, внутренние базы, историю чатов и репозитории.
    fn allows(self, path: &str, new_file: bool) -> bool {
        let parts: Vec<_> = path.split('/').collect();
        if parts.len() > 14
            || !path.ends_with(".md")
            || parts.iter().any(|s| {
                s.is_empty()
                    || s.starts_with('.')
                    || s.ends_with([' ', '.'])
                    || s.chars()
                        .any(|c| c.is_control() || "\\:*?\"<>|".contains(c))
            })
        {
            return false;
        }
        match self {
            Self::Claude => match parts.as_slice() {
                ["CLAUDE.md"] => !new_file,
                ["projects", _, "memory", name] => {
                    !new_file || !name.eq_ignore_ascii_case("MEMORY.md")
                }
                ["projects", _, "memory", _, _, ..] => !new_file,
                _ => false,
            },
            Self::Grok => {
                let tail = match parts.as_slice() {
                    ["global", rest @ ..] | ["workspaces", _, rest @ ..] => rest,
                    _ => return false,
                };
                matches!(tail, ["topics", _])
                    || (!new_file
                        && matches!(
                            tail,
                            ["MEMORY.md"] | ["topics" | "observations" | "archive", _, ..]
                        ))
            }
            _ => {
                matches!(parts.as_slice(), ["extensions", "ad_hoc", "notes", _])
                    || (!new_file
                        && matches!(
                            parts.as_slice(),
                            ["memory_summary.md" | "MEMORY.md" | "raw_memories.md"]
                                | ["skills" | "rollout_summaries", _, ..]
                        ))
            }
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Doc {
    pub store: Store,
    pub path: String,
    pub text: String,
    pub version: String,
    pub modified: u64,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Change {
    pub store: Store,
    pub path: String,
    pub text: String,
    pub version: String,
}

impl Change {
    pub fn validate(&self) -> Result<()> {
        if !self.store.allows(&self.path, self.version.is_empty()) {
            return Err("Недопустимый путь к записи памяти".into());
        }
        if self.text.len() > FILE_LIMIT || self.text.contains('\0') {
            return Err("Нужен текст UTF-8 без NUL размером до 4 МиБ".into());
        }
        Ok(())
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
pub struct Library {
    pub stores: Vec<Store>,
    pub roots: std::collections::BTreeMap<String, String>,
    pub docs: Vec<Doc>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Saved {
    pub doc: Doc,
    pub backup: Option<String>,
}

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
        for store in [Store::Codex, Store::CodexV2, Store::Grok, Store::Claude] {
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

    pub fn save(&self, change: Change) -> Result<Saved> {
        change.validate()?;
        let root = self.root(change.store);
        let new_file = change.version.is_empty();
        let mut dir = checked_dir(&root, false)?;
        let mut parts = change.path.split('/').peekable();
        while let Some(part) = parts.next() {
            if parts.peek().is_none() {
                break;
            }
            dir = checked_dir(&dir.join(part), new_file && change.store != Store::Claude)?;
        }
        let path = root.join(&change.path);
        let old = if new_file {
            None
        } else {
            let prior = read(&path).map_err(|_| CONFLICT)?;
            if hash(&prior) != change.version {
                return Err(CONFLICT.into());
            }
            Some(prior)
        };
        let mut text = change.text.replace("\r\n", "\n");
        if let Some(original) = &old {
            if original.windows(2).any(|s| s == b"\r\n") {
                text = text.replace('\n', "\r\n");
            }
            if original.starts_with(b"\xef\xbb\xbf") {
                text.insert(0, '\u{feff}');
            }
        }
        if text.len() > FILE_LIMIT {
            return Err("Размер файла с переводами строк превышает 4 МиБ".into());
        }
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
            let storage = checked_dir(&self.home.join(".mem-editor"), true)?;
            let dir = checked_dir(&storage.join("backups"), true)?;
            let mut backup = tempfile::Builder::new()
                .prefix(change.store.name())
                .suffix(".bak")
                .tempfile_in(dir)
                .map_err(message)?;
            backup.write_all(original).map_err(message)?;
            backup.as_file().sync_all().map_err(message)?;
            let (_, backup_path) = backup.keep().map_err(message)?;
            if read(&path).ok().as_ref() != Some(original) {
                return Err(CONFLICT.into());
            }
            tmp.persist(&path).map_err(message)?;
            Some(backup_path.to_string_lossy().to_string())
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

fn hash(bytes: &[u8]) -> String {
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
    let text = std::str::from_utf8(bytes).map_err(|_| "Нужна кодировка UTF-8")?;
    if text.contains('\0') {
        return Err("Двоичный файл".into());
    }
    let modified = fs::metadata(path)
        .and_then(|m| m.modified())
        .map_err(message)?
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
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
        if store == Store::Claude && m.is_dir() && rel == "CLAUDE.md" {
            continue;
        }
        if m.is_dir() && rel.matches('/').count() < 13 {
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
