/**
 * Der Planer-Endpunkt gegen einen kleinen PostgREST-Nachbau.
 * Alle Daten sind erfunden; ein echtes Token kommt nirgends vor.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { verarbeite, verschickeFaellige, type Umgebung } from '../supabase/functions/planer/verarbeite'
import { tokenAbdruck } from '../supabase/functions/_shared/importToken'
// @ts-expect-error – Bauskript ohne Typen
import { baueKern, ZIEL } from '../scripts/build-planer.mjs'

const ICH = '11111111-1111-1111-1111-111111111111'
const FREMD = '22222222-2222-2222-2222-222222222222'
const TOKEN = 'ZGllc2VzVG9rZW5Jc3RFcmZ1bmRlbl9udXJGdWVyVGVzdA'
const CRON = 'ein-langes-erfundenes-geheimnis-fuer-den-test'
const ABO = { endpoint: 'https://web.push.apple.com/mein', p256dh: 'x', auth: 'y' }

/** Versteht nur die Abfragen, die der Endpunkt wirklich stellt. */
function nachbau() {
  const T: Record<string, any[]> = {
    import_tokens: [], accounts: [], categories: [], transactions: [], tasks: [], calendar_events: [], settings: [], day_assignments: [], day_types: [], time_blocks: [],
    push_abos: [], push_protokoll: [], planer_geheim: [{ name: 'cron', wert: CRON }],
  }
  const schluessel: Record<string, string[]> = { push_abos: ['endpoint'], push_protokoll: ['user_id', 'schluessel'], planer_geheim: ['name'] }
  const eine = (z: any, feld: string, a: string): boolean => {
    const w = z[feld] ?? null
    if (a === 'is.null') return w === null
    if (a === 'not.is.null') return w !== null
    if (a.startsWith('eq.')) return String(w) === a.slice(3)
    if (a.startsWith('gte.')) return w !== null && String(w) >= a.slice(4)
    if (a.startsWith('in.(')) return a.slice(4, -1).split(',').includes(String(w))
    throw new Error(`unbekannt: ${feld}=${a}`)
  }
  const passt = (z: any, p: URLSearchParams) => [...p].every(([k, v]) => {
    if (k === 'select' || k === 'limit' || k === 'order') return true
    if (k === 'or') {
      const teile = v.slice(1, -1).match(/[a-z_]+\.(?:not\.is\.null|in\.\([^)]*\)|[a-z]+\.[^,]+)/g)!
      return teile.some((x) => { const i = x.indexOf('.'); return eine(z, x.slice(0, i), x.slice(i + 1)) })
    }
    return eine(z, k, v)
  })
  const db: any = async (pfad: string, init: any = {}) => {
    const [tab, rest = ''] = pfad.split('?')
    const zeilen = T[tab]
    if (!zeilen) throw new Error(`Tabelle ${tab}?`)
    const p = new URLSearchParams(rest)
    const m = init.method ?? 'GET'
    if (m === 'POST') {
      const neu = JSON.parse(init.body)
      const da = zeilen.find((z) => (schluessel[tab] ?? ['id']).every((k) => z[k] === neu[k]))
      if (da) { if (init.prefer?.includes('ignore')) return []; Object.assign(da, neu); return [da] }
      zeilen.push(neu); return [neu]
    }
    const treffer = zeilen.filter((z) => passt(z, p))
    if (m === 'PATCH') { treffer.forEach((z) => Object.assign(z, JSON.parse(init.body))); return treffer }
    if (m === 'DELETE') { T[tab] = zeilen.filter((z) => !treffer.includes(z)); return treffer }
    return treffer.map((z) => ({ ...z }))
  }
  return { T, db }
}

async function aufbau(jetzt = '2026-12-09T17:02:00Z') { // 18:02 in Deutschland
  const n = nachbau()
  n.T.import_tokens.push({ user_id: ICH, token_hash: await tokenAbdruck(TOKEN), scope: 'planer', revoked_at: null, deleted_at: null })
  const gesendet: any[] = []
  const u: Umgebung & { status: number } = {
    status: 201, db: n.db, jetzt: () => new Date(jetzt), schluessel: async () => 'PUB',
    nutzer: async (a) => (a === 'Bearer angemeldet' ? { id: ICH } : null),
    sende: async (abo, x) => { gesendet.push([abo.endpoint, x]); return u.status },
  }
  const ruf = (methode: string, pfad: string, kopf: Record<string, string> = {}, rumpf: any = {}) =>
    verarbeite({ methode, pfad, kopf: (k) => kopf[k] ?? '', rumpf: async () => JSON.stringify(rumpf) }, u)
  return { ...n, u, ruf, gesendet }
}
const WIDGET = { authorization: `Bearer ${TOKEN}` }
const EIGEN = { authorization: 'Bearer angemeldet' }
const task = (x: any) => ({
  user_id: ICH, title: x.id, status: 'open', scheduled_on: '2026-12-09', scheduled_time: null, scheduled_end_on: null,
  due_on: null, show_from: null, template_id: null, carried_count: 0, priority: 2, version: 3, deleted_at: null,
  progress_total: null, progress_done: null, completed_at: null, created_at: '2026-12-01T00:00:00Z', ...x,
})
const termin = (x: any = {}) => ({
  user_id: ICH, id: 'e1', title: 'Zahnarzt', day: '2026-12-10', end_day: null, start_time: '09:30', end_time: '10:00', all_day: 0,
  rrule: null, exdates: null, location: 'Musterstadt', color: null, deleted_at: null,
  reminder_minutes: null, reminder_day_before: null, travel_minutes: null, ...x,
})

