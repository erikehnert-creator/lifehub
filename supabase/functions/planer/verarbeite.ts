/**
 * Planer-Endpunkt: Mitteilungen verschicken und das iPhone-Widget bedienen.
 *
 *   GET  /schluessel      öffentlicher Push-Schlüssel (Anmeldung)
 *   POST /abo             dieses Gerät für Mitteilungen anmelden (Anmeldung)
 *   POST /abo/loeschen    dieses Gerät abmelden (Anmeldung)
 *   POST /abo/test        Probemitteilung (Anmeldung)
 *   GET  /heute           Tagesplan fürs Widget (Widget-Zugang)
 *   POST /erledigt        Aufgabe abhaken (Widget-Zugang)
 *   POST /buchung         Kauf eintragen (Buchungs-Zugang, Kurzbefehl am iPhone)
 *   POST /cron            fällige Erinnerungen verschicken (Serverschlüssel)
 *
 * Frei von Deno-Aufrufen, damit `tests/planer-endpunkt.test.ts` sie laden
 * kann; die Hülle steht in index.ts. Was an einem Tag ansteht und wann etwas
 * erinnert, rechnet kern.generated.ts – derselbe Code wie in der App.
 */
import { siehtWieTokenAus, tokenAbdruck } from '../_shared/importToken.ts'
import { stableId } from '../_shared/stabileId.ts'
import { erlaubterDienst, type PushAbo } from '../_shared/webpush.ts'
import {
  AUTO, ERINNERUNG_STANDARD, addDays, betragAusText, demnaechst, dringlichkeit, erinnerungenFuer, formatDay, jetztFaellig,
  haendlerKern, losfahrenUm, offeneAnzahl, progressPatch, tagesplan, toggleTaskPatch, vorschlagFuer, wanduhrBerlin, weekdayLong,
} from './kern.generated.ts'

export type Datenbank = (pfad: string, init?: { method?: string; body?: string; prefer?: string }) => Promise<any>

export interface Anfrage {
  methode: string
  /** Ohne Präfix, z. B. 'abo/test'. */
  pfad: string
  kopf: (name: string) => string
  rumpf: () => Promise<string>
}
export interface Antwort { status: number; rumpf: Record<string, unknown> }
export interface Umgebung {
  db: Datenbank
  /** Wer hinter einem Supabase-Anmeldetoken steht. */
  nutzer: (authorization: string) => Promise<{ id: string } | null>
  schluessel: () => Promise<string>
  sende: (abo: PushAbo, nutzlast: unknown) => Promise<number>
  jetzt?: () => Date
  fehlerProtokoll?: (text: string) => void
}

const OK = (rumpf: Record<string, unknown>): Antwort => ({ status: 200, rumpf })
const FEHLER = (status: number, fehler: string): Antwort => ({ status, rumpf: { fehler } })
const q = encodeURIComponent

/** Wem ein Zugang gehört. Widerrufen, gelöscht oder für etwas anderes: null. */
async function zugangBesitzer(db: Datenbank, auth: string, scope: 'planer' | 'buchung'): Promise<string | null> {
  const token = auth.replace(/^Bearer\s+/i, '').trim()
  if (!siehtWieTokenAus(token)) return null
  const t = await db(`import_tokens?token_hash=eq.${q(await tokenAbdruck(token))}`
    + `&revoked_at=is.null&deleted_at=is.null&scope=eq.${scope}&select=user_id&limit=1`)
  return t?.[0]?.user_id ?? null
}

const TERMIN_SPALTEN = 'id,title,location,day,end_day,start_time,end_time,all_day,rrule,exdates,color,'
  + 'reminder_minutes,reminder_day_before,travel_minutes,deleted_at'

function termine(db: Datenbank, user: string, abTag: string) {
  return db(`calendar_events?user_id=eq.${user}&deleted_at=is.null`
    + `&or=(rrule.not.is.null,day.gte.${abTag},end_day.gte.${abTag})&select=${TERMIN_SPALTEN}&limit=1000`)
}

