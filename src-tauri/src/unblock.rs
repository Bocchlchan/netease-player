use crate::config::AppState;
use crate::crypto_util::{gdstudio_signature, kuwo_des_encrypt_ksing};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::State;

const SEARCH_TIMEOUT: Duration = Duration::from_secs(8);
const DURATION_TOLERANCE_MS: i64 = 5000;

const QUALITIES: &[(&str, &str)] = &[
    ("2000kflac", "lossless"),
    ("320kmp3", "exhigh"),
    ("128kmp3", "standard"),
];

const GD_SITES: [&str; 3] = [
    "https://music.gdstudio.org",
    "https://music.gdstudio.xyz",
    "https://music-api.gdstudio.xyz",
];

static GD_OFFSETS: LazyLock<Mutex<[(i64, Option<Instant>); 3]>> =
    LazyLock::new(|| Mutex::new([(0, None); 3]));

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnblockSongInput {
    pub id: i64,
    pub name: String,
    #[serde(default)]
    pub artists: Vec<String>,
    #[serde(default)]
    pub duration_ms: i64,
    #[serde(default)]
    pub level: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnblockResult {
    pub id: i64,
    pub url: String,
    pub level: String,
    pub br: i64,
    #[serde(rename = "type")]
    pub format: String,
    pub source: String,
}

#[derive(Debug, Clone)]
struct Candidate {
    id: i64,
    name: String,
    artist: String,
    duration_ms: i64,
}

fn normalize(text: &str) -> String {
    text.chars()
        .filter_map(|c| {
            if !c.is_ascii() || c.is_ascii_alphanumeric() {
                Some(c.to_ascii_lowercase())
            } else {
                None
            }
        })
        .collect()
}

fn base_title(text: &str) -> String {
    let mut end = text.len();
    for mark in ['(', '（', '[', '【'] {
        if let Some(at) = text.find(mark) {
            if at > 0 {
                end = end.min(at);
            }
        }
    }
    normalize(&text[..end])
}

fn is_instrumental(text: &str) -> bool {
    let norm = normalize(text);
    ["伴奏", "纯音乐", "instrumental", "karaoke"]
        .iter()
        .any(|mark| norm.contains(mark))
}

fn same_artist(artists: &[String], found_artist: &str) -> bool {
    if artists.is_empty() {
        return true;
    }
    let found = normalize(found_artist);
    if found.is_empty() {
        return false;
    }
    artists.iter().any(|singer| {
        let wanted = normalize(singer);
        !wanted.is_empty() && (found.contains(&wanted) || wanted.contains(&found))
    })
}

fn match_rank(song: &UnblockSongInput, cand: &Candidate) -> Option<u8> {
    if is_instrumental(&cand.name) != is_instrumental(&song.name) {
        return None;
    }
    if !same_artist(&song.artists, &cand.artist) {
        return None;
    }
    if song.duration_ms > 0
        && cand.duration_ms > 0
        && (cand.duration_ms - song.duration_ms).abs() > DURATION_TOLERANCE_MS
    {
        return None;
    }
    if normalize(&cand.name) == normalize(&song.name) {
        return Some(0);
    }
    let base = base_title(&song.name);
    if !base.is_empty() && base_title(&cand.name) == base {
        return Some(1);
    }
    None
}

fn first_quality_index(level: &str) -> usize {
    match level {
        "standard" => 2,
        "higher" | "exhigh" => 1,
        _ => 0,
    }
}

fn json_i64(obj: &serde_json::Map<String, Value>, key: &str) -> i64 {
    match obj.get(key) {
        Some(Value::Number(n)) => n.as_i64().unwrap_or(0),
        Some(Value::String(s)) => s.trim().parse::<i64>().unwrap_or(0),
        _ => 0,
    }
}

fn json_str(obj: &serde_json::Map<String, Value>, key: &str) -> String {
    match obj.get(key) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

fn parse_relaxed_json(raw: &str) -> Option<Value> {
    if let Ok(doc) = serde_json::from_str::<Value>(raw) {
        return Some(doc);
    }
    let mut normalized = String::with_capacity(raw.len() + 32);
    let bytes = raw.as_bytes();
    let mut in_single = false;
    let mut in_double = false;
    let mut i = 0;
    while i < bytes.len() {
        let c = bytes[i] as char;
        if in_single {
            if c == '\\' && i + 1 < bytes.len() {
                let next = bytes[i + 1] as char;
                if next == '\'' {
                    normalized.push('\'');
                } else {
                    normalized.push('\\');
                    normalized.push(next);
                }
                i += 2;
                continue;
            } else if c == '\'' {
                normalized.push('"');
                in_single = false;
            } else if c == '"' {
                normalized.push_str("\\\"");
            } else {
                normalized.push(c);
            }
        } else if in_double {
            normalized.push(c);
            if c == '\\' && i + 1 < bytes.len() {
                normalized.push(bytes[i + 1] as char);
                i += 2;
                continue;
            } else if c == '"' {
                in_double = false;
            }
        } else if c == '\'' {
            normalized.push('"');
            in_single = true;
        } else if c == '"' {
            normalized.push('"');
            in_double = true;
        } else {
            normalized.push(c);
        }
        i += 1;
    }
    serde_json::from_str::<Value>(&normalized).ok()
}

fn is_valid_kuwo_url(url: &str) -> bool {
    url.starts_with("http") && !url.contains("other-er.kuwo.cn")
}

async fn bodian_search(client: &reqwest::Client, song: &UnblockSongInput) -> Option<Vec<Candidate>> {
    let mut keyword = song.name.trim().to_string();
    if let Some(first_artist) = song.artists.first().map(|s| s.trim()).filter(|s| !s.is_empty()) {
        keyword.push(' ');
        keyword.push_str(first_artist);
    }
    let encoded = utf8_percent_encode(&keyword, NON_ALPHANUMERIC).to_string();
    let url = format!(
        "https://bd-api.kuwo.cn/api/search/music/list?pn=0&rn=20&correct=1&uid=-1&token=&keyword={encoded}"
    );
    let resp = client
        .get(&url)
        .timeout(SEARCH_TIMEOUT)
        .header("User-Agent", "Dart/3.3 (dart:io)")
        .header("plat", "win")
        .header("api-ver", "application/json")
        .header("channel", "W1")
        .header("brand", "Windows 11")
        .header("net", "wifi")
        .header("content-type", "application/json")
        .header("ver", "1.1.5")
        .header("svrver", "13")
        .header("devid", "0")
        .header("qimei36", "0")
        .send()
        .await
        .ok()?;
    let doc: Value = resp.json().await.ok()?;
    let list = doc.get("data")?.get("resultList")?.as_array()?;
    let mut ranked: Vec<(u8, Candidate)> = Vec::new();
    for item in list {
        let Some(obj) = item.as_object() else { continue };
        let id = json_i64(obj, "id");
        let name = json_str(obj, "name").trim().to_string();
        if id <= 0 || name.is_empty() {
            continue;
        }
        let cand = Candidate {
            id,
            name,
            artist: json_str(obj, "artist"),
            duration_ms: json_i64(obj, "duration") * 1000,
        };
        if let Some(rank) = match_rank(song, &cand) {
            ranked.push((rank, cand));
        }
    }
    ranked.sort_by_key(|(rank, _)| *rank);
    Some(ranked.into_iter().map(|(_, c)| c).collect())
}

async fn bodian_track(
    client: &reqwest::Client,
    song_id: i64,
    cand: &Candidate,
    level: &str,
) -> Option<UnblockResult> {
    for &(bitrate, _) in &QUALITIES[first_quality_index(level)..] {
        let url = format!(
            "https://mobi.kuwo.cn/mobi.s?f=web&user=0&source=kwplayerhd_ar_4.3.0.8_tianbao_T1A_qirui.apk&type=convert_url_with_sign&br={bitrate}&rid={}",
            cand.id
        );
        let resp = client
            .get(&url)
            .timeout(SEARCH_TIMEOUT)
            .header("User-Agent", "Dart/2.19 (dart:io)")
            .header("plat", "ar")
            .header("channel", "aliopen")
            .send()
            .await
            .ok()?;
        let Ok(doc) = resp.json::<Value>().await else {
            continue;
        };
        let Some(data) = doc.get("data").and_then(Value::as_object) else {
            continue;
        };
        let play_url = json_str(data, "url").trim().to_string();
        let format = json_str(data, "format").to_ascii_lowercase();
        if !play_url.starts_with("http") || !matches!(format.as_str(), "mp3" | "flac" | "aac") {
            continue;
        }
        let duration_ms = json_i64(data, "duration") * 1000;
        if duration_ms > 0
            && cand.duration_ms > 0
            && duration_ms + DURATION_TOLERANCE_MS < cand.duration_ms
        {
            continue;
        }
        let br = json_i64(data, "bitrate") * 1000;
        let out_level = if format == "flac" {
            "lossless"
        } else if br >= 320_000 {
            "exhigh"
        } else {
            "standard"
        };
        let out_type = if format == "aac" { "M4A" } else { &format }.to_ascii_uppercase();
        return Some(UnblockResult {
            id: song_id,
            url: play_url,
            level: out_level.into(),
            br,
            format: out_type,
            source: "bodian".into(),
        });
    }
    None
}

async fn resolve_bodian(client: &reqwest::Client, song: &UnblockSongInput) -> Option<UnblockResult> {
    let candidates = bodian_search(client, song).await?;
    for cand in candidates.into_iter().take(2) {
        if let Some(found) = bodian_track(client, song.id, &cand, &song.level).await {
            return Some(found);
        }
    }
    None
}

async fn resolve_kuwo(client: &reqwest::Client, song: &UnblockSongInput) -> Option<UnblockResult> {
    let mut keyword = song.name.trim().to_string();
    if let Some(first_artist) = song.artists.first().map(|s| s.trim()).filter(|s| !s.is_empty()) {
        keyword.push(' ');
        keyword.push_str(first_artist);
    }
    let encoded = utf8_percent_encode(&keyword, NON_ALPHANUMERIC).to_string();
    let search_url = format!(
        "http://search.kuwo.cn/r.s?client=kt&all={encoded}&pn=0&rn=10&uid=794762570&ver=kwplayer_ar_9.2.2.1&vipver=1&show_copyright_off=1&newver=1&ft=music&cluster=0&strategy=2012&encoding=utf8&rformat=json&vermerge=1&mobi=1&issubtitle=1"
    );
    let text = client
        .get(&search_url)
        .timeout(SEARCH_TIMEOUT)
        .header("User-Agent", "okhttp/3.10.0")
        .send()
        .await
        .ok()?
        .text()
        .await
        .ok()?;
    let root = parse_relaxed_json(&text)?;
    let abslist = root.get("abslist").and_then(Value::as_array).or_else(|| {
        root.get("content")
            .and_then(Value::as_array)?
            .iter()
            .find_map(|s| s.get("musicpage")?.get("abslist")?.as_array())
    })?;
    let mut cands: Vec<(String, i64)> = Vec::new();
    for item in abslist {
        let Some(obj) = item.as_object() else { continue };
        let rid = json_str(obj, "MUSICRID");
        let rid = rid.strip_prefix("MUSIC_").unwrap_or(&rid).to_string();
        if rid.is_empty() {
            continue;
        }
        let raw_dur = json_i64(obj, "DURATION");
        let dur_ms = if raw_dur > 0 && raw_dur < 10_000 {
            raw_dur * 1000
        } else {
            raw_dur
        };
        cands.push((rid, dur_ms));
    }
    if cands.is_empty() {
        return None;
    }
    let target_ms = if song.duration_ms > 0 && song.duration_ms < 10_000 {
        song.duration_ms * 1000
    } else {
        song.duration_ms
    };
    let rid = if target_ms > 0 {
        cands
            .iter()
            .take(5)
            .find(|(_, dur)| *dur > 0 && (*dur - target_ms).abs() < DURATION_TOLERANCE_MS)
            .map(|(r, _)| r.clone())
            .unwrap_or_else(|| cands[0].0.clone())
    } else {
        cands[0].0.clone()
    };

    let query = format!(
        "corp=kuwo&source=kwplayer_ar_5.1.0.0_B_jiakong_vh.apk&p2p=1&type=convert_url2&sig=0&format=mp3&rid={rid}"
    );
    let q = BASE64.encode(kuwo_des_encrypt_ksing(query.as_bytes()));
    let v2_url = format!("http://mobi.kuwo.cn/mobi.s?f=kuwo&q={q}");
    if let Ok(resp) = client
        .get(&v2_url)
        .timeout(SEARCH_TIMEOUT)
        .header("User-Agent", "okhttp/3.10.0")
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(body) = resp.text().await {
                if let Some(pos) = body.find("url=") {
                    let direct = body[pos + 4..].split_whitespace().next().unwrap_or("");
                    if is_valid_kuwo_url(direct) {
                        return Some(UnblockResult {
                            id: song.id,
                            url: direct.to_string(),
                            level: "standard".into(),
                            br: 128_000,
                            format: "MP3".into(),
                            source: "kuwo".into(),
                        });
                    }
                }
            }
        }
    }

    let v3_url = format!("https://antiserver.kuwo.cn/anti.s?type=convert_url3&br=320kmp3&rid={rid}");
    if let Ok(resp) = client
        .get(&v3_url)
        .timeout(SEARCH_TIMEOUT)
        .header("User-Agent", "okhttp/3.10.0")
        .send()
        .await
    {
        if let Ok(doc) = resp.json::<Value>().await {
            if let Some(obj) = doc.as_object() {
                let u = json_str(obj, "url");
                if is_valid_kuwo_url(&u) {
                    return Some(UnblockResult {
                        id: song.id,
                        url: u,
                        level: "exhigh".into(),
                        br: 320_000,
                        format: "MP3".into(),
                        source: "kuwo".into(),
                    });
                }
            }
        }
    }

    let fb_url = format!(
        "http://antiserver.kuwo.cn/anti.s?type=convert_url&format=mp3&response=url&rid=MUSIC_{rid}"
    );
    let trimmed = client
        .get(&fb_url)
        .timeout(SEARCH_TIMEOUT)
        .header("User-Agent", "okhttp/3.10.0")
        .send()
        .await
        .ok()?
        .text()
        .await
        .ok()?
        .trim()
        .to_string();
    is_valid_kuwo_url(&trimmed).then(|| UnblockResult {
        id: song.id,
        url: trimmed,
        level: "standard".into(),
        br: 128_000,
        format: "MP3".into(),
        source: "kuwo".into(),
    })
}

