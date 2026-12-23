use crate::config::AppState;
use crate::library::{get_local_music_dirs_for_app, is_path_in_allowed_dirs};
use crate::lyrics_crypto::{
    decrypt_kugou_krc, decrypt_kuwo_lrcx, decrypt_qq_qrc, encode_kuwo_lrc_query,
};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use encoding_rs::{GB18030, UTF_16BE, UTF_16LE};
use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::fs;
use std::path::Path;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, State};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalLrcResult {
    pub ok: bool,
    pub lrc: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub format: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrapeSources {
    pub amll: Option<bool>,
    pub qq: Option<bool>,
    pub kugou: Option<bool>,
    pub kuwo: Option<bool>,
    pub lrclib: Option<bool>,
    pub youtube: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrapeParams {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub duration_sec: Option<f64>,
    pub netease_id: Option<i64>,
    pub include_plain: Option<bool>,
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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub format: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tlyric: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub romalrc: Option<String>,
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

async fn fetch_json_with_timeout(
    client: &reqwest::Client,
    url: &str,
    timeout_ms: u64,
) -> Option<Value> {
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

async fn fetch_text_with_timeout(
    client: &reqwest::Client,
    url: &str,
    timeout_ms: u64,
) -> Option<String> {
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
    res.text().await.ok()
}

fn enc_param(raw: &str) -> String {
    utf8_percent_encode(raw, NON_ALPHANUMERIC).to_string()
}

fn compact_lower(raw: &str) -> String {
    raw.to_lowercase()
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect()
}

fn json_nonzero_flag(val: Option<&Value>) -> bool {
    match val {
        Some(Value::Number(n)) => n.as_i64().unwrap_or(0) != 0,
        Some(Value::String(s)) => {
            let trimmed = s.trim();
            !trimmed.is_empty() && trimmed != "0"
        }
        _ => false,
    }
}

fn decode_b64_utf8(raw: &str) -> Option<String> {
    let decoded = BASE64.decode(raw.trim()).ok()?;
    let text = String::from_utf8_lossy(&decoded).trim_start_matches('\u{feff}').to_string();
    if text.trim().is_empty() {
        None
    } else {
        Some(text)
    }
}

fn extract_amll_meta(ttml: &str, key: &str) -> Option<String> {
    let needle = format!("key=\"{key}\" value=\"");
    let start = ttml.find(&needle)? + needle.len();
    let end = ttml[start..].find('"')?;
    let val = unescape_lrc_entities(&ttml[start..start + end]).trim().to_string();
    if val.is_empty() { None } else { Some(val) }
}

fn parse_ttml_dur_sec(ttml: &str) -> f64 {
    let Some(start) = ttml.find("<body") else {
        return 0.0;
    };
    let head = &ttml[start..];
    let Some(d_pos) = head.find("dur=\"") else {
        return 0.0;
    };
    let rest = &head[d_pos + 5..];
    let Some(end) = rest.find('"') else {
        return 0.0;
    };
    let raw = rest[..end].trim().trim_end_matches('s');
    let parts: Vec<f64> = raw
        .split(':')
        .filter_map(|p| p.parse::<f64>().ok())
        .collect();
    match parts.as_slice() {
        [s] => *s,
        [m, s] => m * 60.0 + s,
        [h, m, s] => h * 3600.0 + m * 60.0 + s,
        _ => 0.0,
    }
}

async fn fetch_amll_ttml_by_path(
    client: &reqwest::Client,
    rel_path: &str,
    fallback_title: &str,
    fallback_artist: &str,
    fallback_dur_sec: f64,
) -> Option<ExternalLyricCandidate> {
    let url = format!("https://cdn.jsdelivr.net/gh/amll-dev/amll-ttml-db@main/{rel_path}");
    let ttml = fetch_text_with_timeout(client, &url, 4200).await?;
    if !ttml.contains("<tt") || !ttml.contains("<p") {
        return None;
    }
    let meta_dur = parse_ttml_dur_sec(&ttml);
    Some(ExternalLyricCandidate {
        source: "amll".into(),
        source_label: "AMLL 逐字库".into(),
        title: extract_amll_meta(&ttml, "musicName").unwrap_or_else(|| fallback_title.to_string()),
        artist: extract_amll_meta(&ttml, "artists").unwrap_or_else(|| fallback_artist.to_string()),
        duration_sec: if meta_dur > 0.0 { meta_dur } else { fallback_dur_sec },
        lrc: ttml,
        format: Some("ttml".into()),
        tlyric: None,
        romalrc: None,
    })
}

async fn scrape_amll(
    client: &reqwest::Client,
    netease_id: i64,
    title: &str,
    artist: &str,
    duration_sec: f64,
) -> Vec<ExternalLyricCandidate> {
    if netease_id <= 0 {
        return vec![];
    }
    match fetch_amll_ttml_by_path(
        client,
        &format!("ncm-lyrics/{netease_id}.ttml"),
        title,
        artist,
        duration_sec,
    )
    .await
    {
        Some(cand) => vec![cand],
        None => vec![],
    }
}

async fn scrape_qq(
    client: &reqwest::Client,
    title: &str,
    artist: &str,
    duration_sec: f64,
    include_amll_qq: bool,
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

    let search_id = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos()
        .to_string();
    let search_body = json!({
        "comm": { "ct": 11, "cv": "1003006", "v": "1003006", "tmeAppID": "qqmusic" },
        "req": {
            "module": "music.search.SearchCgiService",
            "method": "DoSearchForQQMusicDesktop",
            "param": {
                "query": keyword,
                "num_per_page": 6,
                "page_num": 1,
                "search_type": 0,
                "grp": 1,
                "searchid": search_id,
            }
        }
    });

    struct QqSongItem {
        id: i64,
        mid: String,
        name: String,
        singer: String,
        duration_sec: f64,
    }

    let mut songs: Vec<QqSongItem> = Vec::new();
    if let Ok(resp) = client
        .post("https://u.y.qq.com/cgi-bin/musicu.fcg")
        .timeout(Duration::from_millis(4500))
        .header("Content-Type", "application/json")
        .header("Cookie", "tmeLoginType=-1;")
        .header("User-Agent", "okhttp/3.14.9")
        .json(&search_body)
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(data) = resp.json::<Value>().await {
                if let Some(list) = data
                    .pointer("/req/data/body/song/list")
                    .and_then(|v| v.as_array())
                {
                    for item in list {
                        let id = item.get("id").and_then(|v| v.as_i64()).unwrap_or(0);
                        let mid = item
                            .get("mid")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string();
                        if mid.is_empty() {
                            continue;
                        }
                        let singer = item
                            .get("singer")
                            .and_then(|v| v.as_array())
                            .map(|arr| {
                                arr.iter()
                                    .filter_map(|s| s.get("name").and_then(|n| n.as_str()))
                                    .collect::<Vec<_>>()
                                    .join("/")
                            })
                            .unwrap_or_default();
                        songs.push(QqSongItem {
                            id,
                            mid,
                            name: item
                                .get("name")
                                .and_then(|v| v.as_str())
                                .unwrap_or(title)
                                .to_string(),
                            singer,
                            duration_sec: item
                                .get("interval")
                                .and_then(|v| v.as_f64())
                                .unwrap_or(0.0),
                        });
                    }
                }
            }
        }
    }

    if songs.is_empty() {
        let sb_url = format!(
            "https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg?key={}&format=json",
            enc_param(&keyword)
        );
        if let Ok(resp) = client
            .get(&sb_url)
            .timeout(Duration::from_millis(4000))
            .header("Referer", "https://y.qq.com/")
            .header("User-Agent", "Mozilla/5.0")
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(data) = resp.json::<Value>().await {
                    if let Some(list) = data
                        .pointer("/data/song/itemlist")
                        .and_then(|v| v.as_array())
                    {
                        for item in list {
                            let id = item
                                .get("id")
                                .and_then(|v| v.as_i64().or_else(|| v.as_str()?.parse().ok()))
                                .unwrap_or(0);
                            let mid = item
                                .get("mid")
                                .and_then(|v| v.as_str())
                                .unwrap_or("")
                                .to_string();
                            if mid.is_empty() {
                                continue;
                            }
                            songs.push(QqSongItem {
                                id,
                                mid,
                                name: item
                                    .get("name")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or(title)
                                    .to_string(),
                                singer: item
                                    .get("singer")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("")
                                    .to_string(),
                                duration_sec: 0.0,
                            });
                        }
                    }
                }
            }
        }
    }

    if songs.is_empty() {
        return vec![];
    }

    let norm_artist = compact_lower(artist);
    let mut ranked: Vec<(QqSongItem, f64)> = songs
        .into_iter()
        .map(|item| {
            let dur_penalty = if duration_sec > 0.0 && item.duration_sec > 0.0 {
                (item.duration_sec - duration_sec).abs()
            } else {
                0.0
            };
            let singer_norm = compact_lower(&item.singer);
            let artist_matched = !norm_artist.is_empty()
                && !singer_norm.is_empty()
                && (singer_norm.contains(&norm_artist) || norm_artist.contains(&singer_norm));
            let cost = dur_penalty - if artist_matched { 1000.0 } else { 0.0 };
            (item, cost)
        })
        .collect();
    ranked.sort_by(|a, b| a.1.total_cmp(&b.1));
    ranked.truncate(3);

    let mut results = Vec::new();
    for (idx, (item, _)) in ranked.into_iter().enumerate() {
        if include_amll_qq && idx == 0 && item.id > 0 {
            if let Some(amll_qq) = fetch_amll_ttml_by_path(
                client,
                &format!("qq-lyrics/{}.ttml", item.id),
                &item.name,
                &item.singer,
                item.duration_sec,
            )
            .await
            {
                results.push(amll_qq);
            }
        }

        let payload = json!({
            "comm": { "ct": 11, "cv": "1003006", "v": "1003006", "tmeAppID": "qqmusic" },
            "lyric": {
                "module": "music.musichallSong.PlayLyricInfo",
                "method": "GetPlayLyricInfo",
                "param": {
                    "songID": item.id.max(0),
                    "songMID": item.mid,
                    "qrc": 1,
                    "qrc_t": 0,
                    "roma": 1,
                    "roma_t": 0,
                    "trans": 1,
                    "trans_t": 0,
                    "crypt": 1,
                    "lrc_t": 0,
                    "type": 0,
                }
            }
        });
        let Ok(resp) = client
            .post("https://u.y.qq.com/cgi-bin/musicu.fcg")
            .timeout(Duration::from_millis(4500))
            .header("Content-Type", "application/json")
            .header("Cookie", "tmeLoginType=-1;")
            .header("User-Agent", "okhttp/3.14.9")
            .json(&payload)
            .send()
            .await
        else {
            continue;
        };
        if !resp.status().is_success() {
            continue;
        }
        let Ok(data) = resp.json::<Value>().await else {
            continue;
        };
        let Some(ld) = data.pointer("/lyric/data") else {
            continue;
        };

        let raw_lyric = ld.get("lyric").and_then(|v| v.as_str()).unwrap_or("");
        let is_qrc = json_nonzero_flag(ld.get("qrc_t"));
        let decoded_lyric = if !raw_lyric.is_empty() {
            decrypt_qq_qrc(raw_lyric).or_else(|| decode_b64_utf8(raw_lyric))
        } else {
            None
        };
        let Some(lyric_text) = decoded_lyric.filter(|s| !s.trim().is_empty()) else {
            continue;
        };

        let format = if is_qrc || lyric_text.contains("LyricContent=") {
            "qrc"
        } else {
            "lrc"
        };

        let tlyric = ld
            .get("trans")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty() && json_nonzero_flag(ld.get("trans_t")))
            .and_then(|s| decrypt_qq_qrc(s).or_else(|| decode_b64_utf8(s)));
        let romalrc = ld
            .get("roma")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty() && json_nonzero_flag(ld.get("roma_t")))
            .and_then(|s| decrypt_qq_qrc(s).or_else(|| decode_b64_utf8(s)));

        results.push(ExternalLyricCandidate {
            source: "qq".into(),
            source_label: "QQ 音乐".into(),
            title: item.name,
            artist: item.singer,
            duration_sec: item.duration_sec,
            lrc: lyric_text,
            format: Some(format.into()),
            tlyric,
            romalrc,
        });
        if format == "qrc" && results.len() >= 2 {
            break;
        }
    }

    results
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
    let Some(search_data) = fetch_json_with_timeout(client, &search_url, 4500).await else {
        return vec![];
    };
    let Some(list) = search_data
        .get("data")
        .and_then(|d| d.get("info"))
        .and_then(|i| i.as_array())
    else {
        return vec![];
    };

    let norm_artist = compact_lower(artist);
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
            let singer_norm = compact_lower(
                item.get("singername")
                    .and_then(|v| v.as_str())
                    .unwrap_or(""),
            );
            let song_norm = compact_lower(
                item.get("songname")
                    .and_then(|v| v.as_str())
                    .unwrap_or(""),
            );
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
        let Some(cand_data) = fetch_json_with_timeout(client, &cand_url, 4500).await else {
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

            // Try word-by-word KRC first, then fall back to plain LRC.
            let krc_url = format!(
                "https://lyrics.kugou.com/download?ver=1&client=pc&id={}&accesskey={}&fmt=krc&charset=utf8",
                enc_param(&id),
                enc_param(accesskey)
            );
            let mut picked: Option<(String, &'static str)> = None;
            if let Some(dl_data) = fetch_json_with_timeout(client, &krc_url, 4500).await {
                if let Some(content_b64) = dl_data.get("content").and_then(|v| v.as_str()) {
                    if let Some(krc_text) = decrypt_kugou_krc(content_b64) {
                        picked = Some((krc_text, "krc"));
                    }
                }
            }
            if picked.is_none() {
                let lrc_url = format!(
                    "https://lyrics.kugou.com/download?ver=1&client=pc&id={}&accesskey={}&fmt=lrc&charset=utf8",
                    enc_param(&id),
                    enc_param(accesskey)
                );
                if let Some(dl_data) = fetch_json_with_timeout(client, &lrc_url, 4500).await {
                    if let Some(content_b64) = dl_data.get("content").and_then(|v| v.as_str()) {
                        if let Ok(decoded) = BASE64.decode(content_b64.trim()) {
                            let raw_lrc = unescape_lrc_entities(&String::from_utf8_lossy(&decoded));
                            if !raw_lrc.trim().is_empty() {
                                picked = Some((raw_lrc, "lrc"));
                            }
                        }
                    }
                }
            }
            let Some((lyric_text, format)) = picked else {
                continue;
            };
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
                lrc: lyric_text,
                format: Some(format.into()),
                tlyric: None,
                romalrc: None,
            });
            break;
        }
    }
    results
}

