use crate::{preview, Change, Doc, Info, Library, Removal, Result, Store};
use chrono::{SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashSet};

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Query {
    pub filter: String,
    pub active_agent: String,
    pub scope: String,
    pub q: String,
    pub alpha: bool,
    pub favorites: HashSet<String>,
    pub selection: String,
    pub limit: usize,
}

#[derive(Clone, Debug, Serialize)]
struct Entry {
    id: String,
    agent: &'static str,
    kind: &'static str,
    scope: String,
    destination: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Document {
    #[serde(flatten)]
    entry: Entry,
    #[serde(flatten)]
    pub doc: Doc,
    pub info: Info,
}

#[derive(Debug, Serialize)]
struct Hit {
    modified: u64,
    #[serde(flatten)]
    entry: Entry,
    title: String,
    excerpt: String,
}

#[derive(Default, Debug, Serialize)]
pub struct Page {
    pub total: usize,
    pub counts: BTreeMap<String, usize>,
    pub scopes: BTreeSet<String>,
    pub destinations: Vec<String>,
    hits: Vec<Hit>,
    pub active: Option<Document>,
}

struct Indexed {
    entry: Entry,
    doc: Doc,
    info: Info,
    search: String,
    sort: String,
}

#[derive(Default)]
pub struct Catalog {
    stores: Vec<Store>,
    items: Vec<Indexed>,
}

fn kind(store: Store, path: &str) -> &'static str {
    if store == Store::Claude {
        return if path == "CLAUDE.md" {
            "instructions"
        } else if path.ends_with("/MEMORY.md") {
            "registry"
        } else {
            "notes"
        };
    }
    let parts: Vec<_> = path.split('/').collect();
    let tail = match parts.as_slice() {
        ["global", rest @ ..] | ["workspaces", _, rest @ ..] if store == Store::Grok => rest,
        _ => parts.as_slice(),
    };
    match tail {
        ["rollout_summaries", ..] => "sessions",
        ["extensions", "ad_hoc", "notes", ..] => "notes",
        ["skills", ..] => "skills",
        ["topics", ..] => "topics",
        ["observations", ..] => "observations",
        ["archive", ..] => "archive",
        ["memory_summary.md"] => "summary",
        ["MEMORY.md" | "raw_memories.md"] => "registry",
        _ => "other",
    }
}

fn base_dir(store: Store) -> Option<String> {
    match store {
        Store::Claude => None,
        Store::Grok => Some("memory-v2/global/topics".into()),
        _ => Some(format!("{}/extensions/ad_hoc/notes", store.name())),
    }
}

impl Indexed {
    fn new(doc: Doc) -> Self {
        let store = doc.store;
        let path = &doc.path;
        let id = format!("{}/{path}", store.name());
        let project = path.split('/').nth(1).unwrap_or_default();
        let (agent, scope, destination) = match store {
            Store::Claude if path.starts_with("projects/") => (
                "Claude",
                format!("claude/{project}"),
                Some(format!("claude/projects/{project}/memory")),
            ),
            Store::Claude => ("Claude", "claude".into(), None),
            Store::Grok if path.starts_with("workspaces/") => (
                "Grok",
                format!("grok/{project}"),
                Some(format!("memory-v2/workspaces/{project}/topics")),
            ),
            Store::Grok => ("Grok", "global".into(), base_dir(store)),
            _ => ("Codex", store.name().into(), base_dir(store)),
        };
        let info = preview(store, path, &doc.text);
        let sort = info.title.to_lowercase();
        let search = format!(
            "{}\n{}\n{}",
            id.to_lowercase(),
            sort,
            doc.text.to_lowercase()
        );
        let entry = Entry {
            id,
            agent,
            scope,
            destination,
            kind: kind(store, path),
        };
        Self {
            entry,
            doc,
            info,
            search,
            sort,
        }
    }

    fn document(&self) -> Document {
        Document {
            entry: self.entry.clone(),
            doc: self.doc.clone(),
            info: self.info.clone(),
        }
    }

    fn excerpt(&self, q: &str) -> String {
        let mut text = self.doc.text.as_str();
        if self.doc.store == Store::Claude && text.starts_with("---\n") {
            if let Some((_, body)) = text.split_once("\n---\n") {
                text = body.trim_start();
            }
        }
        if text.starts_with("# ") {
            text = text.split_once('\n').map_or("", |(_, body)| body);
        }
        // Показываем только короткий фрагмент, даже для многомегабайтного MEMORY.md.
        let description = self.info.description.as_deref().unwrap_or("");
        let source = if !q.is_empty() && !description.to_lowercase().contains(q) {
            let lower = text.to_lowercase();
            if let Some(pos) = lower.find(q) {
                let skip = lower[..pos].chars().count().saturating_sub(32);
                let mut out = String::from(if skip > 0 { "…" } else { "" });
                out.extend(text.chars().skip(skip).take(200));
                out
            } else if self.entry.id.to_lowercase().contains(q) {
                return self.entry.id.clone();
            } else {
                text.chars().take(360).collect()
            }
        } else {
            description
                .chars()
                .chain(std::iter::once(' '))
                .chain(text.chars())
                .take(360)
                .collect()
        };
        source
            .replace(['*', '#', '`', '>'], "")
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .chars()
            .take(200)
            .collect()
    }
}