/** Der Plan von heute, so wie ihn „Heute" in der App zeigt. */
export async function heute(db: Datenbank, user: string, jetzt: Date): Promise<Record<string, unknown>> {
  const uhr = wanduhrBerlin(jetzt)
  const tag = uhr.slice(0, 10)
  const morgen = addDays(tag, 1)
  const [events, tasks, dayAssignments, dayTypes, timeBlocks] = await Promise.all([
    termine(db, user, addDays(tag, -1)),
    db(`tasks?user_id=eq.${user}&deleted_at=is.null`
      + `&or=(status.in.(open,in_progress),completed_at.gte.${addDays(tag, -2)})&select=*&limit=1000`),
    db(`day_assignments?user_id=eq.${user}&deleted_at=is.null&day=in.(${tag},${morgen})&select=*`),
    db(`day_types?user_id=eq.${user}&select=*`),
    db(`time_blocks?user_id=eq.${user}&deleted_at=is.null&day=in.(${tag},${morgen})&select=*`),
  ])
  const daten = { events, tasks, dayAssignments, dayTypes, timeBlocks }
  const plan = tagesplan(daten, tag, tag)
  const planMorgen = tagesplan(daten, morgen, tag)
  const zeile = (e: any) => ({
    art: e.art, titel: e.titel, von: e.von, bis: e.bis, ort: e.ort,
    los: e.event ? losfahrenUm(e.event) : null,
    ...(e.task ? { id: e.task.id } : {}),
  })
  const aufgabe = (t: any) => ({
    id: t.id, titel: t.title, zeit: t.scheduled_on === tag ? t.scheduled_time : null,
    teile: t.progress_total > 1 ? `${t.progress_done ?? 0}/${t.progress_total}` : null,
    dringend: dringlichkeit(t, tag).level >= 3,
  })
  const mitZeit = plan.zeitplan.filter((e: any) => e.task).map((e: any) => e.task)
  const naechste = demnaechst(events, tag, 60).slice(0, 4)
  return {
    tag, uhr: uhr.slice(11), titel: `${weekdayLong(tag)}, ${formatDay(tag, 'short')}`,
    tagesart: plan.tagesart?.name ?? null,
    zeitplan: plan.zeitplan.map(zeile),
    aufgaben: [...mitZeit, ...plan.offen].map(aufgabe),
    offen: offeneAnzahl(plan), gesamt: plan.gesamt,
    morgen: { tagesart: planMorgen.tagesart?.name ?? null, zeitplan: planMorgen.zeitplan.map(zeile), offen: planMorgen.offen.length },
    demnaechst: naechste.map((v: any) => ({
      tag: v.day, text: `${weekdayLong(v.day).slice(0, 2)} ${formatDay(v.day, 'short')}`,
      von: v.event.all_day ? null : v.event.start_time, titel: v.event.title,
    })),
  }
}

/**
 * Eine Aufgabe abhaken – nie wieder öffnen. Kommt dasselbe Antippen zweimal an
 * (Widget und Erinnerungen-App), bleibt sie erledigt.
 */
export async function hakeAb(db: Datenbank, user: string, id: string, jetzt: Date): Promise<Antwort> {
  for (let versuch = 0; versuch < 2; versuch++) {
    const [t] = await db(`tasks?id=eq.${q(id)}&user_id=eq.${user}&deleted_at=is.null`
      + '&select=id,status,version,progress_total,progress_done')
    if (!t || t.status === 'cancelled') return FEHLER(404, 'Aufgabe nicht gefunden')
    if (t.status === 'done') return OK({ erledigt: true, schon: true })
    const patch = t.progress_total > 1 ? progressPatch(t, 1) : toggleTaskPatch(t)
    // Nur schreiben, wenn seit dem Lesen niemand dazwischenkam.
    const neu = await db(`tasks?id=eq.${q(id)}&user_id=eq.${user}&version=eq.${Number(t.version) || 0}`, {
      method: 'PATCH',
      body: JSON.stringify({
        ...patch, ...(patch.completed_at ? { completed_at: jetzt.toISOString() } : {}),
        updated_at: jetzt.toISOString(), version: (Number(t.version) || 0) + 1, last_device_id: 'widget',
      }),
    })
    if (neu?.length) return OK({ erledigt: patch.status === 'done' })
  }
  return FEHLER(409, 'Die Aufgabe wurde gerade woanders geändert')
}

