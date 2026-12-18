use encoding_rs::{UTF_16BE, UTF_16LE};
use std::fs::File;
use std::io::Read;
use std::path::Path;

#[derive(Debug, Default, Clone)]
pub struct AudioMeta {
    pub title: String,
    pub artist: String,
    pub album: String,
}

fn read_sync_safe_int(buf: &[u8], offset: usize) -> usize {
    (((buf[offset] & 0x7f) as usize) << 21)
        | (((buf[offset + 1] & 0x7f) as usize) << 14)
        | (((buf[offset + 2] & 0x7f) as usize) << 7)
        | ((buf[offset + 3] & 0x7f) as usize)
}

fn decode_id3_text(encoding: u8, slice: &[u8]) -> String {
    if slice.is_empty() {
        return String::new();
    }
    let raw = match encoding {
        0 => slice.iter().map(|&b| b as char).collect::<String>(),
        1 | 2 => {
            let big_endian = encoding == 2 || (slice.len() >= 2 && slice[0] == 0xfe && slice[1] == 0xff);
            let enc = if big_endian { UTF_16BE } else { UTF_16LE };
            let (cow, _, _) = enc.decode(slice);
            cow.into_owned()
        }
        _ => String::from_utf8_lossy(slice).into_owned(),
    };
    raw.trim_start_matches('\u{feff}')
        .trim_end_matches('\0')
        .trim()
        .to_string()
}

pub fn parse_audio_metadata(file_path: &Path) -> AudioMeta {
    let mut result = AudioMeta::default();
    let Ok(mut file) = File::open(file_path) else {
        return result;
    };
    let mut head = vec![0u8; 65536];
    let Ok(bytes_read) = file.read(&mut head) else {
        return result;
    };
    if bytes_read < 16 {
        return result;
    }
    let data = &head[..bytes_read];

    if &data[..3] == b"ID3" {
        let version = data[3];
        let tag_size = read_sync_safe_int(data, 6).min(bytes_read.saturating_sub(10));
        let mut pos = 10usize;
        while pos + 10 <= 10 + tag_size {
            let frame_id = &data[pos..pos + 4];
            if !frame_id
                .iter()
                .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
            {
                break;
            }
            let frame_size = if version == 4 {
                read_sync_safe_int(data, pos + 4)
            } else {
                u32::from_be_bytes([data[pos + 4], data[pos + 5], data[pos + 6], data[pos + 7]])
                    as usize
            };
            pos += 10;
            if frame_size == 0 || pos + frame_size > bytes_read {
                break;
            }
            if matches!(frame_id, b"TIT2" | b"TPE1" | b"TALB") {
                let text = decode_id3_text(data[pos], &data[pos + 1..pos + frame_size]);
                if !text.is_empty() {
                    match frame_id {
                        b"TIT2" => result.title = text,
                        b"TPE1" => result.artist = text,
                        b"TALB" => result.album = text,
                        _ => {}
                    }
                }
            }
            pos += frame_size;
        }
        return result;
    }

    if &data[..4] == b"fLaC" {
        let mut pos = 4usize;
        while pos + 4 <= bytes_read {
            let header_byte = data[pos];
            let is_last = (header_byte & 0x80) != 0;
            let block_type = header_byte & 0x7f;
            let block_len = ((data[pos + 1] as usize) << 16)
                | ((data[pos + 2] as usize) << 8)
                | (data[pos + 3] as usize);
            pos += 4;
            if pos + block_len > bytes_read {
                break;
            }
            if block_type == 4 {
                let mut cursor = pos;
                if cursor + 4 > pos + block_len {
                    break;
                }
                let vendor_len = u32::from_le_bytes([
                    data[cursor],
                    data[cursor + 1],
                    data[cursor + 2],
                    data[cursor + 3],
                ]) as usize;
                cursor = cursor.saturating_add(4).saturating_add(vendor_len);
                if cursor + 4 <= pos + block_len {
                    let count = u32::from_le_bytes([
                        data[cursor],
                        data[cursor + 1],
                        data[cursor + 2],
                        data[cursor + 3],
                    ]) as usize;
                    cursor += 4;
                    for _ in 0..count {
                        if cursor + 4 > pos + block_len {
                            break;
                        }
                        let len = u32::from_le_bytes([
                            data[cursor],
                            data[cursor + 1],
                            data[cursor + 2],
                            data[cursor + 3],
                        ]) as usize;
                        cursor += 4;
                        if cursor + len > pos + block_len {
                            break;
                        }
                        let entry = String::from_utf8_lossy(&data[cursor..cursor + len]);
                        cursor += len;
                        if let Some(eq) = entry.find('=') {
                            if eq == 0 {
                                continue;
                            }
                            let key = entry[..eq].to_ascii_uppercase();
                            let val = entry[eq + 1..].trim();
                            if val.is_empty() {
                                continue;
                            }
                            match key.as_str() {
                                "TITLE" if result.title.is_empty() => result.title = val.into(),
                                "ARTIST" if result.artist.is_empty() => result.artist = val.into(),
                                "ALBUM" if result.album.is_empty() => result.album = val.into(),
                                _ => {}
                            }
                        }
                    }
                }
                break;
            }
            pos += block_len;
            if is_last {
                break;
            }
        }
    }

    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn frame(id: &[u8; 4], encoding: u8, bytes: &[u8]) -> Vec<u8> {
        let mut out = Vec::with_capacity(11 + bytes.len());
        out.extend_from_slice(id);
        out.extend_from_slice(&((1 + bytes.len()) as u32).to_be_bytes());
        out.extend_from_slice(&[0, 0, encoding]);
        out.extend_from_slice(bytes);
        out
    }

    #[test]
    fn parses_id3v23_utf16_and_utf8_tags() {
        let mut title = vec![0xff, 0xfe];
        for u in "本地曲目".encode_utf16() {
            title.extend_from_slice(&u.to_le_bytes());
        }
        let mut artist = Vec::new();
        for u in "测试歌手".encode_utf16() {
            artist.extend_from_slice(&u.to_be_bytes());
        }
        let mut tag = Vec::new();
        tag.extend_from_slice(&frame(b"TIT2", 1, &title));
        tag.extend_from_slice(&frame(b"TPE1", 2, &artist));
        tag.extend_from_slice(&frame(b"TALB", 3, "测试专辑".as_bytes()));
        assert!(tag.len() < 128);

        let mut header = vec![b'I', b'D', b'3', 3, 0, 0, 0, 0, 0, tag.len() as u8];
        header.extend_from_slice(&tag);
        let tmp = std::env::temp_dir().join("ctunes_id3_test.mp3");
        let mut f = File::create(&tmp).unwrap();
        f.write_all(&header).unwrap();
        drop(f);

        let meta = parse_audio_metadata(&tmp);
        let _ = std::fs::remove_file(&tmp);
        assert_eq!(meta.title, "本地曲目");
        assert_eq!(meta.artist, "测试歌手");
        assert_eq!(meta.album, "测试专辑");
    }
}