describe('Erinnerungen verschicken', () => {
  it('schickt die Vortagserinnerung genau einmal', async () => {
    const a = await aufbau()
    a.T.push_abos.push({ user_id: ICH, ...ABO })
    a.T.calendar_events.push(termin())
    const r = await a.ruf('POST', 'cron', { 'x-cron-secret': CRON })
    expect(r).toEqual({ status: 200, rumpf: { verschickt: 1, fehlgeschlagen: 0 } })
    expect(a.gesendet[0][1]).toMatchObject({ titel: 'Morgen: Zahnarzt', text: 'Donnerstag, 10.12. um 09:30 · Musterstadt' })
    await a.ruf('POST', 'cron', { 'x-cron-secret': CRON })
    expect(a.gesendet).toHaveLength(1)
  })
  it('zwei Läufe gleichzeitig schicken nichts doppelt', async () => {
    const a = await aufbau()
    a.T.push_abos.push({ user_id: ICH, ...ABO })
    a.T.calendar_events.push(termin())
    await Promise.all([verschickeFaellige(a.u), verschickeFaellige(a.u)])
    expect(a.gesendet).toHaveLength(1)
  })
  it('versucht es beim nächsten Lauf erneut, wenn der Push-Dienst streikt', async () => {
    const a = await aufbau()
    a.T.push_abos.push({ user_id: ICH, ...ABO })
    a.T.calendar_events.push(termin())
    a.u.status = 503
    expect(await verschickeFaellige(a.u)).toEqual({ verschickt: 0, fehlgeschlagen: 1 })
    a.u.status = 201
    expect(await verschickeFaellige(a.u)).toEqual({ verschickt: 1, fehlgeschlagen: 0 })
  })
  it('vergisst ein Gerät, das es nicht mehr gibt', async () => {
    const a = await aufbau()
    a.T.push_abos.push({ user_id: ICH, ...ABO })
    a.T.calendar_events.push(termin())
    a.u.status = 410
    await verschickeFaellige(a.u)
    expect(a.T.push_abos).toEqual([])
  })
  it('hält sich an die Einstellungen aus der App', async () => {
    const a = await aufbau()
    a.T.push_abos.push({ user_id: ICH, ...ABO })
    a.T.calendar_events.push(termin())
    a.T.settings.push({ user_id: ICH, key: 'erinnerungen', value_json: '{"vortagZeit":"20:00"}', deleted_at: null })
    expect((await verschickeFaellige(a.u)).verschickt).toBe(0)
  })
  it('meldet keine Termine fremder Konten', async () => {
    const a = await aufbau()
    a.T.push_abos.push({ user_id: ICH, ...ABO })
    a.T.calendar_events.push(termin({ user_id: FREMD }))
    expect((await verschickeFaellige(a.u)).verschickt).toBe(0)
  })
  it('lässt ohne den Serverschlüssel niemanden auslösen', async () => {
    const a = await aufbau()
    expect((await a.ruf('POST', 'cron')).status).toBe(401)
    expect((await a.ruf('POST', 'cron', { 'x-cron-secret': 'falsch-aber-lang-genug-fuer-die-pruefung' })).status).toBe(401)
  })
})

