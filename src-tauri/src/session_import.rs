use crate::config::AppState;
use crate::crypto_util::aes_gcm_decrypt;
use crate::netease::verify_and_persist_cookie_with_meta;
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use tauri::State;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OfficialSessionImportResult {
    pub account: Value,
    pub source_path: String,
    pub cookie_count: usize,
    pub has_refresh_token: bool,
}

#[cfg(windows)]
mod win_dpapi {
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;
    use std::ptr;

    #[repr(C)]
    struct DataBlob {
        cb_data: u32,
        pb_data: *mut u8,
    }

    #[link(name = "crypt32")]
    extern "system" {
        fn CryptUnprotectData(
            p_data_in: *mut DataBlob,
            ppsz_data_descr: *mut *mut u16,
            p_optional_entropy: *mut DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *mut c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn LocalFree(h_mem: *mut c_void) -> *mut c_void;
        fn CreateFileW(
            lp_file_name: *const u16,
            dw_desired_access: u32,
            dw_share_mode: u32,
            lp_security_attributes: *mut c_void,
            dw_creation_disposition: u32,
            dw_flags_and_attributes: u32,
            h_template_file: *mut c_void,
        ) -> isize;
        fn GetFileSizeEx(h_file: isize, lp_file_size: *mut i64) -> i32;
        fn ReadFile(
            h_file: isize,
            lp_buffer: *mut u8,
            n_number_of_bytes_to_read: u32,
            lp_number_of_bytes_read: *mut u32,
            lp_overlapped: *mut c_void,
        ) -> i32;
        fn CloseHandle(h_object: isize) -> i32;
    }

    pub fn dpapi_unprotect(blob: &[u8]) -> Option<Vec<u8>> {
        if blob.is_empty() {
            return None;
        }
        let mut input = DataBlob {
            cb_data: blob.len() as u32,
            pb_data: blob.as_ptr() as *mut u8,
        };
        let mut output = DataBlob {
            cb_data: 0,
            pb_data: ptr::null_mut(),
        };
        let ok = unsafe {
            CryptUnprotectData(
                &mut input,
                ptr::null_mut(),
                ptr::null_mut(),
                ptr::null_mut(),
                ptr::null_mut(),
                0x01,
                &mut output,
            )
        };
        if ok == 0 || output.pb_data.is_null() {
            return None;
        }
        let slice = unsafe { std::slice::from_raw_parts(output.pb_data, output.cb_data as usize) };
        let res = slice.to_vec();
        unsafe {
            LocalFree(output.pb_data as *mut c_void);
        }
        Some(res)
    }

    pub fn read_file_shared(path: &Path) -> Option<Vec<u8>> {
        let mut wide: Vec<u16> = path.as_os_str().encode_wide().collect();
        wide.push(0);
        let handle = unsafe {
            CreateFileW(
                wide.as_ptr(),
                0x8000_0000,
                0x0000_0001 | 0x0000_0002 | 0x0000_0004,
                ptr::null_mut(),
                3,
                0x0800_0080,
                ptr::null_mut(),
            )
        };
        if handle == -1 {
            return None;
        }
        let mut size = 0i64;
        if unsafe { GetFileSizeEx(handle, &mut size) } == 0 || size < 0 || size > 256 * 1024 * 1024 {
            unsafe {
                CloseHandle(handle);
            }
            return None;
        }
        let mut buf = vec![0u8; size as usize];
        let mut offset = 0usize;
        while offset < buf.len() {
            let chunk = (buf.len() - offset).min(1024 * 1024) as u32;
            let mut got = 0u32;
            let ok = unsafe {
                ReadFile(
                    handle,
                    buf.as_mut_ptr().add(offset),
                    chunk,
                    &mut got,
                    ptr::null_mut(),
                )
            };
            if ok == 0 {
                unsafe {
                    CloseHandle(handle);
                }
                return None;
            }
            if got == 0 {
                buf.truncate(offset);
                break;
            }
            offset += got as usize;
        }
        unsafe {
            CloseHandle(handle);
        }
        Some(buf)
    }
}

#[cfg(not(windows))]
mod win_dpapi {
    use std::path::Path;
    pub fn dpapi_unprotect(_blob: &[u8]) -> Option<Vec<u8>> {
        None
    }
    pub fn read_file_shared(path: &Path) -> Option<Vec<u8>> {
        std::fs::read(path).ok()
    }
}

fn read_be16(buf: &[u8], off: usize) -> u16 {
    u16::from_be_bytes([buf[off], buf[off + 1]])
}

fn read_be32(buf: &[u8], off: usize) -> u32 {
    u32::from_be_bytes([buf[off], buf[off + 1], buf[off + 2], buf[off + 3]])
}

fn read_varint(buf: &[u8], pos: usize) -> Option<(u64, usize)> {
    let mut v = 0u64;
    for i in 0..9 {
        let b = *buf.get(pos + i)?;
        if i == 8 {
            return Some(((v << 8) | b as u64, pos + 9));
        }
        v = (v << 7) | (b & 0x7f) as u64;
        if b & 0x80 == 0 {
            return Some((v, pos + i + 1));
        }
    }
    None
}

fn read_be_signed(buf: &[u8], off: usize, n: usize) -> i64 {
    let mut u = 0u64;
    for i in 0..n {
        u = (u << 8) | buf[off + i] as u64;
    }
    let bits = n * 8;
    if bits < 64 && ((u >> (bits - 1)) & 1) != 0 {
        u |= !0u64 << bits;
    }
    u as i64
}

#[derive(Debug, Clone)]
enum SqliteValue {
    Null,
    Int(i64),
    Text(String),
    Blob(Vec<u8>),
}

impl SqliteValue {
    fn as_text(&self) -> String {
        match self {
            Self::Text(s) => s.clone(),
            Self::Blob(b) => String::from_utf8_lossy(b).into_owned(),
            Self::Int(i) => i.to_string(),
            Self::Null => String::new(),
        }
    }