const kurz = (x: unknown) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)
const euro = (c: number) => `${Math.floor(c / 100)},${String(c % 100).padStart(2, '0')} €`

/** An alle Geräte. Geht etwas schief, ist trotzdem gebucht – die Mitteilung ist Zugabe. */
async function melde(u: Umgebung, user: string, nutzlast: unknown): Promise<void> {
  try {
    const abos: PushAbo[] = await u.db(`push_abos?user_id=eq.${user}&select=endpoint,p256dh,auth`)
    for (const abo of abos) await u.sende(abo, nutzlast).catch(() => 0)
  } catch (e) { u.fehlerProtokoll?.(`Mitteilung: ${String(e).slice(0, 200)}`) }
}

/**
 * Einen Kauf eintragen. Kommt vom Kurzbefehl, also ungeprüft: Die Buchung trägt
 * `auto:` und steht in der App unter „Klären", bis sie bestätigt ist. Apple
 * meldet denselben Kauf manchmal zweimal – zwei Minuten lang zählt er einmal.
 */
export async function buche(u: Umgebung, user: string, r: any, jetzt: Date): Promise<Antwort> {
  const haendler = kurz(r?.haendler)
  const cents = betragAusText(r?.betrag)
  if (!cents || cents > 1_000_000) {
    await melde(u, user, {
      titel: haendler ? `Kauf bei ${haendler}` : 'Kauf erkannt',
      text: 'Der Betrag fehlt. Tippen und selbst eintragen.', ziel: '#/finanzen/buchungen', kennung: 'kauf',
    })
    return OK({ gebucht: false, text: 'Der Betrag fehlt. Bitte in LifeHub eintragen.' })
  }
  const [konten, einst, alte, kategorien] = await Promise.all([
    u.db(`accounts?user_id=eq.${user}&deleted_at=is.null&select=id,name,type,is_active&order=sort_order`),
    u.db(`settings?user_id=eq.${user}&key=eq.default_account_id&deleted_at=is.null&select=value_json&limit=1`),
    u.db(`transactions?user_id=eq.${user}&deleted_at=is.null&type=eq.expense`
      + '&select=id,type,merchant,category_id,account_id,amount_cents,booked_on,created_at,deleted_at,external_ref&order=booked_on.desc&limit=600'),
    u.db(`categories?user_id=eq.${user}&deleted_at=is.null&select=id,name`),
  ])
  const gesucht = kurz(r?.konto).toLowerCase()
  const genannt = konten.find((k: any) => k.name.toLowerCase() === gesucht)
  let standard: string | null = null
  try { standard = JSON.parse(einst?.[0]?.value_json ?? 'null') } catch { /* keins */ }
  const konto = genannt ?? konten.find((k: any) => k.id === standard) ?? konten[0]
  if (!konto) return FEHLER(409, 'kein_konto')

  const iso = jetzt.toISOString()
  const seit = new Date(jetzt.getTime() - 120_000).toISOString()
  const schonDa = alte.find((t: any) => t.external_ref?.startsWith('auto') && t.account_id === konto.id
    && t.amount_cents === cents && t.created_at >= seit && haendlerKern(t.merchant) === haendlerKern(haendler))
  if (schonDa) return OK({ gebucht: true, schon: true, text: `${euro(cents)} steht schon in LifeHub.` })

  const kategorie = vorschlagFuer(haendler, 'expense', alte)?.category_id ?? null
  const id = stableId('auto_buchung', user, konto.id, cents, haendlerKern(haendler), iso.slice(0, 16))
  const neu = await u.db('transactions', {
    method: 'POST', prefer: 'resolution=ignore-duplicates,return=representation',
    body: JSON.stringify({
      user_id: user, id, type: 'expense', booked_on: wanduhrBerlin(jetzt).slice(0, 10), amount_cents: cents, currency: 'EUR',
      account_id: konto.id, category_id: kategorie, merchant: haendler || null, description: kurz(r?.wofuer) || null,
      note: genannt ? null : `Konto nicht erkannt${gesucht ? ` („${kurz(r.konto)}“)` : ''}`,
      status: 'booked', external_ref: `${AUTO}${id}`, created_at: iso, updated_at: iso, version: 1, last_device_id: 'kurzbefehl',
    }),
  })
  if (!neu?.length) return OK({ gebucht: true, schon: true, text: `${euro(cents)} steht schon in LifeHub.` })
  const name = kategorien.find((k: any) => k.id === kategorie)?.name ?? 'ohne Kategorie'
  const text = `${konto.name} · ${name}. Tippen zum Prüfen.`
  await melde(u, user, { titel: `${euro(cents)}${haendler ? ` · ${haendler}` : ''}`, text, ziel: '#/finanzen/klaeren', kennung: id })
  return OK({ gebucht: true, text: `${euro(cents)} gebucht: ${konto.name}, ${name}` })
}

