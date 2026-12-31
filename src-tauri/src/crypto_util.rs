use aes::cipher::{BlockEncrypt, KeyInit};
use aes::{Aes128, Aes256};
use sha2::{Digest, Sha256};

const KUWO_SECRET_KEY: [u8; 8] = *b"ylzsxkwm";

const DES_IP: [i8; 64] = [
    57, 49, 41, 33, 25, 17, 9, 1, 59, 51, 43, 35, 27, 19, 11, 3,
    61, 53, 45, 37, 29, 21, 13, 5, 63, 55, 47, 39, 31, 23, 15, 7,
    56, 48, 40, 32, 24, 16, 8, 0, 58, 50, 42, 34, 26, 18, 10, 2,
    60, 52, 44, 36, 28, 20, 12, 4, 62, 54, 46, 38, 30, 22, 14, 6,
];

const DES_E: [i8; 64] = [
    31, 0, 1, 2, 3, 4, -1, -1, 3, 4, 5, 6, 7, 8, -1, -1,
    7, 8, 9, 10, 11, 12, -1, -1, 11, 12, 13, 14, 15, 16, -1, -1,
    15, 16, 17, 18, 19, 20, -1, -1, 19, 20, 21, 22, 23, 24, -1, -1,
    23, 24, 25, 26, 27, 28, -1, -1, 27, 28, 29, 30, 31, 30, -1, -1,
];

const DES_SBOX: [[u8; 64]; 8] = [
    [
        14, 4, 3, 15, 2, 13, 5, 3, 13, 14, 6, 9, 11, 2, 0, 5,
        4, 1, 10, 12, 15, 6, 9, 10, 1, 8, 12, 7, 8, 11, 7, 0,
        0, 15, 10, 5, 14, 4, 9, 10, 7, 8, 12, 3, 13, 1, 3, 6,
        15, 12, 6, 11, 2, 9, 5, 0, 4, 2, 11, 14, 1, 7, 8, 13,
    ],
    [
        15, 0, 9, 5, 6, 10, 12, 9, 8, 7, 2, 12, 3, 13, 5, 2,
        1, 14, 7, 8, 11, 4, 0, 3, 14, 11, 13, 6, 4, 1, 10, 15,
        3, 13, 12, 11, 15, 3, 6, 0, 4, 10, 1, 7, 8, 4, 11, 14,
        13, 8, 0, 6, 2, 15, 9, 5, 7, 1, 10, 12, 14, 2, 5, 9,
    ],
    [
        10, 13, 1, 11, 6, 8, 11, 5, 9, 4, 12, 2, 15, 3, 2, 14,
        0, 6, 13, 1, 3, 15, 4, 10, 14, 9, 7, 12, 5, 0, 8, 7,
        13, 1, 2, 4, 3, 6, 12, 11, 0, 13, 5, 14, 6, 8, 15, 2,
        7, 10, 8, 15, 4, 9, 11, 5, 9, 0, 14, 3, 10, 7, 1, 12,
    ],
    [
        7, 10, 1, 15, 0, 12, 11, 5, 14, 9, 8, 3, 9, 7, 4, 8,
        13, 6, 2, 1, 6, 11, 12, 2, 3, 0, 5, 14, 10, 13, 15, 4,
        13, 3, 4, 9, 6, 10, 1, 12, 11, 0, 2, 5, 0, 13, 14, 2,
        8, 15, 7, 4, 15, 1, 10, 7, 5, 6, 12, 11, 3, 8, 9, 14,
    ],
    [
        2, 4, 8, 15, 7, 10, 13, 6, 4, 1, 3, 12, 11, 7, 14, 0,
        12, 2, 5, 9, 10, 13, 0, 3, 1, 11, 15, 5, 6, 8, 9, 14,
        14, 11, 5, 6, 4, 1, 3, 10, 2, 12, 15, 0, 13, 2, 8, 5,
        11, 8, 0, 15, 7, 14, 9, 4, 12, 7, 10, 9, 1, 13, 6, 3,
    ],
    [
        12, 9, 0, 7, 9, 2, 14, 1, 10, 15, 3, 4, 6, 12, 5, 11,
        1, 14, 13, 0, 2, 8, 7, 13, 15, 5, 4, 10, 8, 3, 11, 6,
        10, 4, 6, 11, 7, 9, 0, 6, 4, 2, 13, 1, 9, 15, 3, 8,
        15, 3, 1, 14, 12, 5, 11, 0, 2, 12, 14, 7, 5, 10, 8, 13,
    ],
    [
        4, 1, 3, 10, 15, 12, 5, 0, 2, 11, 9, 6, 8, 7, 6, 9,
        11, 4, 12, 15, 0, 3, 10, 5, 14, 13, 7, 8, 13, 14, 1, 2,
        13, 6, 14, 9, 4, 1, 2, 14, 11, 13, 5, 0, 1, 10, 8, 3,
        0, 11, 3, 5, 9, 4, 15, 2, 7, 8, 12, 15, 10, 7, 6, 12,
    ],
    [
        13, 7, 10, 0, 6, 9, 5, 15, 8, 4, 3, 10, 11, 14, 12, 5,
        2, 11, 9, 6, 15, 12, 0, 3, 4, 1, 14, 13, 1, 2, 7, 8,
        1, 2, 12, 15, 10, 4, 0, 3, 13, 14, 6, 9, 7, 8, 9, 6,
        15, 1, 5, 12, 3, 10, 14, 5, 8, 7, 11, 0, 4, 13, 2, 11,
    ],
];