    fn as_int(&self) -> i64 {
        match self {
            Self::Int(i) => *i,
            _ => 0,
        }
    }
}

fn parse_record(payload: &[u8]) -> Option<Vec<SqliteValue>> {
    let (hdr_size, mut pos) = read_varint(payload, 0)?;
    let hdr_size = hdr_size as usize;
    if hdr_size > payload.len() {
        return None;
    }
    let mut serials = Vec::new();
    while pos < hdr_size {
        let (st, next) = read_varint(payload, pos)?;
        if next > hdr_size {
            return None;
        }
        serials.push(st);
        pos = next;
    }
    let mut body = hdr_size;
    let mut cols = Vec::with_capacity(serials.len());
    for st in serials {
        let val = match st {
            0 => SqliteValue::Null,
            1..=6 => {
                let len = [0, 1, 2, 3, 4, 6, 8][st as usize];
                if body + len > payload.len() {
                    return None;
                }
                let v = read_be_signed(payload, body, len);
                body += len;
                SqliteValue::Int(v)
            }
            7 => {
                if body + 8 > payload.len() {
                    return None;
                }
                body += 8;
                SqliteValue::Null
            }
            8 => SqliteValue::Int(0),
            9 => SqliteValue::Int(1),
            s if s >= 12 && s % 2 == 0 => {
                let len = ((s - 12) / 2) as usize;
                if body + len > payload.len() {
                    return None;
                }
                let b = payload[body..body + len].to_vec();
                body += len;
                SqliteValue::Blob(b)
            }
            s if s >= 13 && s % 2 == 1 => {
                let len = ((s - 13) / 2) as usize;
                if body + len > payload.len() {
                    return None;
                }
                let text = String::from_utf8_lossy(&payload[body..body + len]).into_owned();
                body += len;
                SqliteValue::Text(text)
            }
            _ => return None,
        };
        cols.push(val);
    }
    Some(cols)
}

fn extract_cell_payload(
    db: &[u8],
    page_size: usize,
    usable_size: usize,
    payload_off: usize,
    payload_size: usize,
) -> Option<Vec<u8>> {
    if payload_size > 16 * 1024 * 1024 || usable_size < 64 {
        return None;
    }
    let x = usable_size - 35;
    if payload_size <= x {
        return db.get(payload_off..payload_off + payload_size).map(|s| s.to_vec());
    }
    let m = ((usable_size - 12) * 32) / 255 - 23;
    let k = m + ((payload_size - m) % (usable_size - 4));
    let local_len = if k <= x { k } else { m };
    if payload_off + local_len + 4 > db.len() {
        return None;
    }
    let mut out = Vec::with_capacity(payload_size);
    out.extend_from_slice(&db[payload_off..payload_off + local_len]);
    let mut ovf_page = read_be32(db, payload_off + local_len) as usize;
    let max_pages = db.len() / page_size + 2;
    let mut steps = 0;
    while out.len() < payload_size && ovf_page != 0 {
        steps += 1;
        if steps > max_pages {
            return None;
        }
        let ovf_off = (ovf_page - 1) * page_size;
        if ovf_off + usable_size > db.len() {
            return None;
        }
        let next_page = read_be32(db, ovf_off) as usize;
        let chunk = (payload_size - out.len()).min(usable_size - 4);
        out.extend_from_slice(&db[ovf_off + 4..ovf_off + 4 + chunk]);
        ovf_page = next_page;
    }
    (out.len() == payload_size).then_some(out)
}

fn walk_table(
    db: &[u8],
    page_size: usize,
    usable_size: usize,
    page_no: usize,
    depth: u8,
    on_row: &mut impl FnMut(Vec<SqliteValue>),
) {
    if page_no == 0 || depth > 16 {
        return;
    }
    let page_off = (page_no - 1) * page_size;
    if page_off + usable_size > db.len() {
        return;
    }
    let hdr_off = page_off + if page_no == 1 { 100 } else { 0 };
    if hdr_off + 8 > db.len() {
        return;
    }
    let page_type = db[hdr_off];
    let cell_count = read_be16(db, hdr_off + 3) as usize;
    if page_type == 0x0d {
        let ptrs = hdr_off + 8;
        if ptrs + cell_count * 2 > page_off + page_size {
            return;
        }
        for i in 0..cell_count {
            let rel = read_be16(db, ptrs + i * 2) as usize;
            let pos = page_off + rel;
            let Some((payload_sz, pos)) = read_varint(db, pos) else { continue };
            let Some((_rowid, pos)) = read_varint(db, pos) else { continue };
            if let Some(payload) = extract_cell_payload(db, page_size, usable_size, pos, payload_sz as usize) {
                if let Some(cols) = parse_record(&payload) {
                    on_row(cols);
                }
            }
        }
    } else if page_type == 0x05 {
        if hdr_off + 12 > db.len() {
            return;
        }
        let right_child = read_be32(db, hdr_off + 8) as usize;
        let ptrs = hdr_off + 12;
        if ptrs + cell_count * 2 > page_off + page_size {
            return;
        }
        for i in 0..cell_count {
            let rel = read_be16(db, ptrs + i * 2) as usize;
            let pos = page_off + rel;
            if pos + 4 <= page_off + page_size {
                let left_child = read_be32(db, pos) as usize;
                walk_table(db, page_size, usable_size, left_child, depth + 1, on_row);
            }
        }
        walk_table(db, page_size, usable_size, right_child, depth + 1, on_row);
    }
}

fn overlay_wal(db: &mut Vec<u8>, page_size: usize, wal_path: &Path) {
    let Some(wal) = win_dpapi::read_file_shared(wal_path) else {
        return;
    };
    if wal.len() < 32 {
        return;
    }
    let magic = read_be32(&wal, 0);
    if magic != 0x377f_0682 && magic != 0x377f_0683 {
        return;
    }
    if read_be32(&wal, 8) as usize != page_size {
        return;
    }
    let salt1 = read_be32(&wal, 16);
    let salt2 = read_be32(&wal, 20);
    let stride = 24 + page_size;
    let mut pending: Vec<(usize, usize)> = Vec::new();
    let mut off = 32;
    while off + stride <= wal.len() {
        if read_be32(&wal, off + 8) != salt1 || read_be32(&wal, off + 12) != salt2 {
            break;
        }
        let pgno = read_be32(&wal, off) as usize;
        let commit_pages = read_be32(&wal, off + 4);
        if pgno > 0 && pgno <= 65536 {
            pending.push((pgno, off + 24));
        }
        if commit_pages > 0 {
            for (p, data_off) in pending.drain(..) {
                let dst = (p - 1) * page_size;
                if dst + page_size > db.len() {
                    db.resize(dst + page_size, 0);
                }
                db[dst..dst + page_size].copy_from_slice(&wal[data_off..data_off + page_size]);
            }
        }
        off += stride;
    }
}

fn parse_create_table_columns(sql: &str) -> HashMap<String, usize> {
    let mut map = HashMap::new();
    let Some(lparen) = sql.find('(') else { return map };
    let Some(rparen) = sql.rfind(')') else { return map };
    if rparen <= lparen + 1 {
        return map;
    }
    let body = &sql[lparen + 1..rparen];
    let mut idx = 0usize;
    let mut depth = 0usize;
    let mut seg_start = 0usize;
    for (i, ch) in body.char_indices().chain(std::iter::once((body.len(), ','))) {
        match ch {
            '(' => depth += 1,
            ')' if depth > 0 => depth -= 1,
            ',' if depth == 0 => {
                let seg = body[seg_start..i].trim();
                seg_start = i + 1;
                if seg.is_empty() {
                    continue;
                }
                let first = seg.chars().next().unwrap_or(' ');
                if matches!(first, '"' | '`' | '[') {
                    let close = if first == '[' { ']' } else { first };
                    if let Some(pos) = seg[1..].find(close) {
                        map.insert(seg[1..1 + pos].to_ascii_lowercase(), idx);
                        idx += 1;
                        continue;
                    }
                }
                let col = seg.split_whitespace().next().unwrap_or("").to_ascii_lowercase();
                if matches!(col.as_str(), "" | "primary" | "unique" | "constraint" | "check" | "foreign") {
                    continue;
                }
                map.insert(col, idx);
                idx += 1;
            }
            _ => {}
        }
    }
    map
}

fn is_netease_host(host: &str) -> bool {
    if host.is_empty() {
        return true;
    }
    let lower = host.to_ascii_lowercase();
    lower == "163.com" || lower.ends_with(".163.com")
}

fn domain_priority(host: &str) -> u8 {
    let lower = host.to_ascii_lowercase();
    if lower == "music.163.com" || lower == ".music.163.com" {
        3
    } else if lower.ends_with(".music.163.com") {
        2
    } else if lower == "163.com" || lower.ends_with(".163.com") {
        1
    } else {
        0
    }
}

fn default_netease_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            if !local.is_empty() {
                return Some(PathBuf::from(local).join("NetEase").join("CloudMusic"));
            }
        }
        if let Ok(profile) = std::env::var("USERPROFILE") {
            if !profile.is_empty() {
                return Some(
                    PathBuf::from(profile)
                        .join("AppData")
                        .join("Local")
                        .join("NetEase")
                        .join("CloudMusic"),
                );
            }
        }
    }
    None
}

