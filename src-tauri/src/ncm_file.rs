use aes::Aes128;
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use cipher::block_padding::Pkcs7;
use cipher::{BlockDecryptMut, KeyInit};
use serde_json::Value;
use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::Path;
use symphonia::core::io::MediaSource;

type Aes128EcbDec = ecb::Decryptor<Aes128>;

const CORE_KEY: [u8; 16] = [
    0x68, 0x7A, 0x48, 0x52, 0x41, 0x6D, 0x73, 0x6F,
    0x35, 0x6B, 0x49, 0x6E, 0x62, 0x61, 0x78, 0x57,
];
const META_KEY: [u8; 16] = [
    0x23, 0x31, 0x34, 0x6C, 0x6A, 0x6B, 0x5F, 0x21,
    0x5C, 0x5D, 0x26, 0x30, 0x55, 0x3C, 0x27, 0x28,
];
const MAGIC: &[u8; 8] = b"CTENFDAM";
const KEY_PREFIX: &[u8] = b"neteasecloudmusic";
const TAG_PREFIX: &str = "163 key(Don't modify):";
const MAX_FIELD_LEN: u32 = 16 * 1024 * 1024;

#[derive(Debug, Clone)]
pub struct NcmHeader {
    pub stream: [u8; 256],
    pub audio_offset: u64,
    pub audio_len: u64,
    pub cover_offset: u64,
    pub cover_len: u32,
    pub meta: Option<NcmMeta>,
}

#[derive(Debug, Clone, Default)]
pub struct NcmMeta {
    pub song_id: Option<i64>,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub album_id: Option<i64>,
    pub artist_id: Option<i64>,
    pub cover_url: Option<String>,
    pub br: Option<u32>,
    pub duration_ms: Option<u64>,
    pub format: String,
}

pub fn is_ncm_path(path: &Path) -> bool {
    path.extension()
        .and_then(|s| s.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("ncm"))
}

fn read_u32_le(file: &mut File) -> Option<u32> {
    let mut buf = [0u8; 4];
    file.read_exact(&mut buf).ok()?;
    Some(u32::from_le_bytes(buf))
}

fn build_keystream(key: &[u8]) -> [u8; 256] {
    let mut sbox = [0u8; 256];
    for (i, slot) in sbox.iter_mut().enumerate() {
        *slot = i as u8;
    }
    let mut last: u8 = 0;
    let mut offset = 0usize;
    for i in 0..256 {
        let swap = sbox[i];
        let c = swap.wrapping_add(last).wrapping_add(key[offset]);
        offset = (offset + 1) % key.len();
        sbox[i] = sbox[c as usize];
        sbox[c as usize] = swap;
        last = c;
    }
    let mut stream = [0u8; 256];
    for i in 0..256 {
        let a = sbox[i];
        let b = sbox[a.wrapping_add(i as u8) as usize];
        stream[i] = sbox[a.wrapping_add(b) as usize];
    }
    stream
}

fn decrypt_bytes(stream: &[u8; 256], audio_offset: u64, buf: &mut [u8]) {
    for (i, byte) in buf.iter_mut().enumerate() {
        let idx = audio_offset.wrapping_add(i as u64).wrapping_add(1) as usize & 0xFF;
        *byte ^= stream[idx];
    }
}

fn looks_audible(probe: &[u8; 4]) -> bool {
    (probe[0] == b'I' && probe[1] == b'D' && probe[2] == b'3')
        || probe == b"fLaC"
        || (probe[0] == 0xFF && (probe[1] & 0xE0) == 0xE0)
}

fn detect_image_mime(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0xFF, 0xD8, 0xFF, ..] => Some("image/jpeg"),
        b if b.starts_with(b"\x89PNG\r\n\x1a\n") => Some("image/png"),
        b if b.starts_with(b"GIF8") => Some("image/gif"),
        b if b.starts_with(b"RIFF") && b.get(8..12) == Some(b"WEBP") => Some("image/webp"),
        _ => None,
    }
}

