use crate::library::{Change, Library, Removal, Result, Roots, Saved};
use crate::remote::Remote;
use crate::ssh::Machine;
use russh::{
    client,
    keys::{self, PrivateKeyWithHashAlg, PublicKeyOrCertificate},
};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Mutex;
use tokio::time::timeout;
use zeroize::Zeroizing;

#[derive(Clone, PartialEq, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Auth {
    #[default]
    Auto,
    Key,
    Password,
}

// Только эти поля могут попасть в список посещённых серверов.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Profile {
    pub host: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub port: Option<u16>,
    #[serde(default)]
    pub auth: Auth,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key_path: Option<PathBuf>,
}

impl Profile {
    fn validate(&self) -> Result<()> {
        if self.host.is_empty()
            || self.host.len() > 320
            || self.host.starts_with('-')
            || self
                .host
                .chars()
                .any(|c| !c.is_ascii_alphanumeric() && !"._-@:[%]".contains(c))
            || self.host.matches('@').count() > 1
            || self.port == Some(0)
        {
            return Err("Проверьте адрес и порт SSH".into());
        }
        let (login, host) = self
            .host
            .split_once('@')
            .unwrap_or(("", self.host.as_str()));
        if host.is_empty()
            || host.starts_with('-')
            || (login.is_empty() && (self.auth != Auth::Auto || self.host.contains('@')))
        {
            return Err("Укажите логин и адрес сервера".into());
        }
        if self.auth == Auth::Key {
            let path = self
                .key_path
                .as_ref()
                .ok_or("Выберите файл закрытого ключа")?;
            if !path.is_absolute() {
                return Err("Укажите полный путь к файлу ключа".into());
            }
        } else if self.key_path.is_some() {
            return Err("Лишний путь к ключу".into());
        }
        Ok(())
    }

    fn system(&self) -> Machine {
        Machine {
            host: self.host.clone(),
            port: self.port,
        }
    }
}

pub fn history(home: &Path, update: Option<(&Profile, bool)>) -> Result<Vec<Profile>> {
    let dir = home.join(".mem-editor");
    let file = dir.join("servers.json");
    let mut list: Vec<Profile> = match std::fs::read(&file) {
        Ok(data) => {
            serde_json::from_slice(&data).map_err(|_| "Не удалось прочитать servers.json")?
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => vec![],
        Err(e) => return Err(e.to_string()),
    };
    if let Some((profile, remember)) = update {
        profile.validate()?;
        list.retain(|p| {
            p.host != profile.host || p.port.unwrap_or(22) != profile.port.unwrap_or(22)
        });
        if remember {
            list.insert(0, profile.clone());
            list.truncate(20);
        }
        crate::library::checked_dir(&dir, true)?;
        let mut tmp = tempfile::NamedTempFile::new_in(&dir).map_err(|e| e.to_string())?;
        serde_json::to_writer_pretty(&mut tmp, &list).map_err(|e| e.to_string())?;
        tmp.as_file().sync_all().map_err(|e| e.to_string())?;
        tmp.persist(&file).map_err(|e| e.to_string())?;
    }
    Ok(list)
}

struct VerifyHost {
    host: String,
    port: u16,
    known: PathBuf,
}

impl client::Handler for VerifyHost {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        key: &PublicKeyOrCertificate,
    ) -> std::result::Result<bool, Self::Error> {
        Ok(
            keys::check_known_hosts_path(&self.host, self.port, &key.public_key(), &self.known)
                .unwrap_or(false),
        )
    }
}

pub struct Direct {
    profile: Profile,
    ssh: client::Handle<VerifyHost>,
}

fn transport(e: russh::Error) -> String {
    format!("Ошибка SSH · {e}")
}

