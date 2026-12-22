//! Ядро редактора. Не зависит от Tauri, WebView и транспорта файлов.
mod catalog;
mod find;
pub use find::{find_in_draft, Matches};
mod markdown;
pub use catalog::{Catalog, Document, Page, Query};
pub use markdown::{format_text, preview, Edit, Format, Info};
use serde::{Deserialize, Serialize};

pub const FILE_LIMIT: usize = 4 * 1024 * 1024;
pub const TOTAL_LIMIT: usize = 32 * 1024 * 1024;
pub const COUNT_LIMIT: usize = 5000;
pub const CONFLICT: &str = "Файл изменился на диске. Скопируйте свой черновик и обновите список.";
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
    pub const ALL: [Store; 4] = [Store::Codex, Store::CodexV2, Store::Grok, Store::Claude];

    // Сразу пропускаем историю чатов, конфигурацию и каталоги без записей памяти.
    pub fn enter(self, rel: &str) -> bool {
        let parts: Vec<_> = rel.split('/').collect();
        if parts.len() >= 14 {
            return false;
        }
        match self {
            Self::Claude => matches!(
                parts.as_slice(),
                ["projects"] | ["projects", _] | ["projects", _, "memory", ..]
            ),
            Self::Grok => matches!(
                parts.as_slice(),
                ["global"]
                    | ["workspaces"]
                    | ["workspaces", _]
                    | ["global", "topics" | "observations" | "archive", ..]
                    | ["workspaces", _, "topics" | "observations" | "archive", ..]
            ),
            _ => matches!(
                parts.as_slice(),
                ["skills" | "rollout_summaries", ..]
                    | ["extensions"]
                    | ["extensions", "ad_hoc"]
                    | ["extensions", "ad_hoc", "notes"]
            ),
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::Codex => "memories",
            Self::CodexV2 => "memories_v2",
            Self::Grok => "memory-v2",
            Self::Claude => "claude",
        }
    }

    // Не показываем инструкции расширений, внутренние базы, историю чатов и репозитории.
    pub fn allows(self, path: &str, new_file: bool) -> bool {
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Doc {
    pub store: Store,
    pub path: String,
    pub text: String,
    pub version: String,
    pub modified: u64,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Change {
    #[serde(default)]
    pub backup: bool,
    pub store: Store,
    pub path: String,
    pub text: String,
    pub version: String,
}

// Удаление принимает только точную версию файла, без текста и произвольных абсолютных путей.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Removal {
    pub store: Store,
    pub path: String,
    pub version: String,
    #[serde(default)]
    pub backup: bool,
}

impl Removal {
    pub fn validate(&self) -> Result<()> {
        if self.version.is_empty() || !self.store.allows(&self.path, false) {
            return Err("Удалять можно только существующие Markdown-файлы памяти".into());
        }
        Ok(())
    }
}

impl Change {
    pub fn encode(&self, old: Option<&[u8]>) -> Result<String> {
        let mut text = self.text.replace("\r\n", "\n");
        if let Some(original) = old {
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
        Ok(text)
    }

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
