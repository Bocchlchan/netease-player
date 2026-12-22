// Lyric decryption helpers for Kugou KRC, QQ Music QRC, and Kuwo LRCX.
// The custom QQ Music DES tables/permutation follow WXRIW/QQMusicDecoder (MIT License).

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use encoding_rs::GB18030;
use flate2::read::ZlibDecoder;
use std::io::Read;

const KUGOU_KRC_KEY: [u8; 16] = [
    0x40, 0x47, 0x61, 0x77, 0x5e, 0x32, 0x74, 0x47, 0x51, 0x36, 0x31, 0x2d, 0xce, 0xd2, 0x6e, 0x69,
];
const QQ_QRC_KEY: &[u8; 24] = b"!@#)(*$%123ZXC!@!@#)(NHL";
const KUWO_XOR_KEY: &[u8] = b"yeelion";

const DES_ENCRYPT: u32 = 1;
const DES_DECRYPT: u32 = 0;

// QQ Music uses non-standard S-box entries (sbox2[23] = 15, sbox4[53] = 10).
const SBOX: [[u8; 64]; 8] = [
    [
        14, 4, 13, 1, 2, 15, 11, 8, 3, 10, 6, 12, 5, 9, 0, 7, 0, 15, 7, 4, 14, 2, 13, 1, 10, 6,
        12, 11, 9, 5, 3, 8, 4, 1, 14, 8, 13, 6, 2, 11, 15, 12, 9, 7, 3, 10, 5, 0, 15, 12, 8, 2, 4,
        9, 1, 7, 5, 11, 3, 14, 10, 0, 6, 13,
    ],
    [
        15, 1, 8, 14, 6, 11, 3, 4, 9, 7, 2, 13, 12, 0, 5, 10, 3, 13, 4, 7, 15, 2, 8, 15, 12, 0, 1,
        10, 6, 9, 11, 5, 0, 14, 7, 11, 10, 4, 13, 1, 5, 8, 12, 6, 9, 3, 2, 15, 13, 8, 10, 1, 3, 15,
        4, 2, 11, 6, 7, 12, 0, 5, 14, 9,
    ],
    [
        10, 0, 9, 14, 6, 3, 15, 5, 1, 13, 12, 7, 11, 4, 2, 8, 13, 7, 0, 9, 3, 4, 6, 10, 2, 8, 5,
        14, 12, 11, 15, 1, 13, 6, 4, 9, 8, 15, 3, 0, 11, 1, 2, 12, 5, 10, 14, 7, 1, 10, 13, 0, 6,
        9, 8, 7, 4, 15, 14, 3, 11, 5, 2, 12,
    ],
    [
        7, 13, 14, 3, 0, 6, 9, 10, 1, 2, 8, 5, 11, 12, 4, 15, 13, 8, 11, 5, 6, 15, 0, 3, 4, 7, 2,
        12, 1, 10, 14, 9, 10, 6, 9, 0, 12, 11, 7, 13, 15, 1, 3, 14, 5, 2, 8, 4, 3, 15, 0, 6, 10,
        10, 13, 8, 9, 4, 5, 11, 12, 7, 2, 14,
    ],
    [
        2, 12, 4, 1, 7, 10, 11, 6, 8, 5, 3, 15, 13, 0, 14, 9, 14, 11, 2, 12, 4, 7, 13, 1, 5, 0, 15,
        10, 3, 9, 8, 6, 4, 2, 1, 11, 10, 13, 7, 8, 15, 9, 12, 5, 6, 3, 0, 14, 11, 8, 12, 7, 1, 14,
        2, 13, 6, 15, 0, 9, 10, 4, 5, 3,
    ],
    [
        12, 1, 10, 15, 9, 2, 6, 8, 0, 13, 3, 4, 14, 7, 5, 11, 10, 15, 4, 2, 7, 12, 9, 5, 6, 1, 13,
        14, 0, 11, 3, 8, 9, 14, 15, 5, 2, 8, 12, 3, 7, 0, 4, 10, 1, 13, 11, 6, 4, 3, 2, 12, 9, 5,
        15, 10, 11, 14, 1, 7, 6, 0, 8, 13,
    ],
    [
        4, 11, 2, 14, 15, 0, 8, 13, 3, 12, 9, 7, 5, 10, 6, 1, 13, 0, 11, 7, 4, 9, 1, 10, 14, 3, 5,
        12, 2, 15, 8, 6, 1, 4, 11, 13, 12, 3, 7, 14, 10, 15, 6, 8, 0, 5, 9, 2, 6, 11, 13, 8, 1, 4,
        10, 7, 9, 5, 0, 15, 14, 2, 3, 12,
    ],
    [
        13, 2, 8, 4, 6, 15, 11, 1, 10, 9, 3, 14, 5, 0, 12, 7, 1, 15, 13, 8, 10, 3, 7, 4, 12, 5, 6,
        11, 0, 14, 9, 2, 7, 11, 4, 1, 9, 12, 14, 2, 0, 6, 10, 13, 15, 3, 5, 8, 2, 1, 14, 7, 4, 10,
        8, 13, 15, 12, 9, 0, 3, 5, 6, 11,
    ],
];