impl Direct {
    pub async fn connect(
        profile: Profile,
        secret: Zeroizing<String>,
        known: PathBuf,
    ) -> Result<Self> {
        profile.validate()?;
        let (login, host) = profile.host.split_once('@').ok_or("Нужен логин")?;
        let host = host.trim_start_matches('[').trim_end_matches(']');
        let port = profile.port.unwrap_or(22);
        let config = client::Config {
            keepalive_interval: Some(Duration::from_secs(30)),
            keepalive_max: 3,
            ..Default::default()
        };
        let check = VerifyHost {
            host: host.to_owned(),
            port,
            known,
        };
        let mut ssh=client::connect(Arc::new(config),(host,port),check).await.map_err(|err| match err {
            russh::Error::UnknownKey=>"Ключ сервера отсутствует в ~/.ssh/known_hosts или отличается. Проверьте его через OpenSSH перед подключением.".into(),
            e=>transport(e),
        })?;
        let result = match profile.auth {
            Auth::Key => {
                let path = profile.key_path.clone().ok_or("Выберите ключ")?;
                let key = tokio::task::spawn_blocking(move || {
                    if !path.is_file() {
                        return Err("Указанный файл ключа не найден");
                    }
                    keys::load_secret_key(path, (!secret.is_empty()).then_some(secret.as_str()))
                        .map_err(|_| {
                            "Не удалось открыть ключ. Проверьте формат файла и пароль ключа."
                        })
                })
                .await
                .map_err(|e| e.to_string())??;
                let hash = ssh
                    .best_supported_rsa_hash()
                    .await
                    .map_err(transport)?
                    .flatten();
                ssh.authenticate_publickey(login, PrivateKeyWithHashAlg::new(Arc::new(key), hash))
                    .await
            }
            Auth::Password => {
                if secret.is_empty() {
                    return Err("Введите пароль".into());
                }
                ssh.authenticate_password(login, secret.as_str()).await
            }
            Auth::Auto => return Err("Автоматический режим использует OpenSSH".into()),
        }
        .map_err(transport)?;
        if !result.success() {
            return Err("Сервер отклонил вход. Проверьте логин и способ аутентификации.".into());
        }
        Ok(Self { profile, ssh })
    }

    pub async fn sftp(&self) -> Result<Remote> {
        let channel = self.ssh.channel_open_session().await.map_err(transport)?;
        channel
            .request_subsystem(true, "sftp")
            .await
            .map_err(transport)?;
        Remote::connect(channel.into_stream(), None).await
    }
}

#[derive(Default)]
pub struct Connections(Mutex<Option<Direct>>);

impl Connections {
    // Только подтверждённое подключение заменяет предыдущую сессию. Пароль не входит в профиль.
    pub async fn load(&self, profile: Option<Profile>, secret: Option<String>) -> Result<Library> {
        let mut connection = self.0.lock().await;
        let roots = Roots::local()?;
        let Some(profile) = profile else {
            let lib = tokio::task::spawn_blocking(move || roots.load())
                .await
                .map_err(|e| e.to_string())?;
            *connection = None;
            return Ok(lib);
        };
        profile.validate()?;
        let fresh = secret.is_some();
        let mut lib: Library = if profile.auth == Auth::Auto {
            let lib = profile.system().sftp().await?.load().await?;
            *connection = None;
            lib
        } else if let Some(secret) = secret {
            let direct = timeout(
                Duration::from_secs(25),
                Direct::connect(
                    profile.clone(),
                    Zeroizing::new(secret),
                    roots.home.join(".ssh/known_hosts"),
                ),
            )
            .await
            .map_err(|_| "Превышено время подключения SSH")??;
            let lib = direct.sftp().await?.load().await?;
            *connection = Some(direct);
            lib
        } else {
            active(&connection, &profile)?.sftp().await?.load().await?
        };
        if fresh {
            if let Err(e) = history(&roots.home, Some((&profile, true))) {
                lib.warnings
                    .push(format!("Список серверов не сохранён · {e}"));
            }
        }
        Ok(lib)
    }

    async fn remote(connection: &Option<Direct>, profile: &Profile) -> Result<Remote> {
        profile.validate()?;
        if profile.auth == Auth::Auto {
            profile.system().sftp().await
        } else {
            active(connection, profile)?.sftp().await
        }
    }

    pub async fn remove(
        &self,
        profile: Option<Profile>,
        target: Removal,
    ) -> Result<Option<String>> {
        target.validate()?;
        let connection = self.0.lock().await;
        if let Some(profile) = profile {
            return Self::remote(&connection, &profile)
                .await?
                .remove(&target)
                .await;
        }
        tokio::task::spawn_blocking(move || Roots::local()?.remove(&target))
            .await
            .map_err(|e| e.to_string())?
    }

    pub async fn save(&self, profile: Option<Profile>, change: Change) -> Result<Saved> {
        change.validate()?;
        let connection = self.0.lock().await;
        if let Some(profile) = profile {
            return Self::remote(&connection, &profile)
                .await?
                .save(&change)
                .await;
        }
        tokio::task::spawn_blocking(move || Roots::local()?.save(change))
            .await
            .map_err(|e| e.to_string())?
    }

    pub async fn list(&self, forget: Option<Profile>) -> Result<Vec<Profile>> {
        let _lock = self.0.lock().await;
        history(&Roots::local()?.home, forget.as_ref().map(|p| (p, false)))
    }
}

fn active<'a>(session: &'a Option<Direct>, profile: &Profile) -> Result<&'a Direct> {
    session
        .as_ref()
        .filter(|s| &s.profile == profile && !s.ssh.is_closed())
        .ok_or_else(|| "Подключитесь к серверу заново.".into())
}
