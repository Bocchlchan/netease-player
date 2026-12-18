use lofty::config::{ParseOptions, WriteOptions};
use lofty::file::{AudioFile, FileType, TaggedFile, TaggedFileExt};
use lofty::picture::{Picture, PictureInformation, PictureType};
use lofty::probe::Probe;
use lofty::tag::{Accessor, ItemKey, Tag, TagExt, TagType};
use std::path::Path;

#[derive(Clone, Debug, Default, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DownloadMetadata {
    pub song_id: i64,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub album_id: Option<i64>,
    pub artist_id: Option<i64>,
    pub cover_url: Option<String>,
    pub date: Option<String>,
    pub track: Option<u32>,
    pub lyrics: Option<String>,
    pub br: Option<u32>,
    pub sr: Option<u32>,
    pub level: Option<String>,
    pub duration_ms: Option<u64>,
}

#[derive(Debug, Default, Clone)]
pub struct AudioMeta {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub has_cover: bool,
    pub has_lyrics: bool,
    pub song_id: Option<i64>,
    pub date: Option<String>,
    pub track: Option<u32>,
    pub br: Option<u32>,
    pub sr: Option<u32>,
    pub duration_ms: Option<u64>,
    pub bit_depth: Option<u8>,
}

const SONG_URL: &str = "https://music.163.com/song?id=";
const MAX_COVER_BYTES: usize = 16 * 1024 * 1024;

fn read_file(
    path: &Path,
    properties: bool,
    pictures: bool,
) -> Result<TaggedFile, lofty::error::FileParseError> {
    let options = ParseOptions::new()
        .read_properties(properties)
        .read_cover_art(pictures);
    // Download copies have a .part suffix. Probe the contents even for named files.
    Probe::open(path)?
        .guess_file_type()?
        .options(options)
        .read()
}

fn tags(file: &TaggedFile) -> impl Iterator<Item = &Tag> + Clone {
    let primary = file.primary_tag_type();
    file.primary_tag().into_iter().chain(
        file.tags()
            .iter()
            .filter(move |tag| tag.tag_type() != primary),
    )
}

fn song_id(line: &str) -> Option<i64> {
    line.trim()
        .strip_prefix(SONG_URL)?
        .parse()
        .ok()
        .filter(|id| *id > 0)
}

fn lyrics(tag: &Tag) -> Option<&str> {
    tag.get_strings(ItemKey::Lyrics)
        .chain(tag.get_strings(ItemKey::UnsyncLyrics))
        .map(str::trim)
        .find(|text| !text.is_empty())
}

fn cover(file: &TaggedFile) -> Option<(&'static str, &[u8])> {
    // A tag can contain a URL, a bogus MIME type, or several images.
    tags(file)
        .flat_map(Tag::pictures)
        .filter(|pic| pic.data().len() <= MAX_COVER_BYTES)
        .filter_map(|pic| {
            let mime = match pic.data() {
                [0xff, 0xd8, 0xff, ..] => "image/jpeg",
                data if data.starts_with(b"\x89PNG\r\n\x1a\n") => "image/png",
                data if data.starts_with(b"GIF8") => "image/gif",
                data if data.starts_with(b"BM") => "image/bmp",
                data if data.starts_with(b"RIFF") && data.get(8..12) == Some(b"WEBP") => {
                    "image/webp"
                }
                _ => return None,
            };
            Some((mime, pic))
        })
        .min_by_key(|(_, pic)| pic.pic_type() != PictureType::CoverFront)
        .map(|(mime, pic)| (mime, pic.data()))
}