fn read_official_cookies() -> Result<(HashMap<String, String>, String), String> {
    #[cfg(not(windows))]
    {
        return Err("仅支持在 Windows 导入本机官方网易云客户端登录态".into());
    }
    #[cfg(windows)]
    {
        let base_dir = default_netease_dir()
            .filter(|p| p.exists())
            .ok_or_else(|| "未检测到本机网易云音乐官方客户端数据目录".to_string())?;

        let candidates = [
            base_dir.join("webapp91x64").join("Cookies"),
            base_dir.join("webapp91").join("Cookies"),
            base_dir.join("Network").join("Cookies"),
            base_dir.join("User Data").join("Default").join("Network").join("Cookies"),
            base_dir.join("Cookies"),
        ];
        let cookies_db = candidates
            .into_iter()
            .find(|p| p.is_file())
            .ok_or_else(|| "未找到官方客户端 Cookies 数据库，请先在官方客户端登录".to_string())?;
        let mut profile_dir = cookies_db.parent().unwrap_or(&base_dir).to_path_buf();
        if profile_dir.file_name().is_some_and(|n| n == "Network") {
            if let Some(p) = profile_dir.parent() {
                profile_dir = p.to_path_buf();
            }
        }

        let mut master_key: Option<Vec<u8>> = None;
        for kf in [
            profile_dir.join("LocalPrefs.json"),
            profile_dir.join("Local State"),
            base_dir.join("LocalPrefs.json"),
            base_dir.join("Local State"),
        ] {
            let Some(bytes) = win_dpapi::read_file_shared(&kf) else { continue };
            let Ok(doc) = serde_json::from_slice::<Value>(&bytes) else { continue };
            let Some(enc_b64) = doc.get("os_crypt").and_then(|o| o.get("encrypted_key")).and_then(Value::as_str) else {
                continue;
            };
            let Ok(raw_key) = BASE64.decode(enc_b64.trim()) else { continue };
            if raw_key.len() <= 5 {
                continue;
            }
            let dpapi_input = raw_key.strip_prefix(b"DPAPI").unwrap_or(&raw_key);
            if let Some(unwrapped) = win_dpapi::dpapi_unprotect(dpapi_input) {
                if unwrapped.len() == 32 || unwrapped.len() == 16 {
                    master_key = Some(unwrapped);
                    break;
                }
            }
        }

        let mut db = win_dpapi::read_file_shared(&cookies_db)
            .ok_or_else(|| "无法读取官方客户端 Cookies 文件".to_string())?;
        if db.len() < 100 || &db[..16] != b"SQLite format 3\0" {
            return Err("官方客户端 Cookies 文件格式无效".into());
        }
        let raw_ps = read_be16(&db, 16);
        let page_size = if raw_ps == 1 { 65536 } else { raw_ps as usize };
        let reserved = db[20] as usize;
        if page_size < 512 || !page_size.is_power_of_two() || reserved + 35 >= page_size {
            return Err("官方客户端 Cookies 页结构无效".into());
        }
        let usable_size = page_size - reserved;

        let mut wal_name = cookies_db.as_os_str().to_os_string();
        wal_name.push("-wal");
        overlay_wal(&mut db, page_size, Path::new(&wal_name));

        let mut cookies_root = 0usize;
        let mut cookies_sql = String::new();
        walk_table(&db, page_size, usable_size, 1, 0, &mut |cols| {
            if cols.len() >= 5
                && cols[0].as_text() == "table"
                && cols[1].as_text().eq_ignore_ascii_case("cookies")
            {
                cookies_root = cols[3].as_int().max(0) as usize;
                cookies_sql = cols[4].as_text();
            }
        });
        if cookies_root == 0 {
            return Err("官方客户端 Cookies 中未找到 cookies 表".into());
        }
        let col_map = parse_create_table_columns(&cookies_sql);
        let col_idx = |name: &str, def: usize| col_map.get(name).copied().unwrap_or(def);
        let idx_creation = col_idx("creation_utc", 0);
        let idx_host = col_idx("host_key", 1);
        let idx_name = col_idx("name", 2);
        let idx_value = col_idx("value", 3);
        let idx_enc = col_idx("encrypted_value", 12);

        let mut best: HashMap<String, (String, u8, i64)> = HashMap::new();
        walk_table(&db, page_size, usable_size, cookies_root, 0, &mut |cols| {
            let needed = idx_host.max(idx_name).max(idx_value);
            if cols.len() <= needed {
                return;
            }
            let host = cols[idx_host].as_text();
            if !is_netease_host(&host) {
                return;
            }
            let name = cols[idx_name].as_text().trim().to_string();
            if name.is_empty() {
                return;
            }
            let mut val = cols[idx_value].as_text();
            if val.is_empty() && idx_enc < cols.len() {
                let enc: &[u8] = match &cols[idx_enc] {
                    SqliteValue::Blob(b) => b,
                    SqliteValue::Text(s) => s.as_bytes(),
                    _ => &[],
                };
                if enc.len() >= 31 && (enc.starts_with(b"v10") || enc.starts_with(b"v20")) {
                    if let Some(ref key) = master_key {
                        let iv = &enc[3..15];
                        let ct = &enc[15..enc.len() - 16];
                        let tag: [u8; 16] = enc[enc.len() - 16..].try_into().unwrap();
                        if let Some(dec) = aes_gcm_decrypt(key, iv, &[], ct, &tag) {
                            let start = if dec.len() >= 32 {
                                let host_hash = Sha256::digest(host.as_bytes());
                                if dec[..32] == host_hash[..] { 32 } else { 0 }
                            } else {
                                0
                            };
                            val = String::from_utf8_lossy(&dec[start..]).into_owned();
                        }
                    }
                } else if !enc.is_empty() {
                    if let Some(dec) = win_dpapi::dpapi_unprotect(enc) {
                        val = String::from_utf8_lossy(&dec).into_owned();
                    }
                }
            }
            if val.is_empty() {
                return;
            }
            let prio = domain_priority(&host);
            let created = cols.get(idx_creation).map(SqliteValue::as_int).unwrap_or(0);
            let replace = match best.get(&name) {
                None => true,
                Some((_, p, c)) => prio > *p || (prio == *p && created >= *c),
            };
            if replace {
                best.insert(name, (val, prio, created));
            }
        });

        let cookies: HashMap<String, String> = best.into_iter().map(|(k, (v, _, _))| (k, v)).collect();
        if !cookies.contains_key("MUSIC_U") {
            return Err("未在官方客户端中找到已登录的网易云会话，请确认官方客户端已登录".into());
        }
        Ok((cookies, cookies_db.to_string_lossy().into_owned()))
    }
}

