use super::*;
use library::{Doc, Store};
use std::fs;
use tempfile::{tempdir, TempDir};

fn fixture() -> (TempDir, Roots) {
    let dir = tempdir().unwrap();
    let roots = Roots {
        home: dir.path().to_owned(),
        codex: dir.path().join(".codex"),
        claude: dir.path().join(".claude"),
    };
    for path in [
        ".claude/CLAUDE.md",
        ".claude/projects/example/memory/MEMORY.md",
        ".claude/projects/example/memory/notes.md",
        ".claude/projects/example/memory/sub/more.md",
        ".claude/projects/example/sessions/ignored.md",
        ".claude/projects/example/ignored.md",
        ".claude/skills/ignored.md",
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
    assert_eq!(lib.stores.len(), 4);
    assert_eq!(lib.roots.len(), 4);
    assert_eq!(lib.docs.len(), 12);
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
    assert_eq!(roots.load().docs.len(), 16);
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
    assert_eq!(roots.load().docs.len(), 12);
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
        let r = m.command();
        assert!(r.unwrap_err().contains("адрес"));
    }
}

#[tokio::test]
#[ignore = "Только для одноразового локального Linux-контейнера из tests/ssh-fixture.sh"]
async fn ssh_round_trip() {
    assert!(std::path::Path::new("/.dockerenv").exists());
    let remote = Machine {
        host: "mem-editor-local-fixture".into(),
        port: None,
    };
    let remote = remote.sftp().await.unwrap();
    let lib = remote.load().await.unwrap();
    assert_eq!(lib.docs.len(), 4);
    for doc in lib.docs.into_iter().filter(|d| d.store != Store::Claude) {
        assert_eq!(doc.text, "# Demo\n");
        let saved: Saved = remote.save(&change(&doc)).await.unwrap();
        assert_eq!(saved.doc.text, "# Новая версия\n✓\n");
        let backup = saved.backup.unwrap();
        assert_eq!(fs::read(&backup).unwrap(), b"\xef\xbb\xbf# Demo\r\n");
        let target = std::path::Path::new(&lib.roots[doc.store.name()]).join(&doc.path);
        assert!(fs::read(target).unwrap().starts_with(b"\xef\xbb\xbf# "));
        let again: Result<Saved> = remote.save(&change(&doc)).await;
        assert!(again.unwrap_err().contains("изменился"));
    }
    let note = Change {
        store: Store::Grok,
        path: "global/topics/Проверка.md".into(),
        version: String::new(),
        text: "# Тест".into(),
    };
    assert!(remote.save(&note).await.unwrap().backup.is_none());
    assert!(remote.save(&note).await.is_err());
    let blocked = Change {
        path: "global/topics/linked.md".into(),
        ..note
    };
    assert!(remote.save(&blocked).await.is_err());
    let updated: Library = remote.load().await.unwrap();
    assert_eq!(updated.docs.len(), 5);
    assert_eq!(
        updated
            .docs
            .iter()
            .filter(|d| d.text == "# Новая версия\n✓\n")
            .count(),
        3
    );
}

#[test]
fn edits_claude_without_touching_other_project_files() {
    let (dir, roots) = fixture();
    let mut list = roots.load().docs;
    list.retain(|d| d.store == Store::Claude);
    assert_eq!(list.len(), 4);
    let doc = list.iter().find(|d| d.path.ends_with("/notes.md")).unwrap();
    let saved = roots.save(change(doc)).unwrap();
    assert!(saved.backup.is_some());
    let new_note = |path: &str| Change {
        store: Store::Claude,
        path: path.into(),
        text: "# Test".into(),
        version: String::new(),
    };
    assert!(roots
        .save(new_note("projects/example/memory/new.md"))
        .is_ok());
    for path in [
        "projects/example/new.md",
        "projects/example/memory/MEMORY.md",
        "projects/example/sessions/new.md",
        "projects/unknown/memory/new.md",
        "CLAUDE.md",
    ] {
        assert!(roots.save(new_note(path)).is_err());
    }
    assert!(dir
        .path()
        .join(".claude/projects/example/memory/new.md")
        .is_file());
    assert_eq!(
        fs::read(dir.path().join(".claude/projects/example/ignored.md")).unwrap(),
        b"\xef\xbb\xbf# Demo\r\nSample\r\n"
    );
}

#[test]
fn history_contains_public_fields_only() {
    use connections::{history, Auth, Profile};
    let temp = tempdir().unwrap();
    let home = temp.path();
    let mut p = Profile {
        host: "demo@localhost".into(),
        port: None,
        auth: Auth::Password,
        key_path: None,
    };
    history(home, Some((&p, true))).unwrap();
    p.auth = Auth::Key;
    p.key_path = Some(home.join("id_ed25519"));
    history(home, Some((&p, true))).unwrap();
    assert_eq!(history(home, None).unwrap(), vec![p.clone()]);
    let value: serde_json::Value =
        serde_json::from_slice(&fs::read(home.join(".mem-editor/servers.json")).unwrap()).unwrap();
    let fields = value[0].as_object().unwrap();
    assert!(fields
        .keys()
        .all(|k| matches!(k.as_str(), "host" | "port" | "auth" | "keyPath")));
    assert!(history(home, Some((&p, false))).unwrap().is_empty());
}

#[test]
#[ignore = "Для изолированного Linux-контейнера из tests/ssh-fixture.sh"]
fn native_ssh_round_trip() {
    use connections::{Auth, Direct, Profile};
    use zeroize::Zeroizing;
    assert!(std::path::Path::new("/.dockerenv").exists());
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap()
        .block_on(async {
            let home = std::path::Path::new("/root/.ssh");
            let known = home.join("known_hosts");
            let mut p = Profile {
                host: "memfixture@127.0.0.1".into(),
                port: Some(2222),
                auth: Auth::Password,
                key_path: None,
            };
            let rejected = Direct::connect(
                p.clone(),
                Zeroizing::new(String::new()),
                home.join("empty-known-hosts"),
            )
            .await;
            assert!(matches!(rejected, Err(msg) if msg.contains("known_hosts")));
            for (auth, name) in [
                (Auth::Password, "fixture-password"),
                (Auth::Key, "fixture-passphrase"),
            ] {
                p.auth = auth;
                if p.auth == Auth::Key {
                    p.key_path = Some(home.join("encrypted"))
                }
                let secret = Zeroizing::new(
                    fs::read_to_string(home.join(name))
                        .unwrap()
                        .trim()
                        .to_owned(),
                );
                let session = Direct::connect(p.clone(), secret, known.clone())
                    .await
                    .unwrap();
                let lib = session.sftp().await.unwrap().load().await.unwrap();
                let doc = lib.docs.iter().find(|d| d.store == Store::Claude).unwrap();
                assert_eq!(doc.path, "projects/demo/memory/note.md");
                let mut edit = change(doc);
                edit.text = format!("# Проверка {:?}\n", p.auth);
                let saved: Saved = session.sftp().await.unwrap().save(&edit).await.unwrap();
                assert_eq!(saved.doc.text, edit.text);
                assert!(saved.backup.is_some());
                let updated: Library = session.sftp().await.unwrap().load().await.unwrap();
                assert!(updated.docs.iter().any(|d| d.text == edit.text));
            }
        })
}