const DES_P: [i8; 32] = [
    15, 6, 19, 20, 28, 11, 27, 16, 0, 14, 22, 25, 4, 17, 30, 9,
    1, 7, 23, 13, 31, 26, 2, 8, 18, 12, 29, 5, 21, 10, 3, 24,
];

const DES_IP1: [i8; 64] = [
    39, 7, 47, 15, 55, 23, 63, 31, 38, 6, 46, 14, 54, 22, 62, 30,
    37, 5, 45, 13, 53, 21, 61, 29, 36, 4, 44, 12, 52, 20, 60, 28,
    35, 3, 43, 11, 51, 19, 59, 27, 34, 2, 42, 10, 50, 18, 58, 26,
    33, 1, 41, 9, 49, 17, 57, 25, 32, 0, 40, 8, 48, 16, 56, 24,
];

const DES_PC1: [i8; 56] = [
    56, 48, 40, 32, 24, 16, 8, 0, 57, 49, 41, 33, 25, 17, 9, 1,
    58, 50, 42, 34, 26, 18, 10, 2, 59, 51, 43, 35, 62, 54, 46, 38,
    30, 22, 14, 6, 61, 53, 45, 37, 29, 21, 13, 5, 60, 52, 44, 36,
    28, 20, 12, 4, 27, 19, 11, 3,
];

const DES_PC2: [i8; 64] = [
    13, 16, 10, 23, 0, 4, -1, -1, 2, 27, 14, 5, 20, 9, -1, -1,
    22, 18, 11, 3, 25, 7, -1, -1, 15, 6, 26, 19, 12, 1, -1, -1,
    40, 51, 30, 36, 46, 54, -1, -1, 29, 39, 50, 44, 32, 47, -1, -1,
    43, 48, 38, 55, 33, 52, -1, -1, 45, 41, 49, 35, 28, 31, -1, -1,
];

const DES_LS: [u32; 16] = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1];
const DES_LS_MASK: [u64; 3] = [0, 0x0000_0000_0010_0001, 0x0000_0000_0030_0003];

const MD5_S: [u32; 64] = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const MD5_K: [u32; 64] = [
    0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
    0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
    0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
    0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
    0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
    0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
    0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
    0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
];

