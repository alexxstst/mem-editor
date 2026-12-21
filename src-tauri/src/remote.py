"""Одноразовый обработчик в домашнем каталоге пользователя Linux. Протокол — JSON через SSH."""

import hashlib
import json
import os
from pathlib import Path
import stat
import sys
import tempfile

HOME = Path.home()
CODEX = Path(os.environ.get("CODEX_HOME") or HOME / ".codex")
ROOTS = {
    "memories": CODEX / "memories",
    "memories_v2": CODEX / "memories_v2",
    "memory-v2": HOME / ".grok/memory-v2",
    "claude": Path(os.environ.get("CLAUDE_CONFIG_DIR") or HOME / ".claude"),
}
LIMIT = 4 * 1024 * 1024
CONFLICT = "Файл изменился на диске. Скопируйте свой черновик и обновите список."


def allowed(store, path, create=False):
    parts = path.split("/")
    if len(parts) > 14 or not path.endswith(".md"):
        return False
    if any(not p or p.startswith(".") or p.endswith((" ", "."))
           or any(c in '\\:*?"<>|' or ord(c) < 32 for c in p) for p in parts):
        return False
    if store == "claude":
        if path == "CLAUDE.md":
            return not create
        return (len(parts) >= 4 and parts[0] == "projects" and parts[2] == "memory"
                and (not create or (len(parts) == 4 and parts[3].lower() != "memory.md")))
    if store == "memory-v2":
        if parts[0] == "global":
            tail = parts[1:]
        elif parts[0] == "workspaces" and len(parts) >= 3:
            tail = parts[2:]
        else:
            return False
        if not tail:
            return False
        if len(tail) == 2 and tail[0] == "topics":
            return True
        return not create and (tail == ["MEMORY.md"] or (
            len(tail) >= 2 and tail[0] in ("topics", "observations", "archive")))
    if len(parts) == 4 and parts[:3] == ["extensions", "ad_hoc", "notes"]:
        return True
    return not create and (path in ("MEMORY.md", "raw_memories.md", "memory_summary.md")
                           or (len(parts) >= 2 and parts[0] in ("skills", "rollout_summaries")))


def checked_dir(path, create=False):
    if create:
        path.mkdir(mode=0o700, exist_ok=True)
    if not stat.S_ISDIR(path.lstat().st_mode):
        raise ValueError("Недопустимый каталог или ссылка")
    return path


def read(path):
    if not stat.S_ISREG(path.lstat().st_mode):
        raise ValueError("Ожидался обычный файл")
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW), "rb") as f:
        data = f.read(LIMIT + 1)
    if len(data) > LIMIT or b"\0" in data:
        raise ValueError("Ожидался текст до 4 МиБ")
    return data


def document(store, rel, raw):
    return dict(store=store, path=rel, version=hashlib.sha256(raw).hexdigest(),
                text=raw.decode("utf-8-sig").replace("\r\n", "\n"),
                modified=(ROOTS[store] / rel).stat().st_mtime_ns // 1000000)


def load():
    docs, warnings, stores = [], [], []
    total = 0
    for store, root in ROOTS.items():
        try:
            checked_dir(root)
        except FileNotFoundError:
            continue
        except (OSError, ValueError) as e:
            warnings.append(str(e))
            continue
        stores.append(store)
        for folder, dirs, files in os.walk(root, onerror=lambda e: warnings.append(str(e))):
            depth = len(Path(folder).relative_to(root).parts)
            dirs[:] = [d for d in dirs if not d.startswith(".") and depth < 13]
            if store == "claude":
                if depth == 0:
                    dirs[:] = [d for d in dirs if d == "projects"]
                    files = [f for f in files if f == "CLAUDE.md"]
                elif depth < 3:
                    if depth == 2:
                        dirs[:] = [d for d in dirs if d == "memory"]
                    continue
            for name in files:
                path = Path(folder) / name
                rel = path.relative_to(root).as_posix()
                if not allowed(store, rel) or path.is_symlink():
                    continue
                try:
                    if len(docs) >= 5000 or total + path.stat().st_size > 32 * 1024 * 1024:
                        raise ValueError("Лимит 5000 файлов или 32 МиБ")
                    raw = read(path)
                    docs.append(document(store, rel, raw))
                    total += len(raw)
                except (OSError, ValueError) as e:
                    warnings.append(f"{rel} · {e}")
    return dict(stores=stores, docs=docs, warnings=warnings, roots={s: str(ROOTS[s]) for s in stores})


def write_temp(directory, data, prefix=".mem-", suffix="", mode=0o600):
    fd, filename = tempfile.mkstemp(dir=directory, prefix=prefix, suffix=suffix)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fchmod(stream.fileno(), mode & 0o777)
            os.fsync(stream.fileno())
        return filename
    except Exception:
        os.unlink(filename)
        raise


def save(change):
    store, rel = change["store"], change["path"]
    create = not change["version"]
    if store not in ROOTS or not allowed(store, rel, create):
        raise ValueError("Недопустимый путь к записи памяти")
    parent = checked_dir(ROOTS[store])
    for part in rel.split("/")[:-1]:
        parent = checked_dir(parent / part, create and store != "claude")
    path = ROOTS[store] / rel
    raw = change["text"].replace("\r\n", "\n").encode("utf-8")
    backup = None
    mode = 0o600
    if not create:
        old = read(path)
        if hashlib.sha256(old).hexdigest() != change["version"]:
            raise ValueError(CONFLICT)
        mode = path.lstat().st_mode
        if not mode & 0o222:
            raise ValueError("Файл доступен только для чтения")
        if b"\r\n" in old:
            raw = raw.replace(b"\n", b"\r\n")
        if old.startswith(b"\xef\xbb\xbf"):
            raw = b"\xef\xbb\xbf" + raw
    if len(raw) > LIMIT or b"\0" in raw:
        raise ValueError("Ожидался текст до 4 МиБ")
    tmp = write_temp(parent, raw, mode=mode)
    try:
        if create:
            os.link(tmp, path)
        else:
            base = checked_dir(HOME / ".mem-editor", True)
            backups = checked_dir(base / "backups", True)
            backup = write_temp(backups, old, store, ".bak")
            if read(path) != old:
                raise ValueError(CONFLICT)
            os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)
    return dict(doc=document(store, rel, raw), backup=backup)


if __name__ == "__main__":
    try:
        change = json.load(sys.stdin.buffer)
        response = dict(result=load() if change is None else save(change))
    except (ValueError, KeyError, OSError) as exc:
        response = dict(error=str(exc))
    sys.stdout.buffer.write(json.dumps(response, ensure_ascii=False).encode("utf-8"))
