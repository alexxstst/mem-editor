use crate::library::{Change, Result};
use serde::{de::DeserializeOwned, Deserialize};
use std::io::{Read, Write};
use std::process::{Command, Stdio};
use std::thread;
use std::time::Duration;
use wait_timeout::ChildExt;

pub(crate) const SCRIPT: &[u8] = include_bytes!("remote.py");
pub(crate) const OUTPUT_LIMIT: u64 = 80 * 1024 * 1024;

#[derive(Debug, Deserialize)]
pub struct Machine {
    pub host: String,
    pub port: Option<u16>,
}

#[derive(Deserialize)]
pub(crate) struct Reply<T> {
    pub result: Option<T>,
    pub error: Option<String>,
}

impl Machine {
    fn command(&self) -> Result<Command> {
        if self.host.is_empty()
            || self.host.starts_with('-')
            || self.host.len() > 320
            || !self
                .host
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"._-@:[%]".contains(&b))
            || self.port == Some(0)
        {
            return Err("Введите адрес вида user@server или алиас из SSH config".into());
        }
        let mut cmd = Command::new("ssh");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        cmd.arg("-T");
        for option in [
            "BatchMode=yes",
            "StrictHostKeyChecking=yes",
            "UpdateHostKeys=no",
            "ConnectTimeout=12",
            "ForwardAgent=no",
            "ForwardX11=no",
            "ClearAllForwardings=yes",
            "PermitLocalCommand=no",
            "ControlMaster=no",
            "ControlPath=none",
        ] {
            cmd.args(["-o", option]);
        }
        if let Some(port) = self.port {
            cmd.arg("-p").arg(port.to_string());
        }
        // В командную строку не попадают пути файлов и содержимое заметок.
        cmd.arg("--").arg(&self.host).arg(format!(
            "python3 -I -c 'import sys;exec(sys.stdin.buffer.read({}))'",
            SCRIPT.len()
        ));
        Ok(cmd)
    }

    pub fn request<T: DeserializeOwned>(&self, change: Option<&Change>) -> Result<T> {
        let mut payload = SCRIPT.to_vec();
        serde_json::to_writer(&mut payload, &change).map_err(|e| e.to_string())?;
        let mut child = self
            .command()?
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("Не удалось запустить OpenSSH · {e}"))?;
        let mut input = child.stdin.take().unwrap();
        let output = child.stdout.take().unwrap();
        let error = child.stderr.take().unwrap();
        // Читаем оба потока параллельно с отправкой, чтобы исключить блокировку канала.
        let writer = thread::spawn(move || input.write_all(&payload));
        let reader = thread::spawn(move || {
            let mut buf = Vec::new();
            output
                .take(OUTPUT_LIMIT + 1)
                .read_to_end(&mut buf)
                .map(|_| buf)
        });
        let errors = thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = error.take(8192).read_to_end(&mut buf);
            String::from_utf8_lossy(&buf).trim().to_owned()
        });
        let unconfirmed = if change.is_some() {
            " Результат записи неизвестен. Скопируйте черновик и перечитайте память."
        } else {
            ""
        };
        let Ok(Some(status)) = child.wait_timeout(Duration::from_secs(60)) else {
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!("SSH не ответил за 60 секунд.{unconfirmed}"));
        };
        let details = errors.join().unwrap_or_default();
        let sent = matches!(writer.join(), Ok(Ok(())));
        if !status.success() || !sent {
            return Err(format!("Ошибка SSH · {details}{unconfirmed}"));
        }
        let data = reader
            .join()
            .ok()
            .and_then(|r| r.ok())
            .filter(|v| v.len() as u64 <= OUTPUT_LIMIT)
            .ok_or_else(|| format!("Не удалось прочитать ответ SSH.{unconfirmed}"))?;
        let reply: Reply<T> = serde_json::from_slice(&data).map_err(|_| {
            format!("Ожидался JSON. Проверьте Python 3 и вывод оболочки SSH.{unconfirmed}")
        })?;
        reply.result.ok_or_else(|| {
            reply
                .error
                .unwrap_or_else(|| "Нет данных в ответе SSH".into())
        })
    }
}
