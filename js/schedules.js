// Saved Schedules: ones you name (like "Sunday morning"), plus a copy of each
// week's Schedule kept by itself, so last week's is always there to start from.
import { cleanPlan } from './live.js?v=2.12.2';

const KEY = 'jericho.schedules.v1';
export const SCHED_LIMITS = { saved: 30, weeks: 4, name: 60 };

let DATA = null;

function clean(x) {
  const c = x && typeof x === 'object' ? x : {};
  const one = (s) => (s && typeof s === 'object' && s.plan ? {
    id: typeof s.id === 'string' && /^[a-z0-9]{1,24}$/i.test(s.id) ? s.id : Math.random().toString(36).slice(2, 10),
    name: String(s.name || '').slice(0, SCHED_LIMITS.name),
    at: Number.isFinite(+s.at) ? +s.at : 0,
    week: typeof s.week === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.week) ? s.week : '',
    plan: cleanPlan(s.plan),
  } : null);
  return {
    saved: (Array.isArray(c.saved) ? c.saved : []).map(one).filter(Boolean).slice(0, SCHED_LIMITS.saved),
    weeks: (Array.isArray(c.weeks) ? c.weeks : []).map(one).filter((s) => s && s.week).slice(0, SCHED_LIMITS.weeks),
  };
}

export function schedules() {
  if (!DATA) {
    try { DATA = clean(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch { DATA = clean(null); }
  }
  return DATA;
}

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(DATA)); return true; } catch { return false; }
}

export function setSchedules(x) { DATA = clean(x); save(); }

const copy = (plan) => JSON.parse(JSON.stringify(plan));
const newId = () => Math.random().toString(36).slice(2, 10);

// The Sunday this Schedule is for, as YYYY-MM-DD (today if it's Sunday).
export function weekOf(d = new Date()) {
  const x = new Date(d);
  x.setDate(x.getDate() + ((7 - x.getDay()) % 7));
  return x.toLocaleDateString('en-CA');
}

// Save or replace a named Schedule. Returns false when the list is full.
export function saveNamed(name, plan) {
  const s = schedules();
  const nm = String(name || '').trim().slice(0, SCHED_LIMITS.name) || 'My Schedule';
  const same = s.saved.find((x) => x.name.toLowerCase() === nm.toLowerCase());
  if (same) { same.plan = cleanPlan(copy(plan)); same.at = Date.now(); return save(); }
  if (s.saved.length >= SCHED_LIMITS.saved) return false;
  s.saved.unshift({ id: newId(), name: nm, at: Date.now(), week: '', plan: cleanPlan(copy(plan)) });
  return save();
}

export function removeNamed(id) {
  const s = schedules();
  s.saved = s.saved.filter((x) => x.id !== id);
  save();
}

// Keep a copy of this week's Schedule. Called when the Schedule is saved.
// Only items that show something count, so an empty Schedule never replaces a real one.
export function keepWeek(plan) {
  if (!plan.items.some((x) => x.type !== 'timer')) return;
  const s = schedules();
  const week = weekOf();
  const cur = s.weeks.find((x) => x.week === week);
  if (cur) { cur.plan = cleanPlan(copy(plan)); cur.at = Date.now(); }
  else s.weeks.unshift({ id: newId(), name: '', at: Date.now(), week, plan: cleanPlan(copy(plan)) });
  s.weeks.sort((a, b) => (a.week < b.week ? 1 : -1));
  s.weeks = s.weeks.slice(0, SCHED_LIMITS.weeks);
  save();
}

// Earlier weeks, newest first (this week's copy is left out, since it's what you have now).
export function pastWeeks() {
  const week = weekOf();
  return schedules().weeks.filter((x) => x.week < week);
}

// Every imported slide deck that a saved Schedule still points to, so its pictures are kept.
export function savedDeckIds() {
  const s = schedules();
  const ids = new Set();
  for (const x of [...s.saved, ...s.weeks]) for (const it of x.plan.items) if (it.type === 'deck') ids.add(it.id);
  return ids;
}

// When two copies of a song are merged, saved Schedules point to the one that's kept.
export function repointSong(from, to) {
  const s = schedules();
  let n = 0;
  for (const x of [...s.saved, ...s.weeks]) for (const it of x.plan.items) if (it.songId === from) { it.songId = to; n++; }
  if (n) save();
}