fn format_lrc_timestamp(sec: f64) -> String {
    let total_cs = (sec.max(0.0) * 100.0).round() as u64;
    let min = total_cs / 6000;
    let rem_s = (total_cs % 6000) / 100;
    let cs = total_cs % 100;
    format!("[{min:02}:{rem_s:02}.{cs:02}]")
}

fn is_kuwo_translation_notice(text: &str) -> bool {
    let trimmed = text.trim();
    trimmed.starts_with("以下歌词翻译由") && trimmed.ends_with("提供")
}

fn parse_kuwo_lrclist_entries(entries: &[(f64, String)]) -> (String, Option<String>) {
    if entries.is_empty() {
        return (String::new(), None);
    }
    let mut dup_pairs = 0usize;
    let mut i = 1usize;
    while i + 1 < entries.len() {
        if (entries[i].0 - entries[i + 1].0).abs() < 0.005 {
            dup_pairs += 1;
            i += 2;
        } else {
            i += 1;
        }
    }
    if dup_pairs >= 3 && dup_pairs * 2 >= entries.len() / 2 {
        let mut orig_lines: Vec<(f64, String)> = Vec::new();
        let mut trans_lines: Vec<String> = Vec::new();
        let mut idx = 0usize;
        while idx < entries.len() {
            if idx > 0
                && idx + 1 < entries.len()
                && (entries[idx].0 - entries[idx + 1].0).abs() < 0.005
            {
                if let Some((prev_time, _)) = orig_lines.last() {
                    let tr = entries[idx].1.trim();
                    if !tr.is_empty() && !is_kuwo_translation_notice(tr) {
                        trans_lines.push(format!("{}{}", format_lrc_timestamp(*prev_time), tr));
                    }
                }
                let next_orig = entries[idx + 1].1.trim();
                if !next_orig.is_empty() {
                    orig_lines.push((entries[idx + 1].0, next_orig.to_string()));
                }
                idx += 2;
                continue;
            }
            if idx + 1 == entries.len() && orig_lines.len() > trans_lines.len() {
                if let Some((prev_time, _)) = orig_lines.last() {
                    let tr = entries[idx].1.trim();
                    if !tr.is_empty() && !is_kuwo_translation_notice(tr) {
                        trans_lines.push(format!("{}{}", format_lrc_timestamp(*prev_time), tr));
                    }
                }
                break;
            }
            let text = entries[idx].1.trim();
            if !text.is_empty() {
                orig_lines.push((entries[idx].0, text.to_string()));
            }
            idx += 1;
        }
        let lrc = orig_lines
            .into_iter()
            .map(|(t, s)| format!("{}{}", format_lrc_timestamp(t), s))
            .collect::<Vec<_>>()
            .join("\n");
        let tlyric = (!trans_lines.is_empty()).then(|| trans_lines.join("\n"));
        return (lrc, tlyric);
    }

    let lrc = entries
        .iter()
        .filter_map(|(t, s)| {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(format!("{}{}", format_lrc_timestamp(*t), trimmed))
            }
        })
        .collect::<Vec<_>>()
        .join("\n");
    (lrc, None)
}