pub fn parse_audio_metadata(file_path: &Path) -> AudioMeta {
    // A damaged frame can prevent reading properties even when the tags are intact.
    let Ok(file) = read_file(file_path, true, true).or_else(|_| read_file(file_path, false, true))
    else {
        return AudioMeta::default();
    };
    let props = file.properties();
    let text = |key| {
        tags(&file)
            .flat_map(|tag| tag.get_strings(key))
            .map(str::trim)
            .find(|s| !s.is_empty())
            .map(str::to_owned)
    };
    let meta = AudioMeta {
        title: text(ItemKey::TrackTitle).unwrap_or_default(),
        artist: text(ItemKey::TrackArtist)
            .or_else(|| text(ItemKey::AlbumArtist))
            .unwrap_or_default(),
        album: text(ItemKey::AlbumTitle).unwrap_or_default(),
        has_cover: cover(&file).is_some(),
        has_lyrics: tags(&file).any(|tag| lyrics(tag).is_some()),
        song_id: tags(&file)
            .flat_map(|tag| tag.get_strings(ItemKey::Comment))
            .flat_map(str::lines)
            .find_map(song_id),
        date: tags(&file)
            .find_map(|tag| tag.date())
            .map(|date| date.to_string()),
        track: tags(&file).find_map(|tag| tag.track().filter(|v| *v > 0)),
        br: props
            .audio_bitrate()
            .or(props.overall_bitrate())
            .filter(|v| *v > 0)
            .and_then(|v| v.checked_mul(1000)),
        sr: props.sample_rate().filter(|v| *v > 0),
        duration_ms: u64::try_from(props.duration().as_millis())
            .ok()
            .filter(|v| *v > 0),
        bit_depth: props.bit_depth().filter(|v| *v > 0),
    };
    meta
}

pub fn read_cover(path: &Path) -> Option<(String, Vec<u8>)> {
    let file = read_file(path, false, true).ok()?;
    let (mime, data) = cover(&file)?;
    Some((mime.to_owned(), data.to_vec()))
}

pub fn read_lyrics(path: &Path) -> Option<String> {
    let file = read_file(path, false, false).ok()?;
    let text = tags(&file).find_map(lyrics)?;
    Some(text.to_owned())
}