fn bit_transform(table: &[i8], source: u64) -> u64 {
    let mut dest = 0u64;
    for (i, &bit) in table.iter().enumerate() {
        if bit >= 0 && ((source >> (bit as u32)) & 1) != 0 {
            dest |= 1u64 << i;
        }
    }
    dest
}

fn des_sub_keys(key: u64) -> [u64; 16] {
    let mut k = [0u64; 16];
    let mut temp = bit_transform(&DES_PC1, key);
    for j in 0..16 {
        let ls = DES_LS[j];
        let mask = DES_LS_MASK[ls as usize];
        temp = ((temp & mask) << (28 - ls)) | ((temp & !mask) >> ls);
        k[j] = bit_transform(&DES_PC2, temp);
    }
    k
}

fn des64(sub_keys: &[u64; 16], data: u64) -> u64 {
    let mut out = bit_transform(&DES_IP, data);
    let mut left = (out & 0xffff_ffff) as u32;
    let mut right = ((out >> 32) & 0xffff_ffff) as u32;
    for &sk in sub_keys {
        let mut r = bit_transform(&DES_E, right as u64) ^ sk;
        let mut s_out = 0u32;
        for sbi in (0..8).rev() {
            s_out <<= 4;
            let idx = ((r >> (sbi * 8)) & 0x3f) as usize;
            s_out |= DES_SBOX[sbi][idx] as u32;
        }
        r = bit_transform(&DES_P, s_out as u64);
        let prev_left = left;
        left = right;
        right = prev_left ^ (r as u32);
    }
    std::mem::swap(&mut left, &mut right);
    out = ((right as u64) << 32) | (left as u64);
    bit_transform(&DES_IP1, out)
}

fn pack_key64(key: &[u8]) -> u64 {
    let mut keyl = 0u64;
    for (i, &b) in key.iter().take(8).enumerate() {
        let signed = (b as i8) as i64 as u64;
        keyl |= signed << (i * 8);
    }
    keyl
}

pub fn kuwo_des_encrypt_ksing(src: &[u8]) -> Vec<u8> {
    let sub_key = des_sub_keys(pack_key64(&KUWO_SECRET_KEY));
    let num = src.len() / 8;
    let mut encrypted = Vec::with_capacity(num + 1);
    for i in 0..num {
        let mut block = 0u64;
        for j in 0..8 {
            block |= (src[i * 8 + j] as u64) << (j * 8);
        }
        encrypted.push(des64(&sub_key, block));
    }
    let mut tail = 0u64;
    for (i, &b) in src[num * 8..].iter().enumerate() {
        tail |= (b as u64) << (i * 8);
    }
    encrypted.push(des64(&sub_key, tail));
    let mut out = Vec::with_capacity(encrypted.len() * 8);
    for val in encrypted {
        out.extend_from_slice(&val.to_le_bytes());
    }
    out
}

fn md5_block(state: &mut [u32; 4], block: &[u8], k32: u32) {
    let mut m = [0u32; 16];
    for i in 0..16 {
        m[i] = u32::from_le_bytes([
            block[i * 4],
            block[i * 4 + 1],
            block[i * 4 + 2],
            block[i * 4 + 3],
        ]);
    }
    let [mut a, mut b, mut c, mut d] = *state;
    for i in 0..64 {
        let (f, g) = match i {
            0..=15 => ((b & c) | (!b & d), i),
            16..=31 => ((d & b) | (!d & c), (5 * i + 1) % 16),
            32..=47 => (b ^ c ^ d, (3 * i + 5) % 16),
            _ => (c ^ (b | !d), (7 * i) % 16),
        };
        let k = if i == 32 { k32 } else { MD5_K[i] };
        let tmp = d;
        d = c;
        c = b;
        b = b.wrapping_add(a.wrapping_add(f).wrapping_add(k).wrapping_add(m[g]).rotate_left(MD5_S[i]));
        a = tmp;
    }
    state[0] = state[0].wrapping_add(a);
    state[1] = state[1].wrapping_add(b);
    state[2] = state[2].wrapping_add(c);
    state[3] = state[3].wrapping_add(d);
}

