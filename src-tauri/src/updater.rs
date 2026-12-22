use crate::config::AppState;
use futures_util::StreamExt;
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::AsyncWriteExt;

const RELEASES_API_URL: &str =
    "https://api.github.com/repos/Bocchlchan/netease-player/releases?per_page=100";
const UPDATE_PROGRESS_EVENT: &str = "update:download-progress";
const UPDATES_SUBDIR: &str = "ctunes-updates";
const DEFAULT_INSTALLER_NAME: &str = "cTunes-update.dmg";

static DOWNLOAD_IN_PROGRESS: AtomicBool = AtomicBool::new(false);

struct DownloadGuard;

impl DownloadGuard {
    fn try_acquire() -> Option<Self> {
        DOWNLOAD_IN_PROGRESS
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .ok()
            .map(|_| Self)
    }
}

impl Drop for DownloadGuard {
    fn drop(&mut self) {
        DOWNLOAD_IN_PROGRESS.store(false, Ordering::SeqCst);
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub ok: bool,
    pub current_version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latest_version: Option<String>,
    pub has_update: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub download_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sha256: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_notes: Option<String>,
    pub is_dev: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadUpdateResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallUpdateResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDownloadProgress {
    pub downloaded: u64,
    pub total: u64,
    pub percent: u8,
    pub status: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct InstallerAsset {
    url: String,
    sha256: Option<String>,
    size: Option<u64>,
}

fn normalize_version_label(raw: &str) -> String {
    raw.trim()
        .trim_start_matches("mac-")
        .trim_start_matches(['v', 'V'])
        .to_string()
}

fn parse_semver(raw: &str) -> (u64, u64, u64) {
    let cleaned = normalize_version_label(raw);
    let core = cleaned.split(['-', '+']).next().unwrap_or(&cleaned);
    let mut parts = core.split('.').map(|s| s.parse::<u64>().unwrap_or(0));
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

fn is_newer(latest: &str, current: &str) -> bool {
    parse_semver(latest) > parse_semver(current)
}

fn is_allowed_download_url(raw: &str) -> bool {
    let Ok(parsed) = url::Url::parse(raw) else {
        return false;
    };
    if parsed.scheme() != "https" {
        return false;
    }
    matches!(
        parsed.host_str(),
        Some("github.com")
            | Some("objects.githubusercontent.com")
            | Some("release-assets.githubusercontent.com")
            | Some("github-releases.githubusercontent.com")
    )
}

fn release_version(tag: &str) -> Option<&str> {
    let version = tag.strip_prefix("mac-").unwrap_or(tag).strip_prefix('v')?;
    let valid = |part: &str| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit());
    (version.split('.').count() == 3 && version.split('.').all(valid)).then_some(version)
}

fn is_mac_release_download(raw: &str) -> bool {
    let Some((tag, file)) = raw
        .strip_prefix("https://github.com/Bocchlchan/netease-player/releases/download/")
        .and_then(|path| path.split_once('/'))
    else {
        return false;
    };
    let arch = if cfg!(target_arch = "aarch64") { "aarch64" } else { "x64" };
    release_version(tag).is_some_and(|version| file == format!("cTunes_{version}_{arch}.dmg"))
}

fn parse_sha256_digest(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let hex_part = trimmed
        .strip_prefix("sha256:")
        .or_else(|| trimmed.strip_prefix("SHA256:"))?;
    let hex_part = hex_part.trim();
    if hex_part.len() != 64 || !hex_part.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    Some(hex_part.to_ascii_lowercase())
}

fn select_installer_asset(assets: &[Value]) -> Option<InstallerAsset> {
    let extract = |asset: &Value| -> Option<InstallerAsset> {
        let url = asset
            .get("browser_download_url")
            .and_then(|u| u.as_str())?
            .to_string();
        let sha256 = asset
            .get("digest")
            .and_then(|d| d.as_str())
            .and_then(parse_sha256_digest);
        let size = asset.get("size").and_then(|s| s.as_u64());
        Some(InstallerAsset { url, sha256, size })
    };

    let suffix = if cfg!(target_arch = "aarch64") {
        "_aarch64.dmg"
    } else {
        "_x64.dmg"
    };
    assets
        .iter()
        .find(|asset| {
            let name = asset.get("name").and_then(Value::as_str).unwrap_or("");
            name.starts_with("cTunes_") && name.ends_with(suffix)
        })
        .and_then(extract)
}

fn sanitize_installer_name(file_name: &str) -> String {
    let base = file_name
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or(DEFAULT_INSTALLER_NAME);
    let cleaned: String = base
        .chars()
        .map(|c| match c {
            '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '\0' => '_',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty()
        || trimmed.contains("..")
        || !trimmed.to_ascii_lowercase().ends_with(".dmg")
    {
        DEFAULT_INSTALLER_NAME.into()
    } else {
        trimmed.to_string()
    }
}

fn updates_temp_dir() -> PathBuf {
    std::env::temp_dir().join(UPDATES_SUBDIR)
}

fn validate_installer_path(path: &Path, allowed_root: &Path) -> Result<PathBuf, String> {
    let canonical_root =
        std::fs::canonicalize(allowed_root).map_err(|_| "更新缓存目录不存在".to_string())?;
    let canonical_target =
        std::fs::canonicalize(path).map_err(|_| "找不到已下载的安装包".to_string())?;
    if !canonical_target.starts_with(&canonical_root) {
        return Err("安装包路径不在受信任的更新目录内".into());
    }
    if !canonical_target.is_file() {
        return Err("安装包不是有效文件".into());
    }
    let is_dmg = canonical_target
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("dmg"))
        .unwrap_or(false);
    if !is_dmg {
        return Err("安装包格式无效".into());
    }
    Ok(canonical_target)
}

fn verify_sha256_hex(actual_hex: &str, expected_raw: &str) -> Result<(), String> {
    let normalized_expected = expected_raw
        .trim()
        .strip_prefix("sha256:")
        .or_else(|| expected_raw.trim().strip_prefix("SHA256:"))
        .unwrap_or(expected_raw.trim())
        .to_ascii_lowercase();
    if normalized_expected.len() != 64
        || !normalized_expected.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return Err("安装包校验摘要格式无效".into());
    }
    if actual_hex.to_ascii_lowercase() != normalized_expected {
        return Err("安装包 SHA-256 校验失败，已中止更新".into());
    }
    Ok(())
}

fn calc_percent(downloaded: u64, total: u64) -> u8 {
    if total == 0 {
        return 0;
    }
    ((downloaded.saturating_mul(100)) / total).min(100) as u8
}

fn emit_progress(app: &AppHandle, downloaded: u64, total: u64, status: &str) {
    let percent = if status == "ready" {
        100
    } else {
        calc_percent(downloaded, total)
    };
    let _ = app.emit(
        UPDATE_PROGRESS_EVENT,
        UpdateDownloadProgress {
            downloaded,
            total,
            percent,
            status: status.to_string(),
        },
    );
}

fn error_check_result(current: String, error: String) -> UpdateCheckResult {
    UpdateCheckResult {
        ok: false,
        current_version: current,
        latest_version: None,
        has_update: false,
        release_url: None,
        download_url: None,
        sha256: None,
        size: None,
        release_notes: None,
        is_dev: cfg!(debug_assertions),
        error: Some(error),
    }
}

async fn download_installer_internal(
    app: &AppHandle,
    state: &AppState,
    url: &str,
    file_name: &str,
    expected_sha256: Option<&str>,
    expected_size: Option<u64>,
) -> Result<PathBuf, String> {
    if !is_mac_release_download(url) {
        return Err("不受信任的更新下载地址".into());
    }
    let expected = expected_sha256
        .filter(|s| !s.trim().is_empty())
        .ok_or("发布包缺少 SHA-256 校验值")?;
    let _guard =
        DownloadGuard::try_acquire().ok_or_else(|| "更新安装包正在下载中，请稍候".to_string())?;

    let update_dir = updates_temp_dir();
    tokio::fs::create_dir_all(&update_dir)
        .await
        .map_err(|e| format!("创建更新目录失败: {e}"))?;

    let final_name = sanitize_installer_name(file_name);
    let target = update_dir.join(&final_name);
    let part = update_dir.join(format!("{final_name}.part"));
    let _ = tokio::fs::remove_file(&part).await;

    let client = state.http.read().unwrap().clone();
    let res = client
        .get(url)
        .timeout(Duration::from_secs(180))
        .header(
            "User-Agent",
            format!("cTunes/{}", env!("CARGO_PKG_VERSION")),
        )
        .send()
        .await
        .map_err(|e| format!("下载更新失败: {e}"))?;

    if !is_allowed_download_url(res.url().as_str()) {
        return Err("更新重定向目标不受信任".into());
    }
    if !res.status().is_success() {
        return Err(format!("下载失败: HTTP {}", res.status()));
    }

    let total = res
        .content_length()
        .filter(|&len| len > 0)
        .or(expected_size.filter(|&len| len > 0))
        .unwrap_or(0);

    emit_progress(app, 0, total, "downloading");

    let mut file = tokio::fs::File::create(&part)
        .await
        .map_err(|e| format!("创建临时安装包失败: {e}"))?;
    let mut hasher = Sha256::new();
    let mut downloaded: u64 = 0;
    let mut last_percent: i16 = -1;
    let mut last_emit = Instant::now();
    let mut stream = res.bytes_stream();

    while let Some(chunk) = stream.next().await {
        let bytes = match chunk {
            Ok(b) => b,
            Err(e) => {
                drop(file);
                let _ = tokio::fs::remove_file(&part).await;
                emit_progress(app, downloaded, total, "error");
                return Err(format!("下载中断: {e}"));
            }
        };
        if let Err(e) = file.write_all(&bytes).await {
            drop(file);
            let _ = tokio::fs::remove_file(&part).await;
            emit_progress(app, downloaded, total, "error");
            return Err(format!("写入安装包失败: {e}"));
        }
        hasher.update(&bytes);
        downloaded = downloaded.saturating_add(bytes.len() as u64);

        let pct = calc_percent(downloaded, total) as i16;
        if pct != last_percent || last_emit.elapsed() >= Duration::from_millis(120) {
            last_percent = pct;
            last_emit = Instant::now();
            emit_progress(app, downloaded, total, "downloading");
        }
    }

    file.flush()
        .await
        .map_err(|e| format!("保存安装包失败: {e}"))?;
    drop(file);

    if downloaded == 0 {
        let _ = tokio::fs::remove_file(&part).await;
        emit_progress(app, 0, total, "error");
        return Err("下载的安装包为空".into());
    }

    emit_progress(app, downloaded, total.max(downloaded), "verifying");
    let digest = hex::encode(hasher.finalize());
    if expected_size.is_some_and(|size| size != downloaded)
        || verify_sha256_hex(&digest, expected).is_err()
    {
        let _ = tokio::fs::remove_file(&part).await;
        emit_progress(app, downloaded, total.max(downloaded), "error");
        return Err("安装包完整性校验失败，已中止更新".into());
    }

    if tokio::fs::try_exists(&target).await.unwrap_or(false) {
        let _ = tokio::fs::remove_file(&target).await;
    }
    tokio::fs::rename(&part, &target)
        .await
        .map_err(|e| format!("准备安装包失败: {e}"))?;

    tokio::fs::write(target.with_extension("sha256"), &digest)
        .await
        .map_err(|e| e.to_string())?;
    emit_progress(app, downloaded, total.max(downloaded), "ready");
    Ok(target)
}

fn spawn_installer_internal(
    app: &AppHandle,
    state: &AppState,
    path: &Path,
    silent: bool,
) -> Result<(), String> {
    use std::fs;
    use std::process::{Command, Stdio};
    let dmg = validate_installer_path(path, &updates_temp_dir())?;
    let digest = fs::read_to_string(dmg.with_extension("sha256"))
        .map_err(|_| "安装包缺少校验记录，请重新下载")?;
    let mut file = fs::File::open(&dmg).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    std::io::copy(&mut file, &mut hasher).map_err(|e| e.to_string())?;
    verify_sha256_hex(&hex::encode(hasher.finalize()), &digest)?;
    if !silent {
        Command::new("/usr/bin/open")
            .arg(&dmg)
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(());
    }
    if cfg!(debug_assertions) {
        return Err("开发模式请打开磁盘映像手动安装".into());
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let installed = exe
        .ancestors()
        .find(|p| p.extension().is_some_and(|v| v == "app"))
        .ok_or("请先将 cTunes 安装到应用程序目录")?;
    let parent = installed.parent().ok_or("无法定位应用程序目录")?;
    let work = parent.join(format!(".ctunes-update-{:032x}", rand::random::<u128>()));
    fs::create_dir(&work).map_err(|_| "应用程序目录不可写，请打开磁盘映像手动安装")?;
    let mount = work.join("mount");
    let stage = work.join("cTunes.app");
    let result = (|| -> Result<(), String> {
        fs::create_dir(&mount).map_err(|e| e.to_string())?;
        let attached = Command::new("/usr/bin/hdiutil")
            .args([
                "attach",
                "-readonly",
                "-nobrowse",
                "-noautoopen",
                "-mountpoint",
            ])
            .arg(&mount)
            .arg(&dmg)
            .output()
            .map_err(|e| e.to_string())?;
        if !attached.status.success() {
            return Err("无法打开更新磁盘映像".into());
        }
        let copied = Command::new("/usr/bin/ditto")
            .arg(mount.join("cTunes.app"))
            .arg(&stage)
            .status();
        let detached = Command::new("/usr/bin/hdiutil")
            .arg("detach")
            .arg(&mount)
            .status();
        if !detached.is_ok_and(|s| s.success()) {
            return Err("无法卸载更新磁盘映像".into());
        }
        if !copied.is_ok_and(|s| s.success()) {
            return Err("无法复制新版本".into());
        }
        let plist = stage.join("Contents/Info.plist");
        let read_plist = |key: &str| -> Result<String, String> {
            let value = Command::new("/usr/bin/plutil")
                .args(["-extract", key, "raw", "-o", "-"])
                .arg(&plist)
                .output()
                .map_err(|e| e.to_string())?;
            if !value.status.success() {
                return Err("更新应用信息无效".into());
            }
            Ok(String::from_utf8_lossy(&value.stdout).trim().to_string())
        };
        if read_plist("CFBundleIdentifier")? != "com.bocchichan.neteaseplayer"
            || !is_newer(
                &read_plist("CFBundleShortVersionString")?,
                env!("CARGO_PKG_VERSION"),
            )
        {
            return Err("更新应用标识或版本无效".into());
        }
        let arch = if cfg!(target_arch = "aarch64") {
            "arm64"
        } else {
            "x86_64"
        };
        let executable = stage
            .join("Contents/MacOS")
            .join(read_plist("CFBundleExecutable")?);
        if !Command::new("/usr/bin/file")
            .arg("-b")
            .arg(executable)
            .output()
            .is_ok_and(|o| o.status.success() && String::from_utf8_lossy(&o.stdout).contains(arch))
        {
            return Err("更新应用架构不匹配".into());
        }
        if !Command::new("/usr/bin/codesign")
            .args(["--verify", "--deep", "--strict"])
            .arg(&stage)
            .status()
            .is_ok_and(|s| s.success())
        {
            return Err("新版本代码签名校验失败".into());
        }
        let team = |target: &Path| -> Option<String> {
            let output = Command::new("/usr/bin/codesign")
                .args(["-dv", "--verbose=4"])
                .arg(target)
                .output()
                .ok()?;
            String::from_utf8_lossy(&output.stderr)
                .lines()
                .find_map(|line| {
                    line.strip_prefix("TeamIdentifier=")
                        .filter(|id| *id != "not set")
                        .map(str::to_owned)
                })
        };
        if let Some(expected_team) = team(installed) {
            if team(&stage).as_deref() != Some(expected_team.as_str()) {
                return Err("新版本签名与当前应用不一致".into());
            }
        }
        let script = r#"set -eu
pid="$1"; current="$2"; stage="$3"; work="$4"
backup="$work/previous.app"
i=0
while kill -0 "$pid" 2>/dev/null; do
  i=$((i+1)); [ "$i" -lt 60 ] || exit 1; sleep 1
done
if mv "$current" "$backup"; then
  if mv "$stage" "$current" && /usr/bin/open "$current"; then
    rm -rf "$backup"
    rmdir "$work/mount" "$work" 2>/dev/null || true
  else
    [ ! -e "$current" ] || mv "$current" "$work/failed.app"
    mv "$backup" "$current"
    /usr/bin/open "$current"
  fi
else
  /usr/bin/open "$current"
fi
"#;
        let log =
            fs::File::create(updates_temp_dir().join("update.log")).map_err(|e| e.to_string())?;
        Command::new("/bin/sh")
            .arg("-c")
            .arg(script)
            .arg("ctunes-update")
            .arg(std::process::id().to_string())
            .arg(installed)
            .arg(&stage)
            .arg(&work)
            .stdin(Stdio::null())
            .stdout(Stdio::from(log.try_clone().map_err(|e| e.to_string())?))
            .stderr(Stdio::from(log))
            .spawn()
            .map_err(|e| e.to_string())?;
        Ok(())
    })();
    if result.is_err() {
        // Leave a failed mount untouched until it is detached.
        if !mount.exists()
            || Command::new("/usr/bin/hdiutil")
                .arg("detach")
                .arg(&mount)
                .status()
                .is_ok_and(|s| s.success())
            || mount.read_dir().is_ok_and(|mut d| d.next().is_none())
        {
            let _ = fs::remove_dir_all(&work);
        }
        return result;
    }
    state.is_quitting.store(true, Ordering::SeqCst);
    crate::desktop::set_power_save_internal(false);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(160)).await;
        app.exit(0);
    });
    Ok(())
}

#[tauri::command]
pub async fn app_check_update(state: State<'_, AppState>) -> Result<UpdateCheckResult, String> {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let client = state.http.read().unwrap().clone();
    let res = match client
        .get(RELEASES_API_URL)
        .timeout(Duration::from_secs(10))
        .header("User-Agent", format!("cTunes/{current}"))
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
    {
        Ok(r) => r,
        Err(err) => return Ok(error_check_result(current, err.to_string())),
    };

    if res.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(UpdateCheckResult {
            ok: true,
            current_version: current,
            latest_version: None,
            has_update: false,
            release_url: Some("https://github.com/Bocchlchan/netease-player/releases".into()),
            download_url: None,
            sha256: None,
            size: None,
            release_notes: None,
            is_dev: cfg!(debug_assertions),
            error: None,
        });
    }
    if !res.status().is_success() {
        return Ok(error_check_result(
            current,
            format!("HTTP {}", res.status()),
        ));
    }