const KEY_RND_SHIFT: [u32; 16] = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1];
const KEY_PERM_C: [usize; 28] = [
    56, 48, 40, 32, 24, 16, 8, 0, 57, 49, 41, 33, 25, 17, 9, 1, 58, 50, 42, 34, 26, 18, 10, 2, 59,
    51, 43, 35,
];
const KEY_PERM_D: [usize; 28] = [
    62, 54, 46, 38, 30, 22, 14, 6, 61, 53, 45, 37, 29, 21, 13, 5, 60, 52, 44, 36, 28, 20, 12, 4,
    27, 19, 11, 3,
];
const KEY_COMPRESSION: [usize; 48] = [
    13, 16, 10, 23, 0, 4, 2, 27, 14, 5, 20, 9, 22, 18, 11, 3, 25, 7, 15, 6, 26, 19, 12, 1, 40, 51,
    30, 36, 46, 54, 29, 39, 50, 44, 32, 47, 43, 48, 38, 55, 33, 52, 45, 41, 49, 35, 28, 31,
];

#[inline]
fn bitnum(a: &[u8], b: usize, c: u32) -> u32 {
    (((a[(b / 32) * 4 + 3 - (b % 32) / 8] >> (7 - (b % 8))) & 1) as u32) << c
}

#[inline]
fn bitnum_intr(a: u32, b: usize, c: u32) -> u8 {
    (((a >> (31 - b)) & 1) as u8) << c
}

#[inline]
fn bitnum_intl(a: u32, b: u32, c: u32) -> u32 {
    ((a << b) & 0x8000_0000) >> c
}

#[inline]
fn sbox_bit(a: u8) -> usize {
    (((a & 0x20) | ((a & 0x1f) >> 1) | ((a & 0x01) << 4)) as usize) & 0x3f
}

fn des_key_schedule(key: &[u8], mode: u32) -> [[u8; 6]; 16] {
    let mut schedule = [[0u8; 6]; 16];
    let mut c = 0u32;
    let mut d = 0u32;
    for i in 0..28 {
        c |= bitnum(key, KEY_PERM_C[i], (31 - i) as u32);
        d |= bitnum(key, KEY_PERM_D[i], (31 - i) as u32);
    }
    for i in 0..16 {
        let shift = KEY_RND_SHIFT[i];
        c = ((c << shift) | (c >> (28 - shift))) & 0xffff_fff0;
        d = ((d << shift) | (d >> (28 - shift))) & 0xffff_fff0;
        let to_gen = if mode == DES_DECRYPT { 15 - i } else { i };
        for j in 0..24 {
            schedule[to_gen][j / 8] |= bitnum_intr(c, KEY_COMPRESSION[j], (7 - (j % 8)) as u32);
        }
        for j in 24..48 {
            schedule[to_gen][j / 8] |=
                bitnum_intr(d, KEY_COMPRESSION[j] - 27, (7 - (j % 8)) as u32);
        }
    }
    schedule
}

