use directories::BaseDirs;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs,
    path::{Component, Path, PathBuf},
    process::{Command, Stdio},
    sync::atomic::{AtomicBool, Ordering},
};
use tauri::Emitter;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn hide_console(command: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }
}

mod upstream;
mod mojang;

static GAME_RUNNING: AtomicBool = AtomicBool::new(false);
const ALLOWED_ROOTS: &[&str] = &[
    "mods", "config", "resourcepacks", "shaderpacks", "versions", "libraries",
];
const ALLOWED_ROOT_FILES: &[&str] = &["options.txt"];

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    build: String,
    #[serde(rename = "javaMajorVersion")]
    java_major_version: u8,
    #[serde(rename = "minecraftVersion")]
    minecraft_version: String,
    #[serde(rename = "fabricLoaderVersion")]
    fabric_loader_version: String,
    files: Vec<ManifestFile>,
}

#[derive(Deserialize)]
struct ManifestFile {
    path: String,
    url: String,
    sha256: String,
    size: u64,
}

#[derive(Serialize, Deserialize, Default)]
struct ManagedState {
    build: String,
    files: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LaunchRequest {
    token: String,
    account_uuid: String,
    nickname: String,
    ram_mb: u32,
    fullscreen: bool,
    graphics_profile: String,
    server_host: Option<String>,
    server_port: Option<u16>,
}

fn validate_server_host(value: &str) -> Result<(), String> {
    if value.is_empty() || value.len() > 253 {
        return Err("Некорректный адрес сервера".into());
    }
    if !value.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'.' || byte == b'-') {
        return Err("Некорректный адрес сервера".into());
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FabricLaunchState {
    minecraft_version: String,
    fabric_loader_version: String,
    main_class: String,
    classpath: Vec<String>,
    #[serde(default)]
    jvm_args: Vec<String>,
}

fn expand_arguments(values: &[String], replacements: &[(&str, String)]) -> Vec<String> {
    values.iter().map(|value| {
        replacements.iter().fold(value.clone(), |expanded, (key, replacement)| {
            expanded.replace(&format!("${{{key}}}"), replacement)
        })
    }).collect()
}

fn root_dir() -> Result<PathBuf, String> {
    BaseDirs::new()
        .map(|dirs| dirs.data_dir().join("SkhodkaDaunov"))
        .ok_or_else(|| "Не удалось определить APPDATA".to_string())
}

fn safe_relative(value: &str) -> Result<PathBuf, String> {
    let path = Path::new(value);
    if path.is_absolute() || value.contains('\\') {
        return Err(format!("Небезопасный путь: {value}"));
    }
    if path.components().any(|part| !matches!(part, Component::Normal(_))) {
        return Err(format!("Небезопасный путь: {value}"));
    }
    let first = path.components().next().and_then(|part| match part {
        Component::Normal(value) => value.to_str(),
        _ => None,
    });
    if path.components().count() == 1 {
        if let Component::Normal(name) = path.components().next().unwrap_or(Component::CurDir) {
            if ALLOWED_ROOT_FILES.contains(&name.to_str().unwrap_or("")) {
                return Ok(path.to_path_buf());
            }
        }
    }
    if !first.is_some_and(|value| ALLOWED_ROOTS.contains(&value)) {
        return Err(format!("Запрещённая директория: {value}"));
    }
    Ok(path.to_path_buf())
}

fn sha256(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

fn validate_download_url(value: &str) -> Result<(), String> {
    let parsed = url::Url::parse(value).map_err(|_| format!("Некорректный URL: {value}"))?;
    let localhost = matches!(parsed.host_str(), Some("localhost" | "127.0.0.1" | "::1"));
    if parsed.scheme() != "https" && !(parsed.scheme() == "http" && localhost) {
        return Err("Загрузки разрешены только по HTTPS (HTTP только для localhost)".into());
    }
    Ok(())
}

fn managed_destination(root: &Path, instance: &Path, relative: &Path) -> PathBuf {
    if relative.components().next().is_some_and(|component| {
        matches!(component, Component::Normal(value) if value == "runtime")
    }) {
        relative.strip_prefix("runtime").map_or_else(
            |_| instance.join(relative),
            |inside| root.join("runtime").join(inside),
        )
    } else {
        instance.join(relative)
    }
}

#[tauri::command]
fn save_refresh_token(token: String) -> Result<(), String> {
    keyring::Entry::new("ru.skhodkadaunov.launcher", "refresh-token")
        .map_err(|error| error.to_string())?
        .set_password(&token)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn load_refresh_token() -> Result<Option<String>, String> {
    match keyring::Entry::new("ru.skhodkadaunov.launcher", "refresh-token")
        .map_err(|error| error.to_string())?
        .get_password()
    {
        Ok(token) => Ok(Some(token)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
fn delete_refresh_token() -> Result<(), String> {
    match keyring::Entry::new("ru.skhodkadaunov.launcher", "refresh-token")
        .map_err(|error| error.to_string())?
        .delete_credential()
    {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
async fn update_instance(manifest_url: String) -> Result<String, String> {
    validate_download_url(&manifest_url)?;
    let root = root_dir()?;
    let instance = root.join("instance");
    let staging = root.join("cache").join("staging");
    let backup = root.join("cache").join("backup");
    fs::create_dir_all(&instance).map_err(|error| error.to_string())?;
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(60))
        .build().map_err(|error| error.to_string())?;
    let manifest: Manifest = client.get(&manifest_url).send().await
        .map_err(|error| error.to_string())?
        .error_for_status().map_err(|error| error.to_string())?
        .json().await.map_err(|error| format!("Некорректный манифест: {error}"))?;
    if manifest.files.len() > 10_000 {
        return Err("Слишком много файлов в манифесте".into());
    }
    let _ = fs::remove_dir_all(&staging);
    let _ = fs::remove_dir_all(&backup);
    fs::create_dir_all(&staging).map_err(|error| error.to_string())?;

    let mut verified = Vec::new();
    let mut manifest_paths = HashSet::new();
    for file in &manifest.files {
        if !manifest_paths.insert(file.path.clone()) {
            return Err(format!("Повтор пути в манифесте: {}", file.path));
        }
        if file.sha256.len() != 64 || !file.sha256.bytes().all(|byte| byte.is_ascii_hexdigit()) {
            return Err(format!("Некорректный SHA-256: {}", file.path));
        }
        validate_download_url(&file.url)?;
        let relative = safe_relative(&file.path)?;
        let installed = managed_destination(&root, &instance, &relative);
        if relative == Path::new("options.txt") && installed.exists() {
            validate_download_url(&file.url)?;
            let managed = client.get(&file.url).send().await
                .map_err(|error| format!("Загрузка {}: {error}", file.path))?
                .error_for_status().map_err(|error| error.to_string())?
                .bytes().await.map_err(|error| error.to_string())?;
            let existing = fs::read_to_string(&installed).map_err(|error| error.to_string())?;
            let merged = merge_options_txt(&existing, std::str::from_utf8(&managed).map_err(|error| error.to_string())?);
            if merged != existing {
                fs::write(&installed, merged).map_err(|error| error.to_string())?;
            }
            continue;
        }
        if installed.metadata().is_ok_and(|meta| meta.len() == file.size)
            && fs::read(&installed).is_ok_and(|bytes| sha256(&bytes) == file.sha256)
        {
            continue;
        }
        let bytes = client.get(&file.url).send().await
            .map_err(|error| format!("Загрузка {}: {error}", file.path))?
            .error_for_status().map_err(|error| error.to_string())?
            .bytes().await.map_err(|error| error.to_string())?;
        if bytes.len() as u64 != file.size || sha256(&bytes) != file.sha256 {
            return Err(format!("Проверка SHA-256 не пройдена: {}", file.path));
        }
        let destination = staging.join(&relative);
        if let Some(parent) = destination.parent() {
            fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        fs::write(&destination, &bytes).map_err(|error| error.to_string())?;
        verified.push((relative, destination));
    }

    let state_file = root.join("launcher").join("managed-files.json");
    let previous: ManagedState = fs::read_to_string(&state_file).ok()
        .and_then(|value| serde_json::from_str(&value).ok()).unwrap_or_default();
    fs::create_dir_all(&backup).map_err(|error| error.to_string())?;
    let mut replaced: Vec<PathBuf> = Vec::new();
    let install_result = (|| -> Result<(), String> {
        for (relative, staged) in &verified {
            let destination = managed_destination(&root, &instance, relative);
            if destination.exists() {
                let old = backup.join(relative);
                if let Some(parent) = old.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
                fs::rename(&destination, old).map_err(|e| e.to_string())?;
            }
            if let Some(parent) = destination.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
            fs::rename(staged, &destination).map_err(|e| e.to_string())?;
            replaced.push(relative.clone());
        }
        Ok(())
    })();
    if let Err(error) = install_result {
        for relative in replaced.iter().rev() {
            let installed = managed_destination(&root, &instance, relative);
            let _ = fs::remove_file(&installed);
            let old = backup.join(relative);
            if old.exists() { let _ = fs::rename(old, installed); }
        }
        return Err(format!("Не удалось завершить обновление. Предыдущая версия сохранена. {error}"));
    }

    let current: HashSet<_> = manifest.files.iter().map(|file| file.path.as_str()).collect();
    for obsolete in previous.files.iter().filter(|file| !current.contains(file.as_str())) {
        if let Ok(relative) = safe_relative(obsolete) {
            let _ = fs::remove_file(managed_destination(&root, &instance, &relative));
        }
    }
    let new_state = ManagedState {
        build: manifest.build.clone(),
        files: manifest.files.into_iter().map(|file| file.path).collect(),
    };
    if let Some(parent) = state_file.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
    fs::write(state_file, serde_json::to_vec_pretty(&new_state).map_err(|e| e.to_string())?)
        .map_err(|error| error.to_string())?;
    let _ = fs::remove_dir_all(staging);
    let _ = fs::remove_dir_all(backup);
    Ok(manifest.build)
}

fn merge_options_txt(existing: &str, managed: &str) -> String {
    const MANAGED_KEYS: &[&str] = &[
        "resourcePacks", "incompatibleResourcePacks", "lastServer",
    ];
    let mut managed_values = std::collections::HashMap::new();
    for line in managed.lines() {
        if let Some((key, value)) = line.split_once(':') {
            managed_values.insert(key, value);
        }
    }
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for line in existing.lines() {
        if let Some((key, _)) = line.split_once(':') {
            if MANAGED_KEYS.contains(&key) {
                if let Some(value) = managed_values.get(key) {
                    out.push(format!("{key}:{value}"));
                    seen.insert(key);
                    continue;
                }
            }
        }
        out.push(line.to_string());
    }
    for key in MANAGED_KEYS {
        if !seen.contains(key) {
            if let Some(value) = managed_values.get(key) {
                out.push(format!("{key}:{value}"));
            }
        }
    }
    format!("{}\n", out.join("\n"))
}

#[tauri::command]
async fn prepare_environment(manifest_url: String) -> Result<upstream::PreparedEnvironment, String> {
    validate_download_url(&manifest_url)?;
    let manifest: Manifest = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .build().map_err(|error| error.to_string())?
        .get(manifest_url).send().await.map_err(|error| error.to_string())?
        .error_for_status().map_err(|error| error.to_string())?
        .json().await.map_err(|error| format!("Некорректный game manifest: {error}"))?;
    upstream::prepare(
        &root_dir()?,
        manifest.java_major_version,
        &manifest.minecraft_version,
        &manifest.fabric_loader_version,
    ).await
}

#[tauri::command]
fn is_game_running() -> bool {
    GAME_RUNNING.load(Ordering::SeqCst)
}

#[tauri::command]
fn launch_game(app: tauri::AppHandle, request: LaunchRequest) -> Result<(), String> {
    if GAME_RUNNING.swap(true, Ordering::SeqCst) {
        return Err("Игра уже запущена".into());
    }
    let result = (|| -> Result<(), String> {
        if !(1024..=32768).contains(&request.ram_mb) {
            return Err("Небезопасный объём памяти".into());
        }
        let root = root_dir()?;
        let instance = root.join("instance");
        let fabric: FabricLaunchState = serde_json::from_slice(
            &fs::read(root.join("launcher").join("fabric-launch.json"))
                .map_err(|_| "Точный Fabric profile ещё не подготовлен".to_string())?
        ).map_err(|error| format!("Некорректный локальный Fabric profile: {error}"))?;
        if fabric.minecraft_version != "1.21.1" || fabric.fabric_loader_version.is_empty() {
            return Err("Локальный Fabric profile не соответствует сборке".into());
        }
        let mojang: mojang::MojangLaunchState = serde_json::from_slice(
            &fs::read(root.join("launcher").join("mojang-launch.json"))
                .map_err(|_| "Официальные Minecraft 1.21.1 metadata ещё не подготовлены".to_string())?
        ).map_err(|error| format!("Некорректное локальное состояние Minecraft base: {error}"))?;
        if mojang.version_id != "1.21.1" {
            return Err("Minecraft base не соответствует версии 1.21.1".into());
        }
        let java = root.join("runtime").join("java-21").join("bin").join("javaw.exe");
        if !java.exists() { return Err("Управляемая Java 21 не установлена".into()); }
        let classpath = fabric.classpath.iter().chain(mojang.classpath.iter())
            .map(|item| instance.join(item))
            .map(|item| item.to_string_lossy().into_owned())
            .collect::<Vec<_>>().join(";");
        let instance_string = instance.to_string_lossy().into_owned();
        let replacements = [
            ("natives_directory", instance.join(&mojang.natives_directory).to_string_lossy().into_owned()),
            ("launcher_name", "skhodka-daunov-launcher".into()),
            ("launcher_version", env!("CARGO_PKG_VERSION").into()),
            ("classpath", classpath.clone()),
            ("classpath_separator", ";".into()),
            ("library_directory", instance.join("libraries").to_string_lossy().into_owned()),
            ("auth_player_name", request.nickname.clone()),
            ("version_name", mojang.version_id.clone()),
            ("game_directory", instance_string.clone()),
            ("assets_root", instance.join("assets").to_string_lossy().into_owned()),
            ("assets_index_name", mojang.asset_index_id.clone()),
            ("auth_uuid", request.account_uuid.replace('-', "")),
            // Private offline-mode never reuses the VPS session as a vanilla/Microsoft token.
            ("auth_access_token", "0".into()),
            ("clientid", String::new()),
            ("auth_xuid", String::new()),
            ("user_type", "legacy".into()),
            ("version_type", "release".into()),
        ];
        let mut jvm_args = expand_arguments(&mojang.jvm_args, &replacements);
        jvm_args.extend(expand_arguments(&fabric.jvm_args, &replacements));
        if !jvm_args.iter().any(|value| matches!(value.as_str(), "-cp" | "-classpath")) {
            jvm_args.extend(["-cp".into(), classpath]);
        }
        let mut game_args = expand_arguments(&mojang.game_args, &replacements);
        if request.fullscreen { game_args.push("--fullscreen".into()); }
        if let (Some(host), Some(port)) = (request.server_host.as_deref(), request.server_port) {
            validate_server_host(host)?;
            if !(1..=65535).contains(&port) {
                return Err("Некорректный порт сервера".into());
            }
            game_args.push("--quickPlayMultiplayer".into());
            game_args.push(format!("{host}:{port}"));
        }
        let logs = instance.join("logs");
        fs::create_dir_all(&logs).map_err(|error| error.to_string())?;
        let mut command = Command::new(java);
        hide_console(&mut command);
        command.current_dir(&instance)
            .arg(format!("-Xmx{}M", request.ram_mb))
            .args(jvm_args)
            .arg(&fabric.main_class)
            .args(game_args)
            .env("SKHODKA_GAME_SESSION", &request.token)
            .env("SKHODKA_ACCOUNT_UUID", &request.account_uuid)
            .env("SKHODKA_NICKNAME", &request.nickname)
            .env("SKHODKA_GRAPHICS_PROFILE", &request.graphics_profile)
            .env("SKHODKA_FULLSCREEN", request.fullscreen.to_string())
            .env("SKHODKA_AUTH_MODE", "private-offline")
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        let mut child = command.spawn().map_err(|error| format!("Не удалось запустить Minecraft: {error}"))?;
        std::thread::spawn(move || {
            let exit = child.wait();
            GAME_RUNNING.store(false, Ordering::SeqCst);
            let code = exit.ok().and_then(|status| status.code());
            let _ = app.emit("game-exited", serde_json::json!({ "exitCode": code }));
        });
        Ok(())
    })();
    if result.is_err() { GAME_RUNNING.store(false, Ordering::SeqCst); }
    result
}

#[tauri::command]
fn open_instance_folder(folder: String) -> Result<(), String> {
    if !["screenshots", "logs"].contains(&folder.as_str()) {
        return Err("Запрещённая папка".into());
    }
    let destination = root_dir()?.join("instance").join(folder);
    fs::create_dir_all(&destination).map_err(|error| error.to_string())?;
    Command::new("explorer").arg(destination).spawn().map_err(|error| error.to_string())?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            save_refresh_token, load_refresh_token, delete_refresh_token,
            prepare_environment, update_instance, launch_game, is_game_running, open_instance_folder
        ])
        .run(tauri::generate_context!())
        .expect("error while running launcher");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_managed_paths() {
        assert_eq!(safe_relative("mods/example.jar").unwrap(), PathBuf::from("mods/example.jar"));
        assert_eq!(safe_relative("options.txt").unwrap(), PathBuf::from("options.txt"));
    }

    #[test]
    fn rejects_traversal_and_unmanaged_roots() {
        for path in ["../evil", "mods/../../evil", "/absolute", "C:\\Windows\\evil", "screenshots/delete.png", "runtime/bin/javaw.exe"] {
            assert!(safe_relative(path).is_err(), "{path} must be rejected");
        }
    }

    #[test]
    fn merge_options_preserves_custom_settings_and_updates_resource_packs() {
        let existing = "version:3955\nguiScale:3\nresourcePacks:[\"fabric\"]\nincompatibleResourcePacks:[]\nlang:en_us\n";
        let managed = "version:3955\nlang:ru_ru\nguiScale:2\nresourcePacks:[\"vanilla\",\"fabric\",\"file/pack.zip\"]\nincompatibleResourcePacks:[\"file/old.zip\"]\n";
        let merged = merge_options_txt(existing, managed);
        assert!(merged.contains("guiScale:3"));
        assert!(merged.contains("resourcePacks:[\"vanilla\",\"fabric\",\"file/pack.zip\"]"));
        assert!(merged.contains("incompatibleResourcePacks:[\"file/old.zip\"]"));
        assert!(merged.contains("lang:en_us"));
    }

    #[test]
    fn runtime_is_installed_outside_instance() {
        let root = Path::new("root");
        let instance = root.join("instance");
        assert_eq!(
            managed_destination(root, &instance, Path::new("runtime/bin/javaw.exe")),
            root.join("runtime/bin/javaw.exe")
        );
    }
}