    let data: Value = match res.json().await {
        Ok(v) => v,
        Err(err) => return Ok(error_check_result(current, err.to_string())),
    };
    let selected = data.as_array().and_then(|releases| {
        releases
            .iter()
            .filter(|r| {
                r.get("draft").and_then(Value::as_bool) != Some(true)
                    && r.get("prerelease").and_then(Value::as_bool) != Some(true)
                    && r.get("tag_name")
                        .and_then(Value::as_str)
                        .and_then(release_version)
                        .is_some()
                    && r.get("assets")
                        .and_then(Value::as_array)
                        .and_then(|assets| select_installer_asset(assets))
                        .is_some_and(|a| a.sha256.is_some() && is_mac_release_download(&a.url))
            })
            .max_by_key(|r| parse_semver(r.get("tag_name").and_then(Value::as_str).unwrap_or("")))
    });
    let data = selected.unwrap_or(&Value::Null);
    let tag = normalize_version_label(data.get("tag_name").and_then(|v| v.as_str()).unwrap_or(""));
    let release_url = data
        .get("html_url")
        .and_then(|v| v.as_str())
        .map(String::from);
    let release_notes = data
        .get("body")
        .and_then(|v| v.as_str())
        .map(|s| s.chars().take(600).collect());
    let asset = data
        .get("assets")
        .and_then(|v| v.as_array())
        .and_then(|assets| select_installer_asset(assets));
    let has_update = !tag.is_empty() && is_newer(&tag, &current);
    Ok(UpdateCheckResult {
        ok: true,
        current_version: current,
        latest_version: (!tag.is_empty()).then_some(tag),
        has_update,
        release_url,
        download_url: asset.as_ref().map(|a| a.url.clone()),
        sha256: asset.as_ref().and_then(|a| a.sha256.clone()),
        size: asset.as_ref().and_then(|a| a.size),
        release_notes,
        is_dev: cfg!(debug_assertions),
        error: None,
    })
}