/** Alle fälligen Erinnerungen verschicken. Läuft alle fünf Minuten. */
export async function verschickeFaellige(u: Umgebung): Promise<{ verschickt: number; fehlgeschlagen: number }> {
  const jetzt = wanduhrBerlin(u.jetzt?.() ?? new Date())
  const tag = jetzt.slice(0, 10)
  const abos: (PushAbo & { user_id: string })[] = await u.db('push_abos?select=user_id,endpoint,p256dh,auth')
  let verschickt = 0, fehlgeschlagen = 0

  for (const user of new Set(abos.map((a) => a.user_id))) {
    try {
      const [einst, events, tasks] = await Promise.all([
        u.db(`settings?user_id=eq.${user}&key=eq.erinnerungen&deleted_at=is.null&select=value_json&limit=1`),
        termine(u.db, user, addDays(tag, -1)),
        u.db(`tasks?user_id=eq.${user}&deleted_at=is.null&status=in.(open,in_progress)`
          + `&or=(scheduled_on.gte.${tag},due_on.gte.${tag})`
          + '&select=id,title,status,scheduled_on,scheduled_time,due_on,deleted_at&limit=1000'),
      ])
      let regeln = ERINNERUNG_STANDARD
      try { regeln = { ...regeln, ...JSON.parse(einst?.[0]?.value_json ?? '{}') } } catch { /* Standard */ }

      for (const e of jetztFaellig(erinnerungenFuer(events, tasks, regeln, tag, addDays(tag, 2)), jetzt)) {
        // Erst vormerken, dann senden: Laufen zwei Aufrufe gleichzeitig, bekommt
        // nur einer die Zeile zurück und damit den Auftrag.
        const neu = await u.db('push_protokoll', {
          method: 'POST', prefer: 'resolution=ignore-duplicates,return=representation',
          body: JSON.stringify({ user_id: user, schluessel: e.schluessel }),
        })
        if (!neu?.length) continue
        let angekommen = 0
        for (const abo of abos.filter((a) => a.user_id === user)) {
          let status = 0
          try { status = await u.sende(abo, { titel: e.titel, text: e.text, ziel: e.ziel, kennung: e.schluessel }) } catch { /* Netzfehler */ }
          if (status >= 200 && status < 300) angekommen++
          else if (status === 404 || status === 410) {
            // Das Gerät gibt es nicht mehr (App gelöscht, Erlaubnis entzogen).
            await u.db(`push_abos?user_id=eq.${user}&endpoint=eq.${q(abo.endpoint)}`, { method: 'DELETE' })
          } else u.fehlerProtokoll?.(`Push abgelehnt: ${status}`)
        }
        if (angekommen) verschickt++
        else {
          // Nichts angekommen: wieder freigeben, der nächste Lauf versucht es erneut.
          fehlgeschlagen++
          await u.db(`push_protokoll?user_id=eq.${user}&schluessel=eq.${q(e.schluessel)}`, { method: 'DELETE' })
        }
      }
    } catch (e) {
      fehlgeschlagen++
      u.fehlerProtokoll?.(`Erinnerungen: ${String(e).slice(0, 200)}`)
    }
  }
  return { verschickt, fehlgeschlagen }
}