describe('Widget', () => {
  it('zeigt den heutigen Plan', async () => {
    const a = await aufbau('2026-12-09T09:00:00Z')
    a.T.tasks.push(task({ id: 'offen' }), task({ id: 'zeit', scheduled_time: '17:00' }), task({ id: 'fremd', user_id: FREMD }),
      task({ id: 'fertig', status: 'done', completed_at: '2026-12-09T08:00:00Z' }))
    a.T.calendar_events.push(termin({ day: '2026-12-09', travel_minutes: 30 }))
    const r: any = (await a.ruf('GET', 'heute', WIDGET)).rumpf
    expect(r.zeitplan.map((x: any) => [x.von, x.titel, x.los])).toEqual([['09:30', 'Zahnarzt', '09:00'], ['17:00', 'zeit', null]])
    expect(r.aufgaben.map((x: any) => x.id)).toEqual(['zeit', 'offen'])
    expect([r.offen, r.gesamt, r.titel]).toEqual([2, 3, 'Mittwoch, 09.12.'])
  })
  it('hakt eine Aufgabe ab, zählt die Version hoch und öffnet sie beim zweiten Tippen nicht wieder', async () => {
    const a = await aufbau()
    a.T.tasks.push(task({ id: 'offen' }))
    expect(await a.ruf('POST', 'erledigt', WIDGET, { id: 'offen' })).toEqual({ status: 200, rumpf: { erledigt: true } })
    expect(a.T.tasks[0]).toMatchObject({ status: 'done', version: 4, last_device_id: 'widget', completed_at: '2026-12-09T17:02:00.000Z' })
    expect((await a.ruf('POST', 'erledigt', WIDGET, { id: 'offen' })).rumpf).toEqual({ erledigt: true, schon: true })
    expect(a.T.tasks[0].status).toBe('done')
  })
  it('zählt bei mehrteiligen Aufgaben ein Teil hoch', async () => {
    const a = await aufbau()
    a.T.tasks.push(task({ id: 'teile', progress_total: 3, progress_done: 1 }))
    expect((await a.ruf('POST', 'erledigt', WIDGET, { id: 'teile' })).rumpf).toEqual({ erledigt: false })
    expect(a.T.tasks[0]).toMatchObject({ status: 'open', progress_done: 2 })
  })
  it('rührt fremde Aufgaben nicht an', async () => {
    const a = await aufbau()
    a.T.tasks.push(task({ id: 'fremd', user_id: FREMD }))
    expect((await a.ruf('POST', 'erledigt', WIDGET, { id: 'fremd' })).status).toBe(404)
    expect(a.T.tasks[0].status).toBe('open')
  })
  it('weist unbekannte, widerrufene und für den Schlaf gedachte Zugänge ab', async () => {
    const a = await aufbau()
    expect((await a.ruf('GET', 'heute')).status).toBe(401)
    a.T.import_tokens[0].scope = 'schlaf'
    expect((await a.ruf('GET', 'heute', WIDGET)).status).toBe(401)
    Object.assign(a.T.import_tokens[0], { scope: 'planer', revoked_at: '2026-12-01' })
    expect((await a.ruf('GET', 'heute', WIDGET)).status).toBe(401)
  })
})

describe('Gerät an- und abmelden', () => {
  const an = { endpoint: ABO.endpoint, keys: { p256dh: 'x', auth: 'y' }, geraet: 'iPhone' }
  it('nur angemeldet, nur bei bekannten Diensten', async () => {
    const a = await aufbau()
    expect((await a.ruf('POST', 'abo', {}, an)).status).toBe(401)
    expect((await a.ruf('POST', 'abo', EIGEN, { ...an, endpoint: 'https://boese.de/' })).status).toBe(400)
    expect((await a.ruf('POST', 'abo', EIGEN, an)).status).toBe(200)
    await a.ruf('POST', 'abo', EIGEN, an)
    expect(a.T.push_abos).toHaveLength(1)
    expect((await a.ruf('POST', 'abo/test', EIGEN, an)).rumpf).toEqual({ gesendet: true })
    await a.ruf('POST', 'abo/loeschen', EIGEN, an)
    expect(a.T.push_abos).toEqual([])
  })
})

it('das Server-Bündel passt zum Quelltext (sonst: node scripts/build-planer.mjs)', () => {
  expect(readFileSync(ZIEL, 'utf8').replace(/\r\n/g, '\n')).toBe(baueKern())
})