fn des_ip(input: &[u8; 8]) -> [u32; 2] {
    let s0 = bitnum(input, 57, 31)
        | bitnum(input, 49, 30)
        | bitnum(input, 41, 29)
        | bitnum(input, 33, 28)
        | bitnum(input, 25, 27)
        | bitnum(input, 17, 26)
        | bitnum(input, 9, 25)
        | bitnum(input, 1, 24)
        | bitnum(input, 59, 23)
        | bitnum(input, 51, 22)
        | bitnum(input, 43, 21)
        | bitnum(input, 35, 20)
        | bitnum(input, 27, 19)
        | bitnum(input, 19, 18)
        | bitnum(input, 11, 17)
        | bitnum(input, 3, 16)
        | bitnum(input, 61, 15)
        | bitnum(input, 53, 14)
        | bitnum(input, 45, 13)
        | bitnum(input, 37, 12)
        | bitnum(input, 29, 11)
        | bitnum(input, 21, 10)
        | bitnum(input, 13, 9)
        | bitnum(input, 5, 8)
        | bitnum(input, 63, 7)
        | bitnum(input, 55, 6)
        | bitnum(input, 47, 5)
        | bitnum(input, 39, 4)
        | bitnum(input, 31, 3)
        | bitnum(input, 23, 2)
        | bitnum(input, 15, 1)
        | bitnum(input, 7, 0);
    let s1 = bitnum(input, 56, 31)
        | bitnum(input, 48, 30)
        | bitnum(input, 40, 29)
        | bitnum(input, 32, 28)
        | bitnum(input, 24, 27)
        | bitnum(input, 16, 26)
        | bitnum(input, 8, 25)
        | bitnum(input, 0, 24)
        | bitnum(input, 58, 23)
        | bitnum(input, 50, 22)
        | bitnum(input, 42, 21)
        | bitnum(input, 34, 20)
        | bitnum(input, 26, 19)
        | bitnum(input, 18, 18)
        | bitnum(input, 10, 17)
        | bitnum(input, 2, 16)
        | bitnum(input, 60, 15)
        | bitnum(input, 52, 14)
        | bitnum(input, 44, 13)
        | bitnum(input, 36, 12)
        | bitnum(input, 28, 11)
        | bitnum(input, 20, 10)
        | bitnum(input, 12, 9)
        | bitnum(input, 4, 8)
        | bitnum(input, 62, 7)
        | bitnum(input, 54, 6)
        | bitnum(input, 46, 5)
        | bitnum(input, 38, 4)
        | bitnum(input, 30, 3)
        | bitnum(input, 22, 2)
        | bitnum(input, 14, 1)
        | bitnum(input, 6, 0);
    [s0, s1]
}

fn des_inv_ip(state: [u32; 2]) -> [u8; 8] {
    let mut out = [0u8; 8];
    for i in 0..4 {
        let b = 7 - i;
        out[3 - i] = bitnum_intr(state[1], b, 7)
            | bitnum_intr(state[0], b, 6)
            | bitnum_intr(state[1], b + 8, 5)
            | bitnum_intr(state[0], b + 8, 4)
            | bitnum_intr(state[1], b + 16, 3)
            | bitnum_intr(state[0], b + 16, 2)
            | bitnum_intr(state[1], b + 24, 1)
            | bitnum_intr(state[0], b + 24, 0);
        let b2 = 3 - i;
        out[7 - i] = bitnum_intr(state[1], b2, 7)
            | bitnum_intr(state[0], b2, 6)
            | bitnum_intr(state[1], b2 + 8, 5)
            | bitnum_intr(state[0], b2 + 8, 4)
            | bitnum_intr(state[1], b2 + 16, 3)
            | bitnum_intr(state[0], b2 + 16, 2)
            | bitnum_intr(state[1], b2 + 24, 1)
            | bitnum_intr(state[0], b2 + 24, 0);
    }
    out
}

