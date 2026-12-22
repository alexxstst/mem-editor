use mem_editor_core::{Catalog, Doc, Library, Query, Store};

fn doc(store: Store, path: &str, text: &str, modified: u64) -> Doc {
    Doc {
        store,
        path: path.into(),
        text: text.into(),
        version: "demo".into(),
        modified,
    }
}

fn index() -> Catalog {
    Catalog::new(Library {
        stores: Store::ALL.to_vec(),
        docs: vec![
            doc(Store::Codex, "MEMORY.md", "# Реестр\n\nКАРТЫ\n", 10),
            doc(
                Store::CodexV2,
                "extensions/ad_hoc/notes/maps.md",
                "# Атлас\n\nСписок",
                3,
            ),
            doc(
                Store::Claude,
                "projects/atlas/memory/news.md",
                "---\nname: Новый выпуск\ntype: project\n---\n\nДобавили карты.",
                7,
            ),
            doc(
                Store::Grok,
                "workspaces/global/topics/trip.md",
                "# План\n\nПоездка",
                20,
            ),
            doc(Store::Grok, "global/MEMORY.md", "# Индекс", 1),
        ],
        ..Default::default()
    })
}

fn query(q: &str) -> Query {
    Query {
        q: q.into(),
        filter: "all".into(),
        limit: 80,
        ..Default::default()
    }
}

#[test]
fn searches_unicode_path_and_title_without_sending_the_library() {
    let c = index();
    let page = c.search(Query {
        limit: 1,
        ..query("  карты ")
    });
    assert_eq!(page.total, 2);
    let response = serde_json::to_value(&page).unwrap();
    assert_eq!(response["active"]["path"], "MEMORY.md");
    assert_eq!(response["active"]["info"]["title"], "Реестр");
    assert_eq!(response["hits"].as_array().unwrap().len(), 1);
    assert!(response["hits"][0].get("text").is_none());
    assert_eq!(c.search(query("MEMORIES_V2/")).total, 1);
    assert_eq!(c.search(query("Новый выпуск")).total, 1);
    assert_eq!(c.search(query("[.*?")).total, 0);
}

#[test]
fn filters_by_project_agent_kind_and_favorites() {
    let c = index();
    let search = |f: &str, agent: &str, scope: &str| {
        c.search(Query {
            filter: f.into(),
            active_agent: agent.into(),
            scope: scope.into(),
            favorites: ["memories/MEMORY.md".into()].into(),
            ..query("")
        })
    };
    let grok = search("Grok", "", "global");
    assert_eq!(grok.total, 1);
    assert_eq!(grok.counts["Grok"], 2);
    assert_eq!(search("topics", "Grok", "grok/global").total, 1);
    assert_eq!(search("stars", "", "").total, 1);
    assert_eq!(search("registry", "Codex", "").total, 1);
    assert_eq!(search("notes", "Claude", "claude/atlas").total, 1);
    assert_eq!(search("notes", "Claude", "memories_v2").total, 0);
}

#[test]
fn sorts_selects_and_reindexes_a_saved_note() {
    let mut c = index();
    let first = c
        .search(Query {
            alpha: true,
            ..query("")
        })
        .active
        .unwrap();
    assert_eq!(first.info.title, "Атлас");
    let selection = "memories/MEMORY.md".to_string();
    let mut edited = c
        .search(Query {
            selection,
            ..query("")
        })
        .active
        .unwrap()
        .doc;
    edited.text = "# Море\n\nНа юг".into();
    edited.modified = 50;
    c.update(edited);
    let page = c.search(query(""));
    assert_eq!(page.total, 5);
    assert_eq!(page.active.unwrap().info.title, "Море");
    assert_eq!(c.search(query("КАРТЫ")).total, 1);
    assert_eq!(c.search(query("юг")).total, 1);
}

#[test]
fn creates_only_valid_agent_drafts() {
    let c = index();
    let project = "claude/projects/atlas/memory";
    let draft = c.draft(project, "Тест: \"проект\"").unwrap();
    assert_eq!(draft.info.title, "Тест: \"проект\"");
    assert_eq!(draft.info.category.as_deref(), Some("project"));
    assert!(draft.doc.version.is_empty());
    assert!(c.draft(project, "NEWS").is_err());
    assert!(c.draft(project, "MEMORY").is_err());
    assert!(c.draft(project, ".hidden").is_err());
    assert!(c.draft("claude/projects/other/memory", "A").is_err());
    let codex = c
        .draft("memories/extensions/ad_hoc/notes", "Часть 1/2")
        .unwrap();
    assert!(codex.doc.path.ends_with("-Часть 1-2.md"));
    assert_eq!(codex.doc.text, "# Часть 1/2\n\n");
    let grok = c.draft("memory-v2/global/topics", "Планы").unwrap();
    assert_eq!(grok.doc.path, "global/topics/Планы.md");
}

#[test]
fn grok_observation_keeps_its_source_and_shows_the_title_once() {
    let source="---\nschema_version: 2\ntype: user\ntopic_hint: \"Заметки 🐾\"\nkeywords: [\"проект\"]\n---\n\n# Настроить размер текста\n\nОписание";
    let c = Catalog::new(Library {
        stores: vec![Store::Grok],
        docs: vec![doc(Store::Grok, "global/observations/note.md", source, 1)],
        ..Default::default()
    });
    let page = c.search(query("schema_version"));
    assert_eq!(page.total, 1);
    let response = serde_json::to_value(&page).unwrap();
    assert_eq!(response["hits"][0]["excerpt"], "Описание");
    let active = page.active.unwrap();
    assert_eq!(active.doc.text, source);
    assert_eq!(active.info.title, "Настроить размер текста");
    assert_eq!(active.info.topic.as_deref(), Some("Заметки 🐾"));
    assert_eq!(
        active.info.header_end,
        source.split('#').next().unwrap().encode_utf16().count()
    );
    assert_eq!(
        active.info.body_start,
        source.encode_utf16().count() - "Описание".encode_utf16().count()
    );
    for text in [
        "---\nОписание\n---\n\nОбычный текст",
        "---\nschema_version: 2\nНе закрыто",
    ] {
        let info = mem_editor_core::preview(Store::Grok, "note.md", text);
        assert_eq!((info.header_end, info.body_start), (0, 0));
    }
}
