/**
 * Web Push: eine Mitteilung verschlüsseln und an Apple, Google oder Mozilla
 * übergeben. Reines Web Crypto, läuft in Deno, Node und Browser gleich.
 *
 * Verschlüsselung nach RFC 8291 (aes128gcm), Absendernachweis nach RFC 8292
 * (VAPID). `tests/webpush.test.ts` rechnet das Beispiel aus RFC 8291 nach.
 */

export interface PushAbo { endpoint: string; p256dh: string; auth: string }
export interface VapidSchluessel { publicKey: string; jwk: JsonWebKey }

const enc = new TextEncoder()

export function b64url(b: Uint8Array): string {
  let s = ''
  for (const x of b) s += String.fromCharCode(x)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export function ausB64url(s: string): Uint8Array<ArrayBuffer> {
  const roh = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(roh.length)
  for (let i = 0; i < roh.length; i++) out[i] = roh.charCodeAt(i)
  return out
}
function zusammen(...teile: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(teile.reduce((n, t) => n + t.length, 0))
  let o = 0
  for (const t of teile) { out.set(t, o); o += t.length }
  return out
}
async function hkdf(salt: Uint8Array<ArrayBuffer>, ikm: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, laenge: number) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, laenge * 8))
}

/** `fest` gibt Salz und Absenderschlüssel vor – nur für die Prüfung gegen das RFC-Beispiel. */
export async function verschluessele(
  text: string, abo: PushAbo,
  fest?: { salt: Uint8Array<ArrayBuffer>; privat: CryptoKey; oeffentlich: Uint8Array<ArrayBuffer> },
): Promise<Uint8Array<ArrayBuffer>> {
  const uaOeff = ausB64url(abo.p256dh)
  const geheim = ausB64url(abo.auth)
  const salt = fest?.salt ?? crypto.getRandomValues(new Uint8Array(16))
  let privat: CryptoKey, asOeff: Uint8Array<ArrayBuffer>
  if (fest) { privat = fest.privat; asOeff = fest.oeffentlich } else {
    const paar = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair
    privat = paar.privateKey
    asOeff = new Uint8Array(await crypto.subtle.exportKey('raw', paar.publicKey))
  }
  const uaKey = await crypto.subtle.importKey('raw', uaOeff, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const gemeinsam = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, privat, 256))
  const ikm = await hkdf(geheim, gemeinsam, zusammen(enc.encode('WebPush: info\0'), uaOeff, asOeff), 32)
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12)
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  const inhalt = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce }, key, zusammen(enc.encode(text), new Uint8Array([2])),
  ))
  return zusammen(salt, new Uint8Array([0, 0, 16, 0]), new Uint8Array([asOeff.length]), asOeff, inhalt)
}

export async function erzeugeVapid(): Promise<VapidSchluessel> {
  const paar = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair
  return {
    publicKey: b64url(new Uint8Array(await crypto.subtle.exportKey('raw', paar.publicKey))),
    jwk: await crypto.subtle.exportKey('jwk', paar.privateKey),
  }
}

export async function vapidKopf(endpoint: string, v: VapidSchluessel, absender: string, jetzt = Date.now()): Promise<string> {
  const teil = (o: unknown) => b64url(enc.encode(JSON.stringify(o)))
  const rumpf = `${teil({ typ: 'JWT', alg: 'ES256' })}.${teil({
    aud: new URL(endpoint).origin, exp: Math.floor(jetzt / 1000) + 12 * 3600, sub: absender,
  })}`
  const key = await crypto.subtle.importKey('jwk', v.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(rumpf)))
  return `vapid t=${rumpf}.${b64url(sig)}, k=${v.publicKey}`
}

/**
 * Nur die bekannten Push-Dienste. Die Adresse kommt vom Gerät; ohne diese
 * Prüfung ließe sich der Server dazu bringen, beliebige Adressen aufzurufen.
 */
export function erlaubterDienst(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length > 1000) return false
  try {
    const u = new URL(endpoint)
    if (u.protocol !== 'https:' || u.port || u.username) return false
    return /^(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)$/.test(u.hostname)
  } catch { return false }
}

/** Schickt eine Mitteilung und gibt den HTTP-Status zurück. */
export async function sendePush(
  abo: PushAbo, nutzlast: unknown, v: VapidSchluessel, absender: string, holen: typeof fetch = fetch,
): Promise<number> {
  const res = await holen(abo.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidKopf(abo.endpoint, v, absender),
      'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
      TTL: '3600', Urgency: 'high',
    },
    body: await verschluessele(JSON.stringify(nutzlast), abo),
  })
  await res.text().catch(() => '')
  return res.status
}