// Only write to a private copy. The caller publishes it once every step succeeds.
pub fn write_audio_metadata(
    path: &Path,
    info: &DownloadMetadata,
    cover: Option<&[u8]>,
) -> Result<(), String> {
    let mut file = read_file(path, false, true).map_err(|err| err.to_string())?;
    if !matches!(
        file.file_type(),
        FileType::Mpeg | FileType::Aac | FileType::Flac | FileType::Mp4
    ) {
        return Err("此音频格式暂不支持写入标签".into());
    }
    let primary = file.primary_tag_type();
    let mut tag = file.remove(primary).unwrap_or_else(|| Tag::new(primary));
    let lyrics_key = if primary == TagType::Id3v2 {
        ItemKey::UnsyncLyrics
    } else {
        ItemKey::Lyrics
    };
    for (key, value) in [
        (ItemKey::TrackTitle, Some(info.title.as_str())),
        (ItemKey::TrackArtist, Some(info.artist.as_str())),
        (ItemKey::AlbumTitle, info.album.as_deref()),
        (ItemKey::RecordingDate, info.date.as_deref()),
        (lyrics_key, info.lyrics.as_deref()),
    ] {
        if let Some(text) = value.map(str::trim).filter(|s| !s.is_empty()) {
            tag.insert_text(key, text.to_owned());
        }
    }
    if let Some(track) = info.track.filter(|v| *v > 0) {
        tag.set_track(track);
    }
    if info.song_id > 0 {
        // Comments are supported by ID3, Vorbis and MP4. Keep the existing text.
        let mut lines: Vec<_> = tag
            .get_strings(ItemKey::Comment)
            .flat_map(str::lines)
            .filter(|line| song_id(line).is_none())
            .collect();
        let url = format!("{SONG_URL}{}", info.song_id);
        lines.push(&url);
        tag.set_comment(lines.join("\n"));
    }
    if let Some(mut bytes) = cover {
        if bytes.len() > MAX_COVER_BYTES {
            return Err("封面尺寸过大".into());
        }
        let mut picture = Picture::from_reader(&mut bytes).map_err(|err| err.to_string())?;
        let dimensions =
            PictureInformation::from_picture(&picture).map_err(|err| err.to_string())?;
        if dimensions.width == 0 || dimensions.height == 0 {
            return Err("无效的 JPEG 或 PNG 封面".into());
        }
        picture.set_pic_type(PictureType::CoverFront);
        tag.remove_picture_type(PictureType::CoverFront);
        tag.push_picture(picture);
    }
    // Save the primary tag alone, leaving any legacy tags intact.
    tag.save_to_path(path, WriteOptions::new().use_id3v23(true))
        .map_err(|err| err.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::Engine;
    use std::fs::File;
    use std::io::Write;

    fn mp3() -> Vec<u8> {
        let mut frame = [0; 417];
        frame[..4].copy_from_slice(&[0xff, 0xfb, 0x90, 0x64]);
        frame.repeat(40)
    }

    fn flac() -> Vec<u8> {
        // STREAMINFO for one second of 44.1 kHz stereo, 16 bits per sample.
        let mut data = b"fLaC\x80\0\0\x22\x10\0\x10\0\0\0\0\0\0\0".to_vec();
        let info: u64 = (44100 << 44) | (1 << 41) | (15 << 36) | 44100;
        data.extend_from_slice(&info.to_be_bytes());
        data.extend_from_slice(&[0; 16]);
        data.extend_from_slice(b"\xff\xf8\x19\x18payload");
        data
    }

    fn round_trip(bytes: &[u8], audio: &[u8]) -> AudioMeta {
        let path =
            std::env::temp_dir().join(format!("ctunes-{:032x}.part", rand::random::<u128>()));
        std::fs::write(&path, bytes).unwrap();
        let info = DownloadMetadata {
            song_id: 123456789,
            title: "本地曲目".into(),
            artist: "测试歌手".into(),
            album: Some("测试专辑".into()),
            track: Some(3),
            date: Some("2024-05-16".into()),
            lyrics: Some("[00:00.00]歌词\n[00:02.00]下一句".into()),
            ..Default::default()
        };
        let png = base64::engine::general_purpose::STANDARD
            .decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=").unwrap();
        assert!(write_audio_metadata(&path, &info, Some(b"not an image")).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), bytes);
        write_audio_metadata(&path, &info, None).unwrap();
        assert!(!parse_audio_metadata(&path).has_cover);
        assert_eq!(parse_audio_metadata(&path).title, info.title);
        write_audio_metadata(&path, &info, Some(&png)).unwrap();
        // A later partial update must not erase the existing lyrics or picture.
        let update = DownloadMetadata {
            song_id: 1234,
            ..Default::default()
        };
        write_audio_metadata(&path, &update, None).unwrap();
        let meta = parse_audio_metadata(&path);
        let picture = read_cover(&path);
        let lyric = read_lyrics(&path);
        let tagged = std::fs::read(&path).unwrap();
        std::fs::remove_file(&path).unwrap();
        assert!(tagged.ends_with(audio));
        assert_eq!(meta.song_id, Some(update.song_id));
        assert_eq!(meta.title, info.title);
        assert_eq!(meta.artist, info.artist);
        assert_eq!(Some(&meta.album), info.album.as_ref());
        assert_eq!(meta.track, info.track);
        assert_eq!(meta.date, info.date);
        assert!(meta.has_cover && meta.has_lyrics);
        assert_eq!(picture, Some(("image/png".to_string(), png)));
        assert_eq!(lyric, info.lyrics);
        meta
    }

    #[test]
    fn mp3_download_round_trip() {
        let data = mp3();
        let meta = round_trip(&data, &data);
        assert_eq!(meta.sr, Some(44100));
        assert_eq!(meta.br, Some(128000));
        assert!(meta.duration_ms.unwrap() > 1000);
    }

    #[test]
    fn flac_download_round_trip() {
        let data = flac();
        let meta = round_trip(&data, &data[42..]);
        assert_eq!(meta.sr, Some(44100));
        assert_eq!(meta.bit_depth, Some(16));
        assert_eq!(meta.duration_ms, Some(1000));
    }

    #[test]
    fn m4a_download_round_trip() {
        let data =
            b"\0\0\0\x14ftypM4A \0\0\0\0M4A \0\0\0\x10moov\0\0\0\x08free\0\0\0\x0fmdatpayload";
        round_trip(data, b"mdatpayload");
    }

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