fn unix_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}

async fn gd_node_time(client: &reqwest::Client, idx: usize) -> i64 {
    {
        let guard = GD_OFFSETS.lock().unwrap();
        if let (offset, Some(exp)) = guard[idx] {
            if Instant::now() < exp {
                return unix_secs() + offset;
            }
        }
    }
    let site = GD_SITES[idx];
    if let Ok(resp) = client
        .get(format!("{site}/time"))
        .timeout(Duration::from_secs(4))
        .header("Referer", format!("{site}/"))
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(body) = resp.text().await {
                if let Ok(t) = body.trim().parse::<i64>() {
                    if t > 0 {
                        let mut guard = GD_OFFSETS.lock().unwrap();
                        guard[idx] = (t - unix_secs(), Some(Instant::now() + Duration::from_secs(300)));
                        return t;
                    }
                }
            }
        }
    }
    unix_secs()
}

async fn resolve_gdstudio(client: &reqwest::Client, song: &UnblockSongInput) -> Option<UnblockResult> {
    if song.id <= 0 {
        return None;
    }
    let want_lossless = matches!(
        song.level.as_str(),
        "lossless" | "hires" | "jyeffect" | "sky" | "jymaster" | "dolby"
    );
    let rates: &[i32] = if want_lossless { &[999, 740, 320] } else { &[320] };
    for (idx, &site) in GD_SITES.iter().enumerate() {
        let sig = if idx < 2 {
            let t = gd_node_time(client, idx).await;
            format!("&s={}", gdstudio_signature(song.id, t))
        } else {
            String::new()
        };
        for &rate in rates {
            let url = format!("{site}/api.php?types=url&source=netease&id={}&br={rate}{sig}", song.id);
            let Ok(resp) = client
                .get(&url)
                .timeout(SEARCH_TIMEOUT)
                .header("Referer", format!("{site}/"))
                .send()
                .await
            else {
                break;
            };
            if !resp.status().is_success() {
                break;
            }
            let Ok(doc) = resp.json::<Value>().await else {
                break;
            };
            let Some(obj) = doc.as_object() else {
                break;
            };
            let mut play_url = json_str(obj, "url");
            if play_url.starts_with("//") {
                play_url = format!("https:{play_url}");
            } else if let Some(rest) = play_url.strip_prefix("http://") {
                play_url = format!("https://{rest}");
            }
            if !play_url.starts_with("https://") || play_url.len() <= 8 {
                continue;
            }
            let actual_rate = json_i64(obj, "br").max(rate as i64);
            let (level, format) = if actual_rate >= 999 {
                ("hires", "FLAC")
            } else if actual_rate >= 740 {
                ("lossless", "FLAC")
            } else if actual_rate >= 320 {
                ("exhigh", "MP3")
            } else {
                ("standard", "MP3")
            };
            return Some(UnblockResult {
                id: song.id,
                url: play_url,
                level: level.into(),
                br: actual_rate * 1000,
                format: format.into(),
                source: "gdstudio".into(),
            });
        }
    }
    None
}

