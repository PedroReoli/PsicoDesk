use std::{
    fs,
    io::{ErrorKind, Write},
    path::Path,
};
use tempfile::NamedTempFile;
use zeroize::Zeroizing;

use rand::{rngs::OsRng, RngCore};

use crate::error::AppError;

fn staged_secret(path: &Path, protected: &[u8]) -> Result<NamedTempFile, AppError> {
    let directory = path
        .parent()
        .ok_or_else(|| AppError::Security("Destino da chave inválido.".into()))?;
    let mut temporary = NamedTempFile::new_in(directory)?;
    temporary.write_all(protected)?;
    temporary.as_file().sync_all()?;
    Ok(temporary)
}

fn publish_key(path: &Path, protected: &[u8]) -> Result<(), AppError> {
    match staged_secret(path, protected)?.persist_noclobber(path) {
        Ok(_) => Ok(()),
        Err(err) if err.error.kind() == ErrorKind::AlreadyExists => Ok(()),
        Err(err) => Err(err.error.into()),
    }
}

pub fn load_or_create(path: &Path) -> Result<Vec<u8>, AppError> {
    if !path.try_exists()? {
        let mut key = Zeroizing::new(vec![0u8; 32]);
        OsRng.fill_bytes(&mut key);
        publish_key(path, &protect(&key)?)?;
    }
    // Another process may have published its key first. Always use the file on disk.
    load_key(path)
}

pub fn load_key(path: &Path) -> Result<Vec<u8>, AppError> {
    let key = load_secret(path)?;
    if key.len() != 32 {
        return Err(AppError::Security(
            "A chave local tem tamanho inválido.".into(),
        ));
    }
    Ok(key)
}

pub fn store_secret(path: &Path, secret: &[u8]) -> Result<(), AppError> {
    if secret.is_empty() {
        return Err(AppError::Validation("Segredo local vazio.".into()));
    }
    staged_secret(path, &protect(secret)?)?
        .persist(path)
        .map_err(|err| err.error)?;
    Ok(())
}

pub fn load_secret(path: &Path) -> Result<Vec<u8>, AppError> {
    if !path.is_file() {
        return Err(AppError::NotFound);
    }
    unprotect(&fs::read(path)?)
}

#[cfg(windows)]
fn protect(input: &[u8]) -> Result<Vec<u8>, AppError> {
    use std::{ptr, slice};
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::Cryptography::{CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB},
    };

    let input_blob = CRYPT_INTEGER_BLOB {
        cbData: input.len() as u32,
        pbData: input.as_ptr() as *mut u8,
    };
    let mut output_blob = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: ptr::null_mut(),
    };
    let success = unsafe {
        CryptProtectData(
            &input_blob,
            ptr::null(),
            ptr::null(),
            ptr::null(),
            ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output_blob,
        )
    };
    if success == 0 {
        return Err(AppError::Security(
            "O Windows não conseguiu proteger a chave local.".into(),
        ));
    }
    let bytes =
        unsafe { slice::from_raw_parts(output_blob.pbData, output_blob.cbData as usize).to_vec() };
    unsafe { LocalFree(output_blob.pbData as *mut core::ffi::c_void) };
    Ok(bytes)
}

#[cfg(windows)]
fn unprotect(input: &[u8]) -> Result<Vec<u8>, AppError> {
    use std::{ptr, slice};
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::Cryptography::{
            CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        },
    };

    let input_blob = CRYPT_INTEGER_BLOB {
        cbData: input.len() as u32,
        pbData: input.as_ptr() as *mut u8,
    };
    let mut output_blob = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: ptr::null_mut(),
    };
    let success = unsafe {
        CryptUnprotectData(
            &input_blob,
            ptr::null_mut(),
            ptr::null(),
            ptr::null(),
            ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output_blob,
        )
    };
    if success == 0 {
        return Err(AppError::Security(
            "A chave local não pôde ser recuperada pelo usuário atual do Windows.".into(),
        ));
    }
    let bytes =
        unsafe { slice::from_raw_parts(output_blob.pbData, output_blob.cbData as usize).to_vec() };
    unsafe { LocalFree(output_blob.pbData as *mut core::ffi::c_void) };
    Ok(bytes)
}

#[cfg(not(windows))]
fn protect(_input: &[u8]) -> Result<Vec<u8>, AppError> {
    Err(AppError::Security(
        "O armazenamento de chaves exige Windows.".into(),
    ))
}

#[cfg(not(windows))]
fn unprotect(_input: &[u8]) -> Result<Vec<u8>, AppError> {
    Err(AppError::Security(
        "O armazenamento de chaves exige Windows.".into(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Barrier};

    #[test]
    fn simultaneous_publishers_keep_one_complete_key_file() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("test.dpapi");
        let gate = Arc::new(Barrier::new(6));
        std::thread::scope(|scope| {
            for i in 1..=6 {
                let path = &path;
                let gate = gate.clone();
                scope.spawn(move || {
                    gate.wait();
                    publish_key(path, &[i; 256]).unwrap();
                });
            }
        });
        let bytes = fs::read(&path).unwrap();
        assert_eq!(bytes.len(), 256);
        assert!(bytes.iter().all(|b| *b == bytes[0]));
        publish_key(&path, &[0; 256]).unwrap();
        assert_eq!(fs::read(path).unwrap(), bytes);
        assert_eq!(fs::read_dir(directory.path()).unwrap().count(), 1);
    }

    #[test]
    fn existing_database_without_key_is_preserved() {
        let directory = tempfile::tempdir().unwrap();
        let database = directory.path().join("psicodesk.db");
        fs::write(&database, b"existing").unwrap();
        assert!(matches!(
            crate::state::AppState::initialize(directory.path().into()),
            Err(AppError::Security(_))
        ));
        assert!(!directory.path().join("database-key.dpapi").exists());
        assert_eq!(fs::read(database).unwrap(), b"existing");
    }

    #[cfg(windows)]
    #[test]
    fn dpapi_reopens_sqlcipher_and_rejects_invalid_key_material() {
        use crate::{domain::models::Role, state::AppState};
        let directory = tempfile::tempdir().unwrap();
        let open = || AppState::initialize(directory.path().into());
        let path = directory.path().join("database-key.dpapi");
        {
            let state = open().unwrap();
            state
                .database
                .lock()
                .unwrap()
                .insert_user("Conta teste", "owner", "hash", &Role::Owner, None)
                .unwrap();
        }
        let sealed = fs::read(&path).unwrap();
        assert!(sealed.len() > 32);
        assert!(open()
            .unwrap()
            .database
            .lock()
            .unwrap()
            .has_users()
            .unwrap());
        store_secret(&path, b"short").unwrap();
        assert!(matches!(open(), Err(AppError::Security(_))));
        fs::write(&path, b"invalid").unwrap();
        assert!(matches!(open(), Err(AppError::Security(_))));
        assert_eq!(fs::read(&path).unwrap(), b"invalid");
        fs::write(path, sealed).unwrap();
        assert!(open()
            .unwrap()
            .database
            .lock()
            .unwrap()
            .has_users()
            .unwrap());
    }
}
