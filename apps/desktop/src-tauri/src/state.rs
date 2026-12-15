use std::{fs, path::PathBuf, sync::Mutex};

use zeroize::Zeroizing;

use crate::{
    error::AppError,
    infrastructure::{database::Database, portable_backup},
    security::{key_store, session::SessionStore},
};

pub struct AppState {
    pub database: Mutex<Database>,
    pub sessions: SessionStore,
    pub data_dir: PathBuf,
    pub database_key: Zeroizing<Vec<u8>>,
}

impl AppState {
    pub fn initialize(data_dir: PathBuf) -> Result<Self, AppError> {
        fs::create_dir_all(&data_dir)?;
        let key_path = data_dir.join("database-key.dpapi");
        let database_path = data_dir.join("psicodesk.db");
        let existing =
            database_path.try_exists()? || portable_backup::has_interrupted_restore(&data_dir)?;
        let key = Zeroizing::new(if existing {
            key_store::load_key(&key_path).map_err(|error| match error {
                AppError::NotFound => AppError::Security("Chave ausente para a base local existente. Preserve os arquivos e recupere a chave original ou uma cópia portátil em outra instalação.".into()),
                other => other,
            })?
        } else {
            key_store::load_or_create(&key_path)?
        });
        let mut database = Database::open(&database_path, key.as_slice())?;
        portable_backup::recover_interrupted_restore(&mut database, key.as_slice(), &data_dir)?;
        fs::create_dir_all(data_dir.join("backups"))?;
        fs::create_dir_all(data_dir.join("documents"))?;
        Ok(Self {
            database: Mutex::new(database),
            sessions: SessionStore::default(),
            data_dir,
            database_key: key,
        })
    }
}
