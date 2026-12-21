use crate::library::Result;
use crate::remote::Remote;
use serde::Deserialize;
use std::process::Stdio;
use tokio::io::AsyncReadExt;
use tokio::process::Command;

#[derive(Debug, Deserialize)]
pub struct Machine {
    pub host: String,
    pub port: Option<u16>,
}

impl Machine {
    pub(crate) fn command(&self) -> Result<Command> {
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

        cmd.arg("-s").arg("--").arg(&self.host).arg("sftp");
        Ok(cmd)
    }

    pub async fn sftp(&self) -> Result<Remote> {
        let mut child = self
            .command()?
            .kill_on_drop(true)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("Не удалось запустить OpenSSH · {e}"))?;
        let io = tokio::io::join(child.stdout.take().unwrap(), child.stdin.take().unwrap());
        let stderr = child.stderr.take().unwrap();
        let details = tokio::spawn(async move {
            let mut buf = Vec::new();
            let _ = stderr.take(8192).read_to_end(&mut buf).await;
            String::from_utf8_lossy(&buf).trim().to_owned()
        });
        match Remote::connect(io, Some(child)).await {
            Ok(session) => Ok(session),
            Err(error) => Err(format!("{error} · {}", details.await.unwrap_or_default())),
        }
    }
}