fn des_f(state: u32, key: &[u8; 6]) -> u32 {
    let t1 = bitnum_intl(state, 31, 0)
        | ((state & 0xf000_0000) >> 1)
        | bitnum_intl(state, 4, 5)
        | bitnum_intl(state, 3, 6)
        | ((state & 0x0f00_0000) >> 3)
        | bitnum_intl(state, 8, 11)
        | bitnum_intl(state, 7, 12)
        | ((state & 0x00f0_0000) >> 5)
        | bitnum_intl(state, 12, 17)
        | bitnum_intl(state, 11, 18)
        | ((state & 0x000f_0000) >> 7)
        | bitnum_intl(state, 16, 23);
    let t2 = bitnum_intl(state, 15, 0)
        | ((state & 0x0000_f000) << 15)
        | bitnum_intl(state, 20, 5)
        | bitnum_intl(state, 19, 6)
        | ((state & 0x0000_0f00) << 13)
        | bitnum_intl(state, 24, 11)
        | bitnum_intl(state, 23, 12)
        | ((state & 0x0000_00f0) << 11)
        | bitnum_intl(state, 28, 17)
        | bitnum_intl(state, 27, 18)
        | ((state & 0x0000_000f) << 9)
        | bitnum_intl(state, 0, 23);
    let ls = [
        ((t1 >> 24) as u8) ^ key[0],
        ((t1 >> 16) as u8) ^ key[1],
        ((t1 >> 8) as u8) ^ key[2],
        ((t2 >> 24) as u8) ^ key[3],
        ((t2 >> 16) as u8) ^ key[4],
        ((t2 >> 8) as u8) ^ key[5],
    ];
    let s = ((SBOX[0][sbox_bit(ls[0] >> 2)] as u32) << 28)
        | ((SBOX[1][sbox_bit(((ls[0] & 0x03) << 4) | (ls[1] >> 4))] as u32) << 24)
        | ((SBOX[2][sbox_bit(((ls[1] & 0x0f) << 2) | (ls[2] >> 6))] as u32) << 20)
        | ((SBOX[3][sbox_bit(ls[2] & 0x3f)] as u32) << 16)
        | ((SBOX[4][sbox_bit(ls[3] >> 2)] as u32) << 12)
        | ((SBOX[5][sbox_bit(((ls[3] & 0x03) << 4) | (ls[4] >> 4))] as u32) << 8)
        | ((SBOX[6][sbox_bit(((ls[4] & 0x0f) << 2) | (ls[5] >> 6))] as u32) << 4)
        | (SBOX[7][sbox_bit(ls[5] & 0x3f)] as u32);
    bitnum_intl(s, 15, 0)
        | bitnum_intl(s, 6, 1)
        | bitnum_intl(s, 19, 2)
        | bitnum_intl(s, 20, 3)
        | bitnum_intl(s, 28, 4)
        | bitnum_intl(s, 11, 5)
        | bitnum_intl(s, 27, 6)
        | bitnum_intl(s, 16, 7)
        | bitnum_intl(s, 0, 8)
        | bitnum_intl(s, 14, 9)
        | bitnum_intl(s, 22, 10)
        | bitnum_intl(s, 25, 11)
        | bitnum_intl(s, 4, 12)
        | bitnum_intl(s, 17, 13)
        | bitnum_intl(s, 30, 14)
        | bitnum_intl(s, 9, 15)
        | bitnum_intl(s, 1, 16)
        | bitnum_intl(s, 7, 17)
        | bitnum_intl(s, 23, 18)
        | bitnum_intl(s, 13, 19)
        | bitnum_intl(s, 31, 20)
        | bitnum_intl(s, 26, 21)
        | bitnum_intl(s, 2, 22)
        | bitnum_intl(s, 8, 23)
        | bitnum_intl(s, 18, 24)
        | bitnum_intl(s, 12, 25)
        | bitnum_intl(s, 29, 26)
        | bitnum_intl(s, 5, 27)
        | bitnum_intl(s, 21, 28)
        | bitnum_intl(s, 10, 29)
        | bitnum_intl(s, 3, 30)
        | bitnum_intl(s, 24, 31)
}

fn des_crypt(input: &[u8; 8], key: &[[u8; 6]; 16]) -> [u8; 8] {
    let mut state = des_ip(input);
    for round_key in key.iter().take(15) {
        let t = state[1];
        state[1] = des_f(state[1], round_key) ^ state[0];
        state[0] = t;
    }
    state[0] = des_f(state[1], &key[15]) ^ state[0];
    des_inv_ip(state)
}

fn triple_des_decrypt_schedule(key: &[u8; 24]) -> [[[u8; 6]; 16]; 3] {
    [
        des_key_schedule(&key[16..24], DES_DECRYPT),
        des_key_schedule(&key[8..16], DES_ENCRYPT),
        des_key_schedule(&key[0..8], DES_DECRYPT),
    ]
}

fn inflate_zlib(data: &[u8]) -> Option<Vec<u8>> {
    const MAX_OUT: usize = 4 * 1024 * 1024;
    let mut decoder = ZlibDecoder::new(data).take((MAX_OUT + 1) as u64);
    let mut out = Vec::new();
    decoder.read_to_end(&mut out).ok()?;
    if out.len() > MAX_OUT {
        return None;
    }
    Some(out)
}

pub fn decrypt_kugou_krc(content_b64: &str) -> Option<String> {
    let buf = BASE64.decode(content_b64.trim()).ok()?;
    if buf.len() <= 4 || &buf[..4] != b"krc1" {
        return None;
    }
    let decrypted: Vec<u8> = buf[4..]
        .iter()
        .enumerate()
        .map(|(i, b)| b ^ KUGOU_KRC_KEY[i % KUGOU_KRC_KEY.len()])
        .collect();
    let inflated = inflate_zlib(&decrypted)?;
    let text = String::from_utf8_lossy(&inflated).trim_start_matches('\u{feff}').to_string();
    if text.trim().is_empty() {
        None
    } else {
        Some(text)
    }
}

