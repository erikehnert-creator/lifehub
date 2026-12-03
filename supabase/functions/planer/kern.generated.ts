// @ts-nocheck
// Erzeugt von scripts/build-planer.mjs – nicht von Hand ändern.
// src/core/dates.ts
function todayString(d = /* @__PURE__ */ new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function parseDay(day) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function addDays(day, n) {
  const d = parseDay(day);
  d.setDate(d.getDate() + n);
  return todayString(d);
}
function addMonths(day, n) {
  const d = parseDay(day);
  const targetMonth = d.getMonth() + n;
  const anchor = new Date(d.getFullYear(), targetMonth, 1);
  const daysInTarget = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate();
  anchor.setDate(Math.min(d.getDate(), daysInTarget));
  return todayString(anchor);
}
function diffDays(a, b) {
  const ms = parseDay(b).getTime() - parseDay(a).getTime();
  return Math.round(ms / 864e5);
}
var WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
var WEEKDAYS_LONG = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
var MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
function weekdayIndex(day) {
  return (parseDay(day).getDay() + 6) % 7 + 1;
}
function weekdayShort(day) {
  return WEEKDAYS[weekdayIndex(day) - 1];
}
function weekdayLong(day) {
  return WEEKDAYS_LONG[weekdayIndex(day) - 1];
}
function formatDay(day, style = "medium") {
  const d = parseDay(day);
  const dd = String(d.getDate()).padStart(2, "0");
  if (style === "short") return `${dd}.${String(d.getMonth() + 1).padStart(2, "0")}.`;
  if (style === "long") return `${weekdayLong(day)}, ${d.getDate()}. ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  return `${dd}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`;
}
function timeToMinutes(t) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
}
function minutesToTime(min) {
  const m = (min % 1440 + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
function relativeDay(day, today = todayString()) {
  const d = diffDays(today, day);
  if (d === 0) return "heute";
  if (d === 1) return "morgen";
  if (d === -1) return "gestern";
  if (d === 2) return "übermorgen";
  if (d > 0 && d <= 7) return `in ${d} Tagen`;
  if (d < 0 && d >= -7) return `vor ${-d} Tagen`;
  return formatDay(day);
}

// src/core/recurrence.ts
var DAY_CODES = { MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6, SU: 7 };
function parseRRule(rrule) {
  const parts = rrule.replace(/^RRULE:/i, "").split(";");
  const map = /* @__PURE__ */ new Map();
  for (const p of parts) {
    const [k, v] = p.split("=");
    if (k && v) map.set(k.toUpperCase(), v.toUpperCase());
  }
  const freq = map.get("FREQ") ?? "MONTHLY";
  const byDay = map.get("BYDAY") ? map.get("BYDAY").split(",").map((c) => DAY_CODES[c.slice(-2)]).filter(Boolean) : null;
  const byMonthDay = map.get("BYMONTHDAY") ? map.get("BYMONTHDAY").split(",").map(Number).filter((n) => !Number.isNaN(n)) : null;
  const untilRaw = map.get("UNTIL");
  const until = untilRaw ? `${untilRaw.slice(0, 4)}-${untilRaw.slice(4, 6)}-${untilRaw.slice(6, 8)}` : null;
  return {
    freq,
    interval: Number(map.get("INTERVAL") ?? 1) || 1,
    byDay: byDay && byDay.length ? byDay : null,
    byMonthDay: byMonthDay && byMonthDay.length ? byMonthDay : null,
    count: map.get("COUNT") ? Number(map.get("COUNT")) : null,
    until
  };
}
function occurrences(rrule, startsOn, from, to, exdates = []) {
  const rule = parseRRule(rrule);
  const excluded = new Set(exdates);
  const out = [];
  const hardLimit = 2e3;
  let produced = 0;
  const end = rule.until && rule.until < to ? rule.until : to;
  if (rule.freq === "DAILY") {
    let cur = startsOn;
    let guard = 0;
    while (cur <= end && guard++ < hardLimit) {
      if (cur >= from && !excluded.has(cur)) {
        out.push(cur);
        produced++;
      }
      if (rule.count && produced >= rule.count) break;
      cur = addDays(cur, rule.interval);
    }
  } else if (rule.freq === "WEEKLY") {
    const days = rule.byDay ?? [weekdayIndex(startsOn)];
    let weekStart = addDays(startsOn, -(weekdayIndex(startsOn) - 1));
    let guard = 0;
    while (weekStart <= end && guard++ < hardLimit) {
      for (const d of [...days].sort((a, b) => a - b)) {
        const day = addDays(weekStart, d - 1);
        if (day < startsOn || day > end) continue;
        if (day >= from && !excluded.has(day)) {
          out.push(day);
          produced++;
        }
        if (rule.count && produced >= rule.count) return out;
      }
      weekStart = addDays(weekStart, 7 * rule.interval);
    }
  } else if (rule.freq === "MONTHLY") {
    const monthDays = rule.byMonthDay ?? [parseDay(startsOn).getDate()];
    let anchor = `${startsOn.slice(0, 7)}-01`;
    let guard = 0;
    while (anchor <= end && guard++ < hardLimit) {
      const [y, m] = anchor.split("-").map(Number);
      const lastDay = new Date(y, m, 0).getDate();
      for (const md of [...monthDays].sort((a, b) => a - b)) {
        const dayNum = md > 0 ? Math.min(md, lastDay) : lastDay + md + 1;
        const day = `${anchor.slice(0, 7)}-${String(dayNum).padStart(2, "0")}`;
        if (day < startsOn || day > end) continue;
        if (day >= from && !excluded.has(day)) {
          out.push(day);
          produced++;
        }
        if (rule.count && produced >= rule.count) return out;
      }
      anchor = addMonths(anchor, rule.interval);
    }
  } else if (rule.freq === "YEARLY") {
    const startDate = parseDay(startsOn);
    let year = startDate.getFullYear();
    let guard = 0;
    while (guard++ < 200) {
      const day = `${year}-${String(startDate.getMonth() + 1).padStart(2, "0")}-${String(startDate.getDate()).padStart(2, "0")}`;
      if (day > end) break;
      if (day >= from && day >= startsOn && !excluded.has(day)) {
        out.push(day);
        produced++;
      }
      if (rule.count && produced >= rule.count) break;
      year += rule.interval;
    }
  }
  return out.sort();
}

// src/core/termine.ts
function vorkommenIn(events, von, bis) {
  const out = [];
  for (const e of events) {
    if (e.deleted_at) continue;
    const laenge = e.end_day && e.end_day > e.day ? diffDays(e.day, e.end_day) + 1 : 1;
    const suchVon = addDays(von, -(laenge - 1));
    const ausnahmen = (e.exdates ?? "").split(",").map((x) => x.trim()).filter(Boolean);
    const starts = e.rrule ? occurrences(e.rrule, e.day, suchVon, bis, ausnahmen) : e.day >= suchVon && e.day <= bis ? [e.day] : [];
    for (const start of starts) {
      for (let i = 0; i < laenge; i++) {
        const tag = addDays(start, i);
        if (tag < von || tag > bis) continue;
        out.push({ event: e, day: tag, teil: laenge > 1 ? { nr: i + 1, von: laenge } : null });
      }
    }
  }
  return out.sort((a, b) => {
    if (a.day !== b.day) return a.day < b.day ? -1 : 1;
    const ag = a.event.all_day ? 0 : 1;
    const bg = b.event.all_day ? 0 : 1;
    if (ag !== bg) return ag - bg;
    return (a.event.start_time ?? "") < (b.event.start_time ?? "") ? -1 : 1;
  });
}
function termineAmTag(events, tag) {
  return vorkommenIn(events, tag, tag);
}

// src/core/erinnerungen.ts
var ERINNERUNG_STANDARD = {
  an: true,
  vortagZeit: "18:00",
  vorlauf: 60,
  ganztagsZeit: "07:00",
  aufgaben: true
};
function wanduhr(day, time, plusMinuten = 0) {
  const gesamt = timeToMinutes(time) + plusMinuten;
  const tage = Math.floor(gesamt / 1440);
  return `${tage === 0 ? day : addDays(day, tage)}T${minutesToTime(gesamt)}`;
}
function terminRegel(e, r) {
  const rm = e.reminder_minutes;
  return {
    vortag: e.reminder_day_before !== 0,
    vorlauf: rm === null || rm === void 0 || rm >= 1440 ? r.vorlauf : rm < 0 ? null : rm,
    fahrt: Math.max(0, e.travel_minutes ?? 0)
  };
}
function losfahrenUm(e) {
  if (!e.start_time || !e.travel_minutes) return null;
  return minutesToTime(timeToMinutes(e.start_time) - e.travel_minutes);
}
function erinnerungenFuer(events, tasks, r, von, bis) {
  if (!r.an) return [];
  const out = [];
  const ziel = (tag) => `#/plan?tag=${tag}`;
  for (const v of vorkommenIn(events, von, bis)) {
    if (v.teil && v.teil.nr > 1) continue;
    const e = v.event;
    const uhr = !e.all_day && e.start_time ? e.start_time : null;
    const regel = terminRegel(e, r);
    const los = losfahrenUm(e);
    const ort = e.location ? ` · ${e.location}` : "";
    const losText = los ? ` · losfahren um ${los}` : "";
    const kennung = `${e.id}|${v.day}|${uhr ?? "ganztags"}`;
    if (regel.vortag) {
      const gestern = addDays(v.day, -1);
      out.push({
        schluessel: `vortag|${kennung}`,
        art: "vortag",
        titel: `Morgen: ${e.title}`,
        text: `${weekdayLong(v.day)}, ${formatDay(v.day, "short")} ${uhr ? `um ${uhr}` : "ganztägig"}${ort}${losText}`,
        ab: `${gestern}T${r.vortagZeit}`,
        // Nach Mitternacht wäre „Morgen" falsch.
        bis: `${gestern}T23:59`,
        ziel: ziel(v.day)
      });
    }
    if (regel.vorlauf === null) continue;
    if (!uhr) {
      out.push({
        schluessel: `tag|${kennung}`,
        art: "tag",
        titel: `Heute: ${e.title}`,
        text: `ganztägig${ort}`,
        ab: `${v.day}T${r.ganztagsZeit}`,
        bis: `${v.day}T20:00`,
        ziel: ziel(v.day)
      });
    } else {
      out.push({
        schluessel: `tag|${kennung}`,
        art: "tag",
        titel: `${uhr} ${e.title}`,
        text: los ? `Losfahren um ${los}${ort}` : `Beginnt um ${uhr}${ort}`,
        ab: wanduhr(v.day, uhr, -(regel.fahrt + regel.vorlauf)),
        // „Zur Startzeit" braucht ein paar Minuten Spielraum, sonst fällt sie
        // zwischen zwei Serverläufen durch.
        bis: wanduhr(v.day, uhr, 10),
        ziel: ziel(v.day)
      });
    }
  }
  if (r.aufgaben) {
    for (const t of tasks) {
      if (t.deleted_at || t.status === "done" || t.status === "cancelled") continue;
      if (t.scheduled_on && t.scheduled_time && t.scheduled_on >= von && t.scheduled_on <= bis) {
        out.push({
          schluessel: `aufgabe|${t.id}|${t.scheduled_on}|${t.scheduled_time}`,
          art: "aufgabe",
          titel: t.title,
          text: `Jetzt geplant (${t.scheduled_time})`,
          ab: wanduhr(t.scheduled_on, t.scheduled_time),
          bis: wanduhr(t.scheduled_on, t.scheduled_time, 60),
          ziel: ziel(t.scheduled_on)
        });
      }
      if (t.due_on && t.due_on >= von && t.due_on <= bis) {
        const gestern = addDays(t.due_on, -1);
        out.push({
          schluessel: `frist|${t.id}|${t.due_on}|vortag`,
          art: "frist",
          titel: `Morgen fällig: ${t.title}`,
          text: `Frist: ${weekdayLong(t.due_on)}, ${formatDay(t.due_on, "short")}`,
          ab: `${gestern}T${r.vortagZeit}`,
          bis: `${gestern}T23:59`,
          ziel: ziel(t.due_on)
        });
        out.push({
          schluessel: `frist|${t.id}|${t.due_on}|tag`,
          art: "frist",
          titel: `Heute fällig: ${t.title}`,
          text: "Die Frist läuft heute ab.",
          ab: `${t.due_on}T${r.ganztagsZeit}`,
          bis: `${t.due_on}T20:00`,
          ziel: ziel(t.due_on)
        });
      }
    }
  }
  return out.sort((a, b) => a.ab < b.ab ? -1 : a.ab > b.ab ? 1 : 0);
}
function jetztFaellig(liste, jetzt) {
  return liste.filter((e) => e.ab <= jetzt && jetzt <= e.bis);
}
function wanduhrBerlin(d) {
  const t = {};
  for (const p of new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(d)) t[p.type] = p.value;
  return `${t.year}-${t.month}-${t.day}T${t.hour}:${t.minute}`;
}

// src/core/planner.ts
function anlaufTage(horizont) {
  if (horizont <= 7) return Math.max(0, horizont);
  if (horizont <= 30) return 7;
  if (horizont <= 90) return 14;
  return 30;
}
function defaultShowFrom(dueOn, from = todayString()) {
  const horizont = diffDays(from, dueOn);
  if (horizont <= 0) return from;
  return addDays(dueOn, -anlaufTage(horizont));
}
function effectiveShowFrom(t) {
  if (t.show_from) return t.show_from;
  if (t.scheduled_on || !t.due_on) return null;
  const angelegt = (t.created_at ?? "").slice(0, 10) || todayString();
  return defaultShowFrom(t.due_on, angelegt);
}
function dringlichkeit(t, today = todayString()) {
  if (t.status === "done" || t.status === "cancelled") {
    return { level: 0, label: "erledigt", status: "neutral", daysLeft: null };
  }
  const frist = t.due_on;
  if (!frist) {
    const geplant = t.scheduled_on;
    const rangeEnd = geplant ? t.scheduled_end_on ?? geplant : null;
    if (geplant && rangeEnd && rangeEnd < today) {
      return { level: 2, label: "liegt seit " + diffDays(rangeEnd, today) + " Tagen", status: "amber", daysLeft: null };
    }
    return { level: 0, label: "", status: "neutral", daysLeft: null };
  }
  const rest = diffDays(today, frist);
  if (rest < 0) return { level: 4, label: `${-rest} Tage überfällig`, status: "red", daysLeft: rest };
  if (rest === 0) return { level: 3, label: "heute fällig", status: "red", daysLeft: 0 };
  if (rest === 1) return { level: 3, label: "morgen fällig", status: "red", daysLeft: 1 };
  if (rest <= 2) return { level: 3, label: `noch ${rest} Tage`, status: "red", daysLeft: rest };
  if (rest <= 7) return { level: 2, label: `noch ${rest} Tage`, status: "amber", daysLeft: rest };
  if (rest <= 30) return { level: 1, label: `noch ${rest} Tage`, status: "green", daysLeft: rest };
  return { level: 1, label: `noch ${rest} Tage`, status: "neutral", daysLeft: rest };
}
function verdeckteVorlagenAufgaben(tasks, today = todayString()) {
  const proVorlage = /* @__PURE__ */ new Map();
  for (const t of tasks) {
    if (t.deleted_at || t.status === "done" || t.status === "cancelled") continue;
    if (!t.template_id || !t.scheduled_on) continue;
    if ((t.scheduled_end_on ?? t.scheduled_on) > today) continue;
    const liste = proVorlage.get(t.template_id);
    if (liste) liste.push(t);
    else proVorlage.set(t.template_id, [t]);
  }
  const verdeckt = /* @__PURE__ */ new Set();
  for (const liste of proVorlage.values()) {
    if (liste.length < 2) continue;
    const heutigeOriginal = liste.find((t) => t.scheduled_on === today && !(t.carried_count ?? 0));
    const sichtbar = heutigeOriginal ?? liste.find((t) => t.scheduled_on === today) ?? liste.reduce((a, b) => (a.scheduled_on ?? "") <= (b.scheduled_on ?? "") ? a : b);
    for (const t of liste) if (t.id !== sichtbar.id) verdeckt.add(t.id);
  }
  return verdeckt;
}
function tasksForDay(tasks, day, today = todayString()) {
  const verdeckt = day === today ? verdeckteVorlagenAufgaben(tasks, today) : null;
  return tasks.filter((t) => {
    if (t.deleted_at || t.status === "cancelled") return false;
    if (verdeckt?.has(t.id)) return false;
    if (t.scheduled_on && day >= t.scheduled_on && day <= (t.scheduled_end_on ?? t.scheduled_on)) return true;
    if (day !== today || t.status === "done") return false;
    if (t.scheduled_on && t.scheduled_on < today) return true;
    if (!t.scheduled_on && t.due_on) {
      const ab = effectiveShowFrom(t);
      return ab === null || ab <= today;
    }
    return false;
  }).sort((a, b) => {
    const done = (a.status === "done" ? 1 : 0) - (b.status === "done" ? 1 : 0);
    if (done !== 0) return done;
    const da = dringlichkeit(a, today).level;
    const db = dringlichkeit(b, today).level;
    if (da !== db) return db - da;
    const at = a.scheduled_time ?? "99:99";
    const bt = b.scheduled_time ?? "99:99";
    if (at !== bt) return at < bt ? -1 : 1;
    return b.priority - a.priority;
  });
}
function toggleTaskPatch(task) {
  return {
    status: task.status === "done" ? "open" : "done",
    completed_at: task.status === "done" ? null : (/* @__PURE__ */ new Date()).toISOString()
  };
}
function progressPatch(task, delta) {
  const total = task.progress_total ?? 1;
  const done = Math.min(total, Math.max(0, (task.progress_done ?? 0) + delta));
  const complete = done >= total;
  return {
    progress_done: done,
    status: complete ? "done" : task.status === "done" ? "open" : task.status,
    completed_at: complete ? (/* @__PURE__ */ new Date()).toISOString() : null
  };
}

// src/core/tagesplan.ts
function tagesplan(d, day, today = todayString()) {
  const zuordnung = d.dayAssignments.find((a) => !a.deleted_at && a.day === day) ?? null;
  const tagesart = zuordnung ? d.dayTypes.find((t) => t.id === zuordnung.day_type_id) ?? null : null;
  const zeitplan = [];
  if (tagesart && (tagesart.kind === "work" || tagesart.kind === "school")) {
    const von = zuordnung.start_override ?? tagesart.default_start;
    const bis = zuordnung.end_override ?? tagesart.default_end;
    if (von && bis) {
      zeitplan.push({ art: "schicht", id: `schicht-${day}`, titel: tagesart.name, von, bis, ort: null, farbe: tagesart.color });
    }
  }
  for (const v of termineAmTag(d.events, day)) {
    const e = v.event;
    const uhr = !e.all_day && !!e.start_time && !(v.teil && v.teil.nr > 1);
    zeitplan.push({
      art: "termin",
      id: e.id,
      titel: e.title,
      von: uhr ? e.start_time : null,
      bis: uhr && !v.teil ? e.end_time : null,
      ort: e.location,
      farbe: e.color,
      event: e
    });
  }
  for (const b of d.timeBlocks) {
    if (b.deleted_at || b.day !== day) continue;
    zeitplan.push({ art: "block", id: b.id, titel: b.title, von: b.start_time, bis: b.end_time, ort: null, farbe: b.color });
  }
  const aufgaben = tasksForDay(d.tasks, day, today);
  const offen = [];
  const erledigt = [];
  for (const t of aufgaben) {
    if (t.status === "done") {
      erledigt.push(t);
      continue;
    }
    if (t.scheduled_time && t.scheduled_on === day) {
      zeitplan.push({
        art: "aufgabe",
        id: t.id,
        titel: t.title,
        von: t.scheduled_time,
        bis: null,
        ort: null,
        farbe: null,
        task: t
      });
    } else offen.push(t);
  }
  const rang = (p) => p.von === null ? -1 : timeToMinutes(p.von);
  zeitplan.sort((a, b) => rang(a) - rang(b) || a.titel.localeCompare(b.titel, "de"));
  return { day, tagesart, zeitplan, offen, erledigt, gesamt: aufgaben.length };
}
function offeneAnzahl(p) {
  return p.gesamt - p.erledigt.length;
}
function demnaechst(events, today, tage = 14) {
  return vorkommenIn(events, addDays(today, 1), addDays(today, tage)).filter((v) => !v.teil || v.teil.nr === 1);
}

// src/core/buchen.ts
var AUTO = "auto:";
function haendlerKern(name) {
  const worte = (name ?? "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
  return worte[0] ?? "";
}
function betragAusText(x) {
  const roh = String(x ?? "").replace(/[^\d.,]/g, "");
  if (!/\d/.test(roh)) return null;
  const i = Math.max(roh.lastIndexOf(","), roh.lastIndexOf("."));
  const cent = i >= 0 && roh.length - i - 1 <= 2;
  const ganz = (cent ? roh.slice(0, i) : roh).replace(/\D/g, "") || "0";
  const rest = cent ? roh.slice(i + 1).padEnd(2, "0") : "00";
  const c = Number(ganz) * 100 + Number(rest);
  return Number.isSafeInteger(c) && c > 0 ? c : null;
}
function vorschlagFuer(haendler, type, txs) {
  const kern = haendlerKern(haendler);
  if (!kern) return null;
  const gleich = txs.filter((t) => !t.deleted_at && t.type === type && haendlerKern(t.merchant) === kern);
  if (!gleich.length) return null;
  const meist = (werte) => {
    const z = /* @__PURE__ */ new Map();
    for (const w of werte) z.set(w, (z.get(w) ?? 0) + 1);
    return [...z].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  return {
    category_id: meist(gleich.map((t) => t.category_id).filter((c) => !!c)) ?? null,
    account_id: meist(gleich.map((t) => t.account_id))
  };
}
export {
  AUTO,
  ERINNERUNG_STANDARD,
  addDays,
  betragAusText,
  demnaechst,
  dringlichkeit,
  erinnerungenFuer,
  formatDay,
  haendlerKern,
  jetztFaellig,
  losfahrenUm,
  offeneAnzahl,
  progressPatch,
  relativeDay,
  tagesplan,
  toggleTaskPatch,
  vorschlagFuer,
  wanduhrBerlin,
  weekdayLong,
  weekdayShort
};
