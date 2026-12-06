/* Classic Worker (not module) */

/* AES-128-CBC / NoPadding credentials are provided explicitly with every request. */
/*
 * Decryption runs on WebCrypto (native AES, an order of magnitude faster than CryptoJS) whenever
 * crypto.subtle exists, i.e. in secure contexts (https / localhost). CryptoJS is only a fallback and is not
 * even downloaded otherwise. Its source is decided at integration time:
 * - existing project: lazyload.js passes the project's copy as `?crypto=<url>`
 * - new project: no param -> crypto-js.min.js deployed next to this worker
 * importScripts resolves relative URLs against this worker's URL.
 */
const CRYPTO_LIB_URL = new URLSearchParams(self.location.search).get('crypto') || 'crypto-js.min.js'
const SUBTLE = self.crypto && self.crypto.subtle ? self.crypto.subtle : null

const MIME_MAP = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml'
}
const DEFAULT_MIME = 'image/png'
// Used when the main thread sends no deadline (older callers).
const DEFAULT_TIMEOUT = 30000

/*
 * In-flight dedupe only. Decrypted results are not kept here: the main thread owns the one long-lived copy
 * (byte budget + object URL lifetime), see CACHE in crypto-image.js.
 */
const WORKER_PENDING = new Map()

function getMimeFromUrl(url) {
  const clean = String(url || '').split('?')[0].split('#')[0]
  const ext = clean.split('.').pop().toLowerCase()
  return MIME_MAP[ext] || DEFAULT_MIME
}

/* ---------------- WebCrypto ---------------- */

const utf8 = text => new TextEncoder().encode(text)
// 16 bytes of 0x10: one full block of PKCS#7 padding.
const PKCS7_BLOCK = new Uint8Array(16).fill(16)
let subtleKey = null
let subtleKeyIdentity = null
let subtleBroken = false

function imageCredentials(config) {
  const valid = value => typeof value === 'string' && value.trim() !== '' &&
    !/^(CHANGE_ME|REPLACE_WITH_|YOUR_)/i.test(value.trim()) && !/^<.*>$/.test(value.trim()) &&
    utf8(value).length === 16
  if (!config || config.decryptEnabled !== true || !valid(config.decryptKey) || !valid(config.decryptIV)) {
    throw new Error('图片解密凭据未配置或非法')
  }
  return { key: config.decryptKey, iv: config.decryptIV }
}

function getSubtleKey(credentials) {
  // Replace cached native keys atomically. In-flight decryptions retain their own key and IV.
  if (!subtleKey || subtleKeyIdentity !== credentials.key) {
    subtleKeyIdentity = credentials.key
    subtleKey = SUBTLE.importKey('raw', utf8(credentials.key), { name: 'AES-CBC' }, false, ['encrypt', 'decrypt'])
  }
  return subtleKey
}

/*
 * WebCrypto only does AES-CBC with PKCS#7 padding, the images are NoPadding. Append one block that decrypts
 * to a full padding block: in CBC, P[n+1] = D(C[n+1]) ^ C[n], so C[n+1] = E(PKCS7_BLOCK ^ C[n]), which is
 * exactly the first output block of encrypt(iv = C[n], PKCS7_BLOCK). WebCrypto then strips it again.
 * A non-block-aligned tail is zero-filled and the output cut back to the input length — byte for byte what
 * CryptoJS does with NoPadding (scripts/tests/crypto-worker-decrypt.test.cjs compares both).
 */
async function decryptSubtle(cipherBytes, credentials) {
  const len = cipherBytes.length
  const alignedLen = (len + 15) & ~15
  const key = await getSubtleKey(credentials)
  const full = new Uint8Array(alignedLen + 16)
  full.set(cipherBytes)
  const lastBlock = full.subarray(alignedLen - 16, alignedLen)
  const padBlock = new Uint8Array(await SUBTLE.encrypt({ name: 'AES-CBC', iv: lastBlock }, key, PKCS7_BLOCK))
  full.set(padBlock.subarray(0, 16), alignedLen)
  const plain = new Uint8Array(await SUBTLE.decrypt({ name: 'AES-CBC', iv: utf8(credentials.iv) }, key, full))
  return plain.length === len ? plain : plain.subarray(0, len)
}

