use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha1::Sha1;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Cursor,
    path::{Path, PathBuf},
    process::Command,
};

use crate::mojang;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn hide_console(command: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }
}

const ADOPTIUM_API: &str =
    "https://api.adoptium.net/v3/assets/latest/21/hotspot?architecture=x64&image_type=jre&os=windows&vendor=eclipse";
const FABRIC_META: &str = "https://meta.fabricmc.net";
const FABRIC_MAVEN: &str = "https://maven.fabricmc.net/";

#[derive(Deserialize)]
struct AdoptiumAsset {
    binary: AdoptiumBinary,
    release_name: String,
}
#[derive(Deserialize)]
struct AdoptiumBinary {
    package: AdoptiumPackage,
}
#[derive(Deserialize)]
struct AdoptiumPackage {
    checksum: String,
    link: String,
    name: String,
    size: u64,
}

#[derive(Deserialize)]
struct FabricProfile {
    #[serde(rename = "mainClass")]
    main_class: Value,
    libraries: Vec<FabricLibrary>,
    arguments: Option<FabricArguments>,
}
#[derive(Deserialize)]
struct FabricArguments {
    #[serde(default)]
    jvm: Vec<Value>,
}
#[derive(Deserialize)]
struct FabricLibrary {
    name: String,
    url: String,
    sha256: Option<String>,
    sha1: Option<String>,
    size: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparedEnvironment {
    java_version: String,
    minecraft_version: String,
    fabric_loader_version: String,
    fabric_main_class: String,
    fabric_libraries: usize,
    mojang_libraries: usize,
    mojang_assets: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FabricLaunchState {
    minecraft_version: String,
    fabric_loader_version: String,
    main_class: String,
    classpath: Vec<String>,
    jvm_args: Vec<String>,
}

fn sha256(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

fn write_cache_with_digest(file: &Path, bytes: &[u8]) -> Result<(), String> {
    fs::write(file, bytes).map_err(|error| error.to_string())?;
    fs::write(file.with_extension("json.sha256"), sha256(bytes)).map_err(|error| error.to_string())
}

fn read_verified_cache(file: &Path) -> Result<Vec<u8>, String> {
    let bytes = fs::read(file).map_err(|error| error.to_string())?;
    let expected = fs::read_to_string(file.with_extension("json.sha256"))
        .map_err(|_| "У cached metadata отсутствует контрольная сумма".to_string())?;
    if sha256(&bytes) != expected.trim() {
        return Err("Cached metadata повреждена".into());
    }
    Ok(bytes)
}

fn verify_java(java_home: &Path) -> Result<(), String> {
    let java = java_home.join("bin").join("java.exe");
    let javaw = java_home.join("bin").join("javaw.exe");
    if !java.exists() || !javaw.exists() {
        return Err("В runtime отсутствуют java.exe/javaw.exe".into());
    }
    let output = {
        let mut command = Command::new(java);
        hide_console(&mut command);
        command.arg("-version").output()
    }.map_err(|error| format!("Не удалось проверить Java 21: {error}"))?;
    let text = format!(
        "{}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    if !output.status.success() || (!text.contains("version \"21") && !text.contains("openjdk 21")) {
        return Err(format!("Загруженный runtime не является Java 21: {}", text.trim()));
    }
    Ok(())
}

fn find_java_home(root: &Path) -> Option<PathBuf> {
    let entries = fs::read_dir(root).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.join("bin").join("java.exe").exists() {
            return Some(path);
        }
        if path.is_dir() {
            if let Some(found) = find_java_home(&path) { return Some(found); }
        }
    }
    None
}

fn extract_zip_safely(bytes: &[u8], destination: &Path) -> Result<(), String> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes))
        .map_err(|error| format!("Некорректный архив Java: {error}"))?;
    for index in 0..archive.len() {
        let mut file = archive.by_index(index).map_err(|error| error.to_string())?;
        let relative = file.enclosed_name()
            .ok_or_else(|| "Архив Java содержит небезопасный путь".to_string())?;
        let output = destination.join(relative);
        if file.is_dir() {
            fs::create_dir_all(&output).map_err(|error| error.to_string())?;
        } else {
            if let Some(parent) = output.parent() {
                fs::create_dir_all(parent).map_err(|error| error.to_string())?;
            }
            let mut target = fs::File::create(&output).map_err(|error| error.to_string())?;
            std::io::copy(&mut file, &mut target).map_err(|error| error.to_string())?;
        }
    }
    Ok(())
}