async fn scrape_kuwo(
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
        "https://search.kuwo.cn/r.s?client=kt&all={}&pn=0&rn=6&vipver=1&ft=music&encoding=utf8&rformat=json&mobi=1",
        enc_param(&keyword)
    );
    let Some(search_text) = fetch_text_with_timeout(client, &search_url, 4500).await else {
        return vec![];
    };
    let search_data: Value = serde_json::from_str(&search_text)
        .or_else(|_| serde_json::from_str(&search_text.replace('\'', "\"")))
        .unwrap_or(Value::Null);
    let Some(list) = search_data.get("abslist").and_then(|v| v.as_array()) else {
        return vec![];
    };

    let norm_artist = compact_lower(artist);
    let mut ranked: Vec<(&Value, String, f64, f64)> = list
        .iter()
        .filter_map(|item| {
            let raw_rid = item
                .get("DC_TARGETID")
                .or_else(|| item.get("MUSICRID"))
                .and_then(|v| v.as_str())?;
            let rid = raw_rid.trim_start_matches("MUSIC_").trim().to_string();
            if rid.is_empty() || !rid.chars().all(|c| c.is_ascii_digit()) {
                return None;
            }
            let dur = item
                .get("DURATION")
                .and_then(|v| v.as_str()?.parse::<f64>().ok().or_else(|| v.as_f64()))
                .unwrap_or(0.0);
            let dur_penalty = if duration_sec > 0.0 && dur > 0.0 {
                (dur - duration_sec).abs()
            } else {
                0.0
            };
            let singer_norm = compact_lower(
                item.get("ARTIST").and_then(|v| v.as_str()).unwrap_or(""),
            );
            let artist_matched = !norm_artist.is_empty()
                && !singer_norm.is_empty()
                && (singer_norm.contains(&norm_artist) || norm_artist.contains(&singer_norm));
            let cost = dur_penalty - if artist_matched { 1000.0 } else { 0.0 };
            Some((item, rid, dur, cost))
        })
        .collect();
    ranked.sort_by(|a, b| a.3.total_cmp(&b.3));
    ranked.truncate(3);

    let mut results = Vec::new();
    for (item, rid, dur_sec, _) in ranked {
        let mut picked: Option<(String, &'static str, Option<String>)> = None;
        let query = encode_kuwo_lrc_query(&rid);
        let lrcx_url = format!("https://newlyric.kuwo.cn/newlyric.lrc?{query}");
        if let Ok(resp) = client
            .get(&lrcx_url)
            .timeout(Duration::from_millis(4500))
            .header("User-Agent", "cTunes/1.0.0")
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(bytes) = resp.bytes().await {
                    if let Some(decoded) = decrypt_kuwo_lrcx(&bytes) {
                        let fmt = if decoded.contains("[kuwo:") { "lrcx" } else { "lrc" };
                        picked = Some((decoded, fmt, None));
                    }
                }
            }
        }
        if picked.is_none() {
            let api_url = format!("https://www.kuwo.cn/openapi/v1/www/lyric/getlyric?musicId={rid}");
            if let Some(data) = fetch_json_with_timeout(client, &api_url, 4200).await {
                if let Some(lrclist) = data.pointer("/data/lrclist").and_then(|v| v.as_array()) {
                    let entries: Vec<(f64, String)> = lrclist
                        .iter()
                        .filter_map(|entry| {
                            let text = entry.get("lineLyric")?.as_str()?.trim();
                            let t = entry
                                .get("time")
                                .and_then(|v| v.as_str()?.parse::<f64>().ok().or_else(|| v.as_f64()))?;
                            Some((t, text.to_string()))
                        })
                        .collect();
                    let (lrc, tlyric) = parse_kuwo_lrclist_entries(&entries);
                    if !lrc.is_empty() {
                        picked = Some((lrc, "lrc", tlyric));
                    }
                }
            }
        }
        let Some((lyric_text, format, tlyric)) = picked else {
            continue;
        };
        let song_name = item
            .get("SONGNAME")
            .or_else(|| item.get("NAME"))
            .and_then(|v| v.as_str())
            .map(unescape_lrc_entities)
            .unwrap_or_else(|| title.to_string());
        let singer = item
            .get("ARTIST")
            .and_then(|v| v.as_str())
            .map(unescape_lrc_entities)
            .unwrap_or_else(|| artist.to_string());
        results.push(ExternalLyricCandidate {
            source: "kuwo".into(),
            source_label: "酷我音乐".into(),
            title: song_name,
            artist: singer,
            duration_sec: dur_sec,
            lrc: lyric_text,
            format: Some(format.into()),
            tlyric,
            romalrc: None,
        });
        if format == "lrcx" && results.len() >= 2 {
            break;
        }
    }
    results
}

