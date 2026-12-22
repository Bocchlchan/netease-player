use crate::config::AppState;
use futures_util::StreamExt;
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};
use tokio::io::AsyncWriteExt;

const RELEASES_API_URL: &str =
    "https://api.github.com/repos/Bocchlchan/netease-player/releases/latest";
const UPDATE_PROGRESS_EVENT: &str = "update:download-progress";
const UPDATES_SUBDIR: &str = "ctunes-updates";
const DEFAULT_INSTALLER_NAME: &str = "cTunes-update-setup.exe";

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
    raw.trim().trim_start_matches(['v', 'V']).to_string()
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

    assets
        .iter()
        .find(|asset| {
            let name = asset
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            name.ends_with("x64-setup.exe") || name.ends_with("-setup.exe")
        })
        .or_else(|| {
            assets.iter().find(|asset| {
                asset
                    .get("name")
                    .and_then(|v| v.as_str())
                    .map(|n| n.to_ascii_lowercase().ends_with(".exe"))
                    .unwrap_or(false)
            })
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
        || !trimmed.to_ascii_lowercase().ends_with(".exe")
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
    let canonical_root = std::fs::canonicalize(allowed_root)
        .map_err(|_| "更新缓存目录不存在".to_string())?;
    let canonical_target =
        std::fs::canonicalize(path).map_err(|_| "找不到已下载的安装包".to_string())?;
    if !canonical_target.starts_with(&canonical_root) {
        return Err("安装包路径不在受信任的更新目录内".into());
    }
    if !canonical_target.is_file() {
        return Err("安装包不是有效文件".into());
    }
    let is_exe = canonical_target
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("exe"))
        .unwrap_or(false);
    if !is_exe {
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
    if normalized_expected.len() != 64 || !normalized_expected.bytes().all(|b| b.is_ascii_hexdigit())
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

#[cfg(any(windows, test))]
fn build_silent_update_script() -> &'static str {
    "$ErrorActionPreference = 'SilentlyContinue'\n\
$log = $env:CTUNES_UPD_LOG\n\
function Write-UpdLog([string]$msg) {\n\
  if ($log) { Add-Content -LiteralPath $log -Value (\"[{0:o}] {1}\" -f (Get-Date), $msg) -Encoding UTF8 }\n\
}\n\
$oldPid = 0\n\
[void][int]::TryParse($env:CTUNES_UPD_PID, [ref]$oldPid)\n\
$installer = $env:CTUNES_UPD_INSTALLER\n\
$exe = $env:CTUNES_UPD_EXE\n\
$dir = $env:CTUNES_UPD_DIR\n\
Write-UpdLog \"start pid=$oldPid installer=$installer exe=$exe dir=$dir\"\n\
if ($oldPid -gt 0) {\n\
  try { Wait-Process -Id $oldPid -Timeout 30 -ErrorAction SilentlyContinue } catch {}\n\
}\n\
Start-Sleep -Milliseconds 450\n\
if (-not $installer -or -not (Test-Path -LiteralPath $installer)) {\n\
  Write-UpdLog 'missing installer'\n\
  exit 1\n\
}\n\
$argStr = '/UPDATE /S'\n\
if ($dir -and -not $dir.Contains('\"') -and -not $dir.Contains(\"`r\") -and -not $dir.Contains(\"`n\")) {\n\
  $argStr = \"/UPDATE /S /D=$dir\"\n\
}\n\
Write-UpdLog \"running args=$argStr\"\n\
$proc = Start-Process -FilePath $installer -ArgumentList $argStr -Wait -PassThru\n\
$code = if ($proc) { $proc.ExitCode } else { -1 }\n\
Write-UpdLog \"installer exit=$code\"\n\
Start-Sleep -Milliseconds 350\n\
if ($code -eq 0) {\n\
  Remove-Item -LiteralPath $installer -Force -ErrorAction SilentlyContinue\n\
}\n\
if ($exe -and (Test-Path -LiteralPath $exe)) {\n\
  Write-UpdLog \"relaunching $exe\"\n\
  Start-Process -FilePath $exe -WorkingDirectory (Split-Path -Parent $exe)\n\
} else {\n\
  Write-UpdLog 'exe not found after update'\n\
}\n"
}

#[cfg(any(windows, test))]
fn encode_powershell_command(script: &str) -> String {
    use base64::Engine;
    let utf16_le: Vec<u8> = script
        .encode_utf16()
        .flat_map(|unit| unit.to_le_bytes())
        .collect();
    base64::engine::general_purpose::STANDARD.encode(utf16_le)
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
    if !is_allowed_download_url(url) {
        return Err("不受信任的更新下载地址".into());
    }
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
        .header("User-Agent", format!("cTunes/{}", env!("CARGO_PKG_VERSION")))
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

    if let Some(expected) = expected_sha256.filter(|s| !s.trim().is_empty()) {
        emit_progress(app, downloaded, total.max(downloaded), "verifying");
        let digest = hex::encode(hasher.finalize());
        if let Err(err) = verify_sha256_hex(&digest, expected) {
            let _ = tokio::fs::remove_file(&part).await;
            emit_progress(app, downloaded, total.max(downloaded), "error");
            return Err(err);
        }
    }

    if tokio::fs::try_exists(&target).await.unwrap_or(false) {
        let _ = tokio::fs::remove_file(&target).await;
    }
    tokio::fs::rename(&part, &target)
        .await
        .map_err(|e| format!("准备安装包失败: {e}"))?;

    emit_progress(app, downloaded, total.max(downloaded), "ready");
    Ok(target)
}

fn spawn_installer_internal(
    app: &AppHandle,
    state: &AppState,
    path: &Path,
    silent: bool,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Stdio;

        let verified_path = validate_installer_path(path, &updates_temp_dir())?;
        if !silent {
            std::process::Command::new(&verified_path)
                .spawn()
                .map_err(|e| format!("启动安装程序失败: {e}"))?;
            return Ok(());
        }

        if cfg!(debug_assertions) {
            return Err("开发模式下不执行自动静默覆盖安装，请使用正式版或发布页安装包".into());
        }

        let current_exe =
            std::env::current_exe().map_err(|e| format!("无法获取当前程序路径: {e}"))?;
        let install_dir = current_exe
            .parent()
            .map(|p| p.to_path_buf())
            .unwrap_or_default();
        let log_path = updates_temp_dir().join("update.log");

        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;

        let encoded_script = encode_powershell_command(build_silent_update_script());

        std::process::Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-ExecutionPolicy",
                "Bypass",
                "-EncodedCommand",
                &encoded_script,
            ])
            .env("CTUNES_UPD_PID", std::process::id().to_string())
            .env("CTUNES_UPD_INSTALLER", &verified_path)
            .env("CTUNES_UPD_EXE", &current_exe)
            .env("CTUNES_UPD_DIR", &install_dir)
            .env("CTUNES_UPD_LOG", &log_path)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP)
            .spawn()
            .map_err(|e| format!("启动静默更新脚本失败: {e}"))?;

        state.is_quitting.store(true, Ordering::SeqCst);
        crate::desktop::set_power_save_internal(false);

        let app_handle = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(160)).await;
            app_handle.exit(0);
        });
        Ok(())
    }

    #[cfg(not(windows))]
    {
        let _ = (app, state, path, silent);
        Err("当前平台暂不支持自动静默更新".into())
    }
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
    let tag = normalize_version_label(
        data.get("tag_name")
            .and_then(|v| v.as_str())
            .unwrap_or(""),
    );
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
pub fn app_install_update(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    silent: Option<bool>,
) -> Result<InstallUpdateResult, String> {
    let run_silent = silent.unwrap_or(true);
    match spawn_installer_internal(&app, &state, Path::new(&path), run_silent) {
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
    let path = match download_installer_internal(&app, &state, &url, &file_name, None, None).await {
        Ok(p) => p,
        Err(error) => {
            return Ok(DownloadUpdateResult {
                ok: false,
                path: None,
                error: Some(error),
            });
        }
    };
    let use_silent = cfg!(windows) && !cfg!(debug_assertions);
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
            "https://github.com/Bocchlchan/netease-player/releases/download/v1.0.1/cTunes.exe"
        ));
        assert!(is_allowed_download_url(
            "https://objects.githubusercontent.com/github-production-release-asset/foo.exe"
        ));
        assert!(is_allowed_download_url(
            "https://release-assets.githubusercontent.com/github-production-release-asset/1499108326/setup.exe"
        ));
        assert!(is_allowed_download_url(
            "https://github-releases.githubusercontent.com/foo/bar.exe"
        ));
        assert!(!is_allowed_download_url(
            "https://release-assets.githubusercontent.com.evil.com/setup.exe"
        ));
        assert!(!is_allowed_download_url(
            "https://evil-release-assets.githubusercontent.com/setup.exe"
        ));
        assert!(!is_allowed_download_url("https://example.com/cTunes.exe"));
        assert!(!is_allowed_download_url("http://github.com/cTunes.exe"));
    }

    #[test]
    fn parses_digest_and_selects_setup_asset() {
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

        let assets = vec![
            json!({
                "name": "other-tool.exe",
                "browser_download_url": "https://github.com/a/b/other-tool.exe",
                "size": 100
            }),
            json!({
                "name": "cTunes_2.0.27_x64-setup.exe",
                "browser_download_url": "https://github.com/a/b/cTunes_2.0.27_x64-setup.exe",
                "digest": format!("sha256:{valid_hash}"),
                "size": 3556103
            }),
        ];
        assert_eq!(
            select_installer_asset(&assets),
            Some(InstallerAsset {
                url: "https://github.com/a/b/cTunes_2.0.27_x64-setup.exe".into(),
                sha256: Some(valid_hash.into()),
                size: Some(3556103),
            })
        );
    }

    #[test]
    fn sanitizes_names_and_verifies_sha256() {
        assert_eq!(
            sanitize_installer_name("..\\..\\evil:name?.exe"),
            "evil_name_.exe"
        );
        assert_eq!(
            sanitize_installer_name("cTunes_2.0.28_x64-setup.exe"),
            "cTunes_2.0.28_x64-setup.exe"
        );
        assert_eq!(
            sanitize_installer_name("not-an-installer.zip"),
            DEFAULT_INSTALLER_NAME
        );
        assert_eq!(sanitize_installer_name("..exe"), DEFAULT_INSTALLER_NAME);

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

        let good_exe = allowed.join("cTunes_2.0.28_x64-setup.exe");
        let bad_ext = allowed.join("cTunes.txt");
        let bad_loc = outside.join("cTunes_2.0.28_x64-setup.exe");
        std::fs::write(&good_exe, b"ok").unwrap();
        std::fs::write(&bad_ext, b"no").unwrap();
        std::fs::write(&bad_loc, b"no").unwrap();

        assert!(validate_installer_path(&good_exe, &allowed).is_ok());
        assert!(validate_installer_path(&bad_ext, &allowed).is_err());
        assert!(validate_installer_path(&bad_loc, &allowed).is_err());
        assert!(validate_installer_path(&allowed.join("..\\outside\\cTunes_2.0.28_x64-setup.exe"), &allowed).is_err());

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn silent_script_uses_update_silent_flags_and_env_vars() {
        use base64::Engine;
        let script = build_silent_update_script();
        assert!(script.contains("/UPDATE /S"));
        assert!(script.contains("$env:CTUNES_UPD_PID"));
        assert!(script.contains("$env:CTUNES_UPD_INSTALLER"));
        assert!(script.contains("$env:CTUNES_UPD_EXE"));
        assert!(script.contains("$env:CTUNES_UPD_DIR"));

        let encoded = encode_powershell_command(script);
        let raw = base64::engine::general_purpose::STANDARD
            .decode(encoded)
            .unwrap();
        let decoded_units: Vec<u16> = raw
            .chunks_exact(2)
            .map(|b| u16::from_le_bytes([b[0], b[1]]))
            .collect();
        let decoded = String::from_utf16(&decoded_units).unwrap();
        assert_eq!(decoded, script);
    }
}