async fn ensure_java(client: &reqwest::Client, root: &Path) -> Result<String, String> {
    let runtime = root.join("runtime").join("java-21");
    if verify_java(&runtime).is_ok() {
        return Ok("21 (локальный проверенный runtime)".into());
    }
    let cache = root.join("cache").join("runtime");
    fs::create_dir_all(&cache).map_err(|error| error.to_string())?;
    let metadata_file = cache.join("adoptium-java-21.json");
    let metadata = match client.get(ADOPTIUM_API).send().await {
        Ok(response) if response.status().is_success() => {
            let bytes = response.bytes().await.map_err(|error| error.to_string())?;
            write_cache_with_digest(&metadata_file, &bytes)?;
            bytes.to_vec()
        }
        _ => read_verified_cache(&metadata_file).map_err(|_| {
            "Не удалось получить Java 21 из Eclipse Adoptium и проверенного кэша нет. Повторите позже.".to_string()
        })?,
    };
    let asset = serde_json::from_slice::<Vec<AdoptiumAsset>>(&metadata)
        .map_err(|error| format!("Некорректный ответ Eclipse Adoptium: {error}"))?
        .into_iter().next().ok_or_else(|| "Eclipse Adoptium не вернул Windows x64 Java 21".to_string())?;
    if asset.binary.package.checksum.len() != 64 ||
        !asset.binary.package.link.starts_with("https://") {
        return Err("Метаданные Java 21 не прошли проверку".into());
    }
    let archive_file = cache.join(format!("{}-{}", asset.binary.package.checksum, asset.binary.package.name));
    let archive = match fs::read(&archive_file) {
        Ok(bytes) if bytes.len() as u64 == asset.binary.package.size &&
            sha256(&bytes) == asset.binary.package.checksum => bytes,
        _ => {
            let bytes = client.get(&asset.binary.package.link).send().await
                .map_err(|error| format!("Не удалось скачать Java 21: {error}"))?
                .error_for_status().map_err(|error| format!("Java 21 недоступна: {error}"))?
                .bytes().await.map_err(|error| error.to_string())?.to_vec();
            if bytes.len() as u64 != asset.binary.package.size ||
                sha256(&bytes) != asset.binary.package.checksum {
                return Err("Архив Java 21 не прошёл проверку SHA-256".into());
            }
            fs::write(&archive_file, &bytes).map_err(|error| error.to_string())?;
            bytes
        }
    };
    let staging = cache.join("staging-java-21");
    let _ = fs::remove_dir_all(&staging);
    fs::create_dir_all(&staging).map_err(|error| error.to_string())?;
    extract_zip_safely(&archive, &staging)?;
    let extracted = find_java_home(&staging)
        .ok_or_else(|| "В архиве Eclipse Adoptium не найден Java runtime".to_string())?;
    verify_java(&extracted)?;
    let backup = root.join("runtime").join("java-21.previous");
    let _ = fs::remove_dir_all(&backup);
    if runtime.exists() { fs::rename(&runtime, &backup).map_err(|error| error.to_string())?; }
    if let Some(parent) = runtime.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
    if let Err(error) = fs::rename(&extracted, &runtime) {
        if backup.exists() { let _ = fs::rename(&backup, &runtime); }
        return Err(format!("Не удалось установить Java 21; предыдущая версия сохранена: {error}"));
    }
    if let Err(error) = verify_java(&runtime) {
        let _ = fs::remove_dir_all(&runtime);
        if backup.exists() { let _ = fs::rename(&backup, &runtime); }
        return Err(format!("Java 21 не прошла финальную проверку; предыдущая версия сохранена: {error}"));
    }
    let _ = fs::remove_dir_all(backup);
    let _ = fs::remove_dir_all(staging);
    Ok(asset.release_name)
}

fn maven_path(coordinate: &str) -> Result<String, String> {
    let (coordinate, extension) = coordinate.split_once('@').map_or((coordinate, "jar"), |value| value);
    let parts: Vec<_> = coordinate.split(':').collect();
    if !(3..=4).contains(&parts.len()) || parts.iter().any(|part| part.is_empty() || part.contains("..")) {
        return Err(format!("Некорректная Maven-координата Fabric: {coordinate}"));
    }
    let classifier = parts.get(3).map(|value| format!("-{value}")).unwrap_or_default();
    Ok(format!(
        "{}/{}/{}/{}-{}{}.{}",
        parts[0].replace('.', "/"), parts[1], parts[2], parts[1], parts[2], classifier, extension
    ))
}

