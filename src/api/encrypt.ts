import AES from 'crypto-js/aes.js'
import CryptoJS from 'crypto-js/core.js'
import MD5 from 'crypto-js/md5.js'
import modeEcb from 'crypto-js/mode-ecb.js'

const MODULUS =
  '00e0b509f6259df8642dbc35662901477df22677ec152b5ff68ace615bb7' +
  'b725152b3ab17a876aea8a5aa76d2e417629ec4ee341f56135fccf695280' +
  '104e0312ecbda92557c93870114af6c9d05c4f7f0c3685b7a46bee255932' +
  '575cce10b424d813cfe4875d3e82047b97ddef52741d546b8e289dc6935b' +
  '3ece0462db0a22b8e7'

const PUBKEY = '010001'
const NONCE = '0CoJUm6Qyw8W8jud'
const IV = CryptoJS.enc.Utf8.parse('0102030405060708')
const EAPI_KEY = CryptoJS.enc.Utf8.parse('e82ckenh8dichen8')

function createSecretKey(size = 16): string {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
  let key = ''
  while (key.length < size) {
    const bytes = crypto.getRandomValues(new Uint8Array(size - key.length))
    for (const byte of bytes) if (byte < 248) key += chars.charAt(byte % chars.length)
  }
  return key
}

function aesEncrypt(text: string, key: string): string {
  const encrypted = AES.encrypt(text, CryptoJS.enc.Utf8.parse(key), {
    iv: IV,
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7,
  })
  return encrypted.toString()
}

function modPow(base: bigint, exp: bigint, mod: bigint): bigint {
  let result = 1n
  base = base % mod
  while (exp > 0n) {
    if (exp % 2n === 1n) {
      result = (result * base) % mod
    }
    exp = exp >> 1n
    base = (base * base) % mod
  }
  return result
}

function rsaEncrypt(text: string, pubKeyHex: string, modulusHex: string): string {
  const reversed = text.split('').reverse().join('')
  let hex = ''
  for (let i = 0; i < reversed.length; i++) {
    hex += reversed.charCodeAt(i).toString(16).padStart(2, '0')
  }
  const biText = BigInt('0x' + hex)
  const biPub = BigInt('0x' + pubKeyHex)
  const biMod = BigInt('0x' + modulusHex)
  const biRet = modPow(biText, biPub, biMod)
  return biRet.toString(16).padStart(256, '0')
}

export function encryptedRequest(data: Record<string, unknown>): {
  params: string
  encSecKey: string
} {
  const jsonText = JSON.stringify(data)
  const secretKey = createSecretKey(16)
  const params = aesEncrypt(aesEncrypt(jsonText, NONCE), secretKey)
  const encSecKey = rsaEncrypt(secretKey, PUBKEY, MODULUS)
  return { params, encSecKey }
}

export function encryptEapiParams(apiPath: string, data: Record<string, unknown>): string {
  const text = JSON.stringify(data)
  const message = `nobody${apiPath}use${text}md5forencrypt`
  const digest = MD5(message).toString(CryptoJS.enc.Hex)
  const raw = `${apiPath}-36cd479b6b5-${text}-36cd479b6b5-${digest}`
  const encrypted = AES.encrypt(raw, EAPI_KEY, {
    mode: modeEcb,
    padding: CryptoJS.pad.Pkcs7,
  })
  const hexUpper = encrypted.ciphertext.toString(CryptoJS.enc.Hex).toUpperCase()
  return `params=${encodeURIComponent(hexUpper)}`
}
