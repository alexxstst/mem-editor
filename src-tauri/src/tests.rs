use super::*;
use library::{Doc, Store};
use std::fs;
use tempfile::{tempdir, TempDir};

fn fixture() -> (TempDir, Roots) {
    let dir = tempdir().unwrap();
    let roots = Roots {
        home: dir.path().to_owned(),
        codex: dir.path().join(".codex"),
    };
    for path in [
        ".codex/memories/MEMORY.md",
        ".codex/memories_v2/memory_summary.md",
        ".codex/memories/skills/a/SKILL.md",
        ".codex/memories/rollout_summaries/one.md",
        ".grok/memory-v2/global/MEMORY.md",
        ".grok/memory-v2/workspaces/demo/topics/hello.md",
        ".grok/memory-v2/workspaces/demo/observations/_inbox/new.md",
        ".grok/memory-v2/global/archive/old/topic.md",
        ".codex/memories/.git/hidden.md",
        ".codex/memories/extensions/ad_hoc/instructions.md",
        ".codex/memories/state.sqlite",
        ".codex/sessions/log.md",
        ".grok/memory-v2/global/memory_state.sqlite",
    ] {
        let file = dir.path().join(path);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, b"\xef\xbb\xbf# Demo\r\nSample\r\n").unwrap();
    }
    (dir, roots)
}

fn change(doc: &Doc) -> Change {
    Change {
        store: doc.store,
        path: doc.path.clone(),
        text: "# Новая версия\n✓\n".into(),
        version: doc.version.clone(),
    }
}

#[test]
#[ignore = "Локальная диагностика только для чтения. Выводит количество записей без их содержимого"]
fn installed_stores_read_only() {
    let lib = Roots::local().unwrap().load();
    for store in &lib.stores {
        println!(
            "{:?}: {}",
            store,
            lib.docs.iter().filter(|d| d.store == *store).count()
        );
    }
    println!("Skipped: {}", lib.warnings.len());
}

#[test]
fn scans_both_agents_but_skips_internal_files() {
    let (_dir, roots) = fixture();
    let lib = roots.load();
    assert_eq!(lib.stores.len(), 3);
    assert_eq!(lib.roots.len(), 3);
    assert_eq!(lib.docs.len(), 8);
    assert!(lib.warnings.is_empty());
    assert!(lib.docs.iter().all(|d| d.text == "# Demo\nSample\n"));
}

#[test]
fn saves_original_bytes_preserves_bom_and_crlf_and_rejects_stale_version() {
    let (_dir, roots) = fixture();
    let doc = roots
        .load()
        .docs
        .into_iter()
        .find(|d| d.path == "MEMORY.md")
        .unwrap();
    let updated = roots.save(change(&doc)).unwrap();
    assert_eq!(
        fs::read(updated.backup.unwrap()).unwrap(),
        b"\xef\xbb\xbf# Demo\r\nSample\r\n"
    );
    assert_eq!(
        fs::read_to_string(roots.codex.join("memories/MEMORY.md")).unwrap(),
        "\u{feff}# Новая версия\r\n✓\r\n"
    );
    assert_ne!(doc.version, updated.doc.version);
    assert!(roots.save(change(&doc)).is_err());
    assert!(roots.load().docs.iter().any(|d| d.text == updated.doc.text));
}

#[test]
fn creates_only_notes_and_topics_without_clobbering() {
    let (_dir, roots) = fixture();
    for (store, path) in [
        (Store::Codex, "extensions/ad_hoc/notes/пример.md"),
        (Store::CodexV2, "extensions/ad_hoc/notes/new.md"),
        (Store::Grok, "global/topics/new.md"),
        (Store::Grok, "workspaces/demo/topics/new.md"),
    ] {
        let create = || Change {
            store,
            path: path.into(),
            text: "# Hello".into(),
            version: String::new(),
        };
        assert!(roots.save(create()).unwrap().backup.is_none());
        assert!(roots.save(create()).is_err());
    }
    assert_eq!(roots.load().docs.len(), 12);
}

#[test]
fn rejects_unsafe_destinations_and_binary_files() {
    let (_dir, roots) = fixture();
    for path in [
        "../secret.md",
        "C:/tmp.md",
        "extensions/ad_hoc/notes/../../outside.md",
        "extensions/ad_hoc/notes/.test.md",
        "extensions/ad_hoc/notes/a.md:bad.md",
        "extensions/ad_hoc/notes/a\\b.md",
        "extensions/ad_hoc/notes/a.toml",
        "MEMORY.md",
    ] {
        assert!(roots
            .save(Change {
                store: Store::Codex,
                path: path.into(),
                text: String::new(),
                version: String::new()
            })
            .is_err());
    }
    fs::write(roots.codex.join("memories/raw_memories.md"), b"\0binary").unwrap();
    assert_eq!(roots.load().warnings.len(), 1);
}

#[cfg(unix)]
#[test]
fn refuses_linked_directories_and_files() {
    use std::os::unix::fs::symlink;
    let (dir, roots) = fixture();
    let outside = dir.path().join("elsewhere");
    fs::create_dir(&outside).unwrap();
    fs::write(outside.join("secret.md"), "hidden").unwrap();
    symlink(&outside, roots.codex.join("memories_v2/extensions")).unwrap();
    symlink(
        outside.join("secret.md"),
        roots.codex.join("memories/raw_memories.md"),
    )
    .unwrap();
    assert_eq!(roots.load().docs.len(), 8);
    assert!(roots
        .save(Change {
            store: Store::CodexV2,
            path: "extensions/ad_hoc/notes/x.md".into(),
            text: String::new(),
            version: String::new()
        })
        .is_err());
}

#[test]
fn refuses_invalid_ssh_destinations() {
    for host in ["-V", "test host", "a/b", "a\nb", ""] {
        let m = Machine {
            host: host.into(),
            port: None,
        };
        let r: Result<Library> = m.request(None);
        assert!(r.unwrap_err().contains("адрес"));
    }
}

#[test]
#[ignore = "Только для одноразового локального Linux-контейнера из tests/ssh-fixture.sh"]
fn ssh_round_trip() {
    let remote = Machine {
        host: "mem-editor-local-fixture".into(),
        port: None,
    };
    let lib: Library = remote.request(None).unwrap();
    assert_eq!(lib.docs.len(), 3);
    for doc in lib.docs {
        assert_eq!(doc.text, "# Demo\n");
        let saved: Saved = remote.request(Some(&change(&doc))).unwrap();
        assert_eq!(saved.doc.text, "# Новая версия\n✓\n");
        assert!(saved.backup.is_some());
        let again: Result<Saved> = remote.request(Some(&change(&doc)));
        assert!(again.unwrap_err().contains("изменился"));
    }
    let note = Change {
        store: Store::Grok,
        path: "global/topics/Проверка.md".into(),
        version: String::new(),
        text: "# Тест".into(),
    };
    assert!(remote
        .request::<Saved>(Some(&note))
        .unwrap()
        .backup
        .is_none());
    assert!(remote.request::<Saved>(Some(&note)).is_err());
    let updated: Library = remote.request(None).unwrap();
    assert_eq!(updated.docs.len(), 4);
    assert_eq!(
        updated
            .docs
            .iter()
            .filter(|d| d.text == "# Новая версия\n✓\n")
            .count(),
        3
    );
}