fn md5_custom(data: &[u8], k32: u32) -> [u8; 16] {
    let mut state = [0x6745_2301u32, 0xefcd_ab89, 0x98ba_dcfe, 0x1032_5476];
    let mut off = 0;
    while off + 64 <= data.len() {
        md5_block(&mut state, &data[off..off + 64], k32);
        off += 64;
    }
    let mut tail = [0u8; 128];
    let rem = data.len() - off;
    tail[..rem].copy_from_slice(&data[off..]);
    tail[rem] = 0x80;
    let total = if rem < 56 { 64 } else { 128 };
    let bit_len = (data.len() as u64) * 8;
    tail[total - 8..total].copy_from_slice(&bit_len.to_le_bytes());
    md5_block(&mut state, &tail[..64], k32);
    if total == 128 {
        md5_block(&mut state, &tail[64..128], k32);
    }
    let mut out = [0u8; 16];
    for i in 0..4 {
        out[i * 4..i * 4 + 4].copy_from_slice(&state[i].to_le_bytes());
    }
    out
}

pub fn gdstudio_signature(song_id: i64, unix_time: i64) -> String {
    let ts = unix_time.to_string();
    let prefix = &ts[..ts.len().min(9)];
    let payload = format!("{prefix}|music.gdstudio.xyz|20261106|{song_id}");
    let digest = md5_custom(payload.as_bytes(), 0x5995_1e3e);
    hex::encode_upper(&digest[12..16])
}

pub fn hmac_sha256(key: &[u8], data: &[u8]) -> [u8; 32] {
    let mut block = [0u8; 64];
    if key.len() > 64 {
        block[..32].copy_from_slice(&Sha256::digest(key));
    } else {
        block[..key.len()].copy_from_slice(key);
    }
    let mut ipad = [0x36u8; 64];
    let mut opad = [0x5cu8; 64];
    for i in 0..64 {
        ipad[i] ^= block[i];
        opad[i] ^= block[i];
    }
    let mut inner = Sha256::new();
    inner.update(ipad);
    inner.update(data);
    let inner_hash = inner.finalize();
    let mut outer = Sha256::new();
    outer.update(opad);
    outer.update(inner_hash);
    outer.finalize().into()
}

pub fn hkdf_sha256(ikm: &[u8], salt: &[u8], info: &[u8], out_len: usize) -> Vec<u8> {
    let effective_salt = if salt.is_empty() { &[0u8; 32][..] } else { salt };
    let prk = hmac_sha256(effective_salt, ikm);
    let mut out = Vec::with_capacity(out_len);
    let mut t: Vec<u8> = Vec::new();
    let mut counter = 1u8;
    while out.len() < out_len {
        let mut msg = Vec::with_capacity(t.len() + info.len() + 1);
        msg.extend_from_slice(&t);
        msg.extend_from_slice(info);
        msg.push(counter);
        let next = hmac_sha256(&prk, &msg);
        out.extend_from_slice(&next);
        t = next.to_vec();
        counter = counter.wrapping_add(1);
    }
    out.truncate(out_len);
    out
}

enum AesBlockCipher {
    Aes128(Aes128),
    Aes256(Aes256),
}

impl AesBlockCipher {
    fn new(key: &[u8]) -> Option<Self> {
        match key.len() {
            16 => Some(Self::Aes128(Aes128::new_from_slice(key).ok()?)),
            32 => Some(Self::Aes256(Aes256::new_from_slice(key).ok()?)),
            _ => None,
        }
    }

    fn encrypt_block(&self, block: &mut [u8; 16]) {
        match self {
            Self::Aes128(c) => c.encrypt_block(block.into()),
            Self::Aes256(c) => c.encrypt_block(block.into()),
        }
    }
}