pub fn decrypt_qq_qrc(hex_str: &str) -> Option<String> {
    let trimmed = hex_str.trim();
    if trimmed.is_empty() {
        return None;
    }
    let encrypted = hex::decode(trimmed).ok()?;
    if encrypted.is_empty() || encrypted.len() % 8 != 0 {
        return None;
    }
    let schedule = triple_des_decrypt_schedule(QQ_QRC_KEY);
    let mut decrypted = Vec::with_capacity(encrypted.len());
    for chunk in encrypted.chunks_exact(8) {
        let mut block = [0u8; 8];
        block.copy_from_slice(chunk);
        block = des_crypt(&block, &schedule[0]);
        block = des_crypt(&block, &schedule[1]);
        block = des_crypt(&block, &schedule[2]);
        decrypted.extend_from_slice(&block);
    }
    let inflated = inflate_zlib(&decrypted)?;
    let text = String::from_utf8_lossy(&inflated).trim_start_matches('\u{feff}').to_string();
    if text.trim().is_empty() {
        None
    } else {
        Some(text)
    }
}

pub fn encode_kuwo_lrc_query(rid: &str) -> String {
    let raw = format!("user=12345,web,web,web&requester=localhost&req=1&rid=MUSIC_{rid}&lrcx=1");
    let xored: Vec<u8> = raw
        .as_bytes()
        .iter()
        .enumerate()
        .map(|(i, b)| b ^ KUWO_XOR_KEY[i % KUWO_XOR_KEY.len()])
        .collect();
    BASE64.encode(xored)
}

pub fn decrypt_kuwo_lrcx(buf: &[u8]) -> Option<String> {
    if !buf.starts_with(b"tp=content") {
        return None;
    }
    let sep_pos = buf
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .map(|p| p + 4)
        .or_else(|| buf.windows(2).position(|w| w == b"\n\n").map(|p| p + 2))?;
    let inflated = inflate_zlib(&buf[sep_pos..])?;
    let b64_str = String::from_utf8_lossy(&inflated);
    let raw_bytes = BASE64
        .decode(b64_str.trim().replace(['\r', '\n'], ""))
        .ok()?;
    let xored: Vec<u8> = raw_bytes
        .iter()
        .enumerate()
        .map(|(i, b)| b ^ KUWO_XOR_KEY[i % KUWO_XOR_KEY.len()])
        .collect();
    let text = GB18030
        .decode(&xored)
        .0
        .trim_start_matches('\u{feff}')
        .to_string();
    if text.trim().is_empty() {
        None
    } else {
        Some(text)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_invalid_payloads_cleanly() {
        assert!(decrypt_kugou_krc("").is_none());
        assert!(decrypt_kugou_krc(&BASE64.encode(b"bad1hello")).is_none());
        assert!(decrypt_qq_qrc("not-hex").is_none());
        assert!(decrypt_qq_qrc("001122").is_none());
        assert!(decrypt_kuwo_lrcx(b"invalid").is_none());
    }

    #[test]
    fn encodes_kuwo_query_roundtrip() {
        let encoded = encode_kuwo_lrc_query("228908");
        let raw = BASE64.decode(encoded).unwrap();
        let decoded: Vec<u8> = raw
            .iter()
            .enumerate()
            .map(|(i, b)| b ^ KUWO_XOR_KEY[i % KUWO_XOR_KEY.len()])
            .collect();
        assert_eq!(
            String::from_utf8(decoded).unwrap(),
            "user=12345,web,web,web&requester=localhost&req=1&rid=MUSIC_228908&lrcx=1"
        );
    }

    #[test]
    fn qq_triple_des_encrypt_decrypt_roundtrip() {
        let enc_schedule = [
            des_key_schedule(&QQ_QRC_KEY[0..8], DES_ENCRYPT),
            des_key_schedule(&QQ_QRC_KEY[8..16], DES_DECRYPT),
            des_key_schedule(&QQ_QRC_KEY[16..24], DES_ENCRYPT),
        ];
        let dec_schedule = triple_des_decrypt_schedule(QQ_QRC_KEY);
        let plain = *b"QRC_TEST";
        let mut blk = des_crypt(&plain, &enc_schedule[0]);
        blk = des_crypt(&blk, &enc_schedule[1]);
        blk = des_crypt(&blk, &enc_schedule[2]);
        let mut back = des_crypt(&blk, &dec_schedule[0]);
        back = des_crypt(&back, &dec_schedule[1]);
        back = des_crypt(&back, &dec_schedule[2]);
        assert_eq!(back, plain);
    }
}