fn parse_meta_json(raw: &str) -> Option<NcmMeta> {
    let encoded = raw.split(TAG_PREFIX).nth(1)?;
    let trimmed = encoded
        .split(['\0', '\r', '\n'])
        .next()
        .unwrap_or("")
        .trim();
    let cipher = BASE64.decode(trimmed).ok()?;
    let plain = Aes128EcbDec::new((&META_KEY).into())
        .decrypt_padded_vec_mut::<Pkcs7>(&cipher)
        .ok()?;
    let text = String::from_utf8(plain).ok()?;
    let colon = text.find(':')?;
    if colon > 16 {
        return None;
    }
    let val: Value = serde_json::from_str(&text[colon + 1..]).ok()?;
    let mut artist_names = Vec::new();
    let mut artist_id = None;
    if let Some(arr) = val.get("artist").and_then(Value::as_array) {
        for item in arr {
            if let Some(pair) = item.as_array() {
                if let Some(name) = pair.first().and_then(Value::as_str).map(str::trim) {
                    if !name.is_empty() {
                        artist_names.push(name.to_string());
                    }
                }
                if artist_id.is_none() {
                    artist_id = pair.get(1).and_then(Value::as_i64).filter(|&id| id > 0);
                }
            }
        }
    }
    Some(NcmMeta {
        song_id: val.get("musicId").and_then(Value::as_i64).filter(|&id| id > 0),
        title: val.get("musicName").and_then(Value::as_str).unwrap_or("").trim().to_string(),
        artist: artist_names.join(" / "),
        album: val.get("album").and_then(Value::as_str).unwrap_or("").trim().to_string(),
        album_id: val.get("albumId").and_then(Value::as_i64).filter(|&id| id > 0),
        artist_id,
        cover_url: val
            .get("albumPic")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| s.starts_with("http"))
            .map(|s| s.replace("http://", "https://")),
        br: val
            .get("bitrate")
            .and_then(Value::as_u64)
            .and_then(|v| u32::try_from(v).ok())
            .filter(|&v| v > 0),
        duration_ms: val.get("duration").and_then(Value::as_u64).filter(|&v| v > 0),
        format: val
            .get("format")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase(),
    })
}

pub fn read_header(file: &mut File) -> Option<NcmHeader> {
    let total_len = file.metadata().ok()?.len();
    file.seek(SeekFrom::Start(0)).ok()?;
    let mut magic = [0u8; 8];
    file.read_exact(&mut magic).ok()?;
    if &magic != MAGIC {
        return None;
    }
    file.seek(SeekFrom::Current(2)).ok()?;
    let key_len = read_u32_le(file)?;
    if key_len == 0 || key_len > MAX_FIELD_LEN {
        return None;
    }
    let mut key_buf = vec![0u8; key_len as usize];
    file.read_exact(&mut key_buf).ok()?;
    for byte in &mut key_buf {
        *byte ^= 0x64;
    }
    let plain_key = Aes128EcbDec::new((&CORE_KEY).into())
        .decrypt_padded_vec_mut::<Pkcs7>(&key_buf)
        .ok()?;
    if plain_key.len() <= KEY_PREFIX.len() || !plain_key.starts_with(KEY_PREFIX) {
        return None;
    }
    let stream = build_keystream(&plain_key[KEY_PREFIX.len()..]);

    let meta_len = read_u32_le(file)?;
    if meta_len > MAX_FIELD_LEN {
        return None;
    }
    let meta = if meta_len > 0 {
        let mut meta_buf = vec![0u8; meta_len as usize];
        file.read_exact(&mut meta_buf).ok()?;
        for byte in &mut meta_buf {
            *byte ^= 0x63;
        }
        String::from_utf8(meta_buf).ok().and_then(|s| parse_meta_json(&s))
    } else {
        None
    };

    let mut gap = [0u8; 9];
    file.read_exact(&mut gap).ok()?;
    let image_len = read_u32_le(file)?;
    if image_len > MAX_FIELD_LEN {
        return None;
    }
    let cover_offset = file.stream_position().ok()?;
    let frame_gap = u32::from_le_bytes([gap[5], gap[6], gap[7], gap[8]]) as u64;
    let cand_image = cover_offset.saturating_add(image_len as u64);
    let cand_frame = cover_offset.saturating_add(frame_gap);

    let mut audio_offset = cand_image;
    for candidate in [cand_image, cand_frame] {
        if candidate >= total_len {
            continue;
        }
        let mut probe = [0u8; 4];
        if file.seek(SeekFrom::Start(candidate)).is_ok() && file.read_exact(&mut probe).is_ok() {
            decrypt_bytes(&stream, 0, &mut probe);
            if looks_audible(&probe) {
                audio_offset = candidate;
                break;
            }
        }
    }
    if audio_offset > total_len {
        return None;
    }
    let audio_len = total_len - audio_offset;
    Some(NcmHeader {
        stream,
        audio_offset,
        audio_len,
        cover_offset,
        cover_len: image_len,
        meta,
    })
}

pub fn read_meta(path: &Path) -> Option<NcmHeader> {
    let mut file = File::open(path).ok()?;
    read_header(&mut file)
}

pub fn read_cover(path: &Path) -> Option<(&'static str, Vec<u8>)> {
    let mut file = File::open(path).ok()?;
    let header = read_header(&mut file)?;
    if header.cover_len == 0 || header.cover_len > MAX_FIELD_LEN {
        return None;
    }
    file.seek(SeekFrom::Start(header.cover_offset)).ok()?;
    let mut bytes = vec![0u8; header.cover_len as usize];
    file.read_exact(&mut bytes).ok()?;
    let mime = detect_image_mime(&bytes)?;
    Some((mime, bytes))
}

pub fn audio_ext_and_mime(header: &NcmHeader) -> (&'static str, &'static str) {
    match header.meta.as_ref().map(|m| m.format.as_str()).unwrap_or("") {
        "flac" => ("flac", "audio/flac"),
        "m4a" => ("m4a", "audio/mp4"),
        "mp3" => ("mp3", "audio/mpeg"),
        _ => ("mp3", "audio/mpeg"),
    }
}