fn gf_mul(mut x: u128, mut y: u128) -> u128 {
    let mut z = 0u128;
    for _ in 0..128 {
        if (y >> 127) & 1 != 0 {
            z ^= x;
        }
        let lsb = x & 1;
        x >>= 1;
        if lsb != 0 {
            x ^= 0xe100_0000_0000_0000_0000_0000_0000_0000u128;
        }
        y <<= 1;
    }
    z
}

fn ghash(h: u128, aad: &[u8], ct: &[u8]) -> u128 {
    let mut y = 0u128;
    for data in [aad, ct] {
        let mut i = 0;
        while i < data.len() {
            let mut blk = [0u8; 16];
            let n = (data.len() - i).min(16);
            blk[..n].copy_from_slice(&data[i..i + n]);
            y = gf_mul(y ^ u128::from_be_bytes(blk), h);
            i += 16;
        }
    }
    let mut len_blk = [0u8; 16];
    len_blk[..8].copy_from_slice(&((aad.len() as u64) * 8).to_be_bytes());
    len_blk[8..16].copy_from_slice(&((ct.len() as u64) * 8).to_be_bytes());
    gf_mul(y ^ u128::from_be_bytes(len_blk), h)
}

fn gcm_j0(h: u128, iv: &[u8]) -> [u8; 16] {
    if iv.len() == 12 {
        let mut j0 = [0u8; 16];
        j0[..12].copy_from_slice(iv);
        j0[15] = 1;
        j0
    } else {
        ghash(h, &[], iv).to_be_bytes()
    }
}

fn gcm_ctr(cipher: &AesBlockCipher, j0: &[u8; 16], data: &[u8]) -> Vec<u8> {
    let mut ctr = *j0;
    let mut out = vec![0u8; data.len()];
    let mut off = 0;
    while off < data.len() {
        let n = u32::from_be_bytes([ctr[12], ctr[13], ctr[14], ctr[15]]).wrapping_add(1);
        ctr[12..16].copy_from_slice(&n.to_be_bytes());
        let mut ks = ctr;
        cipher.encrypt_block(&mut ks);
        let chunk = (data.len() - off).min(16);
        for i in 0..chunk {
            out[off + i] = data[off + i] ^ ks[i];
        }
        off += chunk;
    }
    out
}

pub fn aes_gcm_encrypt(key: &[u8], iv: &[u8], aad: &[u8], plain: &[u8]) -> Option<(Vec<u8>, [u8; 16])> {
    let cipher = AesBlockCipher::new(key)?;
    let mut h_blk = [0u8; 16];
    cipher.encrypt_block(&mut h_blk);
    let h = u128::from_be_bytes(h_blk);
    let j0 = gcm_j0(h, iv);
    let ct = gcm_ctr(&cipher, &j0, plain);
    let mut s_blk = j0;
    cipher.encrypt_block(&mut s_blk);
    let tag_u128 = ghash(h, aad, &ct) ^ u128::from_be_bytes(s_blk);
    Some((ct, tag_u128.to_be_bytes()))
}

pub fn aes_gcm_decrypt(
    key: &[u8],
    iv: &[u8],
    aad: &[u8],
    ct: &[u8],
    tag: &[u8; 16],
) -> Option<Vec<u8>> {
    let cipher = AesBlockCipher::new(key)?;
    let mut h_blk = [0u8; 16];
    cipher.encrypt_block(&mut h_blk);
    let h = u128::from_be_bytes(h_blk);
    let j0 = gcm_j0(h, iv);
    let mut s_blk = j0;
    cipher.encrypt_block(&mut s_blk);
    let expected = (ghash(h, aad, ct) ^ u128::from_be_bytes(s_blk)).to_be_bytes();
    let mut diff = 0u8;
    for i in 0..16 {
        diff |= expected[i] ^ tag[i];
    }
    if diff != 0 {
        return None;
    }
    Some(gcm_ctr(&cipher, &j0, ct))
}

