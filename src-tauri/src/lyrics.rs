use crate::config::AppState;
use crate::library::{get_local_music_dirs_for_app, is_path_in_allowed_dirs};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use encoding_rs::{GB18030, UTF_16BE, UTF_16LE};
use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::fs;
use std::path::Path;
use std::time::Duration;
use tauri::{AppHandle, State};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalLrcResult {
    pub ok: bool,
    pub lrc: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_name: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrapeSources {
    pub kugou: Option<bool>,
    pub lrclib: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrapeParams {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub duration_sec: Option<f64>,
    pub sources: Option<ScrapeSources>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalLyricCandidate {
    pub source: String,
    pub source_label: String,
    pub title: String,
    pub artist: String,
    pub duration_sec: f64,
    pub lrc: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrapeResult {
    pub ok: bool,
    pub candidates: Vec<ExternalLyricCandidate>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslateParams {
    pub texts: Option<Vec<String>>,
    pub to: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BingTranslationItem {
    pub text: String,
    pub detected_lang: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslateResult {
    pub ok: bool,
    pub items: Vec<BingTranslationItem>,
}

fn decode_lrc_bytes(buf: &[u8]) -> String {
    if buf.is_empty() {
        return String::new();
    }
    if buf.len() >= 2 && buf[0] == 0xff && buf[1] == 0xfe {
        return UTF_16LE
            .decode(buf)
            .0
            .trim_start_matches('\u{feff}')
            .to_string();
    }
    if buf.len() >= 2 && buf[0] == 0xfe && buf[1] == 0xff {
        return UTF_16BE
            .decode(buf)
            .0
            .trim_start_matches('\u{feff}')
            .to_string();
    }
    if let Ok(utf8) = std::str::from_utf8(buf) {
        return utf8.trim_start_matches('\u{feff}').to_string();
    }
    GB18030
        .decode(buf)
        .0
        .trim_start_matches('\u{feff}')
        .to_string()
}

fn unescape_lrc_entities(text: &str) -> String {
    text.replace("\r\n", "\n")
        .replace("&apos;", "'")
        .replace("&quot;", "\"")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
}

async fn fetch_json_with_timeout(client: &reqwest::Client, url: &str, timeout_ms: u64) -> Option<Value> {
    let res = client
        .get(url)
        .timeout(Duration::from_millis(timeout_ms))
        .header("User-Agent", "cTunes/1.0.0")
        .send()
        .await
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    res.json::<Value>().await.ok()
}

fn enc_param(raw: &str) -> String {
    utf8_percent_encode(raw, NON_ALPHANUMERIC).to_string()
}

async fn scrape_kugou(
    client: &reqwest::Client,
    title: &str,
    artist: &str,
    duration_sec: f64,
) -> Vec<ExternalLyricCandidate> {
    let keyword = [title, artist]
        .iter()
        .copied()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    if keyword.is_empty() {
        return vec![];
    }
    let search_url = format!(
        "https://mobileservice.kugou.com/api/v3/search/song?format=json&keyword={}&page=1&pagesize=8&showtype=1",
        enc_param(&keyword)
    );
    let Some(search_data) = fetch_json_with_timeout(client, &search_url, 4800).await else {
        return vec![];
    };
    let Some(list) = search_data
        .get("data")
        .and_then(|d| d.get("info"))
        .and_then(|i| i.as_array())
    else {
        return vec![];
    };

    let norm_artist: String = artist
        .to_lowercase()
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect();
    let mut ranked: Vec<(&Value, f64)> = list
        .iter()
        .filter(|item| item.get("hash").and_then(|h| h.as_str()).is_some_and(|s| !s.is_empty()))
        .map(|item| {
            let dur = item.get("duration").and_then(|d| d.as_f64()).unwrap_or(0.0);
            let dur_penalty = if duration_sec > 0.0 && dur > 0.0 {
                (dur - duration_sec).abs()
            } else {
                0.0
            };
            let singer_norm: String = item
                .get("singername")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_lowercase()
                .chars()
                .filter(|c| !c.is_whitespace())
                .collect();
            let song_norm: String = item
                .get("songname")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_lowercase()
                .chars()
                .filter(|c| !c.is_whitespace())
                .collect();
            let artist_matched = !norm_artist.is_empty()
                && (singer_norm.contains(&norm_artist)
                    || norm_artist.contains(&singer_norm)
                    || song_norm.contains(&norm_artist));
            let rank_cost = dur_penalty - if artist_matched { 1000.0 } else { 0.0 };
            (item, rank_cost)
        })
        .collect();
    ranked.sort_by(|a, b| a.1.total_cmp(&b.1));
    ranked.truncate(3);

    let mut results = Vec::new();
    for (item, _) in ranked {
        let hash = item.get("hash").and_then(|h| h.as_str()).unwrap_or("");
        let dur_sec = item.get("duration").and_then(|d| d.as_f64()).unwrap_or(0.0);
        let dur_ms = (dur_sec * 1000.0).round().max(0.0) as u64;
        let cand_url = format!(
            "https://krcs.kugou.com/search?ver=1&man=yes&client=mobi&keyword={}&duration={dur_ms}&hash={}",
            enc_param(&keyword),
            enc_param(hash)
        );
        let Some(cand_data) = fetch_json_with_timeout(client, &cand_url, 4800).await else {
            continue;
        };
        let Some(cands) = cand_data.get("candidates").and_then(|c| c.as_array()) else {
            continue;
        };
        for cand in cands.iter().take(2) {
            let id = cand
                .get("id")
                .and_then(|v| v.as_str().map(String::from).or_else(|| v.as_i64().map(|n| n.to_string())))
                .unwrap_or_default();
            let accesskey = cand
                .get("accesskey")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if id.is_empty() || accesskey.is_empty() {
                continue;
            }
            let dl_url = format!(
                "https://lyrics.kugou.com/download?ver=1&client=pc&id={}&accesskey={}&fmt=lrc&charset=utf8",
                enc_param(&id),
                enc_param(accesskey)
            );
            let Some(dl_data) = fetch_json_with_timeout(client, &dl_url, 4800).await else {
                continue;
            };
            let Some(content_b64) = dl_data.get("content").and_then(|v| v.as_str()) else {
                continue;
            };
            let Ok(decoded) = BASE64.decode(content_b64.trim()) else {
                continue;
            };
            let raw_lrc = unescape_lrc_entities(&String::from_utf8_lossy(&decoded));
            if raw_lrc.trim().is_empty() {
                continue;
            }
            let cand_dur = cand
                .get("duration")
                .and_then(|d| d.as_f64())
                .map(|ms| (ms / 1000.0).round())
                .unwrap_or(0.0);
            results.push(ExternalLyricCandidate {
                source: "kugou".into(),
                source_label: "酷狗音乐".into(),
                title: item
                    .get("songname")
                    .or_else(|| cand.get("song"))
                    .and_then(|v| v.as_str())
                    .unwrap_or(title)
                    .to_string(),
                artist: item
                    .get("singername")
                    .or_else(|| cand.get("singer"))
                    .and_then(|v| v.as_str())
                    .unwrap_or(artist)
                    .to_string(),
                duration_sec: if dur_sec > 0.0 { dur_sec } else { cand_dur },
                lrc: raw_lrc,
            });
            break;
        }
    }
    results
}

async fn scrape_lrclib(
    client: &reqwest::Client,
    title: &str,
    artist: &str,
) -> Vec<ExternalLyricCandidate> {
    if title.is_empty() {
        return vec![];
    }
    let mut urls = Vec::new();
    if !artist.is_empty() {
        urls.push(format!(
            "https://lrclib.net/api/search?track_name={}&artist_name={}",
            enc_param(title),
            enc_param(artist)
        ));
    }
    let q = [title, artist]
        .iter()
        .copied()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    urls.push(format!("https://lrclib.net/api/search?q={}", enc_param(&q)));

    let mut seen_ids = HashSet::new();
    let mut results = Vec::new();
    for url in urls {
        let Some(data) = fetch_json_with_timeout(client, &url, 4800).await else {
            continue;
        };
        let Some(list) = data.as_array() else {
            continue;
        };
        for item in list.iter().take(8) {
            let Some(synced) = item.get("syncedLyrics").and_then(|v| v.as_str()) else {
                continue;
            };
            if synced.trim().is_empty() {
                continue;
            }
            let id = item.get("id").and_then(|v| v.as_i64()).unwrap_or(0);
            if id != 0 && !seen_ids.insert(id) {
                continue;
            }
            results.push(ExternalLyricCandidate {
                source: "lrclib".into(),
                source_label: "LRCLIB".into(),
                title: item
                    .get("trackName")
                    .and_then(|v| v.as_str())
                    .unwrap_or(title)
                    .to_string(),
                artist: item
                    .get("artistName")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string(),
                duration_sec: item.get("duration").and_then(|v| v.as_f64()).unwrap_or(0.0),
                lrc: unescape_lrc_entities(synced),
            });
        }
        if results.len() >= 3 {
            break;
        }
    }
    results
}

async fn translate_chunk_bing(
    client: &reqwest::Client,
    texts: &[String],
    target_lang: &str,
) -> Option<Vec<BingTranslationItem>> {
    let url = format!(
        "https://edge.microsoft.com/translate/translatetext?from=&to={}",
        enc_param(target_lang)
    );
    let res = client
        .post(&url)
        .timeout(Duration::from_secs(7))
        .header("Content-Type", "application/json")
        .header(
            "User-Agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
        )
        .json(texts)
        .send()
        .await
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    let data = res.json::<Value>().await.ok()?;
    let arr = data.as_array()?;
    if arr.len() != texts.len() {
        return None;
    }
    Some(
        arr.iter()
            .map(|entry| BingTranslationItem {
                text: entry
                    .get("translations")
                    .and_then(|t| t.as_array())
                    .and_then(|a| a.first())
                    .and_then(|f| f.get("text"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string(),
                detected_lang: entry
                    .get("detectedLanguage")
                    .and_then(|d| d.get("language"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string(),
            })
            .collect(),
    )
}

#[tauri::command]
pub fn lyric_read_local_lrc(
    app: AppHandle,
    state: State<'_, AppState>,
    audio_path: String,
) -> LocalLrcResult {
    if audio_path.is_empty() {
        return LocalLrcResult {
            ok: false,
            lrc: String::new(),
            file_name: None,
        };
    }
    let resolved = Path::new(&audio_path);
    let Some(parent) = resolved.parent() else {
        return LocalLrcResult {
            ok: false,
            lrc: String::new(),
            file_name: None,
        };
    };
    let allowed = get_local_music_dirs_for_app(&app, &state);
    if !is_path_in_allowed_dirs(resolved, &allowed) {
        return LocalLrcResult {
            ok: false,
            lrc: String::new(),
            file_name: None,
        };
    }
    let stem = resolved
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    let direct = parent.join(format!("{stem}.lrc"));
    let target = if direct.exists() {
        Some(direct)
    } else {
        let lower_name = format!("{stem}.lrc").to_lowercase();
        fs::read_dir(parent).ok().and_then(|entries| {
            entries.flatten().find_map(|e| {
                if e.file_type().ok()?.is_file()
                    && e.file_name().to_string_lossy().to_lowercase() == lower_name
                {
                    Some(e.path())
                } else {
                    None
                }
            })
        })
    };
    let Some(target_path) = target else {
        return LocalLrcResult {
            ok: false,
            lrc: String::new(),
            file_name: None,
        };
    };
    let Ok(buf) = fs::read(&target_path) else {
        return LocalLrcResult {
            ok: false,
            lrc: String::new(),
            file_name: None,
        };
    };
    let lrc = decode_lrc_bytes(&buf).trim().to_string();
    if lrc.is_empty() {
        LocalLrcResult {
            ok: false,
            lrc: String::new(),
            file_name: None,
        }
    } else {
        LocalLrcResult {
            ok: true,
            lrc,
            file_name: target_path
                .file_name()
                .map(|n| n.to_string_lossy().to_string()),
        }
    }
}

#[tauri::command]
pub async fn lyric_scrape_external(
    state: State<'_, AppState>,
    params: ScrapeParams,
) -> Result<ScrapeResult, String> {
    let title = params.title.unwrap_or_default().trim().to_string();
    let artist = params.artist.unwrap_or_default().trim().to_string();
    let duration_sec = params.duration_sec.unwrap_or(0.0);
    if title.is_empty() {
        return Ok(ScrapeResult {
            ok: true,
            candidates: vec![],
        });
    }
    let sources = params.sources.unwrap_or(ScrapeSources {
        kugou: Some(true),
        lrclib: Some(true),
    });
    let client = state.http.read().unwrap().clone();
    let use_kugou = sources.kugou.unwrap_or(true);
    let use_lrclib = sources.lrclib.unwrap_or(true);

    let (k_res, l_res) = tokio::join!(
        async {
            if use_kugou {
                scrape_kugou(&client, &title, &artist, duration_sec).await
            } else {
                vec![]
            }
        },
        async {
            if use_lrclib {
                scrape_lrclib(&client, &title, &artist).await
            } else {
                vec![]
            }
        }
    );
    let mut candidates = k_res;
    candidates.extend(l_res);
    Ok(ScrapeResult {
        ok: true,
        candidates,
    })
}

#[tauri::command]
pub async fn lyric_translate_bing(
    state: State<'_, AppState>,
    params: TranslateParams,
) -> Result<TranslateResult, String> {
    let raw_texts = params.texts.unwrap_or_default();
    let target_lang = params.to.unwrap_or_else(|| "zh-Hans".into());
    if raw_texts.is_empty() {
        return Ok(TranslateResult {
            ok: true,
            items: vec![],
        });
    }

    let mut chunks: Vec<Vec<String>> = Vec::new();
    let mut cur: Vec<String> = Vec::new();
    let mut cur_chars = 0usize;
    for line in raw_texts {
        let clipped: String = line.chars().take(400).collect();
        let len = clipped.chars().count();
        if cur.len() >= 35 || (!cur.is_empty() && cur_chars + len > 2400) {
            chunks.push(std::mem::take(&mut cur));
            cur_chars = 0;
        }
        cur.push(clipped);
        cur_chars += len;
    }
    if !cur.is_empty() {
        chunks.push(cur);
    }

    let client = state.http.read().unwrap().clone();
    let mut items = Vec::new();
    for chunk in chunks {
        let Some(translated) = translate_chunk_bing(&client, &chunk, &target_lang).await else {
            return Ok(TranslateResult {
                ok: false,
                items: vec![],
            });
        };
        items.extend(translated);
    }
    Ok(TranslateResult { ok: true, items })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_utf16be_and_utf8_lrc_buffers() {
        let mut be = vec![0xfe, 0xff];
        for u in "[00:00]本地歌词".encode_utf16() {
            be.extend_from_slice(&u.to_be_bytes());
        }
        assert_eq!(decode_lrc_bytes(&be), "[00:00]本地歌词");
        assert_eq!(decode_lrc_bytes("[00:01]Hello".as_bytes()), "[00:01]Hello");
    }
}