/* ---------------- CryptoJS fallback ---------------- */

let cryptoJSLoaded = false
let cryptoJSError = null

function loadCryptoJS() {
  if (cryptoJSLoaded) return
  if (cryptoJSError) throw new Error(cryptoJSError)
  try {
    importScripts(CRYPTO_LIB_URL)
    if (typeof self.CryptoJS === 'undefined' || !self.CryptoJS.AES) {
      throw new Error(`${CRYPTO_LIB_URL} is not a CryptoJS build with AES`)
    }
  } catch (e) {
    cryptoJSError = `CryptoJS load failed: ${e && e.message ? e.message : e}`
    throw new Error(cryptoJSError)
  }
  cryptoJSLoaded = true
}

function cryptoJSConfig(credentials) {
  loadCryptoJS()
  return {
    key: CryptoJS.enc.Utf8.parse(credentials.key),
    iv: CryptoJS.enc.Utf8.parse(credentials.iv),
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.NoPadding
  }
}

/*
 * Bytes <-> WordArray without the Base64 round trip. Layout must match CryptoJS.enc.Base64.parse
 * exactly (big-endian words, word count = ceil(len / 4), sigBytes = len): with NoPadding a
 * non-block-aligned tail is decrypted from that zero-filled word array, so any other layout
 * changes the output bytes.
 */
function bytesToWordArray(bytes) {
  const len = bytes.length
  const full = len >>> 2
  const view = new DataView(bytes.buffer, bytes.byteOffset, len)
  const words = new Array(full + (len & 3 ? 1 : 0))
  for (let i = 0; i < full; i++) words[i] = view.getInt32(i << 2)
  if (len & 3) {
    let tail = 0
    for (let i = full << 2; i < len; i++) tail |= bytes[i] << (24 - (i & 3) * 8)
    words[full] = tail
  }
  return CryptoJS.lib.WordArray.create(words, len)
}

function wordArrayToBytes(wordArray) {
  const words = wordArray.words
  const len = wordArray.sigBytes
  const full = len >>> 2
  const bytes = new Uint8Array(len)
  const view = new DataView(bytes.buffer)
  for (let i = 0; i < full; i++) view.setInt32(i << 2, words[i])
  for (let i = full << 2; i < len; i++) bytes[i] = (words[i >>> 2] >>> (24 - (i & 3) * 8)) & 0xff
  return bytes
}

function decryptCryptoJS(cipherBytes, credentials) {
  const { key, iv, mode, padding } = cryptoJSConfig(credentials)
  const params = CryptoJS.lib.CipherParams.create({ ciphertext: bytesToWordArray(cipherBytes) })
  return wordArrayToBytes(CryptoJS.AES.decrypt(params, key, { iv, mode, padding }))
}

async function decryptCipherBytes(cipherBytes, credentials) {
  if (SUBTLE && !subtleBroken) {
    try {
      return await decryptSubtle(cipherBytes, credentials)
    } catch (e) {
      // e.g. an engine refusing the key or algorithm: keep working on CryptoJS for the rest of the session.
      subtleBroken = true
    }
  }
  return decryptCryptoJS(cipherBytes, credentials)
}

/* ---------------- Fetch ---------------- */