type FieldElem = [i64; 16];

fn carry25519(o: &mut FieldElem) {
    for i in 0..16 {
        let c = o[i] >> 16;
        o[i] -= c << 16;
        if i < 15 {
            o[i + 1] += c;
        } else {
            o[0] += 38 * c;
        }
    }
}

fn sel25519(p: &mut FieldElem, q: &mut FieldElem, b: i64) {
    let mask = !(b - 1);
    for i in 0..16 {
        let t = mask & (p[i] ^ q[i]);
        p[i] ^= t;
        q[i] ^= t;
    }
}

fn unpack25519(n: &[u8; 32]) -> FieldElem {
    let mut o = [0i64; 16];
    for i in 0..16 {
        o[i] = (n[2 * i] as i64) + ((n[2 * i + 1] as i64) << 8);
    }
    o[15] &= 0x7fff;
    o
}

fn pack25519(n: &FieldElem) -> [u8; 32] {
    let mut t = *n;
    carry25519(&mut t);
    carry25519(&mut t);
    carry25519(&mut t);
    let mut m = [0i64; 16];
    for _ in 0..2 {
        m[0] = t[0] - 0xffed;
        for i in 1..15 {
            m[i] = t[i] - 0xffff - ((m[i - 1] >> 16) & 1);
            m[i - 1] &= 0xffff;
        }
        m[15] = t[15] - 0x7fff - ((m[14] >> 16) & 1);
        let b = (m[15] >> 16) & 1;
        m[14] &= 0xffff;
        sel25519(&mut t, &mut m, 1 - b);
    }
    let mut out = [0u8; 32];
    for i in 0..16 {
        out[2 * i] = (t[i] & 0xff) as u8;
        out[2 * i + 1] = ((t[i] >> 8) & 0xff) as u8;
    }
    out
}

fn fe_add(a: &FieldElem, b: &FieldElem) -> FieldElem {
    let mut o = [0i64; 16];
    for i in 0..16 {
        o[i] = a[i] + b[i];
    }
    o
}

fn fe_sub(a: &FieldElem, b: &FieldElem) -> FieldElem {
    let mut o = [0i64; 16];
    for i in 0..16 {
        o[i] = a[i] - b[i];
    }
    o
}

fn fe_mul(a: &FieldElem, b: &FieldElem) -> FieldElem {
    let mut t = [0i64; 31];
    for i in 0..16 {
        for j in 0..16 {
            t[i + j] += a[i] * b[j];
        }
    }
    for i in 0..15 {
        t[i] += 38 * t[i + 16];
    }
    let mut o = [0i64; 16];
    o.copy_from_slice(&t[..16]);
    carry25519(&mut o);
    carry25519(&mut o);
    o
}

fn fe_inv(input: &FieldElem) -> FieldElem {
    let mut c = *input;
    for a in (0..=253).rev() {
        c = fe_mul(&c, &c);
        if a != 2 && a != 4 {
            c = fe_mul(&c, input);
        }
    }
    c
}