fn verify_digest(bytes: &[u8], expected: &str, algorithm: &str) -> bool {
    match algorithm {
        "sha256" => sha256(bytes) == expected,
        "sha1" => hex::encode(Sha1::digest(bytes)) == expected,
        _ => false,
    }
}

async fn get_integrity(
    client: &reqwest::Client,
    artifact_url: &str,
    cache_base: &Path,
) -> Result<(String, String), String> {
    for algorithm in ["sha256", "sha1"] {
        let sidecar = cache_base.with_extension(format!(
            "{}.{algorithm}",
            cache_base.extension().and_then(|value| value.to_str()).unwrap_or("jar")
        ));
        if let Ok(value) = fs::read_to_string(&sidecar) {
            let expected = value.split_whitespace().next().unwrap_or("").to_lowercase();
            if !expected.is_empty() { return Ok((algorithm.into(), expected)); }
        }
        if let Ok(response) = client.get(format!("{artifact_url}.{algorithm}")).send().await {
            if response.status().is_success() {
                let value = response.text().await.map_err(|error| error.to_string())?;
                let expected = value.split_whitespace().next().unwrap_or("").to_lowercase();
                let valid_length = (algorithm == "sha256" && expected.len() == 64) ||
                    (algorithm == "sha1" && expected.len() == 40);
                if valid_length {
                    if let Some(parent) = sidecar.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
                    fs::write(sidecar, &expected).map_err(|error| error.to_string())?;
                    return Ok((algorithm.into(), expected));
                }
            }
        }
    }
    Err("Fabric Maven не предоставил SHA-256/SHA-1 для артефакта".into())
}

async fn ensure_fabric(
    client: &reqwest::Client,
    root: &Path,
    minecraft_version: &str,
    loader_version: &str,
) -> Result<(String, usize), String> {
    if minecraft_version != "1.21.1" || loader_version.is_empty() {
        return Err("Некорректная закреплённая версия Minecraft/Fabric".into());
    }
    let cache = root.join("cache").join("fabric").join(minecraft_version).join(loader_version);
    fs::create_dir_all(&cache).map_err(|error| error.to_string())?;
    let profile_file = cache.join("profile.json");
    let profile_url = format!(
        "{FABRIC_META}/v2/versions/loader/{minecraft_version}/{loader_version}/profile/json"
    );
    let profile_bytes = match client.get(&profile_url).send().await {
        Ok(response) if response.status().is_success() => {
            let bytes = response.bytes().await.map_err(|error| error.to_string())?.to_vec();
            write_cache_with_digest(&profile_file, &bytes)?;
            bytes
        }
        _ => read_verified_cache(&profile_file).map_err(|_| {
            "Fabric Meta недоступен и точного проверенного профиля в кэше нет. Повторите позже.".to_string()
        })?,
    };
    let profile: FabricProfile = serde_json::from_slice(&profile_bytes)
        .map_err(|error| format!("Некорректный профиль Fabric: {error}"))?;
    let main_class = profile.main_class.as_str()
        .or_else(|| profile.main_class.get("client").and_then(Value::as_str))
        .ok_or_else(|| "Fabric profile не содержит client mainClass".to_string())?
        .to_string();
    let cache_artifacts = root.join("cache").join("fabric").join("artifacts");
    let libraries_root = root.join("instance").join("libraries");
    let mut classpath = Vec::new();
    for library in &profile.libraries {
        if library.url != FABRIC_MAVEN {
            return Err(format!("Fabric profile ссылается на недоверенный Maven: {}", library.url));
        }
        let relative = maven_path(&library.name)?;
        let artifact_url = format!("{}{}", library.url, relative);
        let cached = cache_artifacts.join(&relative);
        let (algorithm, expected) = if let Some(expected) = &library.sha256 {
            ("sha256".into(), expected.to_lowercase())
        } else if let Some(expected) = &library.sha1 {
            ("sha1".into(), expected.to_lowercase())
        } else {
            get_integrity(client, &artifact_url, &cached).await?
        };
        let bytes = match fs::read(&cached) {
            Ok(bytes) if verify_digest(&bytes, &expected, &algorithm) => bytes,
            _ => {
                let bytes = client.get(&artifact_url).send().await
                    .map_err(|error| format!("Не удалось скачать Fabric library: {error}"))?
                    .error_for_status().map_err(|error| error.to_string())?
                    .bytes().await.map_err(|error| error.to_string())?.to_vec();
                if library.size.is_some_and(|size| size != bytes.len() as u64) {
                    return Err(format!("Размер Fabric library не совпадает: {relative}"));
                }
                if !verify_digest(&bytes, &expected, &algorithm) {
                    return Err(format!("Fabric library не прошла {algorithm}: {relative}"));
                }
                if let Some(parent) = cached.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
                fs::write(&cached, &bytes).map_err(|error| error.to_string())?;
                bytes
            }
        };
        let installed = libraries_root.join(&relative);
        let valid_installed = fs::read(&installed).is_ok_and(|value| verify_digest(&value, &expected, &algorithm));
        if !valid_installed {
            if let Some(parent) = installed.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
            let temporary = installed.with_extension("jar.part");
            fs::write(&temporary, &bytes).map_err(|error| error.to_string())?;
            if installed.exists() { fs::remove_file(&installed).map_err(|error| error.to_string())?; }
            fs::rename(temporary, &installed).map_err(|error| error.to_string())?;
        }
        classpath.push(format!("libraries/{relative}"));
    }
    let state = FabricLaunchState {
        minecraft_version: minecraft_version.into(),
        fabric_loader_version: loader_version.into(),
        main_class: main_class.clone(),
        classpath,
        jvm_args: profile.arguments.as_ref().map(|arguments| arguments.jvm.iter()
            .filter_map(Value::as_str).map(str::to_string).collect()).unwrap_or_default(),
    };
    let launcher_state = root.join("launcher").join("fabric-launch.json");
    if let Some(parent) = launcher_state.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
    fs::write(launcher_state, serde_json::to_vec_pretty(&state).map_err(|e| e.to_string())?)
        .map_err(|error| error.to_string())?;
    Ok((main_class, profile.libraries.len()))
}