describe('Kauf eintragen (Kurzbefehl)', () => {
  const KAUF_TOKEN = 'TnVyRnVlckRlblRlc3RfQnVjaHVuZ3NadWdhbmdfMTIz'
  const KAUF = { authorization: `Bearer ${KAUF_TOKEN}` }
  async function laden(jetzt = '2026-12-09T17:02:00Z') {
    const a = await aufbau(jetzt)
    a.T.import_tokens.push({ user_id: ICH, token_hash: await tokenAbdruck(KAUF_TOKEN), scope: 'buchung', revoked_at: null, deleted_at: null })
    a.T.accounts.push(
      { id: 'giro', user_id: ICH, name: 'Girokonto', deleted_at: null }, { id: 'karte', user_id: ICH, name: 'GIVE-Card', deleted_at: null },
      { id: 'fremd', user_id: FREMD, name: 'Fremdkonto', deleted_at: null })
    a.T.categories.push({ id: 'essen', user_id: ICH, name: 'Lebensmittel', deleted_at: null })
    a.T.settings.push({ user_id: ICH, key: 'default_account_id', value_json: '"giro"', deleted_at: null })
    a.T.transactions.push({ id: 'alt', user_id: ICH, type: 'expense', merchant: 'Kaufland', category_id: 'essen', account_id: 'karte',
      amount_cents: 999, booked_on: '2026-12-01', created_at: '2026-12-01T00:00:00Z', deleted_at: null, external_ref: null })
    a.T.push_abos.push({ user_id: ICH, ...ABO })
    return a
  }
  const neue = (a: any) => a.T.transactions.filter((t: any) => t.id !== 'alt')

  it('bucht auf das genannte Konto, rät die Kategorie und meldet sich', async () => {
    const a = await laden()
    const r = await a.ruf('POST', 'buchung', KAUF, { betrag: '5,95 €', haendler: 'KAUFLAND MUSTERSTADT', konto: 'give-card' })
    expect(r.rumpf).toMatchObject({ gebucht: true })
    expect(neue(a)).toHaveLength(1)
    expect(neue(a)[0]).toMatchObject({ user_id: ICH, type: 'expense', amount_cents: 595, account_id: 'karte', category_id: 'essen',
      booked_on: '2026-12-09', status: 'booked', note: null, version: 1 })
    expect(neue(a)[0].external_ref).toMatch(/^auto:/)
    expect(a.gesendet[0][1]).toMatchObject({ titel: '5,95 € · KAUFLAND MUSTERSTADT', ziel: '#/finanzen/klaeren' })
  })
  it('trägt denselben Kauf nicht zweimal ein, einen zweiten später schon', async () => {
    const a = await laden()
    const kauf = { betrag: '5,95 €', haendler: 'Kaufland', konto: 'GIVE-Card' }
    await a.ruf('POST', 'buchung', KAUF, kauf)
    a.u.jetzt = () => new Date('2026-12-09T17:03:30Z')
    expect((await a.ruf('POST', 'buchung', KAUF, kauf)).rumpf).toMatchObject({ schon: true })
    expect(neue(a)).toHaveLength(1)
    a.u.jetzt = () => new Date('2026-12-09T17:10:00Z')
    await a.ruf('POST', 'buchung', KAUF, kauf)
    expect(neue(a)).toHaveLength(2)
  })
  it('zwei gleichzeitige Meldungen ergeben eine Buchung', async () => {
    const a = await laden()
    const kauf = { betrag: 5.95, haendler: 'Kaufland', konto: 'GIVE-Card' }
    await Promise.all([a.ruf('POST', 'buchung', KAUF, kauf), a.ruf('POST', 'buchung', KAUF, kauf)])
    expect(neue(a)).toHaveLength(1)
  })
  it('nimmt bei unbekanntem Konto das Standardkonto und schreibt es dazu', async () => {
    const a = await laden()
    await a.ruf('POST', 'buchung', KAUF, { betrag: '3', haendler: 'Neu', konto: 'Fremdkonto' })
    expect(neue(a)[0]).toMatchObject({ account_id: 'giro', category_id: null, note: 'Konto nicht erkannt („Fremdkonto“)' })
  })
  it('bucht ohne Betrag nichts, sagt aber Bescheid', async () => {
    const a = await laden()
    expect((await a.ruf('POST', 'buchung', KAUF, { betrag: '', haendler: 'Kaufland' })).rumpf).toMatchObject({ gebucht: false })
    expect(neue(a)).toHaveLength(0)
    expect(a.gesendet[0][1].text).toContain('Betrag fehlt')
  })
  it('nimmt den Zugang auch im Rumpf, aber keinen fremden und keinen vom Widget', async () => {
    const a = await laden()
    const kauf = { betrag: '5', haendler: 'X', konto: 'Girokonto' }
    expect((await a.ruf('POST', 'buchung', {}, { ...kauf, zugang: KAUF_TOKEN })).status).toBe(200)
    expect((await a.ruf('POST', 'buchung', WIDGET, kauf)).status).toBe(401)
    expect((await a.ruf('POST', 'buchung', {}, kauf)).status).toBe(401)
    expect((await a.ruf('GET', 'heute', KAUF)).status).toBe(401)
    a.T.import_tokens.forEach((t) => { t.revoked_at = '2026-12-09' })
    expect((await a.ruf('POST', 'buchung', KAUF, kauf)).status).toBe(401)
  })
  it('bleibt gebucht, wenn die Mitteilung scheitert', async () => {
    const a = await laden()
    a.u.sende = async () => { throw new Error('weg') }
    expect((await a.ruf('POST', 'buchung', KAUF, { betrag: '5', haendler: 'X', konto: 'Girokonto' })).status).toBe(200)
    expect(neue(a)).toHaveLength(1)
  })
})