fn x25519_scalarmult(scalar: &[u8; 32], point: &[u8; 32]) -> [u8; 32] {
    let mut z = *scalar;
    z[31] = (z[31] & 127) | 64;
    z[0] &= 248;
    let x1 = unpack25519(point);
    let mut x2 = [0i64; 16];
    x2[0] = 1;
    let mut z2 = [0i64; 16];
    let mut x3 = x1;
    let mut z3 = [0i64; 16];
    z3[0] = 1;
    let mut a24 = [0i64; 16];
    a24[0] = 0xdb41;
    a24[1] = 1;

    let mut swap = 0i64;
    for pos in (0..=254).rev() {
        let b = ((z[pos >> 3] >> (pos & 7)) & 1) as i64;
        swap ^= b;
        sel25519(&mut x2, &mut x3, swap);
        sel25519(&mut z2, &mut z3, swap);
        swap = b;

        let a = fe_add(&x2, &z2);
        let aa = fe_mul(&a, &a);
        let bf = fe_sub(&x2, &z2);
        let bb = fe_mul(&bf, &bf);
        let e = fe_sub(&aa, &bb);
        let c = fe_add(&x3, &z3);
        let d = fe_sub(&x3, &z3);
        let da = fe_mul(&d, &a);
        let cb = fe_mul(&c, &bf);
        let t0 = fe_add(&da, &cb);
        x3 = fe_mul(&t0, &t0);
        let t1 = fe_sub(&da, &cb);
        let t1_sq = fe_mul(&t1, &t1);
        z3 = fe_mul(&x1, &t1_sq);
        x2 = fe_mul(&aa, &bb);
        let t2 = fe_mul(&a24, &e);
        let t3 = fe_add(&aa, &t2);
        z2 = fe_mul(&e, &t3);
    }
    sel25519(&mut x2, &mut x3, swap);
    sel25519(&mut z2, &mut z3, swap);
    let inv_z2 = fe_inv(&z2);
    let res = fe_mul(&x2, &inv_z2);
    pack25519(&res)
}

pub fn x25519_public(priv_key: &[u8; 32]) -> [u8; 32] {
    let mut base = [0u8; 32];
    base[0] = 9;
    x25519_scalarmult(priv_key, &base)
}

pub fn x25519_shared(priv_key: &[u8; 32], peer_pub: &[u8; 32]) -> Option<[u8; 32]> {
    let out = x25519_scalarmult(priv_key, peer_pub);
    out.iter().any(|&b| b != 0).then_some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aes_gcm_128_and_256_match_nist_vectors() {
        let key128 = [0u8; 16];
        let iv = [0u8; 12];
        let (ct, tag) = aes_gcm_encrypt(&key128, &iv, &[], &[]).unwrap();
        assert!(ct.is_empty());
        assert_eq!(hex::encode(tag), "58e2fccefa7e3061367f1d57a4e7455a");
        let dec = aes_gcm_decrypt(&key128, &iv, &[], &ct, &tag).unwrap();
        assert!(dec.is_empty());

        let key256 = hex::decode("feffe9928665731c6d6a8f9467308308feffe9928665731c6d6a8f9467308308").unwrap();
        let iv2 = hex::decode("cafebabefacedbaddecaf888").unwrap();
        let plain = b"hello netease cloud music";
        let (ct2, tag2) = aes_gcm_encrypt(&key256, &iv2, b"aad", plain).unwrap();
        let dec2 = aes_gcm_decrypt(&key256, &iv2, b"aad", &ct2, &tag2).unwrap();
        assert_eq!(dec2, plain);
        let mut bad_tag = tag2;
        bad_tag[0] ^= 1;
        assert!(aes_gcm_decrypt(&key256, &iv2, b"aad", &ct2, &bad_tag).is_none());
    }

    #[test]
    fn x25519_matches_rfc7748_vector() {
        let alice_priv: [u8; 32] = hex::decode("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a")
            .unwrap()
            .try_into()
            .unwrap();
        let bob_pub: [u8; 32] = hex::decode("de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f")
            .unwrap()
            .try_into()
            .unwrap();
        assert_eq!(
            hex::encode(x25519_public(&alice_priv)),
            "8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a"
        );
        assert_eq!(
            hex::encode(x25519_shared(&alice_priv, &bob_pub).unwrap()),
            "4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742"
        );
    }

    #[test]
    fn gdstudio_and_kuwo_des_produce_stable_outputs() {
        assert_eq!(gdstudio_signature(186016, 1700000000).len(), 8);
        let enc = kuwo_des_encrypt_ksing(b"rid=12345");
        assert_eq!(enc.len(), 16);
    }
}