// 转换 CDN 可能直接返回原 JPEG，文件扩展名与真实内容可能不同。
// JPEG 额外检查段长度、下一段边界与 JFIF/Exif 标识，避免仅凭三字节 SOI 误认随机密文。
function sniffPlainImageMime(h) {
  if (h.length < 12) return ''
  const ascii = (from, to) => String.fromCharCode.apply(null, h.subarray(from, to))
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  if (h[0] === 0x89 && ascii(1, 8) === 'PNG\r\n\x1a\n') return 'image/png'
  if (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a') return 'image/gif'
  if (h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff) {
    const marker = h[3]
    const length = (h[4] << 8) | h[5]
    const next = length + 4
    if (length >= 2 && next < h.length && h[next] === 0xff) {
      if (marker === 0xe0 && (ascii(6, 11) === 'JFIF\x00' || ascii(6, 11) === 'JFXX\x00')) return 'image/jpeg'
      if (marker === 0xe1 && (ascii(6, 12) === 'Exif\x00\x00' || ascii(6, 11) === 'http:')) return 'image/jpeg'
      if ((marker >= 0xe2 && marker <= 0xef) || [0xc0, 0xc1, 0xc2, 0xc4, 0xdb, 0xfe].indexOf(marker) >= 0) return 'image/jpeg'
    }
  }
  return ''
}

/** Timeouts and network failures: the address may work on retry, so the main thread must not cache the failure. */
class TransientError extends Error {}

/* One deadline covers the request and the body read: a server that sends headers then stalls is cut off too. */
async function fetchBytes(url, init, timeout) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null
  let timer = 0
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      if (controller) controller.abort()
      reject(new TransientError(`${url}: timeout after ${timeout}ms`))
    }, timeout)
  })
  if (controller) init.signal = controller.signal
  try {
    return await Promise.race([
      (async () => {
        let res
        try {
          res = await fetch(url, init)
        } catch (e) {
          throw new TransientError(`${url}: ${e && e.message ? e.message : 'network error'}`)
        }
        if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
        return new Uint8Array(await res.arrayBuffer())
      })(),
      deadline
    ])
  } finally {
    clearTimeout(timer)
  }
}

async function decryptImageToBlob(url, headers, priority, timeout, credentials) {
  const init = { method: 'GET', mode: 'cors', cache: 'default' }
  // Only attach when present: a headers field (even empty) would turn simple requests into CORS preflights.
  if (headers && Object.keys(headers).length) init.headers = headers
  if (priority) init.priority = priority
  const bytes = await fetchBytes(url, init, timeout > 0 ? timeout : DEFAULT_TIMEOUT)
  if (!bytes.length) {
    throw new Error(`${url}: 远程图片资源为空`)
  }

  const plainMime = sniffPlainImageMime(bytes)
  if (plainMime) return new Blob([bytes], { type: plainMime })

  const plain = await decryptCipherBytes(bytes, credentials)
  if (!plain.length) throw new Error(`${url}: 加载失败`)
  return new Blob([plain], { type: sniffPlainImageMime(plain) || getMimeFromUrl(url) })
}

function loadOrDecrypt(type, url, headers, priority, timeout, credentials) {
  // A credential or header change must never reuse an earlier request's pending decryption.
  const identity = JSON.stringify([type, url, credentials.key, credentials.iv, headers || null, priority || '', timeout || DEFAULT_TIMEOUT])
  const pending = WORKER_PENDING.get(identity)
  if (pending) return pending

  const task = type === 'text'
    ? decryptText(url, headers, priority, timeout, credentials)
    : decryptImageToBlob(url, headers, priority, timeout, credentials)
  const promise = task.finally(() => WORKER_PENDING.delete(identity))
  WORKER_PENDING.set(identity, promise)
  return promise
}

// Preserve the previous worker's text protocol for existing callers.
async function decryptText(url, headers, priority, timeout, credentials) {
  const init = { method: 'GET', mode: 'cors', cache: 'default' }
  if (headers && Object.keys(headers).length) init.headers = headers
  if (priority) init.priority = priority
  const bytes = await fetchBytes(url, init, timeout > 0 ? timeout : DEFAULT_TIMEOUT)
  if (!bytes.length) throw new Error(`${url}: 远程资源为空`)
  const { key, iv, mode, padding } = cryptoJSConfig(credentials)
  const cipher = new TextDecoder('utf-8').decode(bytes)
  return CryptoJS.AES.decrypt(cipher, key, { iv, mode, padding }).toString(CryptoJS.enc.Utf8)
}

self.onmessage = async function (e) {
  const { type, data: url, key, headers, priority, timeout, decryptEnabled, decryptKey, decryptIV } = e.data || {}
  if (type !== 'image' && type !== 'text') {
    self.postMessage({ error: 'Unsupported worker type', key })
    return
  }

  try {
    // Validate every message, including plain candidates: absent/revoked credentials cannot inherit a key.
    const credentials = imageCredentials({ decryptEnabled, decryptKey, decryptIV })
    const value = await loadOrDecrypt(type, url, headers, priority, timeout, credentials)
    // The main thread creates and revokes object URLs; the worker keeps no decrypted result cache.
    self.postMessage({ result: type === 'image' ? { file: value } : value, key })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    self.postMessage({ error: message, key, transient: err instanceof TransientError })
  }
}