pub struct NcmReader {
    file: File,
    pub header: NcmHeader,
    pos: u64,
}

impl NcmReader {
    pub fn open(path: &Path) -> io::Result<Self> {
        let mut file = File::open(path)?;
        let header = read_header(&mut file)
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "无效的 NCM 文件"))?;
        file.seek(SeekFrom::Start(header.audio_offset))?;
        Ok(Self { file, header, pos: 0 })
    }

    pub fn format_ext(&self) -> &'static str {
        audio_ext_and_mime(&self.header).0
    }
}

impl Read for NcmReader {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let remaining = self.header.audio_len.saturating_sub(self.pos) as usize;
        if remaining == 0 || buf.is_empty() {
            return Ok(0);
        }
        let limit = buf.len().min(remaining);
        let n = self.file.read(&mut buf[..limit])?;
        decrypt_bytes(&self.header.stream, self.pos, &mut buf[..n]);
        self.pos += n as u64;
        Ok(n)
    }
}

impl Seek for NcmReader {
    fn seek(&mut self, style: SeekFrom) -> io::Result<u64> {
        let base: i128 = match style {
            SeekFrom::Start(n) => n as i128,
            SeekFrom::Current(d) => self.pos as i128 + d as i128,
            SeekFrom::End(d) => self.header.audio_len as i128 + d as i128,
        };
        if base < 0 {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "无效的 NCM 偏移量"));
        }
        let next = (base as u64).min(self.header.audio_len);
        self.file.seek(SeekFrom::Start(self.header.audio_offset + next))?;
        self.pos = next;
        Ok(next)
    }
}

impl MediaSource for NcmReader {
    fn is_seekable(&self) -> bool {
        true
    }

    fn byte_len(&self) -> Option<u64> {
        Some(self.header.audio_len)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use cipher::BlockEncryptMut;
    type Aes128EcbEnc = ecb::Encryptor<Aes128>;

    #[test]
    fn parses_and_stream_decrypts_synthetic_ncm() {
        let rc4_key = b"test-ncm-key-123";
        let mut raw_key = KEY_PREFIX.to_vec();
        raw_key.extend_from_slice(rc4_key);
        let mut enc_key = Aes128EcbEnc::new((&CORE_KEY).into())
            .encrypt_padded_vec_mut::<Pkcs7>(&raw_key);
        for byte in &mut enc_key {
            *byte ^= 0x64;
        }

        let meta_plain = br#"music:{"musicId":42,"musicName":"Test NCM","artist":[["Tester",99]],"album":"Vault","format":"flac","bitrate":999000,"duration":123000}"#;
        let enc_meta = Aes128EcbEnc::new((&META_KEY).into())
            .encrypt_padded_vec_mut::<Pkcs7>(meta_plain);
        let mut meta_field = format!("{TAG_PREFIX}{}", BASE64.encode(enc_meta)).into_bytes();
        for byte in &mut meta_field {
            *byte ^= 0x63;
        }

        let cover = b"\x89PNG\r\n\x1a\nfake";
        let audio_plain = b"fLaC0123456789abcdef";
        let stream = build_keystream(rc4_key);
        let mut audio_enc = audio_plain.to_vec();
        decrypt_bytes(&stream, 0, &mut audio_enc);

        let mut blob = Vec::new();
        blob.extend_from_slice(MAGIC);
        blob.extend_from_slice(&[0, 0]);
        blob.extend_from_slice(&(enc_key.len() as u32).to_le_bytes());
        blob.extend_from_slice(&enc_key);
        blob.extend_from_slice(&(meta_field.len() as u32).to_le_bytes());
        blob.extend_from_slice(&meta_field);
        blob.extend_from_slice(&[0, 0, 0, 0, 0]);
        blob.extend_from_slice(&(cover.len() as u32).to_le_bytes());
        blob.extend_from_slice(&(cover.len() as u32).to_le_bytes());
        blob.extend_from_slice(cover);
        blob.extend_from_slice(&audio_enc);

        let path = std::env::temp_dir().join(format!("ctunes-ncm-test-{}.ncm", std::process::id()));
        std::fs::write(&path, blob).unwrap();

        let (mime, got_cover) = read_cover(&path).unwrap();
        assert_eq!(mime, "image/png");
        assert_eq!(got_cover, cover);

        let mut reader = NcmReader::open(&path).unwrap();
        assert_eq!(reader.format_ext(), "flac");
        let meta = reader.header.meta.as_ref().unwrap();
        assert_eq!(meta.song_id, Some(42));
        assert_eq!(meta.title, "Test NCM");
        assert_eq!(meta.artist, "Tester");
        assert_eq!(meta.album, "Vault");

        let mut full = Vec::new();
        reader.read_to_end(&mut full).unwrap();
        assert_eq!(full, audio_plain);

        reader.seek(SeekFrom::Start(4)).unwrap();
        let mut slice = [0u8; 6];
        reader.read_exact(&mut slice).unwrap();
        assert_eq!(&slice, b"012345");

        let _ = std::fs::remove_file(&path);
    }
}