#[tauri::command]
pub async fn app_download_update(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
    file_name: String,
    expected_sha256: Option<String>,
    expected_size: Option<u64>,
) -> Result<DownloadUpdateResult, String> {
    match download_installer_internal(
        &app,
        &state,
        &url,
        &file_name,
        expected_sha256.as_deref(),
        expected_size,
    )
    .await
    {
        Ok(path) => Ok(DownloadUpdateResult {
            ok: true,
            path: Some(path.to_string_lossy().to_string()),
            error: None,
        }),
        Err(error) => Ok(DownloadUpdateResult {
            ok: false,
            path: None,
            error: Some(error),
        }),
    }
}

#[tauri::command]
pub async fn app_install_update(
    app: AppHandle,
    path: String,
    silent: Option<bool>,
) -> Result<InstallUpdateResult, String> {
    let result = tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        spawn_installer_internal(&app, &state, Path::new(&path), silent.unwrap_or(true))
    })
    .await
    .map_err(|err| err.to_string())?;
    match result {
        Ok(()) => Ok(InstallUpdateResult {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(InstallUpdateResult {
            ok: false,
            error: Some(error),
        }),
    }
}

#[tauri::command]
pub async fn app_download_and_open_update(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
    file_name: String,
) -> Result<DownloadUpdateResult, String> {
    let release = app_check_update(state.clone()).await?;
    if release.download_url.as_deref() != Some(url.as_str()) {
        return Err("更新地址与发布包不匹配".into());
    }
    let path = match download_installer_internal(
        &app,
        &state,
        &url,
        &file_name,
        release.sha256.as_deref(),
        release.size,
    )
    .await
    {
        Ok(p) => p,
        Err(error) => {
            return Ok(DownloadUpdateResult {
                ok: false,
                path: None,
                error: Some(error),
            });
        }
    };
    let use_silent = !cfg!(debug_assertions);
    match spawn_installer_internal(&app, &state, &path, use_silent) {
        Ok(()) => Ok(DownloadUpdateResult {
            ok: true,
            path: Some(path.to_string_lossy().to_string()),
            error: None,
        }),
        Err(error) => Ok(DownloadUpdateResult {
            ok: false,
            path: Some(path.to_string_lossy().to_string()),
            error: Some(error),
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn compares_semver_tags_and_validates_download_hosts() {
        assert!(is_newer("v1.0.1", "1.0.0"));
        assert!(is_newer("1.2.0", "1.1.9"));
        assert!(!is_newer("v1.0.0", "1.0.0"));
        assert_eq!(normalize_version_label("v1.0.2"), "1.0.2");
        assert_eq!(normalize_version_label("V2.3.4"), "2.3.4");
        assert!(!is_newer("0.9.9", "1.0.0"));
        assert!(is_allowed_download_url(
            "https://github.com/Bocchlchan/netease-player/releases/download/v1.0.1/cTunes.dmg"
        ));
        assert!(is_allowed_download_url(
            "https://objects.githubusercontent.com/github-production-release-asset/foo.dmg"
        ));
        assert!(is_allowed_download_url(
            "https://release-assets.githubusercontent.com/github-production-release-asset/1499108326/setup.dmg"
        ));
        assert!(is_allowed_download_url(
            "https://github-releases.githubusercontent.com/foo/bar.dmg"
        ));
        assert!(!is_allowed_download_url(
            "https://release-assets.githubusercontent.com.evil.com/setup.dmg"
        ));
        assert!(!is_allowed_download_url(
            "https://evil-release-assets.githubusercontent.com/setup.dmg"
        ));
        assert!(!is_allowed_download_url("https://example.com/cTunes.dmg"));
        assert!(!is_allowed_download_url("http://github.com/cTunes.dmg"));
    }

    #[test]
    fn accepts_mac_installers_on_standalone_and_shared_releases() {
        let prefix = "https://github.com/Bocchlchan/netease-player/releases/download";
        let arch = if cfg!(target_arch = "aarch64") { "aarch64" } else { "x64" };
        let other_arch = if arch == "aarch64" { "x64" } else { "aarch64" };
        for tag in ["v2.0.40", "mac-v2.0.40"] {
            assert!(is_mac_release_download(&format!("{prefix}/{tag}/cTunes_2.0.40_{arch}.dmg")));
            assert!(!is_mac_release_download(&format!("{prefix}/{tag}/cTunes_2.0.40_{other_arch}.dmg")));
            assert!(!is_mac_release_download(&format!("{prefix}/{tag}/cTunes_2.0.39_{arch}.dmg")));
        }
        assert!(!is_mac_release_download(&format!("{prefix}/mac-sync-v2.0.40/cTunes_2.0.40_{arch}.dmg")));
        assert!(!is_mac_release_download(&format!("{prefix}/v2.0.40/cTunes_2.0.40_x64-setup.exe")));
        assert!(!is_mac_release_download(&format!("https://github.com/other/repo/releases/download/v2.0.40/cTunes_2.0.40_{arch}.dmg")));
    }

    #[test]
    fn parses_digest_and_selects_mac_asset() {
        let valid_hash = "453cf68179c1657db76828dc5611f6f205feb334854fe2a5b9f15d819da3269b";
        assert_eq!(
            parse_sha256_digest(&format!("sha256:{}", valid_hash.to_ascii_uppercase())),
            Some(valid_hash.to_string())
        );
        assert_eq!(parse_sha256_digest("md5:1234"), None);
        assert_eq!(parse_sha256_digest("sha256:abcd"), None);
        assert_eq!(
            parse_sha256_digest(&format!("sha256:z{}", &valid_hash[1..])),
            None
        );

        let name = if cfg!(target_arch = "aarch64") {
            "cTunes_2.0.27_aarch64.dmg"
        } else {
            "cTunes_2.0.27_x64.dmg"
        };
        let assets = vec![
            json!({
                "name": "other-tool.dmg",
                "browser_download_url": "https://github.com/a/b/other-tool.dmg",
                "size": 100
            }),
            json!({
                "name": name,
                "browser_download_url": format!("https://github.com/a/b/{name}"),
                "digest": format!("sha256:{valid_hash}"),
                "size": 3556103
            }),
        ];
        assert_eq!(
            select_installer_asset(&assets),
            Some(InstallerAsset {
                url: format!("https://github.com/a/b/{name}"),
                sha256: Some(valid_hash.into()),
                size: Some(3556103),
            })
        );
    }

    #[test]
    fn sanitizes_names_and_verifies_sha256() {
        assert_eq!(
            sanitize_installer_name("..\\..\\evil:name?.dmg"),
            "evil_name_.dmg"
        );
        assert_eq!(
            sanitize_installer_name("cTunes_2.0.28_x64.dmg"),
            "cTunes_2.0.28_x64.dmg"
        );
        assert_eq!(
            sanitize_installer_name("not-an-installer.zip"),
            DEFAULT_INSTALLER_NAME
        );
        assert_eq!(sanitize_installer_name("..dmg"), DEFAULT_INSTALLER_NAME);

        let hash = hex::encode(Sha256::digest(b"ctunes"));
        assert!(verify_sha256_hex(&hash, &format!("sha256:{hash}")).is_ok());
        assert!(verify_sha256_hex(&hash, &hash.to_ascii_uppercase()).is_ok());
        assert!(verify_sha256_hex(&hash, &"0".repeat(64)).is_err());
        assert!(verify_sha256_hex(&hash, "invalid").is_err());
    }

    #[test]
    fn validates_installer_path_containment() {
        let base = std::env::temp_dir().join(format!("ctunes-upd-test-{}", std::process::id()));
        let allowed = base.join("allowed");
        let outside = base.join("outside");
        std::fs::create_dir_all(&allowed).unwrap();
        std::fs::create_dir_all(&outside).unwrap();

        let good_dmg = allowed.join("cTunes_2.0.28_x64.dmg");
        let bad_ext = allowed.join("cTunes.txt");
        let bad_loc = outside.join("cTunes_2.0.28_x64.dmg");
        std::fs::write(&good_dmg, b"ok").unwrap();
        std::fs::write(&bad_ext, b"no").unwrap();
        std::fs::write(&bad_loc, b"no").unwrap();

        assert!(validate_installer_path(&good_dmg, &allowed).is_ok());
        assert!(validate_installer_path(&bad_ext, &allowed).is_err());
        assert!(validate_installer_path(&bad_loc, &allowed).is_err());
        assert!(validate_installer_path(
            &allowed.join("..\\outside\\cTunes_2.0.28_x64.dmg"),
            &allowed
        )
        .is_err());

        let _ = std::fs::remove_dir_all(&base);
    }
}
