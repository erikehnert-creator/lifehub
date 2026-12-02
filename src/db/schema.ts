/**
 * Datenbankschema als nummerierte, aufwärtsgerichtete Migrationen.
 * Jede Migration wird genau einmal angewandt und in `_migrations` protokolliert.
 *
 * Basisfelder jeder synchronisierten Tabelle:
 *   id, created_at, updated_at, deleted_at, version, last_device_id, server_rev,
 *   _dirty (nur lokal), _conflict (nur lokal)
 */

const BASE = `
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  deleted_at     TEXT,
  version        INTEGER NOT NULL DEFAULT 1,
  last_device_id TEXT NOT NULL DEFAULT '',
  server_rev     INTEGER,
  _dirty         INTEGER NOT NULL DEFAULT 1,
  _conflict      INTEGER NOT NULL DEFAULT 0
`

export type Migration = { id: number; name: string; sql: string }

export const MIGRATIONS: Migration[] = [
  {
    id: 1,
    name: 'init',
    sql: `
    ---------------------------------------------------------------- Stammdaten
    CREATE TABLE settings (
      id TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE, value_json TEXT NOT NULL, ${BASE}
    );
    CREATE TABLE devices (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, platform TEXT NOT NULL,
      last_sync_at TEXT, app_version TEXT, ${BASE}
    );
    CREATE TABLE tags (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT, scope TEXT, ${BASE}
    );
    CREATE TABLE taggables (
      id TEXT PRIMARY KEY, tag_id TEXT NOT NULL,
      entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, ${BASE}
    );
    CREATE TABLE links (
      id TEXT PRIMARY KEY,
      from_type TEXT NOT NULL, from_id TEXT NOT NULL,
      to_type TEXT NOT NULL, to_id TEXT NOT NULL,
      relation TEXT NOT NULL, ${BASE}
    );
    CREATE TABLE attachments (
      id TEXT PRIMARY KEY,
      entity_type TEXT NOT NULL, entity_id TEXT NOT NULL,
      filename TEXT NOT NULL, mime_type TEXT NOT NULL, size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL, data_url TEXT, remote_path TEXT,
      upload_state TEXT NOT NULL DEFAULT 'pending',
      width INTEGER, height INTEGER, taken_at TEXT, ${BASE}
    );
    CREATE TABLE import_batches (
      id TEXT PRIMARY KEY, source TEXT NOT NULL, filename TEXT,
      mapping_json TEXT NOT NULL, row_count INTEGER NOT NULL,
      skipped_count INTEGER NOT NULL DEFAULT 0,
      imported_at TEXT NOT NULL, undone_at TEXT, ${BASE}
    );

    ----------------------------------------------------------------- Finanzen
    CREATE TABLE accounts (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL,
      currency TEXT NOT NULL DEFAULT 'EUR',
      opening_balance_cents INTEGER NOT NULL DEFAULT 0,
      opening_date TEXT NOT NULL,
      iban TEXT, institution TEXT, color TEXT, icon TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      counts_as_savings INTEGER NOT NULL DEFAULT 0,
      counts_as_available INTEGER NOT NULL DEFAULT 1,
      include_in_net_worth INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0, ${BASE}
    );
    CREATE TABLE categories (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, parent_id TEXT,
      kind TEXT NOT NULL, color TEXT, icon TEXT,
      is_archived INTEGER NOT NULL DEFAULT 0,
      is_system INTEGER NOT NULL DEFAULT 0,
      exclude_from_stats INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0, ${BASE}
    );
    CREATE TABLE transactions (
      id TEXT PRIMARY KEY, type TEXT NOT NULL,
      booked_on TEXT NOT NULL, value_on TEXT,
      amount_cents INTEGER NOT NULL, currency TEXT NOT NULL DEFAULT 'EUR',
      account_id TEXT NOT NULL, to_account_id TEXT, category_id TEXT,
      merchant TEXT, description TEXT, note TEXT,
      status TEXT NOT NULL DEFAULT 'booked',
      recurring_id TEXT, import_batch_id TEXT, external_ref TEXT, ${BASE}
    );
    CREATE INDEX ix_tx_date ON transactions(booked_on);
    CREATE INDEX ix_tx_account ON transactions(account_id);
    CREATE INDEX ix_tx_category ON transactions(category_id);
    CREATE TABLE budgets (
      id TEXT PRIMARY KEY, category_id TEXT,
      period TEXT NOT NULL DEFAULT 'monthly',
      amount_cents INTEGER NOT NULL,
      valid_from TEXT NOT NULL, valid_to TEXT,
      warn_at_percent INTEGER NOT NULL DEFAULT 80,
      rollover INTEGER NOT NULL DEFAULT 0, ${BASE}
    );
    CREATE TABLE recurring_rules (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL,
      rrule TEXT NOT NULL, starts_on TEXT NOT NULL, ends_on TEXT,
      template_json TEXT NOT NULL,
      auto_book INTEGER NOT NULL DEFAULT 0,
      lead_days INTEGER NOT NULL DEFAULT 5,
      last_generated_on TEXT, is_active INTEGER NOT NULL DEFAULT 1, ${BASE}
    );
    CREATE TABLE monthly_closings (
      id TEXT PRIMARY KEY, year_month TEXT NOT NULL,
      closed_at TEXT, snapshot_json TEXT NOT NULL, ${BASE}
    );
    CREATE TABLE finance_day_runs (
      id TEXT PRIMARY KEY, ran_on TEXT NOT NULL,
      checklist_json TEXT NOT NULL, completed_at TEXT, note TEXT, ${BASE}
    );

    ------------------------------------------------------------------- Planer
    CREATE TABLE projects (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT,
      color TEXT, status TEXT NOT NULL DEFAULT 'active', due_on TEXT, ${BASE}
    );
    CREATE TABLE tasks (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT, note TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      bucket TEXT NOT NULL DEFAULT 'inbox',
      scheduled_on TEXT, scheduled_time TEXT,
      due_on TEXT, due_time TEXT,
      duration_minutes INTEGER, priority INTEGER NOT NULL DEFAULT 2,
      category TEXT, project_id TEXT, parent_task_id TEXT, recurring_id TEXT,
      completed_at TEXT, energy TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0, ${BASE}
    );
    CREATE INDEX ix_task_sched ON tasks(scheduled_on);
    CREATE TABLE time_blocks (
      id TEXT PRIMARY KEY, day TEXT NOT NULL,
      start_time TEXT NOT NULL, end_time TEXT NOT NULL,
      kind TEXT NOT NULL, title TEXT NOT NULL, color TEXT,
      task_id TEXT, event_id TEXT,
      is_locked INTEGER NOT NULL DEFAULT 0, ${BASE}
    );

    ----------------------------------------------------------------- Kalender
    CREATE TABLE calendar_events (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT, location TEXT,
      day TEXT NOT NULL, start_time TEXT, end_time TEXT,
      all_day INTEGER NOT NULL DEFAULT 0,
      timezone TEXT NOT NULL DEFAULT 'Europe/Berlin',
      rrule TEXT, exdates TEXT, color TEXT,
      source TEXT NOT NULL DEFAULT 'local', external_uid TEXT, ${BASE}
    );
    CREATE INDEX ix_event_day ON calendar_events(day);
    CREATE TABLE day_types (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, short_code TEXT NOT NULL,
      kind TEXT NOT NULL, default_start TEXT, default_end TEXT,
      break_minutes INTEGER NOT NULL DEFAULT 0, color TEXT,
      counts_as_workday INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0, ${BASE}
    );
    CREATE TABLE day_assignments (
      id TEXT PRIMARY KEY, day TEXT NOT NULL, day_type_id TEXT NOT NULL,
      start_override TEXT, end_override TEXT, note TEXT, ${BASE}
    );
    CREATE UNIQUE INDEX ux_day_assign ON day_assignments(day);
    CREATE TABLE shift_patterns (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, cycle_days INTEGER NOT NULL,
      pattern_json TEXT NOT NULL, anchor_date TEXT NOT NULL,
      active_from TEXT NOT NULL, active_to TEXT, ${BASE}
    );
    CREATE TABLE holidays (
      id TEXT PRIMARY KEY, day TEXT NOT NULL, name TEXT NOT NULL,
      region TEXT NOT NULL, is_public INTEGER NOT NULL DEFAULT 1, ${BASE}
    );

    ----------------------------------------------------------------- Tracking
    CREATE TABLE metrics (
      id TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
      group_key TEXT NOT NULL, unit TEXT NOT NULL, value_type TEXT NOT NULL,
      decimals INTEGER NOT NULL DEFAULT 1,
      scale_min REAL, scale_max REAL, scale_labels_json TEXT,
      aggregation TEXT NOT NULL DEFAULT 'last',
      direction TEXT NOT NULL DEFAULT 'neutral',
      is_builtin INTEGER NOT NULL DEFAULT 0,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      show_in_daily_form INTEGER NOT NULL DEFAULT 1,
      color TEXT, sort_order INTEGER NOT NULL DEFAULT 0, ${BASE}
    );
    CREATE TABLE metric_entries (
      id TEXT PRIMARY KEY, metric_id TEXT NOT NULL, day TEXT NOT NULL,
      at_time TEXT, value_num REAL, value_text TEXT, note TEXT,
      source TEXT NOT NULL DEFAULT 'manual', import_batch_id TEXT, ${BASE}
    );
    CREATE INDEX ix_me_metric_day ON metric_entries(metric_id, day);
    CREATE TABLE metric_targets (
      id TEXT PRIMARY KEY, metric_id TEXT NOT NULL,
      target_value REAL, tolerance_minus REAL, tolerance_plus REAL,
      hard_min REAL, hard_max REAL,
      period TEXT NOT NULL DEFAULT 'daily',
      valid_from TEXT NOT NULL, valid_to TEXT, ${BASE}
    );

    ----------------------------------------------------------------- Training
    CREATE TABLE exercises (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT, muscle_groups TEXT,
      tracks_weight INTEGER NOT NULL DEFAULT 1,
      tracks_reps INTEGER NOT NULL DEFAULT 1,
      tracks_time INTEGER NOT NULL DEFAULT 0,
      is_bodyweight INTEGER NOT NULL DEFAULT 0, note TEXT, ${BASE}
    );
    CREATE TABLE workout_plans (
      id TEXT PRIMARY KEY, name TEXT NOT NULL,
      cycle_weeks INTEGER NOT NULL DEFAULT 2, anchor_date TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1, ${BASE}
    );
    CREATE TABLE workout_plan_days (
      id TEXT PRIMARY KEY, plan_id TEXT NOT NULL,
      week_index INTEGER NOT NULL, weekday INTEGER NOT NULL,
      frequency TEXT NOT NULL DEFAULT 'every',
      title TEXT NOT NULL, focus TEXT, ${BASE}
    );
    CREATE TABLE workout_plan_exercises (
      id TEXT PRIMARY KEY, plan_day_id TEXT NOT NULL, exercise_id TEXT NOT NULL,
      target_sets INTEGER, target_reps TEXT, target_weight_kg REAL,
      rest_seconds INTEGER, sort_order INTEGER NOT NULL DEFAULT 0, ${BASE}
    );
    CREATE TABLE workout_sessions (
      id TEXT PRIMARY KEY, day TEXT NOT NULL, plan_day_id TEXT,
      title TEXT NOT NULL, type TEXT,
      started_at TEXT, ended_at TEXT, duration_minutes INTEGER,
      status TEXT NOT NULL DEFAULT 'planned',
      perceived_effort INTEGER, note TEXT, ${BASE}
    );
    CREATE TABLE workout_sets (
      id TEXT PRIMARY KEY, session_id TEXT NOT NULL, exercise_id TEXT NOT NULL,
      set_index INTEGER NOT NULL, reps INTEGER, weight_kg REAL,
      seconds INTEGER, distance_m REAL,
      is_warmup INTEGER NOT NULL DEFAULT 0, note TEXT, ${BASE}
    );

    ------------------------------------------------------------ Körper, Ziele
    CREATE TABLE body_measurements (
      id TEXT PRIMARY KEY, day TEXT NOT NULL,
      weight_kg REAL, waist_cm REAL, chest_cm REAL, upper_arm_cm REAL,
      shoulder_cm REAL, thigh_cm REAL, neck_cm REAL,
      body_fat_percent REAL, method TEXT, note TEXT, ${BASE}
    );
    CREATE TABLE progress_photos (
      id TEXT PRIMARY KEY, day TEXT NOT NULL, pose TEXT NOT NULL,
      attachment_id TEXT NOT NULL, weight_kg REAL, note TEXT, ${BASE}
    );
    CREATE TABLE goals (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT,
      domain TEXT NOT NULL, goal_kind TEXT NOT NULL,
      target_account_id TEXT, metric_id TEXT, manual_current REAL,
      start_value REAL, target_value REAL,
      start_on TEXT NOT NULL, target_on TEXT,
      status TEXT NOT NULL DEFAULT 'active', color TEXT, icon TEXT, ${BASE}
    );
    CREATE TABLE goal_contributions (
      id TEXT PRIMARY KEY, goal_id TEXT NOT NULL, day TEXT NOT NULL,
      amount REAL NOT NULL, transaction_id TEXT, note TEXT, ${BASE}
    );
    CREATE TABLE notes (
      id TEXT PRIMARY KEY, title TEXT, body TEXT NOT NULL, day TEXT,
      pinned INTEGER NOT NULL DEFAULT 0, ${BASE}
    );
    CREATE TABLE notifications (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT,
      scheduled_for TEXT NOT NULL, delivered_at TEXT, dismissed_at TEXT,
      entity_type TEXT, entity_id TEXT, ${BASE}
    );
    CREATE TABLE insights (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, severity TEXT NOT NULL,
      title TEXT NOT NULL, body TEXT NOT NULL, evidence_json TEXT NOT NULL,
      period_start TEXT, period_end TEXT,
      is_statistical INTEGER NOT NULL DEFAULT 0, dismissed_at TEXT, ${BASE}
    );

    ------------------------------------------------- Sync (rein lokale Tabellen)
    CREATE TABLE sync_state (
      table_name TEXT PRIMARY KEY,
      last_server_rev INTEGER NOT NULL DEFAULT 0,
      last_pull_at TEXT, last_push_at TEXT
    );
    CREATE TABLE change_log (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      table_name TEXT NOT NULL, row_id TEXT NOT NULL, op TEXT NOT NULL,
      changed_fields TEXT NOT NULL, base_version INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT
    );
    CREATE TABLE conflicts (
      id TEXT PRIMARY KEY, table_name TEXT NOT NULL, row_id TEXT NOT NULL,
      local_json TEXT NOT NULL, remote_json TEXT NOT NULL, merged_json TEXT,
      strategy TEXT NOT NULL, detected_at TEXT NOT NULL,
      resolved_at TEXT, resolved_by TEXT
    );
    `,
  },
  {
    id: 2,
    name: 'ziele_prozent_und_aufgabenvorlagen',
    sql: `
    -- Ziele können ihren Fortschritt direkt als Prozentwert führen,
    -- statt über Start- und Zielwert.
    ALTER TABLE goals ADD COLUMN progress_percent REAL;
    ALTER TABLE goals ADD COLUMN completed_on TEXT;

    -- Aufgabenvorlagen: "immer dienstags, wenn Spätschicht ist, Auto putzen"
    CREATE TABLE task_templates (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT,
      duration_minutes INTEGER,
      priority INTEGER NOT NULL DEFAULT 2,
      weekday INTEGER,              -- 1 = Montag … 7 = Sonntag, NULL = jeder Tag
      day_type_id TEXT,             -- nur an Tagen dieser Tagesart
      interval_weeks INTEGER NOT NULL DEFAULT 1,
      anchor_date TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_generated_on TEXT,
      ${BASE}
    );

    -- Merker, aus welcher Vorlage eine Aufgabe entstanden ist
    ALTER TABLE tasks ADD COLUMN template_id TEXT;
    `,
  },
  {
    id: 3,
    name: 'zielbereich_anzeige_und_belege',
    sql: `
    -- Nicht bei jedem Wert ist eine Ampel sinnvoll. Bei Energie, Stimmung
    -- oder Schlaf lenkt sie eher ab, als dass sie hilft.
    ALTER TABLE metrics ADD COLUMN show_zone INTEGER NOT NULL DEFAULT 1;

    -- Kontenabgleich: festgehalten, wann welcher Kontostand geprüft wurde
    CREATE TABLE account_checks (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      day TEXT NOT NULL,
      expected_cents INTEGER NOT NULL,
      actual_cents INTEGER NOT NULL,
      correction_id TEXT,
      note TEXT,
      ${BASE}
    );
    `,
  },
  {
    id: 4,
    name: 'einkaufszettel_und_aufgabenfristen',
    sql: `
    ---------------------------------------------------------------- Einkauf
    -- Ein Zettel, der auch im Laden funktioniert: antippen, abhaken, fertig.
    -- Häufig Gebrauchtes bleibt als Vorlage stehen, statt jedes Mal neu
    -- getippt zu werden.
    CREATE TABLE shopping_items (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      quantity TEXT,                 -- "2", "500 g", "1 Packung" – bewusst Freitext
      aisle TEXT,                    -- grobe Sortierung im Laden, z. B. "Obst"
      note TEXT,
      is_checked INTEGER NOT NULL DEFAULT 0,
      checked_at TEXT,
      is_template INTEGER NOT NULL DEFAULT 0,   -- Vorrat an häufigen Artikeln
      times_used INTEGER NOT NULL DEFAULT 0,
      estimated_cents INTEGER,
      sort_order INTEGER NOT NULL DEFAULT 0,
      ${BASE}
    );
    CREATE INDEX ix_shopping_open ON shopping_items(is_checked);

    ---------------------------------------------------------------- Aufgaben
    -- Drei Arten von Aufgabe, ohne dass man sich eine Art aussuchen muss:
    --
    --   fest      pinned_day = 1  – bleibt an ihrem Tag stehen
    --   täglich   scheduled_on    – wandert mit, bis sie erledigt ist
    --   Frist     due_on          – taucht erst ab show_from auf
    --
    -- show_from ist der Grund, warum eine Aufgabe mit halbjähriger Frist nicht
    -- ein halbes Jahr lang jeden Morgen im Weg steht.
    ALTER TABLE tasks ADD COLUMN show_from TEXT;
    ALTER TABLE tasks ADD COLUMN pinned_day INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE tasks ADD COLUMN carried_count INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE tasks ADD COLUMN carried_from TEXT;
    CREATE INDEX ix_task_due ON tasks(due_on);

    ---------------------------------------------------------------- Kalender
    -- Ein Termin kann über mehrere Tage gehen (Urlaub, Trainingslager) und
    -- eine Erinnerung tragen. Die Erinnerung sind Minuten vor Beginn.
    ALTER TABLE calendar_events ADD COLUMN end_day TEXT;
    ALTER TABLE calendar_events ADD COLUMN reminder_minutes INTEGER;
    `,
  },
  {
    id: 5,
    name: 'aufgaben_zeitraum_und_teilfortschritt',
    sql: `
    ---------------------------------------------------------------- Aufgaben
    -- Eine Aufgabe kann über mehrere Tage gehen (z. B. ein Wochenende) und
    -- aus mehreren Teilen bestehen, die man einzeln abhaken kann (z. B. "4
    -- Teile 3D-drucken" -> 1/4, 2/4 …). Ohne scheduled_end_on/progress_total
    -- verhält sich eine Aufgabe exakt wie vorher.
    ALTER TABLE tasks ADD COLUMN scheduled_end_on TEXT;
    ALTER TABLE tasks ADD COLUMN progress_total INTEGER;
    ALTER TABLE tasks ADD COLUMN progress_done INTEGER;
    `,
  },
  {
    id: 6,
    name: 'tagesnotizen',
    sql: `
    ----------------------------------------------------------------- Tracking
    -- Eine formlose Notiz je Kalendertag – für Dinge, die zu keinem einzelnen
    -- Messwert gehören (z. B. "Mopedsturz, Schürfwunde am Knie"). Ein Tag hat
    -- höchstens eine Notiz; ohne Eintrag existiert einfach keine Zeile.
    CREATE TABLE day_notes (
      id TEXT PRIMARY KEY, day TEXT NOT NULL, note TEXT NOT NULL, ${BASE}
    );
    CREATE UNIQUE INDEX ux_day_notes ON day_notes(day);
    `,
  },
  {
    id: 7,
    name: 'investments',
    sql: `
    ------------------------------------------------------------ Investments
    -- Eine Investmentposition (z. B. "Trading212 – MSCI World ETF"). Keine
    -- Kursdaten, keine Stückzahlen – nur eingesetztes Geld und was davon
    -- zurückkam. Bewusst unabhängig von den normalen Konten/Buchungen: das Geld
    -- ist dort schon als Ausgabe/Überweisung erfasst (falls überhaupt), hier
    -- geht es nur um die Investment-Seite selbst.
    CREATE TABLE investments (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      note TEXT,
      ${BASE}
    );

    -- Eine Bewegung innerhalb einer Investmentposition: Kauf (Geld rein) oder
    -- Verkauf (Geld raus). Bei einem Verkauf trägt cost_basis_cents ein, welcher
    -- Anteil des ursprünglich eingesetzten Kapitals damit verkauft wurde – das
    -- ist die einzige Angabe, die für Gewinn/Verlust ohne Kursdaten nötig ist
    -- (Gewinn/Verlust dieser Bewegung = amount_cents - cost_basis_cents).
    CREATE TABLE investment_moves (
      id TEXT PRIMARY KEY,
      investment_id TEXT NOT NULL,
      day TEXT NOT NULL,
      kind TEXT NOT NULL,              -- 'buy' | 'sell'
      amount_cents INTEGER NOT NULL,   -- Kauf: eingesetztes Kapital · Verkauf: Erlös
      cost_basis_cents INTEGER,        -- nur bei Verkauf gesetzt
      note TEXT,
      ${BASE}
    );
    CREATE INDEX ix_investment_moves_investment ON investment_moves(investment_id);
    `,
  },
  {
    id: 8,
    name: 'vorlagenzeit_und_ernaehrungstagebuch',
    sql: `
    ---------------------------------------------------------------- Aufgaben
    -- Eine Vorlage kann eine Uhrzeit vorgeben ("Training – 18:00"). Ohne sie
    -- verhält sich eine Vorlage exakt wie vorher. Sie ist der Grund, warum
    -- eine geänderte Vorlage überhaupt etwas nachzuziehen hat: aus 18:00 wird
    -- 17:30, und alle noch bevorstehenden Aufgaben daraus wandern mit.
    ALTER TABLE task_templates ADD COLUMN scheduled_time TEXT;

    --------------------------------------------------------------- Ernährung
    -- Das einzelne gegessene Lebensmittel, so wie es in FatSecret steht.
    --
    -- Die Tageswerte (Kalorien, Protein …) liegen weiterhin als metric_entries
    -- vor – dort, wo Zielbereiche, Verlauf und Auswertungen sie schon immer
    -- suchen. Diese Tabelle ist die Begründung dazu: aus WELCHEN Lebensmitteln
    -- die 2380 kcal von Dienstag eigentlich bestanden. Ohne sie ließe sich ein
    -- Tag nur noch als Zahl ansehen, nicht mehr nachvollziehen.
    --
    -- external_id ist die food_entry_id von FatSecret. Aus ihr wird die
    -- Zeilen-ID abgeleitet (siehe core/ids.ts, stableId), deshalb trifft ein
    -- zweiter Abgleich desselben Tages dieselbe Zeile wieder und aktualisiert
    -- sie, statt sie ein zweites Mal anzulegen.
    CREATE TABLE food_entries (
      id TEXT PRIMARY KEY,
      day TEXT NOT NULL,
      meal TEXT NOT NULL DEFAULT 'other',   -- breakfast | lunch | dinner | other
      name TEXT NOT NULL,
      serving_description TEXT,
      number_of_units REAL,
      calories REAL,
      protein_g REAL,
      carbs_g REAL,
      fat_g REAL,
      fiber_g REAL,
      sugar_g REAL,
      saturated_fat_g REAL,
      sodium_mg REAL,
      source TEXT NOT NULL DEFAULT 'fatsecret',
      external_id TEXT,
      external_food_id TEXT,
      synced_at TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      ${BASE}
    );
    CREATE INDEX ix_food_entries_day ON food_entries(day);
    `,
  },
  {
    id: 9,
    name: 'ganzzahlige_sortierwerte',
    sql: `
    ------------------------------------------------------------- Sortierwerte
    -- Ballaststoffe kamen mit Migration 8 als Sortierwert 23.5 herein – der
    -- freie Platz zwischen Fett (23) und Wasser (24). SQLite nimmt das an:
    -- INTEGER ist dort eine Neigung, kein Versprechen; der Wert bleibt als
    -- REAL liegen (typeof() sagt 'real'). PostgreSQL nimmt es nicht an.
    --
    -- Und weil der Abgleich eine Tabelle immer als Ganzes sendet, scheiterte
    -- daran nicht diese eine Zeile, sondern metrics vollständig – bei jedem
    -- Versuch aufs Neue, mit
    --   22P02  invalid input syntax for type integer: "23.5"
    -- während alle anderen Tabellen unauffällig weiterliefen.
    --
    -- Neu nummeriert wird in genau der Reihenfolge, die gerade sichtbar ist
    -- (sort_order, bei Gleichstand rowid – dieselbe Reihenfolge, die
    -- store.tsx mit ORDER BY sort_order liest). Angezeigt ändert sich also
    -- nichts. Die Schrittweite 10 lässt Platz: Der nächste Wert, der zwischen
    -- zwei bestehende gehört, bekommt wieder eine ganze Zahl statt einer 23.5.
    --
    -- Die Zwischentabelle ist kein Umweg. Ein UPDATE, dessen Unterabfrage
    -- dieselbe Tabelle liest, die es gerade beschreibt, sieht je nach Zeile
    -- alte oder schon neue Werte. Die Nummerierung entsteht deshalb einmal
    -- vollständig aus dem Ausgangsstand und wird danach nur noch abgeschrieben.
    --
    -- Die WHERE-Bedingung sorgt dafür, dass eine bereits saubere Datenbank
    -- gar nicht angefasst wird: Ist kein gebrochener Wert da, bleibt
    -- _sortierung leer und das UPDATE trifft keine Zeile.
    --
    -- _dirty = 1, damit die berichtigten Zeilen auch wirklich erneut gesendet
    -- werden. Ohne das bliebe der Server auf dem alten Stand, und der Abgleich
    -- meldete zwar keinen Fehler mehr, hätte den 23.5 aber nie ersetzt.
    CREATE TEMP TABLE _sortierung AS
      SELECT id, (ROW_NUMBER() OVER (ORDER BY sort_order, rowid) - 1) * 10 AS neu
        FROM metrics
       WHERE (SELECT COUNT(*) FROM metrics x
               WHERE x.sort_order <> CAST(x.sort_order AS INTEGER)) > 0;

    UPDATE metrics
       SET sort_order = (SELECT neu FROM _sortierung WHERE _sortierung.id = metrics.id),
           _dirty = 1
     WHERE id IN (SELECT id FROM _sortierung);

    DROP TABLE _sortierung;
    `,
  },
  {
    id: 10,
    name: 'vollstaendige_naehrwerte',
    sql: `
    --------------------------------------------------------------- Ernährung
    -- FatSecret liefert je Eintrag deutlich mehr als Kalorien und Makros.
    -- Bisher wurden davon nur gesättigte Fettsäuren und Natrium abgelegt, der
    -- Rest fiel beim Einlesen unter den Tisch – obwohl er in derselben Antwort
    -- stand und nichts extra kostet.
    --
    -- Die Namen entsprechen genau den Feldern in core/fatsecret.ts und den
    -- Metrik-Schlüsseln in seed.ts. Das ist kein Zufall, sondern die
    -- Voraussetzung dafür, dass aggregateDay() die Tagessummen ohne
    -- Übersetzungstabelle bilden kann.
    --
    -- Einheiten wie von FatSecret geliefert (siehe Doku food_entries.get.v2):
    --   g   poly_fat, mono_fat
    --   mg  cholesterol, potassium, vitamin_c, calcium, iron
    --   µg  vitamin_a
    ALTER TABLE food_entries ADD COLUMN cholesterol_mg REAL;
    ALTER TABLE food_entries ADD COLUMN potassium_mg REAL;
    ALTER TABLE food_entries ADD COLUMN poly_fat_g REAL;
    ALTER TABLE food_entries ADD COLUMN mono_fat_g REAL;
    ALTER TABLE food_entries ADD COLUMN vitamin_a_ug REAL;
    ALTER TABLE food_entries ADD COLUMN vitamin_c_mg REAL;
    ALTER TABLE food_entries ADD COLUMN calcium_mg REAL;
    ALTER TABLE food_entries ADD COLUMN iron_mg REAL;
    `,
  },
  {
    id: 11,
    name: 'ballaststoffe_mit_nachkommastelle',
    sql: `
    --------------------------------------------------------------- Ernährung
    -- FatSecret nennt Ballaststoffe mit einer Nachkommastelle: 27,4 g. LifeHub
    -- zeigte 27 – der Wert war richtig gespeichert, nur auf ganze Gramm
    -- gerundet dargestellt. Bei 30 g Tagesziel ist eine halbe Portion Haferbrei
    -- Unterschied, und beim Vergleich mit FatSecret sieht es nach einem Fehler
    -- aus, wo keiner ist.
    --
    -- Geändert wird nur, was noch unverändert im Auslieferungszustand steht:
    -- is_builtin = 1 und genau die alten Werte. Wer die Anzeige selbst
    -- eingestellt hat, behält seine Einstellung.
    UPDATE metrics
       SET decimals = 1, value_type = 'number', updated_at = datetime('now'),
           version = version + 1, _dirty = 1
     WHERE key = 'fiber_g' AND is_builtin = 1 AND decimals = 0 AND value_type = 'integer';
    `,
  },
  {
    id: 12,
    name: 'schlaf_sitzungen',
    sql: `
    ------------------------------------------------------------------ Schlaf
    -- Eine Nacht je Zeile. Die Werte kommen aus Apple Health (ueber einen
    -- iOS-Kurzbefehl, siehe supabase/functions/schlaf) oder von Hand.
    --
    -- Warum eine eigene Tabelle statt metric_entries: Eine Nacht ist KEIN
    -- Tageswert, sondern ein Zeitraum mit Untergliederung. In metric_entries
    -- waeren das sieben lose Zahlen ohne Zusammenhang, und "wann ging es
    -- los" liesse sich gar nicht ablegen. sleep_h bleibt als Tageswert
    -- bestehen und wird aus der Nacht mitgefuehrt - dort haengen Eriks
    -- Zielbereiche und die Zusammenhangsrechnung dran.
    --
    -- day ist EINDEUTIG: genau eine Nacht je Tag. Damit ist der Import von
    -- selbst wiederholbar - derselbe Morgen zweimal geschickt aktualisiert
    -- die Zeile, statt eine zweite anzulegen (core/natuerlicheSchluessel.ts).
    -- Die Zeiten stehen als ISO-8601 MIT Zeitzonenversatz; nur so bleibt
    -- "23:30" auch nach einer Zeitumstellung 23:30.
    CREATE TABLE sleep_sessions (
      id TEXT PRIMARY KEY,
      day TEXT NOT NULL UNIQUE,
      start_at TEXT NOT NULL,
      end_at TEXT NOT NULL,
      duration_min INTEGER NOT NULL DEFAULT 0,
      awake_min INTEGER,
      in_bed_min INTEGER,
      core_min INTEGER,
      deep_min INTEGER,
      rem_min INTEGER,
      source TEXT,
      note TEXT,
      ${BASE}
    );
    CREATE INDEX ix_sleep_day ON sleep_sessions(day);
    `,
  },
  {
    id: 13,
    name: 'import_tokens',
    sql: `
    ------------------------------------------------------------ Importzugang
    -- Ein widerrufbarer Zugang fuer Geraete, die KEINE LifeHub-Anmeldung
    -- haben koennen - derzeit der iOS-Kurzbefehl, der den Schlaf aus Apple
    -- Health schickt.
    --
    -- Hier steht NUR der SHA-256-Abdruck, nie das Token selbst. Wer diese
    -- Tabelle liest (auch auf einem gestohlenen Geraet), kann daraus keinen
    -- Zugang herstellen. Das Token bekommt Erik beim Anlegen genau einmal zu
    -- sehen; danach ist es nirgends mehr gespeichert.
    --
    -- Warum synchronisiert: So kann Erik den Zugang auf jedem Geraet sehen
    -- und widerrufen, und die Zeilensicherheit des Servers gilt automatisch.
    -- Abdruecke zu synchronisieren ist unbedenklich - sie sind nicht
    -- umkehrbar.
    --
    -- Widerrufen heisst revoked_at setzen, nicht loeschen: Ein Zugang, der
    -- einmal missbraucht wurde, soll als Spur erhalten bleiben.
    CREATE TABLE import_tokens (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      token_hash TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'schlaf',
      last_used_at TEXT,
      revoked_at TEXT,
      ${BASE}
    );
    CREATE INDEX ix_import_tokens_hash ON import_tokens(token_hash);
    `,
  },
  {
    id: 14,
    name: 'turnen_elemente_und_versuche',
    sql: `
    ------------------------------------------------------------------ Turnen
    -- Geraetturnen, erste Stufe: ein Elementkatalog und das, was in einer
    -- Trainingseinheit daran passiert ist. Kueren, Wettkaempfe und
    -- Empfehlungen kommen spaeter (siehe TURNEN_ARCHITEKTUR.md).
    --
    -- Es gibt KEINE eigene Sitzungstabelle. Eine Turneinheit ist eine
    -- workout_sessions-Zeile mit discipline = 'turnen'. Eine zweite
    -- Sitzungstabelle wuerde "Trainingstage" auf Heute, in den Analysen und
    -- in der Jahresheatmap in zweierlei spalten.
    --
    -- Die Geraete sind bewusst KEINE Tabelle, sondern eine Konstante in
    -- core/turnen/geraete.ts: sechs Werte, die sich seit Jahrzehnten nicht
    -- aendern, gegen drei Abgleichanfragen je Synchronisation.
    ALTER TABLE workout_sessions ADD COLUMN discipline TEXT;

    -- Der Elementkatalog. "zuletzt trainiert" und "wie oft" stehen hier
    -- bewusst NICHT als Spalten: Sie sind Ableitungen aus gym_attempts, und
    -- der erste vergessene Nachzug machte sie still falsch.
    CREATE TABLE gym_elements (
      id TEXT PRIMARY KEY,
      apparatus TEXT NOT NULL,
      name TEXT NOT NULL,
      difficulty_letter TEXT,
      difficulty_value REAL,
      element_group INTEGER,
      is_dismount INTEGER NOT NULL DEFAULT 0,
      hold_element INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'neu',
      video_url TEXT,
      note TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      ${BASE}
    );
    CREATE INDEX ix_gym_elements_apparatus ON gym_elements(apparatus);

    -- Eine Zeile je Element UND Einheit, nicht je Versuch: bei zwoelf
    -- Elementen an einem Abend zwoelf Zeilen statt sechzig. Fuer jede Frage,
    -- die das Modul beantworten soll, reichen Zaehlerstaende.
    --
    -- Die Gesamtzahl der Versuche wird NICHT gespeichert, sondern gerechnet
    -- (clean + shaky + failed). Zwei Quellen fuer dieselbe Zahl koennen
    -- auseinanderlaufen; eine kann es nicht.
    --
    -- with_help ist ein Kennzeichen fuer den ganzen Block, keine Anzahl.
    -- Am Handy waere ein vierter Zaehler neben den drei grossen Flaechen
    -- nicht mehr ehrlich auszufuellen; fuer den Fortschritt, den man sehen
    -- will (von "mit" nach "ohne"), genuegt das Kennzeichen.
    --
    -- KEIN UNIQUE auf (session_id, element_id): Die ID wird aus genau diesem
    -- Paar abgeleitet (core/turnen/versuche.ts), der Primaerschluessel
    -- garantiert die Eindeutigkeit also schon. Ein zusaetzlicher UNIQUE-Index
    -- stuende lokal, auf dem Server aber nicht - und genau diese Asymmetrie
    -- laesst INSERT OR REPLACE beim Holen still Zeilen loeschen.
    CREATE TABLE gym_attempts (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      element_id TEXT NOT NULL,
      clean INTEGER NOT NULL DEFAULT 0,
      shaky INTEGER NOT NULL DEFAULT 0,
      failed INTEGER NOT NULL DEFAULT 0,
      with_help INTEGER NOT NULL DEFAULT 0,
      note TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      ${BASE}
    );
    CREATE INDEX ix_gym_attempts_session ON gym_attempts(session_id);
    CREATE INDEX ix_gym_attempts_element ON gym_attempts(element_id);
    `,
  },
  {
    id: 15,
    name: 'turnen_kueren',
    sql: `
    ------------------------------------------------------------ Turnen: Kueren
    -- Eine Kuer ist eine geordnete Folge vorhandener gym_elements an einem
    -- Geraet. Mehrere Kueren je Geraet sind ausdruecklich erwuenscht
    -- (Wettkampffassung, Trainingsvariante, sichere Variante).
    --
    -- Die Geraete bleiben eine Konstante in core/turnen/geraete.ts - hier
    -- steht nur der Schluessel als Text, wie schon bei gym_elements.

    -- ------------------------------------------------------------------
    -- competition_since statt is_competition_routine
    --
    -- Gefordert ist: je Geraet hoechstens EINE aktive Wettkampfkuer. Ein
    -- Kennzeichen (0/1) je Zeile kann das nicht halten:
    --
    --   Lokal liesse es sich in einer Transaktion sauber umsetzen (A auf 0,
    --   B auf 1). Der Abgleich fuehrt Zeilen aber EINZELN zusammen
    --   (sync/engine.ts, mergeRows). Markiert der PC offline Kuer B und das
    --   Handy offline Kuer C, gewinnt jede Zeile fuer sich - danach stuenden
    --   ZWEI Kueren auf 1. Genau der Zwischenzustand, den es nicht geben darf.
    --
    --   Ein mehrspaltiger UNIQUE-Index waere keine Loesung, sondern eine
    --   Falle: tests/natuerliche-schluessel.test.ts erkennt nur einspaltige
    --   UNIQUE, waehrend gen-supabase-sql.mjs ihn auf dem Server streicht.
    --   Lokal eindeutig, auf dem Server nicht - und genau diese Asymmetrie
    --   laesst INSERT OR REPLACE beim Holen still Zeilen loeschen (CLAUDE.md).
    --
    -- Deshalb steht hier ein Zeitpunkt statt eines Kennzeichens: WANN diese
    -- Kuer zur Wettkampfkuer erklaert wurde. Die aktive Wettkampfkuer eines
    -- Geraets ist dann nicht gespeichert, sondern abgeleitet - die juengste
    -- unter denen mit einem Zeitpunkt. Damit ist "hoechstens eine je Geraet"
    -- strukturell nicht verletzbar, jedes Geraet rechnet dasselbe Ergebnis
    -- aus, und nichts geht verloren: Die unterlegene Kuer behaelt ihren
    -- Zeitpunkt und ist nur nicht mehr die juengste.
    --
    -- Es ist dieselbe Regel wie ueberall sonst in LifeHub - die spaetere
    -- Entscheidung gilt -, nur ohne Schreibvorgang.
    --
    -- is_active bedeutet daneben genau das, was es bei gym_elements bedeutet:
    -- archiviert oder nicht. Die beiden Angaben sind nicht dasselbe - eine
    -- Trainingsvariante ist nicht archiviert und trotzdem keine Wettkampfkuer.
    CREATE TABLE gym_routines (
      id TEXT PRIMARY KEY,
      apparatus TEXT NOT NULL,
      name TEXT NOT NULL,
      note TEXT,
      competition_since TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      ${BASE}
    );
    CREATE INDEX ix_gym_routines_apparatus ON gym_routines(apparatus);

    -- Ein Element in einer Kuer, an seinem Platz.
    --
    -- KEINE abgeleitete ID aus (routine_id, element_id): Ein Element darf in
    -- einer Kuer mehrfach vorkommen, und zwei gleiche Elemente waeren dann
    -- dieselbe Zeile. Auch nicht aus (routine_id, position): Dann aenderte
    -- jedes Verschieben die ID, und ein Umsortieren waere fuer den Abgleich
    -- ein Loeschen und Neuanlegen der halben Kuer.
    --
    -- Eine gewoehnliche Zufalls-ID ist hier richtig, weil es die Gefahr gar
    -- nicht gibt, gegen die abgeleitete IDs schuetzen: Ein Element in eine
    -- Kuer aufzunehmen ist eine bewusste Handlung an EINEM Geraet. Tun es
    -- zwei Geraete offline gleichzeitig, sind das zwei Aufnahmen und keine
    -- doppelte - beide bleiben stehen, und die Reihenfolge wird von Hand
    -- geradegerueckt. Stilles Wegwerfen waere schlimmer.
    --
    -- position ist deshalb nur ein Sortierwert, kein Schluessel. Gleichstand
    -- ist erlaubt; die Anzeige bricht ihn fest ueber created_at und id, damit
    -- jedes Geraet dieselbe Reihenfolge zeigt.
    CREATE TABLE gym_routine_elements (
      id TEXT PRIMARY KEY,
      routine_id TEXT NOT NULL,
      element_id TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      note TEXT,
      ${BASE}
    );
    CREATE INDEX ix_gym_routine_elements_routine ON gym_routine_elements(routine_id);
    CREATE INDEX ix_gym_routine_elements_element ON gym_routine_elements(element_id);
    `,
  },
  {
    id: 16,
    name: 'turnen_wettkaempfe_und_kuerfassungen',
    sql: `
    ------------------------------------------------------- Turnen: Wettkaempfe
    -- Wettkaempfe, Geraeteergebnisse und - der eigentliche Gegenstand dieser
    -- Migration - unveraenderliche Fassungen einer Kuer.
    --
    -- ==================================================================
    -- Warum eine Fassungstabelle und kein Verweis auf gym_routines
    -- ==================================================================
    --
    -- Ein Wettkampfergebnis muss historisch stabil bleiben. Turnt Erik im
    -- Oktober eine Reckkuer und aendert sie im Dezember, muss der
    -- Oktober-Wettkampf weiterhin zeigen, WAS damals geturnt wurde.
    --
    -- Ein blosser gym_results.routine_id-Verweis leistet das nicht: Die Kuer
    -- dahinter ist veraenderlich. Nach der Dezemberaenderung zeigte der
    -- Oktober-Wettkampf die Dezemberfassung - ohne Fehler, ohne Meldung, und
    -- niemand merkte es. Dasselbe gilt fuer die Elemente: Ein umbenanntes,
    -- archiviertes oder geloeschtes gym_element wuerde die Anzeige eines
    -- Jahre alten Wettkampfs veraendern.
    --
    -- Erwogen und verworfen wurde ein JSON-Schnappschuss an gym_results
    -- (routine_snapshot_json). Er waere billiger - null zusaetzliche
    -- Tabellen -, aber:
    --
    --   - LifeHub kennt strukturiertes JSON in Nutzdaten sonst nicht.
    --     value_json in settings ist ein Einstellungsblock, die *_json in
    --     conflicts sind rein lokal. Ein drittes Muster nur hier.
    --   - "Welche Wettkaempfe wurden mit dieser Fassung geturnt" waere
    --     kein Vergleich mehr, sondern ein Parsen aller Ergebniszeilen.
    --   - Zwei Wettkaempfe mit derselben unveraenderten Kuer truegen zwei
    --     gleiche Bloecke statt eines geteilten Verweises.
    --   - Die Anzeige braeuchte einen zweiten Weg: Zeilen fuer die lebende
    --     Kuer, JSON fuer die historische.
    --
    -- Eine Fassungstabelle ist damit nicht "klar einfacher und langfristig
    -- sauberer" - im Gegenteil. Deshalb echte Zeilen.
    --
    -- Das ist ausdruecklich KEINE zweite Quelle fuer den aktuellen Zustand
    -- (die Regel, die is_dismount-Zaehler und "zuletzt trainiert" aus dem
    -- Elementkatalog heraushaelt). Eine Fassung beschreibt einen ANDEREN
    -- Gegenstand als die lebende Kuer: nicht "wie die Kuer ist", sondern
    -- "wie sie an einem Tag war". Der aktuelle Zustand bleibt allein in
    -- gym_routines und gym_routine_elements.

    -- Eine eingefrorene Fassung einer Kuer.
    --
    -- Die ID leitet sich aus dem INHALT ab (core/turnen/fassungen.ts):
    -- Kuer, Geraet, Name und die ganze Elementfolge. Daraus folgt alles,
    -- was diese Tabelle im Alltag braucht -
    --
    --   - Zweimal dieselbe unveraenderte Kuer einfrieren ergibt DIESELBE
    --     Zeile. Zwei Wettkaempfe mit derselben Fassung teilen sie sich.
    --   - Zwei Geraete, die offline dieselbe Kuer einfrieren, erzeugen
    --     dieselbe ID. Der Server fuehrt sie ueber den Primaerschluessel
    --     zusammen; es kann gar nicht erst zwei geben.
    --   - Eine Fassung aendert sich nie. Aendert sich der Inhalt, ist es
    --     eine andere Fassung mit einer anderen ID - die alte bleibt
    --     unberuehrt stehen, und genau darauf zeigen die alten Ergebnisse.
    --
    -- routine_id ist nur eine Herkunftsangabe. Sie wird fuer die Anzeige
    -- NIE aufgeloest: Die lebende Kuer darf geloescht, umbenannt oder auf
    -- ein anderes Geraet gestellt werden, ohne dass sich hier etwas
    -- aendert. apparatus und name stehen deshalb eingefroren daneben.
    --
    -- frozen_at ist der Zeitpunkt, zu dem diese Fassung zum ERSTEN Mal
    -- festgehalten wurde - die Angabe hinter "Fassung vom 21.09.2026".
    CREATE TABLE gym_routine_versions (
      id TEXT PRIMARY KEY,
      routine_id TEXT NOT NULL,
      apparatus TEXT NOT NULL,
      name TEXT NOT NULL,
      frozen_at TEXT NOT NULL,
      ${BASE}
    );
    CREATE INDEX ix_gym_routine_versions_routine ON gym_routine_versions(routine_id);

    -- Ein Platz in einer eingefrorenen Fassung.
    --
    -- Was hier steht, ist bewusst eine Kopie aus gym_elements - und zwar
    -- genau so viel, wie die historische Anzeige braucht: Name,
    -- Schwierigkeit, Elementgruppe, Abgang, Reihenfolge.
    --
    -- Was NICHT eingefroren wird, und warum:
    --
    --   status        Der Sicherheitsstand ist ein Zustand des Turners
    --                 heute, keine Eigenschaft der Kuer von damals.
    --                 "Im Oktober war das Element unsicher" waere ausserdem
    --                 gar nicht wahr - gespeichert wuerde der Stand im
    --                 Moment des Einfrierens, nicht der am Wettkampftag.
    --   video_url     Trainingshilfe, kein Bestandteil der Uebung.
    --   note          dito - und eine Notiz am Element in der Kuer
    --                 ("Anschluss hier schwer") ist eine Arbeitsnotiz. Sie
    --                 mitzufrieren hiesse, dass eine korrigierte
    --                 Rechtschreibung eine neue Fassung erzeugt.
    --   hold_element  Fuer die Anzeige der Uebung ohne Bedeutung.
    --
    -- element_id ist wie routine_id nur eine Herkunftsangabe: Sie erlaubt
    -- spaeter "dieses historische Element ist das heutige X", zeigt aber
    -- moeglicherweise auf eine geloeschte Zeile und wird fuer die Anzeige
    -- nie aufgeloest.
    --
    -- Die ID leitet sich aus Fassung und Platz ab. Innerhalb einer Fassung
    -- ist position eindeutig, weil sie beim Einfrieren luecken- und
    -- dublettenfrei von 0 an vergeben wird - anders als in der lebenden
    -- gym_routine_elements, wo sie nur ein Sortierwert ist.
    CREATE TABLE gym_routine_version_elements (
      id TEXT PRIMARY KEY,
      version_id TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      element_id TEXT,
      name TEXT NOT NULL,
      difficulty_letter TEXT,
      difficulty_value REAL,
      element_group INTEGER,
      is_dismount INTEGER NOT NULL DEFAULT 0,
      ${BASE}
    );
    CREATE INDEX ix_gym_routine_version_elements_version ON gym_routine_version_elements(version_id);

    -- Ein Wettkampf.
    --
    -- Getrennt von den Ergebnissen, weil ein Mehrkampf sechs
    -- Geraetewertungen und EINE Mehrkampfplatzierung hat. In einer Tabelle
    -- stuenden Name und Datum sechsmal, und die Mehrkampfwertung haette
    -- keinen Platz.
    --
    -- KEIN natuerlicher Schluessel auf day: Zwei Wettkaempfe am selben Tag
    -- sind moeglich (Vormittag Mehrkampf, Nachmittag Geraetefinale), und
    -- eine Eindeutigkeit auf dem Tag wuerde den zweiten beim Holen still
    -- ueber den ersten schreiben.
    --
    -- rank_allround und score_allround werden EINGETRAGEN, nicht gerechnet.
    -- Die Summe der sechs Endnoten ist nicht zwingend die Mehrkampfnote -
    -- es gibt Wertungen, in die weitere Werte einfliessen -, und eine
    -- selbstgerechnete Zahl saehe richtig aus, auch wenn sie es nicht ist.
    --
    -- protocol_url ist ein VERWEIS, keine Datei. Anhaenge liegen in LifeHub
    -- als Base64 in einer synchronisierten Tabelle (4-MB-Grenze); ein
    -- Wettkampfprotokoll als PDF gehoert dort nicht hinein. Dasselbe Muster
    -- wie gym_elements.video_url.
    CREATE TABLE gym_competitions (
      id TEXT PRIMARY KEY,
      day TEXT NOT NULL,
      name TEXT NOT NULL,
      location TEXT,
      class_name TEXT,
      rank_allround INTEGER,
      score_allround REAL,
      protocol_url TEXT,
      note TEXT,
      ${BASE}
    );
    CREATE INDEX ix_gym_competitions_day ON gym_competitions(day);

    -- Das Ergebnis an einem Geraet.
    --
    -- Die ID leitet sich aus Wettkampf und Geraet ab (core/turnen/
    -- wettkampf.ts, ergebnisId). Damit trifft ein zweites Speichern
    -- dieselbe Zeile, und zwei Geraete erzeugen offline nicht zwei.
    --
    -- EIN Ergebnis je Wettkampf und Geraet. Ob ein echtes Protokoll
    -- Vorrunde und Finale in EINEM Dokument fuehrt, ist ohne ein solches
    -- Protokoll nicht zu beantworten und wird deshalb nicht geraten: Ein
    -- Geraetefinale wird bis dahin als eigener Wettkampf erfasst. Kaeme
    -- spaeter eine Runde dazu, waere es eine Spalte plus ein Zusatz an
    -- genau dieser einen ID-Rechnung.
    --
    -- Gerechnet wird NICHTS. d_score, e_score, penalty und final_score
    -- werden abgeschrieben, wie sie auf dem Protokoll stehen. LifeHub
    -- behauptet nicht, dass D + E - Abzug die Endnote ergibt; je nach
    -- Wettkampf fliessen weitere Werte ein. Fehlende Werte bleiben NULL
    -- und werden nirgends als 0 angezeigt.
    --
    -- rank_apparatus statt rank: RANK ist in PostgreSQL ein
    -- Fensterfunktionsname. Als Spaltenname waere er zwar zulaessig, aber
    -- die Pruefungen fuehren das erzeugte SQL nicht wirklich in Postgres
    -- aus - ein Irrtum an dieser Stelle fiele erst im SQL-Editor auf.
    --
    -- routine_version_id zeigt auf die eingefrorene Fassung, NICHT auf
    -- gym_routines. Es darf leer bleiben: Ein Ergebnis ohne hinterlegte
    -- Kuer ist ein vollstaendiger Eintrag.
    CREATE TABLE gym_results (
      id TEXT PRIMARY KEY,
      competition_id TEXT NOT NULL,
      apparatus TEXT NOT NULL,
      routine_version_id TEXT,
      d_score REAL,
      e_score REAL,
      penalty REAL,
      final_score REAL,
      rank_apparatus INTEGER,
      note TEXT,
      ${BASE}
    );
    CREATE INDEX ix_gym_results_competition ON gym_results(competition_id);
    CREATE INDEX ix_gym_results_version ON gym_results(routine_version_id);
    `,
  },
  {
    id: 17,
    name: 'turnen_vergleichswerte',
    sql: `
    -------------------------------------------------- Turnen: Vergleichswerte
    -- Wo ich in meinem Teilnehmerfeld stand - als ANONYMES Aggregat.
    --
    -- ==================================================================
    -- Warum eine eigene Tabelle und keine Spalten an gym_results
    -- ==================================================================
    --
    -- gym_results traegt ausschliesslich ABGESCHRIEBENE Werte: D, E, Abzug,
    -- Endnote und den offiziellen Geraeteplatz, so wie sie auf dem Protokoll
    -- stehen. Was hier steht, ist dagegen GERECHNET. Beides in eine Tabelle
    -- zu legen verwischt genau die Grenze, an der das ganze Turnen-Modul
    -- haengt (TURNEN_ARCHITEKTUR.md, 4.2) - und rank_apparatus und ein
    -- berechneter Vergleichsrang muessen unterscheidbar bleiben: Der eine
    -- steht im Protokoll, der andere ist eine Rechnung von LifeHub.
    --
    -- Dazu kommt: Vergleichswerte gibt es nur fuer importierte Wettkaempfe.
    -- An gym_results waeren es rund zwanzig Spalten, die bei jedem von Hand
    -- eingetragenen Wettkampf leer bleiben.
    --
    -- ==================================================================
    -- Was hier NICHT steht
    -- ==================================================================
    --
    -- Keine Namen, keine Jahrgaenge, keine Vereine, keine einzelnen Zeilen
    -- fremder Turner. Die anderen Teilnehmer werden beim Import nur
    -- durchgerechnet und danach verworfen. Was bleibt, sind Kennzahlen ueber
    -- das Feld - Groesse, Median, Bestwert - und mein Platz darin. Daraus
    -- laesst sich keine Person zurueckgewinnen.
    --
    -- Dieses Repository ist oeffentlich und das Protokoll nennt
    -- ueberwiegend Minderjaehrige; die Abwaegung steht in 15.11.
    --
    -- ==================================================================
    -- Der Schluessel: Wettkampf plus Messgroesse
    -- ==================================================================
    --
    -- scope ist ein Geraetschluessel ('boden' ... 'reck') oder 'mehrkampf'.
    -- Damit deckt EINE Tabelle die sechs Geraete und die Mehrkampfwertung ab,
    -- und die ID rechnet sich aus Wettkampf und scope - genau wie bei
    -- gym_results. Ein zweiter Import desselben Protokolls trifft deshalb
    -- dieselbe Zeile, statt eine zweite anzulegen.
    --
    -- cohort_label haelt fest, GEGEN WEN gerechnet wurde ("LK 2 AK 18-29").
    -- Es steht nicht schon in gym_competitions.class_name: Das Klassenfeld
    -- ist frei aenderbar, und ein Vergleichswert darf seine Bedeutung nicht
    -- stillschweigend wechseln, weil jemand den Text daneben korrigiert.
    --
    -- ==================================================================
    -- Drei Zaehler statt einem
    -- ==================================================================
    --
    -- cohort_size ist das ganze Feld. d_count, e_count und final_count sind
    -- die, die an DIESEM Geraet ueberhaupt einen solchen Wert haben - denn
    -- gerangt wird nur unter ihnen. Fehlt einem Turner der E-Wert, ist "1.
    -- von 6" falsch und "1. von 5" richtig. Ein fehlender Wert wird nirgends
    -- als 0 behandelt; eine ausgewiesene 0 bleibt eine 0.
    --
    -- Kein Mittelwert: Bei sechs Turnern zieht ein Ausrutscher ihn weit weg
    -- vom Feld, und der Median sagt dasselbe ehrlicher. Eine Spalte, die
    -- niemand liest, bleibt draussen.
    CREATE TABLE gym_benchmarks (
      id TEXT PRIMARY KEY,
      competition_id TEXT NOT NULL,
      scope TEXT NOT NULL,
      cohort_label TEXT,
      cohort_size INTEGER NOT NULL,
      final_rank INTEGER,
      final_tie_count INTEGER,
      final_count INTEGER,
      final_median REAL,
      final_best REAL,
      d_rank INTEGER,
      d_tie_count INTEGER,
      d_count INTEGER,
      d_median REAL,
      d_best REAL,
      e_rank INTEGER,
      e_tie_count INTEGER,
      e_count INTEGER,
      e_median REAL,
      e_best REAL,
      source TEXT NOT NULL,
      computed_at TEXT NOT NULL,
      ${BASE}
    );
    CREATE INDEX ix_gym_benchmarks_competition ON gym_benchmarks(competition_id);
    `,
  },
  {
    id: 18,
    name: 'turnen_kuerdurchgaenge',
    sql: `
    -------------------------------------------------- Turnen: Kuerdurchgaenge
    -- Der Versuch, eine Kuer als ZUSAMMENHAENGENDE Uebung zu turnen.
    --
    -- ==================================================================
    -- Warum das nicht in gym_attempts passt
    -- ==================================================================
    --
    -- gym_attempts zaehlt Versuche je ELEMENT je Einheit: zwoelf Anlaeufe am
    -- Hocksalto. Ein Kuerdurchgang ist eine andere Messgroesse - acht
    -- Elemente hintereinander, ohne Absetzen, mit der Ermuedung am Ende. Zehn
    -- saubere Einzelversuche an acht Elementen sind etwas anderes als eine
    -- durchgeturnte Kuer, und genau dieser Unterschied ist im Turnen der
    -- entscheidende. Bis hierher konnte LifeHub ihn nicht sehen
    -- (TURNEN_ARCHITEKTUR.md, 17.11).
    --
    -- Ein Durchgang erzeugt deshalb AUCH KEINE gym_attempts. Waeren es
    -- welche, verfaelschten sie die Elementstatistik: Eine Kuer, achtmal
    -- geturnt, saehe wie 64 gezielte Elementversuche aus.
    --
    -- ==================================================================
    -- Ein abgebrochener Durchgang ist ein Durchgang
    -- ==================================================================
    --
    -- completed = 0 ist ein vollwertiger Datensatz und keine Luecke. Gerade
    -- die Abbrueche sind die Auskunft: Wer viermal ansetzt und zweimal
    -- abbricht, hat eine andere Kuer als wer viermal durchkommt.
    --
    -- ==================================================================
    -- Der Bezug geht auf die FASSUNG, nicht auf die Kuer
    -- ==================================================================
    --
    -- routine_version_id zeigt auf gym_routine_versions - dieselbe
    -- unveraenderliche Fassung, auf die auch gym_results zeigt, und mit
    -- derselben Rechnung erzeugt (core/turnen/fassungen.ts). Keine zweite
    -- Versionierung.
    --
    -- Damit gilt von selbst, was gelten muss: Aendert Erik die Kuer, gehoeren
    -- die Durchgaenge von gestern weiterhin zur Fassung von gestern, und die
    -- Auswertung der aktuellen Wettkampfkuer vermischt sie nicht mit den
    -- neuen. Weil die Fassungs-ID aus dem INHALT kommt, teilen sich alle
    -- Durchgaenge einer unveraenderten Kuer dieselbe Fassung - ohne dass
    -- irgendwo ein "Version erstellen" gedrueckt werden muesste.
    --
    -- Ein Verweis auf gym_routines waere genau der Fehler, den 14.1 schon
    -- einmal beschrieben hat: Nach der naechsten Kueraenderung zeigten die
    -- alten Durchgaenge auf eine Kuer, die es so nie gab.
    --
    -- ==================================================================
    -- Gewoehnliche Zufalls-ID
    -- ==================================================================
    --
    -- KEINE abgeleitete ID, und zwar aus dem Grund aus 13.3: In einer Einheit
    -- sind mehrere Durchgaenge derselben Kuer der Normalfall ("Boden Kuer 1,
    -- Boden Kuer 2"). Aus (session_id, routine_version_id) liesse sich keine
    -- Eindeutigkeit bilden, und (session_id, version, sort_order) machte aus
    -- dem Loeschen eines Durchgangs in der Mitte ein Umbenennen aller
    -- folgenden.
    --
    -- Die Gefahr, gegen die abgeleitete IDs schuetzen, besteht hier nicht:
    -- Einen Durchgang festzuhalten ist eine bewusste Handlung an EINEM Geraet.
    -- Tun es zwei Geraete offline, sind das zwei Durchgaenge - stilles
    -- Wegwerfen waere schlimmer als eine Zeile zu viel.
    --
    -- sort_order ist deshalb NUR ein Sortierwert, kein Schluessel. Gleichstand
    -- ist erlaubt und wird ueber created_at und id gebrochen.
    --
    -- ==================================================================
    -- Was NICHT dabeisteht
    -- ==================================================================
    --
    -- apparatus     Steht schon in gym_routine_versions.apparatus. Ein
    --               zweites Mal gespeichert waere es eine zweite Quelle, die
    --               beim ersten vergessenen Nachzug auseinanderlaeuft.
    -- day           Steht an der Einheit (workout_sessions.day), wie bei
    --               gym_attempts.
    -- duration      Die Dauer haengt an der Einheit. Je Durchgang gemessen
    --               waere sie entweder doppelt gezaehlt oder eine zweite,
    --               abweichende Wahrheit ueber dieselbe Zeit.
    --
    -- quality ist ABSICHTLICH grob: vier Stufen, kein 1-bis-10. Eine Skala
    -- mit zehn Stufen wird zwischen zwei Durchgaengen nicht ehrlich
    -- ausgefuellt, und sie verspraeche eine Genauigkeit, die es nicht gibt.
    -- Sie darf leer bleiben und geht in KEINE Rechnung ein - gerechnet wird
    -- mit completed, falls, interruptions und with_help.
    CREATE TABLE gym_routine_runs (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      routine_version_id TEXT NOT NULL,
      completed INTEGER NOT NULL DEFAULT 0,
      falls INTEGER NOT NULL DEFAULT 0,
      interruptions INTEGER NOT NULL DEFAULT 0,
      with_help INTEGER NOT NULL DEFAULT 0,
      quality TEXT,
      note TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      ${BASE}
    );
    CREATE INDEX ix_gym_routine_runs_session ON gym_routine_runs(session_id);
    CREATE INDEX ix_gym_routine_runs_version ON gym_routine_runs(routine_version_id);
    `,
  },
  {
    id: 19,
    name: 'abgleich_ausgangswerte',
    sql: `
    -- Der Abgleich fuehrt Aenderungen beider Seiten FELDWEISE zusammen. Dafuer
    -- braucht er zu jeder lokalen Aenderung den Wert, den das Feld VOR dieser
    -- Aenderung hatte (JSON: Feldname -> Ausgangswert). Nur lokal - das
    -- Aenderungsjournal wird nie zum Server uebertragen, also ist keine
    -- Server-Migration noetig. Aeltere Eintraege behalten NULL; fuer sie gelten
    -- die bisherigen Zusammenfuehrungsregeln.
    ALTER TABLE change_log ADD COLUMN base_json TEXT;
    `,
  },
  {
    id: 20,
    name: 'termin_erinnerungen',
    sql: `
    -- Jeder Termin erinnert am Vortag und rechtzeitig am Tag selbst (siehe
    -- core/erinnerungen.ts). Leer heisst Standard, nicht "keine".
    ALTER TABLE calendar_events ADD COLUMN reminder_day_before INTEGER;
    ALTER TABLE calendar_events ADD COLUMN travel_minutes INTEGER;
    `,
  },
]


