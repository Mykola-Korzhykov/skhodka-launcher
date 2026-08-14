use futures_util::{stream, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha1::{Digest, Sha1};
use std::{
    collections::HashMap,
    fs,
    io::Cursor,
    path::{Path, PathBuf},
};

const VERSION_MANIFEST_URL: &str =
    "https://launchermeta.mojang.com/mc/game/version_manifest_v2.json";
const VERSION_ID: &str = "1.21.1";

#[derive(Deserialize)]
struct VersionManifest {
    versions: Vec<VersionReference>,
}

#[derive(Deserialize)]
struct VersionReference {
    id: String,
    url: String,
    sha1: String,
}

#[derive(Clone, Deserialize)]
struct Download {
    sha1: String,
    size: u64,
    url: String,
    path: Option<String>,
}

#[derive(Deserialize)]
struct VersionDownloads {
    client: Download,
}

#[derive(Deserialize)]
struct AssetIndexReference {
    id: String,
    sha1: String,
    size: u64,
    url: String,
}

#[derive(Deserialize)]
struct AssetIndex {
    objects: HashMap<String, AssetObject>,
}

#[derive(Clone, Deserialize)]
struct AssetObject {
    hash: String,
    size: u64,
}

#[derive(Deserialize)]
struct VersionMetadata {
    id: String,
    #[serde(rename = "mainClass")]
    main_class: String,
    arguments: VersionArguments,
    downloads: VersionDownloads,
    libraries: Vec<Library>,
    #[serde(rename = "assetIndex")]
    asset_index: AssetIndexReference,
}

#[derive(Deserialize)]
struct VersionArguments {
    #[serde(default)]
    game: Vec<Argument>,
    #[serde(default)]
    jvm: Vec<Argument>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Argument {
    Plain(String),
    Conditional { rules: Vec<Rule>, value: Value },
}

#[derive(Deserialize)]
struct Library {
    name: String,
    downloads: LibraryDownloads,
    rules: Option<Vec<Rule>>,
    natives: Option<HashMap<String, String>>,
    extract: Option<ExtractRules>,
}

#[derive(Deserialize)]
struct LibraryDownloads {
    artifact: Option<Download>,
    classifiers: Option<HashMap<String, Download>>,
}

#[derive(Deserialize)]
struct ExtractRules {
    #[serde(default)]
    exclude: Vec<String>,
}

#[derive(Deserialize)]
struct Rule {
    action: String,
    os: Option<RuleOs>,
    features: Option<HashMap<String, bool>>,
}

#[derive(Deserialize)]
struct RuleOs {
    name: Option<String>,
    arch: Option<String>,
    version: Option<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MojangLaunchState {
    pub version_id: String,
    pub main_class: String,
    pub asset_index_id: String,
    pub classpath: Vec<String>,
    pub jvm_args: Vec<String>,
    pub game_args: Vec<String>,
    pub natives_directory: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MojangPrepared {
    pub libraries: usize,
    pub assets: usize,
}

fn sha1(bytes: &[u8]) -> String {
    hex::encode(Sha1::digest(bytes))
}

fn trusted_metadata_url(value: &str) -> bool {
    url::Url::parse(value).ok().is_some_and(|url| {
        url.scheme() == "https" && matches!(
            url.host_str(),
            Some("launchermeta.mojang.com" | "piston-meta.mojang.com")
        )
    })
}

fn trusted_data_url(value: &str) -> bool {
    url::Url::parse(value).ok().is_some_and(|url| {
        url.scheme() == "https" && matches!(
            url.host_str(),
            Some(
                "piston-data.mojang.com" |
                "piston-meta.mojang.com" |
                "launchermeta.mojang.com" |
                "libraries.minecraft.net" |
                "resources.download.minecraft.net"
            )
        )
    })
}

fn write_metadata_cache(file: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    fs::write(file, bytes).map_err(|error| error.to_string())?;
    fs::write(file.with_extension("json.sha1"), sha1(bytes)).map_err(|error| error.to_string())
}

fn read_metadata_cache(file: &Path) -> Result<Vec<u8>, String> {
    let bytes = fs::read(file).map_err(|error| error.to_string())?;
    let expected = fs::read_to_string(file.with_extension("json.sha1"))
        .map_err(|_| "У Mojang metadata cache отсутствует SHA-1".to_string())?;
    if sha1(&bytes) != expected.trim() {
        return Err("Mojang metadata cache повреждён".into());
    }
    Ok(bytes)
}

async fn fetch_manifest(client: &reqwest::Client, cache: &Path) -> Result<Vec<u8>, String> {
    match client.get(VERSION_MANIFEST_URL).send().await {
        Ok(response) if response.status().is_success() => {
            let bytes = response.bytes().await.map_err(|error| error.to_string())?.to_vec();
            write_metadata_cache(cache, &bytes)?;
            Ok(bytes)
        }
        _ => read_metadata_cache(cache).map_err(|_| {
            "Mojang version manifest недоступен и проверенного offline cache нет".to_string()
        }),
    }
}

async fn fetch_exact(
    client: &reqwest::Client,
    download: &Download,
    cache: &Path,
) -> Result<Vec<u8>, String> {
    if download.sha1.len() != 40 || !trusted_data_url(&download.url) {
        return Err("Mojang download metadata не прошли проверку".into());
    }
    if let Ok(bytes) = fs::read(cache) {
        if verify_download(&bytes, download) {
            return Ok(bytes);
        }
    }
    let bytes = client.get(&download.url).send().await
        .map_err(|error| format!("Mojang download недоступен: {error}"))?
        .error_for_status().map_err(|error| error.to_string())?
        .bytes().await.map_err(|error| error.to_string())?.to_vec();
    if !verify_download(&bytes, download) {
        return Err(format!("Mojang download не прошёл SHA-1: {}", download.url));
    }
    if let Some(parent) = cache.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    fs::write(cache, &bytes).map_err(|error| error.to_string())?;
    Ok(bytes)
}

fn verify_download(bytes: &[u8], download: &Download) -> bool {
    bytes.len() as u64 == download.size && sha1(bytes) == download.sha1
}

fn rule_matches(rule: &Rule) -> bool {
    if let Some(os) = &rule.os {
        if os.name.as_deref().is_some_and(|name| name != "windows") {
            return false;
        }
        if os.arch.as_deref().is_some_and(|arch| {
            !matches!(arch, "x86_64" | "amd64" | "x64")
        }) {
            return false;
        }
        // Version-regex rules cannot be evaluated safely without a trusted Windows version source.
        if os.version.is_some() {
            return false;
        }
    }
    if rule.features.as_ref().is_some_and(|features| {
        features.values().any(|required| *required)
    }) {
        return false;
    }
    true
}

fn rules_allow(rules: Option<&[Rule]>) -> bool {
    let Some(rules) = rules else { return true };
    let mut allowed = false;
    for rule in rules {
        if rule_matches(rule) {
            allowed = rule.action == "allow";
        }
    }
    allowed
}

fn resolved_arguments(arguments: &[Argument]) -> Vec<String> {
    let mut result = Vec::new();
    for argument in arguments {
        match argument {
            Argument::Plain(value) => result.push(value.clone()),
            Argument::Conditional { rules, value } if rules_allow(Some(rules)) => {
                if let Some(value) = value.as_str() {
                    result.push(value.to_string());
                } else if let Some(values) = value.as_array() {
                    result.extend(values.iter().filter_map(Value::as_str).map(str::to_string));
                }
            }
            Argument::Conditional { .. } => {}
        }
    }
    result
}

fn safe_library_path(download: &Download) -> Result<PathBuf, String> {
    let value = download.path.as_deref().ok_or_else(|| "Mojang library path отсутствует".to_string())?;
    let path = Path::new(value);
    if path.is_absolute() || value.contains('\\') ||
        path.components().any(|part| !matches!(part, std::path::Component::Normal(_))) {
        return Err(format!("Небезопасный Mojang library path: {value}"));
    }
    Ok(path.to_path_buf())
}

fn extract_natives(
    archives: &[(Vec<u8>, Vec<String>)],
    destination: &Path,
) -> Result<(), String> {
    let staging = destination.with_extension("staging");
    let _ = fs::remove_dir_all(&staging);
    fs::create_dir_all(&staging).map_err(|error| error.to_string())?;
    for (bytes, excludes) in archives {
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes))
            .map_err(|error| format!("Некорректный native archive: {error}"))?;
        for index in 0..archive.len() {
            let mut file = archive.by_index(index).map_err(|error| error.to_string())?;
            let relative = file.enclosed_name()
                .ok_or_else(|| "Native archive содержит path traversal".to_string())?;
            let normalized = relative.to_string_lossy().replace('\\', "/");
            if normalized.starts_with("META-INF/") ||
                excludes.iter().any(|prefix| normalized.starts_with(prefix)) ||
                file.is_dir() {
                continue;
            }
            let output = staging.join(relative);
            if let Some(parent) = output.parent() {
                fs::create_dir_all(parent).map_err(|error| error.to_string())?;
            }
            let mut target = fs::File::create(output).map_err(|error| error.to_string())?;
            std::io::copy(&mut file, &mut target).map_err(|error| error.to_string())?;
        }
    }
    let backup = destination.with_extension("previous");
    let _ = fs::remove_dir_all(&backup);
    if destination.exists() {
        fs::rename(destination, &backup).map_err(|error| error.to_string())?;
    }
    if let Err(error) = fs::rename(&staging, destination) {
        if backup.exists() { let _ = fs::rename(&backup, destination); }
        return Err(format!("Не удалось атомарно установить native libraries: {error}"));
    }
    let _ = fs::remove_dir_all(backup);
    Ok(())
}

async fn ensure_asset(
    client: reqwest::Client,
    object: AssetObject,
    objects_root: PathBuf,
) -> Result<(), String> {
    if object.hash.len() != 40 || !object.hash.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err("Некорректный hash Mojang asset".into());
    }
    let relative = Path::new(&object.hash[..2]).join(&object.hash);
    let destination = objects_root.join(&relative);
    if let Ok(bytes) = fs::read(&destination) {
        if bytes.len() as u64 == object.size && sha1(&bytes) == object.hash {
            return Ok(());
        }
    }
    let url = format!(
        "https://resources.download.minecraft.net/{}/{}",
        &object.hash[..2], object.hash
    );
    let bytes = client.get(url).send().await.map_err(|error| error.to_string())?
        .error_for_status().map_err(|error| error.to_string())?
        .bytes().await.map_err(|error| error.to_string())?.to_vec();
    if bytes.len() as u64 != object.size || sha1(&bytes) != object.hash {
        return Err("Mojang asset не прошёл SHA-1".into());
    }
    if let Some(parent) = destination.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let temporary = destination.with_extension("part");
    fs::write(&temporary, bytes).map_err(|error| error.to_string())?;
    if destination.exists() { fs::remove_file(&destination).map_err(|error| error.to_string())?; }
    fs::rename(temporary, destination).map_err(|error| error.to_string())
}

pub async fn prepare(client: &reqwest::Client, root: &Path) -> Result<MojangPrepared, String> {
    let cache = root.join("cache").join("mojang");
    let instance = root.join("instance");
    let manifest_bytes = fetch_manifest(client, &cache.join("version_manifest_v2.json")).await?;
    let manifest: VersionManifest = serde_json::from_slice(&manifest_bytes)
        .map_err(|error| format!("Некорректный Mojang version manifest: {error}"))?;
    let reference = manifest.versions.into_iter().find(|version| version.id == VERSION_ID)
        .ok_or_else(|| "Minecraft 1.21.1 отсутствует в Mojang manifest".to_string())?;
    if reference.sha1.len() != 40 || !trusted_metadata_url(&reference.url) {
        return Err("Ссылка metadata Minecraft 1.21.1 недоверенная".into());
    }
    let version_file = cache.join("versions").join(format!("{VERSION_ID}.json"));
    let version_bytes = match fs::read(&version_file) {
        Ok(bytes) if sha1(&bytes) == reference.sha1 => bytes,
        _ => {
            let bytes = client.get(reference.url).send().await.map_err(|error| error.to_string())?
                .error_for_status().map_err(|error| error.to_string())?
                .bytes().await.map_err(|error| error.to_string())?.to_vec();
            if sha1(&bytes) != reference.sha1 {
                return Err("Metadata Minecraft 1.21.1 не прошли SHA-1".into());
            }
            if let Some(parent) = version_file.parent() {
                fs::create_dir_all(parent).map_err(|error| error.to_string())?;
            }
            fs::write(&version_file, &bytes).map_err(|error| error.to_string())?;
            bytes
        }
    };
    let metadata: VersionMetadata = serde_json::from_slice(&version_bytes)
        .map_err(|error| format!("Некорректная metadata Minecraft 1.21.1: {error}"))?;
    if metadata.id != VERSION_ID {
        return Err("Mojang metadata содержит другую версию".into());
    }

    let client_cache = cache.join("versions").join(VERSION_ID).join("client.jar");
    let client_bytes = fetch_exact(client, &metadata.downloads.client, &client_cache).await?;
    let client_install = instance.join("versions").join(VERSION_ID).join("client.jar");
    if let Some(parent) = client_install.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
    if !fs::read(&client_install).is_ok_and(|bytes| sha1(&bytes) == metadata.downloads.client.sha1) {
        fs::write(&client_install, client_bytes).map_err(|error| error.to_string())?;
    }

    let libraries_root = instance.join("libraries");
    let cache_libraries = cache.join("libraries");
    let mut classpath = vec![format!("versions/{VERSION_ID}/client.jar")];
    let mut native_archives = Vec::new();
    for library in metadata.libraries.iter().filter(|library| rules_allow(library.rules.as_deref())) {
        if let Some(download) = &library.downloads.artifact {
            let relative = safe_library_path(download)?;
            let bytes = fetch_exact(client, download, &cache_libraries.join(&relative)).await?;
            let installed = libraries_root.join(&relative);
            if !fs::read(&installed).is_ok_and(|value| sha1(&value) == download.sha1) {
                if let Some(parent) = installed.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
                fs::write(&installed, bytes).map_err(|error| error.to_string())?;
            }
            classpath.push(format!("libraries/{}", relative.to_string_lossy().replace('\\', "/")));
        }
        if let Some(classifier_template) = library.natives.as_ref().and_then(|natives| natives.get("windows")) {
            let classifier = classifier_template.replace("${arch}", "64");
            let download = library.downloads.classifiers.as_ref()
                .and_then(|classifiers| classifiers.get(&classifier))
                .ok_or_else(|| format!("Native classifier отсутствует: {} {classifier}", library.name))?;
            let relative = safe_library_path(download)?;
            let bytes = fetch_exact(client, download, &cache_libraries.join(relative)).await?;
            native_archives.push((bytes, library.extract.as_ref()
                .map(|extract| extract.exclude.clone()).unwrap_or_default()));
        }
    }
    let natives = instance.join("versions").join(VERSION_ID).join("natives");
    extract_natives(&native_archives, &natives)?;

    let asset_download = Download {
        sha1: metadata.asset_index.sha1.clone(),
        size: metadata.asset_index.size,
        url: metadata.asset_index.url.clone(),
        path: None,
    };
    let asset_index_bytes = fetch_exact(
        client,
        &asset_download,
        &cache.join("assets").join("indexes").join(format!("{}.json", metadata.asset_index.id)),
    ).await?;
    let asset_index: AssetIndex = serde_json::from_slice(&asset_index_bytes)
        .map_err(|error| format!("Некорректный Mojang asset index: {error}"))?;
    let installed_index = instance.join("assets").join("indexes")
        .join(format!("{}.json", metadata.asset_index.id));
    if let Some(parent) = installed_index.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
    fs::write(installed_index, &asset_index_bytes).map_err(|error| error.to_string())?;
    let asset_count = asset_index.objects.len();
    let objects_root = instance.join("assets").join("objects");
    let results = stream::iter(asset_index.objects.into_values().map(|object| {
        ensure_asset(client.clone(), object, objects_root.clone())
    })).buffer_unordered(8).collect::<Vec<_>>().await;
    for result in results { result?; }

    let state = MojangLaunchState {
        version_id: VERSION_ID.into(),
        main_class: metadata.main_class,
        asset_index_id: metadata.asset_index.id,
        classpath,
        jvm_args: resolved_arguments(&metadata.arguments.jvm),
        game_args: resolved_arguments(&metadata.arguments.game),
        natives_directory: format!("versions/{VERSION_ID}/natives"),
    };
    let state_file = root.join("launcher").join("mojang-launch.json");
    if let Some(parent) = state_file.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
    fs::write(state_file, serde_json::to_vec_pretty(&state).map_err(|e| e.to_string())?)
        .map_err(|error| error.to_string())?;
    Ok(MojangPrepared { libraries: state.classpath.len(), assets: asset_count })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn rejects_checksum_mismatch() {
        let download = Download {
            sha1: "0".repeat(40),
            size: 3,
            url: "https://piston-data.mojang.com/test".into(),
            path: Some("a/b.jar".into()),
        };
        assert!(!verify_download(b"abc", &download));
    }

    #[test]
    fn validates_official_metadata_hosts_and_pinned_version_shape() {
        let manifest: VersionManifest = serde_json::from_str(r#"{
          "versions":[{
            "id":"1.21.1",
            "url":"https://piston-meta.mojang.com/v1/packages/hash/1.21.1.json",
            "sha1":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
          }]
        }"#).unwrap();
        let version = &manifest.versions[0];
        assert_eq!(version.id, VERSION_ID);
        assert!(trusted_metadata_url(&version.url));
        assert!(!trusted_metadata_url("https://evil.example/1.21.1.json"));
    }

    #[test]
    fn rejects_unsafe_library_paths() {
        for path in ["../evil.jar", "C:\\evil.jar", "/absolute.jar"] {
            let download = Download {
                sha1: "0".repeat(40), size: 0,
                url: "https://libraries.minecraft.net/test".into(),
                path: Some(path.into()),
            };
            assert!(safe_library_path(&download).is_err());
        }
    }

    #[test]
    fn native_extraction_rejects_traversal() {
        let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
        writer.start_file("../escape.dll", zip::write::SimpleFileOptions::default()).unwrap();
        writer.write_all(b"evil").unwrap();
        let bytes = writer.finish().unwrap().into_inner();
        let destination = std::env::temp_dir().join(format!("skhodka-native-test-{}", std::process::id()));
        assert!(extract_natives(&[(bytes, vec![])], &destination).is_err());
        let _ = fs::remove_dir_all(destination);
    }

    #[test]
    fn validates_cached_metadata_digest() {
        let directory = std::env::temp_dir().join(format!("skhodka-cache-test-{}", std::process::id()));
        fs::create_dir_all(&directory).unwrap();
        let file = directory.join("metadata.json");
        write_metadata_cache(&file, b"{}").unwrap();
        assert_eq!(read_metadata_cache(&file).unwrap(), b"{}");
        fs::write(&file, b"tampered").unwrap();
        assert!(read_metadata_cache(&file).is_err());
        let _ = fs::remove_dir_all(directory);
    }

    #[test]
    fn reuses_valid_download_cache_without_network() {
        let directory = std::env::temp_dir().join(format!("skhodka-offline-test-{}", std::process::id()));
        fs::create_dir_all(&directory).unwrap();
        let file = directory.join("client.jar");
        fs::write(&file, b"cached").unwrap();
        let download = Download {
            sha1: sha1(b"cached"),
            size: 6,
            url: "https://piston-data.mojang.com/offline-not-requested".into(),
            path: None,
        };
        let client = reqwest::Client::new();
        let bytes = tauri::async_runtime::block_on(fetch_exact(&client, &download, &file)).unwrap();
        assert_eq!(bytes, b"cached");
        let _ = fs::remove_dir_all(directory);
    }
}
