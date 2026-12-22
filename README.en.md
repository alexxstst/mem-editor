# Mem Editor

[Русский](README.md) · [English](README.en.md)

Read, search and edit the Markdown memories of **Codex, Claude Code and Grok Build**. The editor is written in Rust with a React and TypeScript interface hosted by Tauri 2. It runs locally on Windows and Linux and can also open a Linux home directory over SSH. The interface is available in English and Russian.

[Windows x64 ZIP](https://github.com/alexxstst/mem-editor/releases/latest/download/mem-editor-windows-x64.zip) · [Linux x64 tar.gz](https://github.com/alexxstst/mem-editor/releases/latest/download/mem-editor-linux-x64.tar.gz) · [Release notes and checksums](https://github.com/alexxstst/mem-editor/releases/latest)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/dark.png">
  <img src="assets/light.png" alt="Mem Editor with a fictional Atlas project">
</picture>

## Start the application

**Windows** — Extract the ZIP and open `mem-editor.exe`. WebView2 Runtime is required. If the application does not open, run `Dependencies.cmd` from the same directory.

**Linux** — Extract the archive using `tar -xzf mem-editor-linux-x64.tar.gz` and run `./mem-editor` in a graphical session. The x64 build was tested on Debian 12 with GTK 3, WebKitGTK 4.1 and OpenSSL 3.

The package icon in the lower left opens the dependency checker. Click **Install** to review missing packages and confirm installation. The same checks work before the first launch using the scripts in the archives.

| Run on | Check | Install missing packages |
| --- | --- | --- |
| Windows, PowerShell | `.\dependencies.ps1 -Check` | `.\dependencies.ps1 -Install` |
| Linux desktop | `sh dependencies.sh --check` | `sh dependencies.sh --install` |
| Remote Linux server | `sh dependencies.sh --server --check` | `sh dependencies.sh --server --install` |

Windows uses WinGet for WebView2 and Windows Capabilities for OpenSSH Client. Linux supports apt, dnf, pacman and zypper. Installation may require administrator approval. For a remote server, copy `dependencies.sh` from either archive to the server and run it there. Server mode looks for the SFTP executable or a readable `internal-sftp` configuration and can install a missing package. Configure SSH and SFTP access separately.

## Language and version

The version of the running client appears under **Mem Editor** in the top left. Click the gear in the lower left and select **English** or **Русский** under **Interface language** (Язык интерфейса). The interface and tray menu switch immediately. The app remembers the choice locally and leaves note content unchanged.

## Updates from GitHub

Click the **down arrow next to Mem Editor** to check the [latest stable release](https://github.com/alexxstst/mem-editor/releases/latest). If your version is current, you can continue working. When a newer version is available, the button downloads, verifies and installs it. Your draft stays open. Save your work and click **Restart** in the sidebar to use the new version. Until then, the running version stays under the app name and the installed version appears beside the restart button.

Automatic checks run on startup and every six hours. Background downloads install when you quit. Click the arrow to install sooner. To turn off automatic checks, clear **Update automatically from GitHub** in Settings. The arrow still works.

On Windows, if you have v0.7.1 or earlier, download the latest ZIP once, quit the editor and extract the archive. Earlier builds could incorrectly report that a packaged build was required. Linux builds support automatic updates from v0.6.0.

The program folder must be writable. The updater verifies the Ed25519 signature on the payload in `update.json` and the SHA-256 digest of the archive before replacing the local executable. It leaves notes, settings and remote machines untouched. Requests to GitHub over HTTPS include the application version in the User-Agent. Notes, file paths and saved servers stay private. Local editing works offline.

## System tray

The close button and **Alt+F4** offer **Minimize to tray** and **Quit**. Press **Esc** to return to the editor. Quitting with unsaved edits requires a separate confirmation.

The **−** button minimizes to the tray by default. To use the taskbar instead, open Settings and clear **Minimize to the tray with the “−” button**. **Ctrl+Shift+M** and **Minimize to tray** in Settings hide the window with your draft intact. Click the tray icon, select **Show Mem Editor** from its menu, or launch the program again to restore the window.

On Linux, use a panel with StatusNotifier support. If that panel is unavailable, **−** minimizes normally. An explicit request to hide in the tray keeps the window open.

## What you can edit

| Agent | Location |
| --- | --- |
| Codex | `$CODEX_HOME/memories/` and `$CODEX_HOME/memories_v2/`, with `~/.codex` as the default home |
| Claude Code | `~/.claude/projects/<id>/memory/` and `~/.claude/CLAUDE.md`. Respects `CLAUDE_CONFIG_DIR` locally |
| Grok Build | `~/.grok/memory-v2/global/` and `~/.grok/memory-v2/workspaces/<id>/` |

Use **All entries** to search the entire library or pick an agent and scope. Ctrl+K searches titles, paths and source text. Ctrl+F does the same while reading. Use the arrows above the document to move between visible matches. Expand **Grok metadata** to see a Grok observation’s metadata.

**Edit** opens the Markdown source, including metadata. Use Ctrl+B or Ctrl+I for formatting, **Preview** for preview and Ctrl+S to save. Use **+** to create a note or topic.

While editing or previewing a draft, click **Find** or press **Ctrl+F** to search the source, including unsaved edits. Select a word first to use it as the query. In the search field, Enter and Shift+Enter move between matches. F3 and Shift+F3 also work while the search bar is open. Esc closes the bar and returns to the editor with the current match selected.

Claude projects must already contain a memory file. Add a link to a new note in the project's `MEMORY.md` if needed. Project-level instruction files outside the Claude home and custom `autoMemoryDirectory` locations are not scanned. See [Claude Code memory](https://code.claude.com/docs/en/memory). Agents can regenerate summaries and indexes. For Codex corrections, prefer a note under `extensions/ad_hoc/notes/`. The editor does not modify internal databases or erase chat history. See [Codex memory](https://developers.openai.com/codex/memories/).

## Deleting notes and choosing backups

Open a saved document in reading mode. Click **Delete** (Delete) next to **Edit** (Edit), verify the computer, title and path, then click **Delete** again. Use **Cancel** or Esc to cancel. Deletion bypasses the recycle bin.

**Backups are off by default.** Check **Save a backup** (Keep a backup) before confirming deletion or saving an edit to keep the original file. The checkbox resets after each operation. The editor checks for external changes and stops if the document has changed or a requested backup cannot be created.

Requested backups are stored as plain files under `~/.mem-editor/backups/` on the machine that owns the document. They remain after restarting. Keep them private. After editing with a backup, **Restore to editor** reopens the previous text of the last saved document.

## Connect to a Linux host

Click **This computer** and pick one of three authentication methods. First verify the host fingerprint through a trusted channel and put the verified key in `~/.ssh/known_hosts`, for example via `ssh -p 22 user@server`.

- **OpenSSH** uses the system SSH client, SSH config aliases and ssh-agent in batch mode. Each operation runs a separate process.
- **Key** connects directly with the host address, username, port and a local private key file. Enter the key passphrase if required.
- **Password** connects directly with a username and password. The server must support SSH password authentication.

Direct connections use a Rust SSH client, default to port 22, and reuse the authenticated connection. SSH config and interactive MFA prompts are not supported in these two modes. All three modes use the [Rust SFTP client](src-tauri/src/remote.rs). No scripts run on the server. Replacing an existing document requires the OpenSSH `posix-rename@openssh.com` extension. If unavailable, the editor reports an error and keeps the original file intact. The editor reads documents into desktop memory for browsing and search. Backups remain on the host.

Remote sessions look for `.codex`, `.grok` and `.claude` under the SFTP starting directory. SFTP cannot read a remote shell’s `CODEX_HOME` or `CLAUDE_CONFIG_DIR`. The library scan timeout is three minutes.

Select a recent host to refill the connection form. Use the × button to forget it. The last 20 successful profiles are stored locally in `~/.mem-editor/servers.json`. Only the address, username, port, authentication method and optional key path are saved. Passwords, key passphrases and private key contents are excluded.

## Limits

The library accepts UTF-8 Markdown up to 4 MiB per file, 32 MiB total and 5,000 documents. Text over 350,000 characters is shown as source. Reading mode navigates the first 500 visible matches. Draft search navigates all matches and highlights up to 500 at a time. Mixed line endings are normalized to CRLF. Atomic replacement can affect custom file permissions. After a network interruption, preserve your draft and reload before retrying a save.

## Architecture

The [Cargo workspace](Cargo.toml) contains the [Rust editor library](crates/editor/src) and the [Tauri desktop application](src-tauri/src/main.rs). The library handles indexing, search, filters, sorting, new drafts, Claude metadata and Markdown formatting. Run `cargo test --locked -p mem-editor-core` to test it independently of the desktop runtime.

The application handles local files, SSH, conflict checks, backups and the system tray. The [React UI](src/App.tsx) receives excerpts and the selected document from the in-memory Rust index. React handles input, Markdown rendering, themes and keyboard shortcuts. [Storybook fixtures](storybook/mock.ts) simulate the native commands without accessing your files.

## Build and test

Install Node.js 24, npm, stable Rust and the [Tauri build prerequisites](https://v2.tauri.app/start/prerequisites/). On Linux, include the OpenSSL development headers. The desktop runtime installers above do not install development tools.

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
cargo test --locked --workspace
```

The [local Storybook](http://127.0.0.1:6006/?path=/story/mem-editor--light) uses fictional data and simulated SSH and package installation. Run optional SSH tests only in a fresh disposable Linux container with OpenSSH Server, SFTP, OpenSSL and Tauri build dependencies. Run `sh tests/ssh-fixture.sh` as root inside the container, then `cargo test -p mem-editor ssh_round_trip -- --ignored --test-threads=1`. The fixture creates a temporary user, keys and a loopback-only SSH server.

## Signing releases

Place the final `mem-editor-windows-x64.zip` and `mem-editor-linux-x64.tar.gz` under `release/v<version>/`. Run `node scripts/sign-update.mjs` on the maintainer’s trusted signing machine. Keep `~/.mem-editor-signing/ed25519.pem` outside the repository and maintain a secure backup. The script checks the key against `src-tauri/update.pub`. Attach the resulting `update.json`, both archives and `SHA256SUMS.txt` to the same `v<version>` release before marking it latest.