export async function verarbeite(a: Anfrage, u: Umgebung): Promise<Antwort> {
  const jetzt = u.jetzt?.() ?? new Date()
  const weg = `${a.methode} ${a.pfad}`
  let roh = ''
  const json = async () => {
    roh = await a.rumpf()
    if (roh.length > 10_000) return null
    try { return JSON.parse(roh || '{}') } catch { return null }
  }
  try {
    if (weg === 'POST cron') {
      const [g] = await u.db('planer_geheim?name=eq.cron&select=wert')
      const s = a.kopf('x-cron-secret')
      if (!g?.wert || s.length < 20 || s !== g.wert) return FEHLER(401, 'Zugang ungueltig')
      return OK(await verschickeFaellige(u))
    }

    if (weg === 'GET heute' || weg === 'POST erledigt') {
      const user = await zugangBesitzer(u.db, a.kopf('authorization'), 'planer')
      if (!user) return FEHLER(401, 'Zugang ungueltig')
      if (weg === 'GET heute') return OK(await heute(u.db, user, jetzt))
      const id = (await json())?.id
      if (typeof id !== 'string' || !id || id.length > 100) return FEHLER(400, 'id fehlt')
      return await hakeAb(u.db, user, id, jetzt)
    }

    if (weg === 'POST buchung') {
      const r = await json()
      const user = await zugangBesitzer(u.db, a.kopf('authorization') || String(r?.zugang ?? ''), 'buchung')
      if (!user) return FEHLER(401, 'Zugang ungueltig')
      return await buche(u, user, r, jetzt)
    }

    if (!['GET schluessel', 'POST abo', 'POST abo/loeschen', 'POST abo/test'].includes(weg)) {
      return FEHLER(404, 'unbekannte_route')
    }
    const wer = await u.nutzer(a.kopf('authorization'))
    if (!wer) return FEHLER(401, 'nicht_angemeldet')
    if (weg === 'GET schluessel') return OK({ publicKey: await u.schluessel() })

    const r = await json()
    if (!erlaubterDienst(r?.endpoint)) return FEHLER(400, 'endpoint_ungueltig')
    const mein = `push_abos?user_id=eq.${wer.id}&endpoint=eq.${q(r.endpoint)}`
    if (weg === 'POST abo') {
      const { p256dh, auth } = r.keys ?? {}
      if (typeof p256dh !== 'string' || typeof auth !== 'string' || p256dh.length > 200 || auth.length > 100) {
        return FEHLER(400, 'schluessel_ungueltig')
      }
      await u.db('push_abos', {
        method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
        body: JSON.stringify({ endpoint: r.endpoint, user_id: wer.id, p256dh, auth, geraet: String(r.geraet ?? '').slice(0, 80) }),
      })
      return OK({ angemeldet: true })
    }
    if (weg === 'POST abo/loeschen') {
      await u.db(mein, { method: 'DELETE' })
      return OK({ abgemeldet: true })
    }
    const [abo] = await u.db(`${mein}&select=endpoint,p256dh,auth`)
    if (!abo) return FEHLER(404, 'nicht_angemeldet_geraet')
    const status = await u.sende(abo, {
      titel: 'LifeHub meldet sich', text: 'Mitteilungen funktionieren auf diesem Gerät.', ziel: '#/heute', kennung: 'test',
    })
    return status < 300 ? OK({ gesendet: true }) : FEHLER(502, `Push-Dienst antwortet mit ${status}`)
  } catch (e) {
    u.fehlerProtokoll?.(`planer ${a.pfad}: ${String(e).slice(0, 300)}`)
    return FEHLER(500, 'serverfehler')
  }
}
