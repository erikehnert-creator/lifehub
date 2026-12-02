/**
 * Planer-Endpunkt – die Deno-Hülle. Was er tut, steht in verarbeite.ts.
 *
 * Veröffentlichen (ein Push reicht NICHT):
 *
 *   npx supabase functions deploy planer --no-verify-jwt
 *
 * `--no-verify-jwt` ist Absicht: Widget und Zeitplan tragen kein
 * Supabase-Anmeldetoken. Jede Route prüft ihren Zugang selbst.
 */
import { verarbeite } from './verarbeite.ts'
import { erzeugeVapid, sendePush, type PushAbo, type VapidSchluessel } from '../_shared/webpush.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
/** Absenderangabe, die Apple und Google verlangen – die öffentliche App-Adresse. */
const ABSENDER = 'https://erikehnert-creator.github.io/lifehub/'

const KOPF = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}

async function db(pfad: string, init: { method?: string; body?: string; prefer?: string } = {}): Promise<any> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${pfad}`, {
    method: init.method ?? 'GET',
    body: init.body,
    headers: {
      apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json',
      Prefer: init.prefer ?? 'return=representation',
    },
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`Datenbank ${res.status}: ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : null
}

async function nutzer(authorization: string): Promise<{ id: string } | null> {
  if (!/^Bearer\s+\S+/i.test(authorization)) return null
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: ANON_KEY, Authorization: authorization } })
  if (!res.ok) return null
  const u = await res.json()
  return u?.id ? { id: u.id } : null
}

/** Der Absenderschlüssel entsteht beim ersten Mal von selbst und bleibt auf dem Server. */
async function vapid(): Promise<VapidSchluessel> {
  const lies = async () => (await db('planer_geheim?name=eq.vapid&select=wert'))?.[0]?.wert
  let wert = await lies()
  if (!wert) {
    await db('planer_geheim', {
      method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal',
      body: JSON.stringify({ name: 'vapid', wert: JSON.stringify(await erzeugeVapid()) }),
    })
    wert = await lies()
  }
  return JSON.parse(wert)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: KOPF })
  const { status, rumpf } = await verarbeite(
    {
      methode: req.method,
      // Innen steht /planer/…, siehe CLAUDE.md „gekürzter Pfad".
      pfad: new URL(req.url).pathname.replace(/^.*\/planer\/?/, '').replace(/\/+$/, ''),
      kopf: (n) => req.headers.get(n) ?? '',
      rumpf: () => req.text(),
    },
    {
      db, nutzer,
      schluessel: async () => (await vapid()).publicKey,
      sende: async (abo: PushAbo, nutzlast) => sendePush(abo, nutzlast, await vapid(), ABSENDER),
      fehlerProtokoll: (t) => console.error(t),
    },
  )
  return new Response(JSON.stringify(rumpf), { status, headers: KOPF })
})