/** Tabellen, die synchronisiert werden (alle außer den rein lokalen). */
export const SYNCED_TABLES = [
  'settings', 'devices', 'tags', 'taggables', 'links', 'attachments', 'import_batches',
  'accounts', 'categories', 'transactions', 'budgets', 'recurring_rules',
  'monthly_closings', 'finance_day_runs',
  'projects', 'tasks', 'time_blocks',
  'calendar_events', 'day_types', 'day_assignments', 'shift_patterns', 'holidays',
  'metrics', 'metric_entries', 'metric_targets',
  'exercises', 'workout_plans', 'workout_plan_days', 'workout_plan_exercises',
  'workout_sessions', 'workout_sets',
  'body_measurements', 'progress_photos', 'goals', 'goal_contributions',
  'notes', 'notifications', 'insights', 'task_templates', 'account_checks',
  'shopping_items', 'day_notes', 'investments', 'investment_moves', 'food_entries',
  'sleep_sessions', 'import_tokens',
  'gym_elements', 'gym_attempts', 'gym_routines', 'gym_routine_elements',
  'gym_routine_versions', 'gym_routine_version_elements',
  'gym_competitions', 'gym_results', 'gym_benchmarks', 'gym_routine_runs',
] as const

export type SyncedTable = (typeof SYNCED_TABLES)[number]

export const LOCAL_ONLY_TABLES = ['sync_state', 'change_log', 'conflicts', '_migrations']