#[tauri::command]
pub async fn netease_import_official_session(
    state: State<'_, AppState>,
) -> Result<OfficialSessionImportResult, String> {
    let (cookies, source_path) =
        tauri::async_runtime::spawn_blocking(read_official_cookies)
            .await
            .map_err(|e| e.to_string())??;
    let music_u = cookies
        .get("MUSIC_U")
        .cloned()
        .ok_or_else(|| "官方客户端登录态缺少 MUSIC_U".to_string())?;
    let csrf = cookies.get("__csrf").cloned();
    let music_r_u = cookies.get("MUSIC_R_U").cloned();
    let device_id = cookies.get("deviceId").cloned();
    let count = cookies.len();
    let account = verify_and_persist_cookie_with_meta(
        &state,
        &music_u,
        csrf.as_deref(),
        music_r_u.as_deref(),
        device_id.as_deref(),
    )
    .await?;
    Ok(OfficialSessionImportResult {
        account,
        source_path,
        cookie_count: count,
        has_refresh_token: music_r_u.is_some(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_chromium_cookies_schema_columns() {
        let sql = "CREATE TABLE cookies(creation_utc INTEGER NOT NULL, host_key TEXT NOT NULL, \"name\" TEXT, value TEXT, path TEXT, encrypted_value BLOB, PRIMARY KEY (host_key, name, path))";
        let map = parse_create_table_columns(sql);
        assert_eq!(map.get("creation_utc"), Some(&0));
        assert_eq!(map.get("host_key"), Some(&1));
        assert_eq!(map.get("name"), Some(&2));
        assert_eq!(map.get("encrypted_value"), Some(&5));
    }
}