async fn resolve_toubiec(client: &reqwest::Client, song: &UnblockSongInput) -> Option<UnblockResult> {
    if song.id <= 0 {
        return None;
    }
    let body = serde_json::json!({
        "url": format!("https://music.163.com/song?id={}", song.id),
        "level": if song.level.is_empty() { "exhigh" } else { &song.level },
        "type": "song",
    });
    let resp = client
        .post("https://api.toubiec.cn/api/music_v1.php")
        .timeout(SEARCH_TIMEOUT)
        .json(&body)
        .send()
        .await
        .ok()?;
    let doc: Value = resp.json().await.ok()?;
    let obj = doc.as_object()?;
    let mut url = json_str(obj, "url");
    if url.is_empty() {
        if let Some(d) = obj.get("data").and_then(Value::as_object) {
            url = json_str(d, "url");
        }
    }
    if !url.starts_with("http") {
        return None;
    }
    Some(UnblockResult {
        id: song.id,
        url,
        level: if song.level.is_empty() { "exhigh".into() } else { song.level.clone() },
        br: 320_000,
        format: "MP3".into(),
        source: "toubiec".into(),
    })
}

#[tauri::command]
pub async fn unblock_resolve(
    state: State<'_, AppState>,
    song: UnblockSongInput,
) -> Result<Option<UnblockResult>, String> {
    if song.name.trim().is_empty() {
        return Ok(None);
    }
    let client = state.http.read().unwrap().clone();
    if let Some(found) = resolve_bodian(&client, &song).await {
        return Ok(Some(found));
    }
    if let Some(found) = resolve_kuwo(&client, &song).await {
        return Ok(Some(found));
    }
    if let Some(found) = resolve_gdstudio(&client, &song).await {
        return Ok(Some(found));
    }
    Ok(resolve_toubiec(&client, &song).await)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song(name: &str, artist: &str, duration_ms: i64) -> UnblockSongInput {
        UnblockSongInput {
            id: 1,
            name: name.into(),
            artists: vec![artist.into()],
            duration_ms,
            level: "exhigh".into(),
        }
    }

    #[test]
    fn match_rank_handles_exact_base_title_instrumental_and_duration() {
        let s = song("晴天", "周杰伦", 269_000);
        assert_eq!(
            match_rank(
                &s,
                &Candidate {
                    id: 10,
                    name: "晴天".into(),
                    artist: "周杰伦".into(),
                    duration_ms: 270_000,
                }
            ),
            Some(0)
        );
        assert_eq!(
            match_rank(
                &s,
                &Candidate {
                    id: 11,
                    name: "晴天 (Remastered)".into(),
                    artist: "周杰伦".into(),
                    duration_ms: 269_000,
                }
            ),
            Some(1)
        );
        assert_eq!(
            match_rank(
                &s,
                &Candidate {
                    id: 12,
                    name: "晴天 (伴奏)".into(),
                    artist: "周杰伦".into(),
                    duration_ms: 269_000,
                }
            ),
            None
        );
        assert_eq!(
            match_rank(
                &s,
                &Candidate {
                    id: 13,
                    name: "晴天".into(),
                    artist: "林俊杰".into(),
                    duration_ms: 269_000,
                }
            ),
            None
        );
        assert_eq!(
            match_rank(
                &s,
                &Candidate {
                    id: 14,
                    name: "晴天".into(),
                    artist: "周杰伦".into(),
                    duration_ms: 200_000,
                }
            ),
            None
        );
    }

    #[test]
    fn parses_relaxed_single_quoted_kuwo_json() {
        let parsed = parse_relaxed_json("{'abslist':[{'MUSICRID':'MUSIC_123','SONGNAME':'Demo'}]}").unwrap();
        assert_eq!(parsed["abslist"][0]["MUSICRID"], "MUSIC_123");
    }
}