impl Catalog {
    pub fn new(library: Library) -> Self {
        Self {
            stores: library.stores,
            items: library.docs.into_iter().map(Indexed::new).collect(),
        }
    }

    pub fn check_removal(&self, target: &Removal) -> Result<()> {
        target.validate()?;
        if !self.items.iter().any(|i| {
            i.doc.store == target.store
                && i.doc.path == target.path
                && i.doc.version == target.version
        }) {
            return Err("Запись отсутствует или изменилась. Обновите список.".into());
        }
        Ok(())
    }

    pub fn remove(&mut self, target: &Removal) {
        self.items
            .retain(|d| d.doc.store != target.store || d.doc.path != target.path);
    }

    pub fn update(&mut self, doc: Doc) {
        self.items
            .retain(|d| d.doc.store != doc.store || d.doc.path != doc.path);
        self.items.push(Indexed::new(doc));
    }

    fn destinations(&self) -> Vec<String> {
        let mut folders: Vec<String> = self.stores.iter().filter_map(|s| base_dir(*s)).collect();
        let defaults = folders.len();
        let extra: BTreeSet<_> = self
            .items
            .iter()
            .filter_map(|i| i.entry.destination.as_ref())
            .collect();
        for folder in extra {
            if !folders[..defaults].contains(folder) {
                folders.push(folder.clone());
            }
        }
        folders
    }

    pub fn search(&self, query: Query) -> Page {
        let mut page = Page {
            destinations: self.destinations(),
            ..Default::default()
        };
        let q = query.q.trim().to_lowercase();
        let mut found = Vec::new();
        page.counts.insert("all".into(), self.items.len());
        for item in &self.items {
            let e = &item.entry;
            let starred = query.favorites.contains(&e.id);
            if starred {
                *page.counts.entry("stars".into()).or_default() += 1;
            }
            *page.counts.entry(e.agent.into()).or_default() += 1;
            *page
                .counts
                .entry(format!("{}/{}", e.agent, e.kind))
                .or_default() += 1;
            page.scopes.insert(e.scope.clone());
            let matches = match query.filter.as_str() {
                "all" => true,
                "stars" => starred,
                f => f == e.agent || (f == e.kind && e.agent == query.active_agent),
            };
            if matches
                && (query.scope.is_empty() || query.scope == e.scope)
                && item.search.contains(&q)
            {
                found.push(item);
            }
        }
        found.sort_by(|a, b| {
            let by = if query.alpha {
                a.sort.cmp(&b.sort)
            } else {
                b.doc.modified.cmp(&a.doc.modified)
            };
            by.then_with(|| a.entry.id.cmp(&b.entry.id))
        });
        page.total = found.len();
        page.active = found
            .iter()
            .find(|i| i.entry.id == query.selection)
            .or_else(|| found.first())
            .map(|i| i.document());
        page.hits = found
            .into_iter()
            .take(query.limit.clamp(1, crate::COUNT_LIMIT))
            .map(|d| Hit {
                modified: d.doc.modified,
                entry: d.entry.clone(),
                title: d.info.title.chars().take(240).collect(),
                excerpt: d.excerpt(&q),
            })
            .collect();
        page
    }

    pub fn draft(&self, folder: &str, title: &str) -> Result<Document> {
        let title = title.trim();
        if title.is_empty() || title.chars().count() > 70 || title.chars().any(char::is_control) {
            return Err("Укажите заголовок длиной от 1 до 70 символов".into());
        }
        if !self.destinations().iter().any(|f| f == folder) {
            return Err("Недоступная папка заметок".into());
        }
        let (name, dir) = folder.split_once('/').ok_or("Недопустимый путь")?;
        let store = *self
            .stores
            .iter()
            .find(|s| s.name() == name)
            .ok_or("Хранилище недоступно")?;
        let now = Utc::now();
        let prefix = match store {
            Store::Codex | Store::CodexV2 => format!(
                "{}-",
                now.to_rfc3339_opts(SecondsFormat::Millis, true)
                    .replace([':', '.'], "-")
            ),
            _ => String::new(),
        };
        let safe = title.replace(['\\', '/', ':', '*', '?', '"', '<', '>', '|'], "-");
        let path = format!("{dir}/{prefix}{safe}.md");
        if self
            .items
            .iter()
            .any(|i| i.doc.store == store && i.doc.path.to_lowercase() == path.to_lowercase())
        {
            return Err("Такой файл уже есть".into());
        }
        let text = if store == Store::Claude {
            let value = serde_json::to_string(title).map_err(|e| e.to_string())?;
            format!("---\nname: {value}\ndescription: {value}\ntype: project\n---\n\n")
        } else {
            format!("# {title}\n\n")
        };
        let change = Change {
            backup: false,
            store,
            path,
            text,
            version: String::new(),
        };
        change.validate()?;
        Ok(Indexed::new(Doc {
            store,
            path: change.path,
            text: change.text,
            version: change.version,
            modified: now.timestamp_millis() as u64,
        })
        .document())
    }
}