async fn scrape_lrclib(
    client: &reqwest::Client,
    title: &str,
    artist: &str,
    include_plain: bool,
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
    let mut seen_plain_ids = HashSet::new();
    let mut results = Vec::new();
    let mut plain_count = 0usize;
    for url in urls {
        let Some(data) = fetch_json_with_timeout(client, &url, 4800).await else {
            continue;
        };
        let Some(list) = data.as_array() else {
            continue;
        };
        for item in list.iter().take(8) {
            let id = item.get("id").and_then(|v| v.as_i64()).unwrap_or(0);
            let track_name = item
                .get("trackName")
                .and_then(|v| v.as_str())
                .unwrap_or(title)
                .to_string();
            let artist_name = item
                .get("artistName")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let duration_sec = item.get("duration").and_then(|v| v.as_f64()).unwrap_or(0.0);

            if let Some(synced) = item
                .get("syncedLyrics")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
            {
                if id == 0 || seen_ids.insert(id) {
                    results.push(ExternalLyricCandidate {
                        source: "lrclib".into(),
                        source_label: "LRCLIB".into(),
                        title: track_name.clone(),
                        artist: artist_name.clone(),
                        duration_sec,
                        lrc: unescape_lrc_entities(synced),
                        format: Some("lrc".into()),
                        tlyric: None,
                        romalrc: None,
                    });
                }
            } else if include_plain && plain_count < 3 {
                if let Some(plain) = item
                    .get("plainLyrics")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                {
                    if id == 0 || seen_plain_ids.insert(id) {
                        plain_count += 1;
                        results.push(ExternalLyricCandidate {
                            source: "lrclib".into(),
                            source_label: "LRCLIB".into(),
                            title: track_name,
                            artist: artist_name,
                            duration_sec,
                            lrc: unescape_lrc_entities(plain),
                            format: Some("plain".into()),
                            tlyric: None,
                            romalrc: None,
                        });
                    }
                }
            }
        }
        if results.len() >= if include_plain { 5 } else { 3 } {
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
    let empty = LocalLrcResult {
        ok: false,
        lrc: String::new(),
        file_name: None,
        format: None,
    };
    if audio_path.is_empty() {
        return empty;
    }
    let resolved = Path::new(&audio_path);
    let Some(parent) = resolved.parent() else {
        return empty;
    };
    let allowed = get_local_music_dirs_for_app(&app, &state);
    if !is_path_in_allowed_dirs(resolved, &allowed) {
        return empty;
    }
    let stem = resolved
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    // Prefer word-by-word sidecar formats before plain LRC.
    const EXTS: &[(&str, &str)] = &[
        ("ttml", "ttml"),
        ("yrc", "yrc"),
        ("krc", "krc"),
        ("qrc", "qrc"),
        ("lrc", "lrc"),
    ];
    let dir_files: Vec<_> = fs::read_dir(parent)
        .ok()
        .map(|entries| {
            entries
                .flatten()
                .filter(|e| e.file_type().ok().is_some_and(|t| t.is_file()))
                .map(|e| (e.file_name().to_string_lossy().to_lowercase(), e.path()))
                .collect()
        })
        .unwrap_or_default();

    let mut target: Option<(std::path::PathBuf, &'static str)> = None;
    for &(ext, fmt) in EXTS {
        let direct = parent.join(format!("{stem}.{ext}"));
        if direct.exists() {
            target = Some((direct, fmt));
            break;
        }
        let lower_name = format!("{stem}.{ext}").to_lowercase();
        if let Some((_, p)) = dir_files.iter().find(|(n, _)| *n == lower_name) {
            target = Some((p.clone(), fmt));
            break;
        }
    }
    let Some((target_path, fmt)) = target else {
        return empty;
    };
    let Ok(buf) = fs::read(&target_path) else {
        return empty;
    };
    let lrc = decode_lrc_bytes(&buf).trim().to_string();
    if lrc.is_empty() {
        empty
    } else {
        LocalLrcResult {
            ok: true,
            lrc,
            file_name: target_path
                .file_name()
                .map(|n| n.to_string_lossy().to_string()),
            format: Some(fmt.into()),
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
    let netease_id = params.netease_id.unwrap_or(0);
    if title.is_empty() && netease_id <= 0 {
        return Ok(ScrapeResult {
            ok: true,
            candidates: vec![],
        });
    }
    let sources = params.sources.unwrap_or(ScrapeSources {
        amll: Some(true),
        qq: Some(true),
        kugou: Some(true),
        kuwo: Some(true),
        lrclib: Some(true),
        youtube: Some(true),
    });
    let client = state.http.read().unwrap().clone();
    let use_amll = sources.amll.unwrap_or(true);
    let use_qq = sources.qq.unwrap_or(true);
    let use_kugou = sources.kugou.unwrap_or(true);
    let use_kuwo = sources.kuwo.unwrap_or(true);
    let use_lrclib = sources.lrclib.unwrap_or(true);
    let use_youtube = sources.youtube.unwrap_or(true);
    let include_plain = params.include_plain.unwrap_or(false);

    let (amll_res, qq_res, k_res, kw_res, l_res, yt_res) = tokio::join!(
        async {
            if use_amll {
                scrape_amll(&client, netease_id, &title, &artist, duration_sec).await
            } else {
                vec![]
            }
        },
        async {
            if use_qq && !title.is_empty() {
                scrape_qq(&client, &title, &artist, duration_sec, use_amll).await
            } else {
                vec![]
            }
        },
        async {
            if use_kugou && !title.is_empty() {
                scrape_kugou(&client, &title, &artist, duration_sec).await
            } else {
                vec![]
            }
        },
        async {
            if use_kuwo && !title.is_empty() {
                scrape_kuwo(&client, &title, &artist, duration_sec).await
            } else {
                vec![]
            }
        },
        async {
            if use_lrclib && !title.is_empty() {
                scrape_lrclib(&client, &title, &artist, include_plain).await
            } else {
                vec![]
            }
        },
        async {
            if use_youtube && !title.is_empty() {
                scrape_youtube(&client, &title, &artist, duration_sec).await
            } else {
                vec![]
            }
        }
    );
    let mut candidates = amll_res;
    candidates.extend(qq_res);
    candidates.extend(k_res);
    candidates.extend(kw_res);
    candidates.extend(l_res);
    candidates.extend(yt_res);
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

    #[test]
    fn formats_lrc_timestamps_and_parses_ttml_dur() {
        assert_eq!(format_lrc_timestamp(65.23), "[01:05.23]");
        assert_eq!(parse_ttml_dur_sec("<body dur=\"4:12.160\">"), 252.16);
        assert_eq!(
            extract_amll_meta(
                "<amll:meta key=\"musicName\" value=\"A &amp; B\"/>",
                "musicName"
            ),
            Some("A & B".into())
        );
    }

    #[test]
    fn splits_interleaved_kuwo_lrclist_translations() {
        let entries = vec![
            (0.0, "FORFEIT - 2hollis".to_string()),
            (4.7, "以下歌词翻译由文曲大模型提供".to_string()),
            (4.7, "Done done done".to_string()),
            (6.94, "结束 结束 结束".to_string()),
            (6.94, "Two".to_string()),
            (12.8, "二".to_string()),
            (12.8, "For-for-for-forfeit".to_string()),
            (15.57, "放-放-放-放弃".to_string()),
        ];
        let (lrc, tlyric) = parse_kuwo_lrclist_entries(&entries);
        assert_eq!(
            lrc,
            "[00:00.00]FORFEIT - 2hollis\n[00:04.70]Done done done\n[00:06.94]Two\n[00:12.80]For-for-for-forfeit"
        );
        assert_eq!(
            tlyric.as_deref(),
            Some("[00:04.70]结束 结束 结束\n[00:06.94]二\n[00:12.80]放-放-放-放弃")
        );
    }

    #[test]
    fn parses_youtube_duration_and_cleans_video_metadata() {
        assert_eq!(parse_yt_duration("3:45"), 225.0);
        assert_eq!(parse_yt_duration("1:02:03"), 3723.0);
        assert_eq!(parse_yt_duration(""), 0.0);

        let (t, a) = clean_yt_video_meta(
            "The Avalanches - Our Love Is Alive (Official Lyric Video) [HD]",
            "TheAvalanchesVEVO",
        );
        assert_eq!(t, "Our Love Is Alive");
        assert_eq!(a, "The Avalanches");

        let (t2, a2) = clean_yt_video_meta("Hide n Seek (Lyrics)", "Baby Jane - Topic");
        assert_eq!(t2, "Hide n Seek");
        assert_eq!(a2, "Baby Jane");
    }

    #[test]
    fn picks_human_youtube_caption_and_chinese_translation() {
        let tracks = vec![
            YtCaptionTrack {
                base_url: "https://example.com/asr".into(),
                lang: "en".into(),
                is_asr: true,
            },
            YtCaptionTrack {
                base_url: "https://example.com/en".into(),
                lang: "en".into(),
                is_asr: false,
            },
            YtCaptionTrack {
                base_url: "https://example.com/zh".into(),
                lang: "zh-Hans".into(),
                is_asr: false,
            },
        ];
        let (orig, trans) = pick_yt_caption_tracks(&tracks).unwrap();
        assert_eq!(orig.base_url, "https://example.com/en");
        assert_eq!(trans.map(|t| t.base_url.as_str()), Some("https://example.com/zh"));
    }

    #[test]
    fn parses_youtube_json3_and_xml_captions_to_lrc() {
        let sample = serde_json::json!({
            "events": [
                { "tStartMs": 1000, "segs": [{ "utf8": "[Music]" }] },
                { "tStartMs": 2000, "segs": [{ "utf8": "\n" }] },
                { "tStartMs": 4500, "segs": [{ "utf8": "Hello" }, { "utf8": " world", "tOffsetMs": 400 }] },
                { "tStartMs": 5000, "segs": [{ "utf8": "Hello world" }] },
                { "tStartMs": 8200, "segs": [{ "utf8": "Keep &amp; sing" }] }
            ]
        });
        let lrc = parse_yt_json3_to_lrc(&sample.to_string()).unwrap();
        assert!(lrc.contains("[00:04.50]<00:04.50>Hello<00:04.90> world"));
        assert!(!lrc.contains("[Music]"));
        assert!(!lrc.contains("[00:05.00]Hello world"));
        assert!(lrc.contains("[00:08.20]Keep & sing"));

        let xml = r#"<transcript><text start="1.25" dur="2">♪</text><text start="3.5" dur="2">Line one &amp; two</text></transcript>"#;
        assert_eq!(parse_yt_xml_to_lrc(xml).as_deref(), Some("[00:03.50]Line one & two"));
    }
}

#[derive(Debug, Clone)]
struct YtVideoCandidate {
    video_id: String,
    title: String,
    artist: String,
    duration_sec: f64,
    rank_bias: f64,
}

#[derive(Debug, Clone)]
struct YtCaptionTrack {
    base_url: String,
    lang: String,
    is_asr: bool,
}

fn parse_yt_duration(raw: &str) -> f64 {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return 0.0;
    }
    let mut total = 0.0;
    for part in trimmed.split(':') {
        let Ok(n) = part.trim().parse::<f64>() else {
            return 0.0;
        };
        total = total * 60.0 + n;
    }
    total
}

fn yt_runs_text(val: Option<&Value>) -> String {
    let Some(v) = val else {
        return String::new();
    };
    if let Some(s) = v.get("simpleText").and_then(|x| x.as_str()) {
        return s.trim().to_string();
    }
    if let Some(runs) = v.get("runs").and_then(|x| x.as_array()) {
        return runs
            .iter()
            .filter_map(|r| r.get("text").and_then(|t| t.as_str()))
            .collect::<String>()
            .trim()
            .to_string();
    }
    String::new()
}

fn strip_yt_noise_tags(raw: &str) -> String {
    let mut out = raw.to_string();
    for (open, close) in [('(', ')'), ('[', ']'), ('（', '）'), ('【', '】')] {
        let mut rebuilt = String::with_capacity(out.len());
        let mut chars = out.chars().peekable();
        while let Some(ch) = chars.next() {
            if ch == open {
                let mut inner = String::new();
                let mut closed = false;
                for c in chars.by_ref() {
                    if c == close {
                        closed = true;
                        break;
                    }
                    inner.push(c);
                }
                let lower = inner.to_ascii_lowercase();
                let is_noise = lower.contains("lyric")
                    || lower.contains("official")
                    || lower.contains("audio")
                    || lower.contains("video")
                    || lower.contains("visualizer")
                    || lower.contains("hd")
                    || lower.contains("4k")
                    || lower.contains("mv")
                    || lower.contains("sub")
                    || lower.contains("explicit")
                    || lower.contains("color coded")
                    || inner.contains("歌词")
                    || inner.contains("官方")
                    || inner.contains("字幕")
                    || inner.contains("完整版");
                if !closed || !is_noise {
                    rebuilt.push(open);
                    rebuilt.push_str(&inner);
                    if closed {
                        rebuilt.push(close);
                    }
                }
            } else {
                rebuilt.push(ch);
            }
        }
        out = rebuilt;
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn clean_yt_video_meta(raw_title: &str, raw_channel: &str) -> (String, String) {
    let channel = raw_channel
        .trim()
        .strip_suffix(" - Topic")
        .or_else(|| raw_channel.trim().strip_suffix("VEVO"))
        .unwrap_or(raw_channel.trim())
        .trim()
        .to_string();
    let cleaned = strip_yt_noise_tags(raw_title);
    for sep in [" - ", " — ", " – ", " | "] {
        if let Some((left, right)) = cleaned.split_once(sep) {
            let l = left.trim();
            let r = right.trim();
            if !l.is_empty() && !r.is_empty() {
                return (r.to_string(), l.to_string());
            }
        }
    }
    (cleaned, channel)
}

fn is_yt_noisy_video(raw_title: &str, query_title: &str) -> bool {
    let lt = raw_title.to_ascii_lowercase();
    let qt = query_title.to_ascii_lowercase();
    for bad in ["1 hour", "hour loop", "reaction", "interview", "karaoke", "instrumental", "tutorial", "slowed", "nightcore"] {
        if lt.contains(bad) && !qt.contains(bad) {
            return true;
        }
    }
    false
}

fn collect_yt_videos(val: &Value, out: &mut Vec<Value>) {
    match val {
        Value::Object(map) => {
            if let Some(vr) = map.get("videoRenderer") {
                out.push(vr.clone());
                return;
            }
            for child in map.values() {
                collect_yt_videos(child, out);
            }
        }
        Value::Array(arr) => {
            for item in arr {
                collect_yt_videos(item, out);
            }
        }
        _ => {}
    }
}

fn is_chinese_lang(lang: &str) -> bool {
    let l = lang.to_ascii_lowercase();
    l == "zh" || l.starts_with("zh-")
}

fn pick_yt_caption_tracks<'a>(
    tracks: &'a [YtCaptionTrack],
) -> Option<(&'a YtCaptionTrack, Option<&'a YtCaptionTrack>)> {
    if tracks.is_empty() {
        return None;
    }
    let best_orig = tracks
        .iter()
        .max_by_key(|t| {
            let human_score = if t.is_asr { 0 } else { 10 };
            let lang_score = if t.lang.to_ascii_lowercase().starts_with("en") {
                3
            } else if is_chinese_lang(&t.lang) {
                2
            } else {
                1
            };
            human_score + lang_score
        })?;
    let trans = if !is_chinese_lang(&best_orig.lang) {
        tracks
            .iter()
            .filter(|t| is_chinese_lang(&t.lang) && t.base_url != best_orig.base_url)
            .max_by_key(|t| {
                let human_score = if t.is_asr { 0 } else { 10 };
                let pref = if t.lang.to_ascii_lowercase().contains("hans")
                    || t.lang.eq_ignore_ascii_case("zh-cn")
                {
                    2
                } else {
                    1
                };
                human_score + pref
            })
    } else {
        None
    };
    Some((best_orig, trans))
}

fn is_yt_noise_caption_line(line: &str) -> bool {
    let t = line.trim();
    if t.is_empty() {
        return true;
    }
    let stripped = t
        .replace(['♪', '♫', '♬', '♩', '·'], "")
        .trim()
        .to_string();
    if stripped.is_empty() {
        return true;
    }
    let lower = stripped.to_ascii_lowercase();
    if (lower.starts_with('[') && lower.ends_with(']'))
        || (lower.starts_with('(') && lower.ends_with(')'))
    {
        return matches!(
            lower.trim_matches(|c| c == '[' || c == ']' || c == '(' || c == ')'),
            "music" | "applause" | "cheering" | "laughter" | "silence" | "音乐" | "掌声" | "欢呼"
        );
    }
    false
}

fn append_deduped_lrc(
    lines: &mut Vec<(f64, String, String)>,
    time_sec: f64,
    plain: String,
    formatted: String,
) {
    let norm = compact_lower(&plain);
    if norm.is_empty() {
        return;
    }
    if let Some((last_t, last_norm, _)) = lines.last() {
        if *last_norm == norm && (time_sec - *last_t).abs() < 1.6 {
            return;
        }
    }
    lines.push((time_sec, norm, formatted));
}

fn format_enhanced_ts(sec: f64) -> String {
    let safe = if sec.is_finite() { sec.max(0.0) } else { 0.0 };
    let mins = (safe / 60.0).floor() as u64;
    let rem = safe - (mins as f64) * 60.0;
    format!("<{:02}:{:05.2}>", mins, rem)
}

fn parse_yt_json3_to_lrc(raw: &str) -> Option<String> {
    let val: Value = serde_json::from_str(raw).ok()?;
    let events = val.get("events")?.as_array()?;
    let mut lines: Vec<(f64, String, String)> = Vec::new();
    for ev in events {
        let start_ms = ev.get("tStartMs").and_then(|v| v.as_f64())?;
        let Some(segs) = ev.get("segs").and_then(|v| v.as_array()) else {
            continue;
        };
        let mut full_plain = String::new();
        let mut timed_parts: Vec<(f64, String)> = Vec::new();
        let mut has_word_offsets = false;
        for seg in segs {
            let Some(utf8) = seg.get("utf8").and_then(|v| v.as_str()) else {
                continue;
            };
            let cleaned = unescape_lrc_entities(utf8).replace('\n', " ");
            if cleaned.trim().is_empty() {
                continue;
            }
            let offset_ms = seg.get("tOffsetMs").and_then(|v| v.as_f64()).unwrap_or(0.0);
            if offset_ms > 0.0 {
                has_word_offsets = true;
            }
            full_plain.push_str(&cleaned);
            timed_parts.push(((start_ms + offset_ms) / 1000.0, cleaned));
        }
        let plain_trimmed = full_plain.split_whitespace().collect::<Vec<_>>().join(" ");
        if is_yt_noise_caption_line(&plain_trimmed) {
            continue;
        }
        let start_sec = start_ms / 1000.0;
        let line_str = if has_word_offsets && timed_parts.len() > 1 {
            let mut body = String::new();
            for (t_sec, part) in timed_parts {
                body.push_str(&format_enhanced_ts(t_sec));
                body.push_str(&part);
            }
            format!("{}{}", format_lrc_timestamp(start_sec), body)
        } else {
            format!("{}{}", format_lrc_timestamp(start_sec), plain_trimmed)
        };
        append_deduped_lrc(&mut lines, start_sec, plain_trimmed, line_str);
    }
    if lines.is_empty() {
        None
    } else {
        Some(
            lines
                .into_iter()
                .map(|(_, _, l)| l)
                .collect::<Vec<_>>()
                .join("\n"),
        )
    }
}

fn parse_xml_attr(attrs: &str, name: &str) -> Option<String> {
    let needle = format!("{name}=\"");
    let start = attrs.find(&needle)? + needle.len();
    let end = attrs[start..].find('"')?;
    Some(attrs[start..start + end].to_string())
}

fn parse_yt_xml_to_lrc(raw: &str) -> Option<String> {
    let mut lines: Vec<(f64, String, String)> = Vec::new();
    let mut cursor = 0usize;
    while let Some(open_rel) = raw[cursor..].find("<text ") {
        let open = cursor + open_rel;
        let Some(gt_rel) = raw[open..].find('>') else {
            break;
        };
        let gt = open + gt_rel;
        let attrs = &raw[open + 6..gt];
        let body_start = gt + 1;
        let Some(end_rel) = raw[body_start..].find("</text>") else {
            break;
        };
        let body = &raw[body_start..body_start + end_rel];
        cursor = body_start + end_rel + 7;

        let Some(start_sec) = parse_xml_attr(attrs, "start").and_then(|s| s.parse::<f64>().ok())
        else {
            continue;
        };
        let cleaned = unescape_lrc_entities(body)
            .replace('\n', " ")
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        if is_yt_noise_caption_line(&cleaned) {
            continue;
        }
        let formatted = format!("{}{}", format_lrc_timestamp(start_sec), cleaned);
        append_deduped_lrc(&mut lines, start_sec, cleaned, formatted);
    }
    if lines.is_empty() {
        None
    } else {
        Some(
            lines
                .into_iter()
                .map(|(_, _, l)| l)
                .collect::<Vec<_>>()
                .join("\n"),
        )
    }
}

fn parse_caption_tracks_json(val: &Value) -> Vec<YtCaptionTrack> {
    let Some(arr) = val
        .get("captions")
        .and_then(|c| c.get("playerCaptionsTracklistRenderer"))
        .and_then(|r| r.get("captionTracks"))
        .and_then(|t| t.as_array())
    else {
        return Vec::new();
    };
    arr.iter()
        .filter_map(|item| {
            let base_url = item.get("baseUrl").and_then(|v| v.as_str())?.trim();
            if !base_url.starts_with("https://") {
                return None;
            }
            let lang = item
                .get("languageCode")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let is_asr = item.get("kind").and_then(|v| v.as_str()) == Some("asr");
            Some(YtCaptionTrack {
                base_url: base_url.to_string(),
                lang,
                is_asr,
            })
        })
        .collect()
}

fn extract_yt_initial_player_response(html: &str) -> Option<Value> {
    let marker = "var ytInitialPlayerResponse = ";
    let idx = html.find(marker)? + marker.len();
    let rest = &html[idx..];
    let mut depth = 0i32;
    let mut in_str = false;
    let mut escaped = false;
    let mut end = None;
    for (i, ch) in rest.char_indices() {
        if in_str {
            if escaped {
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == '"' {
                in_str = false;
            }
        } else if ch == '"' {
            in_str = true;
        } else if ch == '{' {
            depth += 1;
        } else if ch == '}' {
            depth -= 1;
            if depth == 0 {
                end = Some(i + 1);
                break;
            }
        }
    }
    let slice = &rest[..end?];
    serde_json::from_str::<Value>(slice).ok()
}

async fn fetch_yt_caption_lrc(client: &reqwest::Client, base_url: &str) -> Option<String> {
    let json_url = if base_url.contains("fmt=") {
        base_url.to_string()
    } else if base_url.contains('?') {
        format!("{base_url}&fmt=json3")
    } else {
        format!("{base_url}?fmt=json3")
    };
    let text = fetch_text_with_timeout(client, &json_url, 3800).await?;
    if text.trim_start().starts_with('{') {
        if let Some(lrc) = parse_yt_json3_to_lrc(&text) {
            return Some(lrc);
        }
    }
    parse_yt_xml_to_lrc(&text)
}

async fn fetch_yt_caption_tracks(
    client: &reqwest::Client,
    video_id: &str,
) -> Vec<YtCaptionTrack> {
    let body = json!({
        "context": {
            "client": {
                "clientName": "ANDROID",
                "clientVersion": "20.10.38",
                "hl": "en",
                "gl": "US"
            }
        },
        "videoId": video_id
    });
    if let Ok(res) = client
        .post("https://www.youtube.com/youtubei/v1/player")
        .timeout(Duration::from_millis(3800))
        .header("User-Agent", "com.google.android.youtube/20.10.38 (Linux; U; Android 14)")
        .json(&body)
        .send()
        .await
    {
        if res.status().is_success() {
            if let Ok(val) = res.json::<Value>().await {
                let tracks = parse_caption_tracks_json(&val);
                if !tracks.is_empty() {
                    return tracks;
                }
            }
        }
    }

    let watch_url = format!("https://www.youtube.com/watch?v={}&hl=en", enc_param(video_id));
    if let Some(html) = fetch_text_with_timeout(client, &watch_url, 4000).await {
        if let Some(val) = extract_yt_initial_player_response(&html) {
            return parse_caption_tracks_json(&val);
        }
    }
    Vec::new()
}

async fn scrape_youtube(
    client: &reqwest::Client,
    title: &str,
    artist: &str,
    duration_sec: f64,
) -> Vec<ExternalLyricCandidate> {
    let query = if artist.is_empty() {
        format!("{title} lyrics")
    } else {
        format!("{artist} {title} lyrics")
    };
    let search_body = json!({
        "context": {
            "client": {
                "clientName": "WEB",
                "clientVersion": "2.20250101.00.00",
                "hl": "en",
                "gl": "US"
            }
        },
        "query": query
    });
    let Ok(res) = client
        .post("https://www.youtube.com/youtubei/v1/search")
        .timeout(Duration::from_millis(4200))
        .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)")
        .json(&search_body)
        .send()
        .await
    else {
        return Vec::new();
    };
    if !res.status().is_success() {
        return Vec::new();
    }
    let Ok(val) = res.json::<Value>().await else {
        return Vec::new();
    };

    let mut raw_videos = Vec::new();
    collect_yt_videos(&val, &mut raw_videos);

    let mut candidates: Vec<YtVideoCandidate> = Vec::new();
    let mut seen_ids = HashSet::new();
    for vr in raw_videos {
        let Some(video_id) = vr.get("videoId").and_then(|v| v.as_str()) else {
            continue;
        };
        if video_id.is_empty() || !seen_ids.insert(video_id.to_string()) {
            continue;
        }
        let raw_title = yt_runs_text(vr.get("title"));
        if raw_title.is_empty() || is_yt_noisy_video(&raw_title, title) {
            continue;
        }
        let raw_channel = yt_runs_text(vr.get("ownerText").or_else(|| vr.get("shortBylineText")));
        let vid_dur = parse_yt_duration(&yt_runs_text(vr.get("lengthText")));
        if vid_dur > 720.0 {
            continue;
        }
        let (clean_t, clean_a) = clean_yt_video_meta(&raw_title, &raw_channel);
        let mut rank_bias = 0.0;
        let lt = raw_title.to_ascii_lowercase();
        if lt.contains("lyric") || raw_title.contains("歌词") {
            rank_bias += 15.0;
        }
        if lt.contains("official") || raw_channel.ends_with(" - Topic") {
            rank_bias += 8.0;
        }
        if duration_sec > 0.0 && vid_dur > 0.0 {
            let diff = (vid_dur - duration_sec).abs();
            if diff <= 5.0 {
                rank_bias += 12.0;
            } else if diff <= 15.0 {
                rank_bias += 5.0;
            } else if diff > 40.0 {
                rank_bias -= 20.0;
            }
        }
        candidates.push(YtVideoCandidate {
            video_id: video_id.to_string(),
            title: clean_t,
            artist: clean_a,
            duration_sec: vid_dur,
            rank_bias,
        });
    }
    candidates.sort_by(|a, b| b.rank_bias.total_cmp(&a.rank_bias));

    let mut out = Vec::new();
    for cand in candidates.into_iter().take(2) {
        let tracks = fetch_yt_caption_tracks(client, &cand.video_id).await;
        let Some((orig, trans)) = pick_yt_caption_tracks(&tracks) else {
            continue;
        };
        let Some(lrc) = fetch_yt_caption_lrc(client, &orig.base_url).await else {
            continue;
        };
        let tlyric = if let Some(t_track) = trans {
            fetch_yt_caption_lrc(client, &t_track.base_url).await
        } else {
            None
        };
        out.push(ExternalLyricCandidate {
            source: "youtube".into(),
            source_label: if orig.is_asr {
                "YouTube 自动字幕".into()
            } else {
                "YouTube 字幕".into()
            },
            title: cand.title,
            artist: cand.artist,
            duration_sec: cand.duration_sec,
            lrc,
            format: Some("lrc".into()),
            tlyric,
            romalrc: None,
        });
    }
    out
}
