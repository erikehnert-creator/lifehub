import { describe, expect, it } from 'vitest'
import { ausB64url, b64url, erlaubterDienst, erzeugeVapid, sendePush, vapidKopf, verschluessele } from '../supabase/functions/_shared/webpush'

/** RFC 8291, Anhang A – das amtliche Beispiel, Byte für Byte. */
const RFC = {
  text: 'When I grow up, I want to be a watermelon',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  ergebnis: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
}

describe('Web Push', () => {
  it('verschlüsselt genau wie das Beispiel in RFC 8291', async () => {
    const oeff = ausB64url(RFC.asPublic)
    const privat = await crypto.subtle.importKey('jwk', {
      kty: 'EC', crv: 'P-256', d: RFC.asPrivate, x: b64url(oeff.slice(1, 33)), y: b64url(oeff.slice(33)), ext: true,
    }, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits'])
    const out = await verschluessele(RFC.text, { endpoint: '', p256dh: RFC.uaPublic, auth: RFC.auth },
      { salt: ausB64url(RFC.salt), privat, oeffentlich: oeff })
    expect(b64url(out)).toBe(RFC.ergebnis)
  })
  it('weist sich mit einer gültigen Unterschrift für genau diesen Dienst aus', async () => {
    const v = await erzeugeVapid()
    const kopf = await vapidKopf('https://web.push.apple.com/abc', v, 'https://beispiel.de/', 1_800_000_000_000)
    const [, jwt, k] = kopf.match(/^vapid t=([^,]+), k=(.+)$/)!
    expect(k).toBe(v.publicKey)
    const [h, p, s] = jwt.split('.')
    expect(JSON.parse(new TextDecoder().decode(ausB64url(p)))).toEqual({
      aud: 'https://web.push.apple.com', exp: 1_800_000_000 + 43200, sub: 'https://beispiel.de/',
    })
    const pub = await crypto.subtle.importKey('raw', ausB64url(k), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, ausB64url(s), new TextEncoder().encode(`${h}.${p}`))).toBe(true)
  })
  it('schickt verschlüsselt und nennt den Status', async () => {
    let gesehen: any
    const holen = (async (url: string, init: any) => { gesehen = { url, init }; return new Response('', { status: 201 }) }) as any
    const s = await sendePush({ endpoint: 'https://web.push.apple.com/x', p256dh: RFC.uaPublic, auth: RFC.auth },
      { titel: 'Geheim' }, await erzeugeVapid(), 'https://a.de/', holen)
    expect(s).toBe(201)
    expect(gesehen.init.headers['Content-Encoding']).toBe('aes128gcm')
    expect(new TextDecoder().decode(gesehen.init.body)).not.toContain('Geheim')
  })
  it('spricht nur mit bekannten Push-Diensten', () => {
    expect(erlaubterDienst('https://web.push.apple.com/abc')).toBe(true)
    expect(erlaubterDienst('https://fcm.googleapis.com/fcm/send/x')).toBe(true)
    for (const x of ['http://web.push.apple.com/a', 'https://web.push.apple.com.boese.de/a', 'https://127.0.0.1/', 'https://web.push.apple.com:8080/', 'quatsch', null, 5]) {
      expect(erlaubterDienst(x)).toBe(false)
    }
  })
})
