use crate::config::AppState;
use futures_util::StreamExt;
use serde::Serialize;
use serde_json::Value;
use std::time::Duration;
use tauri::State;
use tokio::io::AsyncWriteExt;

const RELEASES_API_URL: &str =
    "https://api.github.com/repos/Bocchlchan/netease-player/releases/latest";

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
    pub release_notes: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadUpdateResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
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
        Some("github.com") | Some("objects.githubusercontent.com")
    )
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
        Err(err) => {
            return Ok(UpdateCheckResult {
                ok: false,
                current_version: current,
                latest_version: None,
                has_update: false,
                release_url: None,
                download_url: None,
                release_notes: None,
                error: Some(err.to_string()),
            });
        }
    };

    if res.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(UpdateCheckResult {
            ok: true,
            current_version: current,
            latest_version: None,
            has_update: false,
            release_url: Some("https://github.com/Bocchlchan/netease-player/releases".into()),
            download_url: None,
            release_notes: None,
            error: None,
        });
    }
    if !res.status().is_success() {
        return Ok(UpdateCheckResult {
            ok: false,
            current_version: current,
            latest_version: None,
            has_update: false,
            release_url: None,
            download_url: None,
            release_notes: None,
            error: Some(format!("HTTP {}", res.status())),
        });
    }

    let data: Value = match res.json().await {
        Ok(v) => v,
        Err(err) => {
            return Ok(UpdateCheckResult {
                ok: false,
                current_version: current,
                latest_version: None,
                has_update: false,
                release_url: None,
                download_url: None,
                release_notes: None,
                error: Some(err.to_string()),
            });
        }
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
    let download_url = data
        .get("assets")
        .and_then(|v| v.as_array())
        .and_then(|assets| {
            assets.iter().find_map(|asset| {
                let name = asset.get("name")?.as_str()?.to_ascii_lowercase();
                if name.ends_with(".exe") {
                    asset
                        .get("browser_download_url")
                        .and_then(|u| u.as_str())
                        .map(String::from)
                } else {
                    None
                }
            })
        });
    let has_update = !tag.is_empty() && is_newer(&tag, &current);
    Ok(UpdateCheckResult {
        ok: true,
        current_version: current,
        latest_version: (!tag.is_empty()).then_some(tag),
        has_update,
        release_url,
        download_url,
        release_notes,
        error: None,
    })
}

#[tauri::command]
pub async fn app_download_and_open_update(
    state: State<'_, AppState>,
    url: String,
    file_name: String,
) -> Result<DownloadUpdateResult, String> {
    if !is_allowed_download_url(&url) {
        return Ok(DownloadUpdateResult {
            ok: false,
            error: Some("不受信任的更新下载地址".into()),
        });
    }
    let safe_name: String = file_name
        .chars()
        .map(|c| match c {
            '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            _ => c,
        })
        .collect();
    let final_name = if safe_name.to_ascii_lowercase().ends_with(".exe") {
        safe_name
    } else {
        "cTunes-update-setup.exe".into()
    };
    let target = std::env::temp_dir().join(final_name);
    let client = state.http.read().unwrap().clone();
    let res = client
        .get(&url)
        .timeout(Duration::from_secs(180))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Ok(DownloadUpdateResult {
            ok: false,
            error: Some(format!("下载失败: HTTP {}", res.status())),
        });
    }
    let mut file = tokio::fs::File::create(&target)
        .await
        .map_err(|e| e.to_string())?;
    let mut stream = res.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let bytes = chunk.map_err(|e| e.to_string())?;
        file.write_all(&bytes).await.map_err(|e| e.to_string())?;
    }
    file.flush().await.map_err(|e| e.to_string())?;
    drop(file);

    #[cfg(windows)]
    {
        let _ = std::process::Command::new(&target).spawn();
    }
    Ok(DownloadUpdateResult {
        ok: true,
        error: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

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
        assert!(!is_allowed_download_url("https://example.com/cTunes.exe"));
        assert!(!is_allowed_download_url("http://github.com/cTunes.exe"));
    }
}