pub async fn prepare(
    root: &Path,
    java_major_version: u8,
    minecraft_version: &str,
    fabric_loader_version: &str,
) -> Result<PreparedEnvironment, String> {
    if java_major_version != 21 {
        return Err("Эта версия лаунчера поддерживает только управляемую Java 21".into());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(90))
        .user_agent("skhodka-daunov-launcher/0.1")
        .build().map_err(|error| error.to_string())?;
    let java_version = ensure_java(&client, root).await?;
    let mojang = mojang::prepare(&client, root).await?;
    let (fabric_main_class, fabric_libraries) =
        ensure_fabric(&client, root, minecraft_version, fabric_loader_version).await?;
    Ok(PreparedEnvironment {
        java_version,
        minecraft_version: minecraft_version.into(),
        fabric_loader_version: fabric_loader_version.into(),
        fabric_main_class,
        fabric_libraries,
        mojang_libraries: mojang.libraries,
        mojang_assets: mojang.assets,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_maven_coordinates_to_isolated_library_paths() {
        assert_eq!(
            maven_path("net.fabricmc:fabric-loader:0.16.10").unwrap(),
            "net/fabricmc/fabric-loader/0.16.10/fabric-loader-0.16.10.jar"
        );
        assert_eq!(
            maven_path("group:artifact:1.0:client@zip").unwrap(),
            "group/artifact/1.0/artifact-1.0-client.zip"
        );
    }

    #[test]
    fn rejects_malformed_maven_coordinates() {
        for value in ["group:artifact", "group:..:1.0", "group::1.0", "/absolute"] {
            assert!(maven_path(value).is_err(), "{value} must be rejected");
        }
    }

    #[test]
    fn verifies_supported_artifact_digests() {
        let bytes = b"fabric";
        assert!(verify_digest(bytes, &sha256(bytes), "sha256"));
        assert!(verify_digest(bytes, &hex::encode(Sha1::digest(bytes)), "sha1"));
        assert!(!verify_digest(bytes, "bad", "sha256"));
    }

    #[test]
    fn parses_official_fabric_profile_shape() {
        let profile: FabricProfile = serde_json::from_str(r#"{
          "mainClass":"net.fabricmc.loader.impl.launch.knot.KnotClient",
          "libraries":[{
            "name":"net.fabricmc:fabric-loader:0.16.10",
            "url":"https://maven.fabricmc.net/",
            "sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "size":123
          }],
          "arguments":{"jvm":["-Dfabric.test=true"]}
        }"#).unwrap();
        assert_eq!(profile.main_class.as_str(), Some("net.fabricmc.loader.impl.launch.knot.KnotClient"));
        assert_eq!(profile.libraries[0].size, Some(123));
        assert_eq!(profile.arguments.unwrap().jvm[0].as_str(), Some("-Dfabric.test=true"));
    }
}
