# Mem Editor

[Русский](README.md) · [English](README.en.md)

Read, search and edit the Markdown memories of **Codex, Claude Code and Grok Build**. This Tauri 2 desktop application uses Rust, React and TypeScript. It runs locally on Windows and Linux and can also open a Linux home directory over SSH. The current interface is in Russian.

[Windows x64 ZIP](https://github.com/alexxstst/mem-editor/releases/latest/download/mem-editor-windows-x64.zip) · [Linux x64 tar.gz](https://github.com/alexxstst/mem-editor/releases/latest/download/mem-editor-linux-x64.tar.gz) · [Release notes and checksums](https://github.com/alexxstst/mem-editor/releases/latest)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/dark.png">
  <img src="assets/light.png" alt="Mem Editor with a fictional Atlas project">
</picture>

## Start the application

**Windows** — Extract the ZIP and open `mem-editor.exe`. WebView2 Runtime is required. If the application does not open, run `Dependencies.cmd` from the same directory.

**Linux** — Extract the archive using `tar -xzf mem-editor-linux-x64.tar.gz` and run `./mem-editor` in a graphical session. The x64 build was tested on Debian 12 with GTK 3 and WebKitGTK 4.1.

The package icon in the lower left opens the dependency checker. Click **Установить** to review missing packages and confirm installation. The same checks work before the first launch using the scripts in the archives.

| Run on | Check | Install missing packages |
| --- | --- | --- |
| Windows, PowerShell | `.\dependencies.ps1 -Check` | `.\dependencies.ps1 -Install` |
| Linux desktop | `sh dependencies.sh --check` | `sh dependencies.sh --install` |
| Remote Linux server | `sh dependencies.sh --server --check` | `sh dependencies.sh --server --install` |

Windows uses WinGet for WebView2 and Windows Capabilities for OpenSSH Client. Linux supports apt, dnf, pacman and zypper. Installation may require administrator approval. For a remote server, copy `dependencies.sh` from either archive to the server and run it there. Server mode checks Python 3.8+ only. SSH access must already be configured.

## System tray

Click the down arrow next to **Mem Editor**, or press **Ctrl+Shift+M** in the editor. The window hides with your draft intact. Click the tray icon, select **Показать Mem Editor** from the tray menu, or launch the program again to restore the window.

By default, the close button exits the application. Open **? → Настройки и справка** and enable **Сворачивать в трей при закрытии окна** to hide the window on close instead. This setting persists locally. Choose **Выйти** from the tray menu or **Выйти из приложения** in settings to quit. The editor asks before discarding unsaved changes.

On Linux, use a panel with StatusNotifier support. If the panel is unavailable, the window stays open and close-to-tray is turned off.

## What you can edit

| Agent | Location |
| --- | --- |
| Codex | `$CODEX_HOME/memories/` and `$CODEX_HOME/memories_v2/`, with `~/.codex` as the default home |
| Claude Code | `~/.claude/projects/<id>/memory/` and `~/.claude/CLAUDE.md`. Respects `CLAUDE_CONFIG_DIR` |
| Grok Build | `~/.grok/memory-v2/global/` and `~/.grok/memory-v2/workspaces/<id>/` |

Use **Все записи** to search the entire library or pick an agent and scope. Ctrl+K or Ctrl+F searches titles, paths and source text. Use the arrows above the document to move between visible matches. **Изменить** opens the Markdown source, including Claude note metadata. Use Ctrl+B or Ctrl+I for formatting, **Предпросмотр** for preview and Ctrl+S to save. Esc cancels an edit or clears the search. Use **+** to create a note or topic.

Claude projects must already contain a memory file. Add a link to a new note in the project's `MEMORY.md` if needed. Project-level instruction files outside the Claude home and custom `autoMemoryDirectory` locations are not scanned. See [Claude Code memory](https://code.claude.com/docs/en/memory). Agents can regenerate summaries and indexes. For Codex corrections, prefer a note under `extensions/ad_hoc/notes/`. The editor does not modify internal databases or erase chat history. See [Codex memory](https://developers.openai.com/codex/memories/).

Before replacing a file, Mem Editor checks for external changes and writes a backup under `~/.mem-editor/backups/` on the machine that owns the file. **Вернуть в редактор** reopens the previous text of the last saved document in the editor. Backups are plain files and remain after restarting. Keep them private. If a conflict occurs, copy the draft before refreshing.

## Connect to a Linux host

Click **Этот компьютер** and pick one of three authentication methods. First verify the host fingerprint through a trusted channel and put the verified key in `~/.ssh/known_hosts`, for example via `ssh -p 22 user@server`.

- **OpenSSH** uses the system SSH client, SSH config aliases and ssh-agent in batch mode. Each operation runs a separate process.
- **Ключ** connects directly with the host address, username, port and a local private key file. Enter the key passphrase if required.
- **Пароль** connects directly with a username and password. The server must support SSH password authentication.

Direct connections use a Rust SSH client, default to port 22, and reuse the authenticated connection. SSH config and interactive MFA prompts are not supported in these two modes. A [Python helper](src-tauri/src/remote.py) runs on the remote host over standard input. No remote service is installed. Memory files are transferred to the desktop for browsing and search. Backups remain on the host.

Select a recent host to refill the connection form. Use the × button to forget it. The last 20 successful profiles are stored locally in `~/.mem-editor/servers.json`. Only the address, username, port, authentication method and optional key path are saved. Passwords, key passphrases and private key contents are excluded.

## Limits

The library accepts UTF-8 Markdown up to 4 MiB per file, 32 MiB total and 5,000 documents. Text over 350,000 characters is shown as source. Navigation highlights up to 500 matches per document. Mixed line endings are normalized to CRLF. Atomic replacement can affect custom file permissions. After a network interruption, preserve your draft and reload before retrying a save.

## Build and test

Install Node.js 24, npm, stable Rust and the [Tauri build prerequisites](https://v2.tauri.app/start/prerequisites/). The desktop runtime installers above do not install development tools.

```sh
npm ci
npm run desktop
npm run package
```

The executable is written to `src-tauri/target/release/`. The UI and fonts are bundled.

```sh
npm run storybook
npm run build-storybook
npx playwright install chromium
npm test
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

The [local Storybook](http://127.0.0.1:6006/?path=/story/mem-editor--light) uses fictional data and simulated SSH and package installation. Run optional SSH tests only in a fresh disposable Linux container with OpenSSH Server, Python, OpenSSL and Tauri build dependencies. Run `sh tests/ssh-fixture.sh` as root inside the container, then `cargo test --manifest-path src-tauri/Cargo.toml ssh_round_trip -- --ignored --test-threads=1`. The fixture creates a temporary user, keys and a loopback-only SSH server.
