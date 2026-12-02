-- LifeHub – Planer: Mitteilungen aufs Handy und Widget
--
-- Einmalig im SQL-Editor des Supabase-Projekts ausführen. Mehrfach ausführen
-- schadet nicht. Es wird nichts gelöscht und nichts überschrieben.
--
-- Die drei Tabellen gehören nur dem Server: Zeilensicherheit an, keine
-- Freigaben. Wie bei 0002_fatsecret.sql kommt allein der Dienstschlüssel heran.

-- 1. Neue Spalten am Termin (stehen auch in 0001_init.sql)
ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS reminder_day_before integer;
ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS travel_minutes integer;

-- 2. Geräte, die Mitteilungen bekommen
CREATE TABLE IF NOT EXISTS push_abos (
  endpoint   text PRIMARY KEY,
  user_id    uuid NOT NULL,
  p256dh     text NOT NULL,
  auth       text NOT NULL,
  geraet     text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Was schon verschickt wurde – damit nichts doppelt kommt
CREATE TABLE IF NOT EXISTS push_protokoll (
  user_id    uuid NOT NULL,
  schluessel text NOT NULL,
  sent_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, schluessel)
);

-- 4. Schlüssel, die nur der Server kennt
CREATE TABLE IF NOT EXISTS planer_geheim (
  name text PRIMARY KEY,
  wert text NOT NULL
);

ALTER TABLE push_abos      ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_protokoll ENABLE ROW LEVEL SECURITY;
ALTER TABLE planer_geheim  ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON push_abos, push_protokoll, planer_geheim FROM anon, authenticated, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON push_abos, push_protokoll, planer_geheim TO service_role;

INSERT INTO planer_geheim (name, wert)
VALUES ('cron', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
ON CONFLICT (name) DO NOTHING;

-- 5. Alle fünf Minuten nachsehen, ob etwas fällig ist
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

SELECT cron.schedule('lifehub-erinnerungen', '*/5 * * * *', $$
  SELECT net.http_post(
    url     := 'https://smlmywkagudkkbrijpld.supabase.co/functions/v1/planer/cron',
    headers := jsonb_build_object('Content-Type', 'application/json',
                 'x-cron-secret', (SELECT wert FROM public.planer_geheim WHERE name = 'cron')),
    body    := '{}'::jsonb
  );
$$);

-- Nach dem Ausführen sollte hier eine Zeile „lifehub-erinnerungen" stehen:
SELECT jobname, schedule, active FROM cron.job WHERE jobname = 'lifehub-erinnerungen';
