/* ==========================================================================
   StudyFlow — app.js
   Vanilla JS · no dependencies · data persisted in localStorage

   1. Helpers            6. Router & views
   2. State & storage    7. Task / note / calendar logic
   3. Achievements       8. Search
   4. Timer engine       9. Actions, events & shortcuts
   5. UI primitives     10. Boot
   ========================================================================== */
(() => {
'use strict';

/* Some previews (e.g. a file opened inside another app) block browser storage entirely.
   Detect that and fall back to memory so StudyFlow still runs — and skip the sign-in screen,
   because accounts can't be saved there. Nothing is kept once the view is closed. */
const MEM_MODE = (() => {
  const works = n => { try { const s = window[n], k = '__sf_probe'; s.setItem(k, '1'); s.removeItem(k); return true; } catch (e) { return false; } };
  let mem = false;
  ['localStorage', 'sessionStorage'].forEach(n => {
    if (works(n)) return;
    mem = true; const data = new Map();
    const shim = { getItem: k => (data.has(k) ? data.get(k) : null), setItem: (k, v) => { data.set(String(k), String(v)); }, removeItem: k => { data.delete(k); }, clear: () => data.clear(), key: i => [...data.keys()][i] ?? null, get length() { return data.size; } };
    try { Object.defineProperty(window, n, { value: shim, configurable: true }); } catch (e) { /* ignore */ }
  });
  if (mem) { try { window.localStorage.setItem('studyflow.session', 'guest'); } catch (e) { /* ignore */ } }
  return mem;
})();

/* ==========================================================================
   1. Helpers
   ========================================================================== */
const $  = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const uid   = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const pad   = n => String(n).padStart(2, '0');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ymd   = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const todayStr = () => ymd(new Date());
const addDays  = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtMin = v => { v = Math.round(v); const h = Math.floor(v / 60), m = v % 60; return h ? `${h}h ${m}m` : `${m}m`; };
const ic = (name, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const media = q => (window.matchMedia ? window.matchMedia(q) : { matches: false, addEventListener() {} });
let reduceMotion = media('(prefers-reduced-motion: reduce)').matches;
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
const TICK = '<svg viewBox="0 0 24 24" class="tick"><path d="m6.5 12.5 3.5 3.5 7.5-8"/></svg>';

const fmtDate = (d, o) => d.toLocaleDateString(undefined, o);
const fmtTime = ts => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const fmtRel = ts => {
  const d = new Date(ts);
  return ymd(d) === todayStr() ? fmtTime(ts) : fmtDate(d, { month: 'short', day: 'numeric' });
};

/* ==========================================================================
   2. State & storage
   ========================================================================== */
const KEY_BASE = 'studyflow.v1', ACC_KEY = 'studyflow.accounts', SESS_KEY = 'studyflow.session';
const safeGet = (store, k) => { try { return store.getItem(k); } catch (e) { return null; } };
const getAccounts = () => { try { const a = JSON.parse(localStorage.getItem(ACC_KEY)); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
const putAccounts = list => { try { localStorage.setItem(ACC_KEY, JSON.stringify(list)); return true; } catch (e) { return false; } };
let sessionId = safeGet(localStorage, SESS_KEY) || safeGet(sessionStorage, SESS_KEY) || '';
let account = sessionId && sessionId !== 'guest' ? (getAccounts().find(a => a.id === sessionId) || null) : null;
if (sessionId !== 'guest' && !account) sessionId = '';
// null KEY = nobody is signed in yet (the sign-in screen is showing); nothing is read or written
let KEY = sessionId === 'guest' ? KEY_BASE : account ? `${KEY_BASE}.${account.id}` : null;
let skipFlush = false;
const DEFAULT_SETTINGS = { name: '', theme: 'auto', accent: 'school', style: 'campus', customAccent: '', bg: 'aurora', blur: 30, liquid: 65, tint: 0, glassOpacity: 100, drift: 50, dynLight: true, wallpaper: '', wallDim: 25, radius: 22, density: 'comfortable', windowFull: false, font: 'system', fontSize: 15, motion: 'auto', sidebarIcons: false, sidebarKbd: true, startPage: 'dashboard', navOrder: [], navHidden: [], navV2: false, navV3: false, navV4: false, navV5: false, navV6: false, navV7: false, navV8: false, wgV2: false, attTarget: 75, lgV2: false, wgV1: false, currency: '₹', glass: false, autoNext: false, widgetOrder: [], widgetHidden: [], focus: 25, short: 5, long: 15, until: 4, goal: 120, sound: true, weekStart: 1, ambient: 'off' };
const LIMITS = { focus: [1, 180], short: [1, 60], long: [1, 90], until: [2, 10], goal: [10, 720] };
const blank = () => ({ settings: { ...DEFAULT_SETTINGS }, tasks: [], notes: [], sessions: [], achievements: {}, decks: [], exams: [], grades: [], habits: [], goals: [], journal: [], reading: [], classes: [], planner: {}, well: {}, sticky: [], projects: [], money: [], formulas: [], top: {}, links: [], chat: [], inbox: [], glossary: [], attend: [], mood: {}, events: [], routines: [], rdone: {}, reminders: [], sketch: '', reviews: {}, meta: { reviews: 0 }, ach: { over: {}, hidden: [], custom: [] } });

function normalize(p) {
  const b = blank();
  return {
    settings: { ...b.settings, ...(p && p.settings) },
    tasks: Array.isArray(p && p.tasks) ? p.tasks : [],
    notes: Array.isArray(p && p.notes) ? p.notes : [],
    sessions: Array.isArray(p && p.sessions) ? p.sessions : [],
    achievements: p && typeof p.achievements === 'object' && p.achievements ? p.achievements : {},
    decks: Array.isArray(p && p.decks) ? p.decks.filter(d => d && Array.isArray(d.cards)) : [],
    exams: Array.isArray(p && p.exams) ? p.exams.filter(x => x && x.date) : [],
    grades: Array.isArray(p && p.grades) ? p.grades.filter(g => g && typeof g.score === 'number' && g.max > 0) : [],
    habits: Array.isArray(p && p.habits) ? p.habits.filter(h => h && Array.isArray(h.days)) : [],
    goals: Array.isArray(p && p.goals) ? p.goals.filter(g => g && g.title && g.target > 0) : [],
    journal: Array.isArray(p && p.journal) ? p.journal.filter(x => x && x.date) : [],
    reading: Array.isArray(p && p.reading) ? p.reading.filter(x => x && x.title) : [],
    classes: Array.isArray(p && p.classes) ? p.classes.filter(x => x && x.name && x.day >= 0 && x.day <= 6) : [],
    planner: p && p.planner && typeof p.planner === 'object' && !Array.isArray(p.planner) ? p.planner : {},
    well: p && p.well && typeof p.well === 'object' && !Array.isArray(p.well) ? p.well : {},
    sticky: Array.isArray(p && p.sticky) ? p.sticky.filter(x => x && x.text) : [],
    projects: Array.isArray(p && p.projects) ? p.projects.filter(x => x && x.title).map(x => ({ ...x, steps: Array.isArray(x.steps) ? x.steps.filter(t => t && t.text) : [] })) : [],
    money: Array.isArray(p && p.money) ? p.money.filter(x => x && typeof x.amt === 'number' && x.amt > 0 && /^\d{4}-\d{2}-\d{2}$/.test(x.date || '')) : [],
    formulas: Array.isArray(p && p.formulas) ? p.formulas.filter(x => x && x.title && x.body) : [],
    top: p && p.top && typeof p.top === 'object' && !Array.isArray(p.top) ? p.top : {},
    chat: Array.isArray(p && p.chat) ? p.chat.filter(x => x && x.t && (x.r === 'u' || x.r === 'a')).slice(-40).map(x => ({ r: x.r, t: String(x.t).slice(0, 1500), a: Array.isArray(x.a) ? x.a.filter(y => Array.isArray(y) && typeof y[0] === 'string' && typeof y[1] === 'string').slice(0, 4) : [] })) : [],
    inbox: Array.isArray(p && p.inbox) ? p.inbox.filter(x => x && x.text).map(x => ({ id: x.id || uid(), text: String(x.text).slice(0, 200), ts: +x.ts || Date.now() })) : [],
    glossary: Array.isArray(p && p.glossary) ? p.glossary.filter(x => x && x.term && x.def) : [],
    attend: Array.isArray(p && p.attend) ? p.attend.filter(x => x && x.subject && ['p', 'l', 'a'].includes(x.s) && /^\d{4}-\d{2}-\d{2}$/.test(x.date || '')).map(x => ({ ...x, id: x.id || uid(), ts: +x.ts || 0 })) : [],
    links: Array.isArray(p && p.links) ? p.links.filter(x => x && x.title && x.url) : [],
    mood: p && p.mood && typeof p.mood === 'object' && !Array.isArray(p.mood) ? Object.fromEntries(Object.entries(p.mood).filter(([k, v]) => /^\d{4}-\d{2}-\d{2}$/.test(k) && v && v.v >= 1 && v.v <= 5)) : {},
    events: Array.isArray(p && p.events) ? p.events.filter(x => x && x.title && /^\d{4}-\d{2}-\d{2}$/.test(x.date || '')) : [],
    routines: Array.isArray(p && p.routines) ? p.routines.filter(x => x && x.name && Array.isArray(x.steps)).map(x => ({ ...x, steps: x.steps.filter(t => t && t.id && t.text) })) : [],
    rdone: p && p.rdone && typeof p.rdone === 'object' && !Array.isArray(p.rdone) ? p.rdone : {},
    reminders: Array.isArray(p && p.reminders) ? p.reminders.filter(x => x && x.title && typeof x.at === 'string') : [],
    sketch: p && typeof p.sketch === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p.sketch) ? p.sketch : '',
    reviews: p && p.reviews && typeof p.reviews === 'object' && !Array.isArray(p.reviews) ? p.reviews : {},
    meta: { reviews: 0, ...(p && p.meta) },
    ach: { over: {}, hidden: [], custom: [], ...((p && p.ach) || {}) }
  };
}

function sample() {
  const s = blank(), now = new Date(), day = n => ymd(addDays(now, n));
  const mk = (title, subject, priority, due, extra = {}) =>
    ({ id: uid(), title, subject, priority, due, notes: '', done: false, doneAt: null, created: Date.now() - Math.random() * 3e8, focus: 0, ...extra });
  s.tasks = [
    mk('Review Chapter 4 — Thermodynamics', 'Physics', 'high', day(0), { notes: 'Focus on entropy and the second law.' }),
    mk('Calculus problem set 7', 'Mathematics', 'high', day(1)),
    mk('Read The Great Gatsby, ch. 5–6', 'Literature', 'med', day(2)),
    mk('Prepare chemistry lab report', 'Chemistry', 'med', day(4)),
    mk('Spanish vocabulary flashcards', 'Languages', 'low', day(0)),
    mk('Outline history essay', 'History', 'med', day(8)),
    mk('Organise lecture notes', 'General', 'low', ''),
    mk('Submit economics quiz', 'Economics', 'high', day(-1), { done: true, doneAt: Date.now() - 72e5 * 10 }),
    mk('Finish lab safety module', 'Chemistry', 'low', day(-2), { done: true, doneAt: Date.now() - 72e5 * 20 })
  ];
  [2, 3, 1, 4, 2, 3].forEach((count, i) => {
    for (let k = 0; k < count; k++) s.sessions.push({ id: uid(), date: day(i - 6), minutes: 25, ts: Date.now() - (6 - i) * 864e5, taskId: '' });
  });
  s.notes = [
    { id: uid(), title: 'Welcome to StudyFlow 👋', updated: Date.now() - 6e4, body:
      'Everything you add here is stored privately in your browser.\n\n• Press N to add a task\n• Press ⌘K (or /) to search\n• Press 1–9 to jump between pages\n• Press Space on the Focus Timer to start or pause\n• Press ? to see every shortcut\n\nYou can clear this sample data any time in Settings.' },
    { id: uid(), title: 'Thermodynamics cheat sheet', updated: Date.now() - 36e5 * 5, body:
      'First law: ΔU = Q − W\nSecond law: entropy of an isolated system never decreases.\nEfficiency of a heat engine: η = 1 − Tc/Th\n\nTodo: work through examples 4.2 and 4.5.' }
  ];
  const mk2 = (front, back, due) => ({ id: uid(), front, back, due: due || todayStr(), interval: 0, ease: 2.5, reps: 0, lapses: 0, created: Date.now() });
  s.decks = [
    { id: uid(), name: 'Spanish Basics', color: '#ff9f0a', cards: [
      mk2('Hola', 'Hello'), mk2('Gracias', 'Thank you'), mk2('Por favor', 'Please'), mk2('Buenos días', 'Good morning'),
      mk2('¿Cómo estás?', 'How are you?'), mk2('Adiós', 'Goodbye', day(3)), mk2('Lo siento', 'I’m sorry', day(5)), mk2('De nada', 'You’re welcome', day(9))] },
    { id: uid(), name: 'Physics Formulas', color: '#0a84ff', cards: [
      mk2('Newton’s second law', 'F = m · a'), mk2('Kinetic energy', 'KE = ½ m v²'), mk2('Ohm’s law', 'V = I · R'),
      mk2('Momentum', 'p = m · v', day(2)), mk2('Efficiency of a heat engine', 'η = 1 − Tc / Th', day(4))] }
  ];
  s.exams = [
    { id: uid(), title: 'Physics midterm', subject: 'Physics', date: day(12), notes: 'Chapters 1–4. Bring a calculator.' },
    { id: uid(), title: 'Calculus final', subject: 'Mathematics', date: day(24), notes: '' }
  ];
  return s;
}

function load() {
  if (!KEY) return blank();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return normalize(JSON.parse(raw));
  } catch (err) { console.warn('StudyFlow: could not read saved data.', err); }
  return blank(); // brand-new users start with an empty workspace
}

let state = load();
let saveTimer = 0;
function flush() {
  clearTimeout(saveTimer);
  if (!KEY || skipFlush) return;
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch (err) { toast({ title: 'Couldn’t save', msg: 'Browser storage is full or unavailable.', icon: '⚠️' }); }
}
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 120); }

/* ---------- Derived stats ---------- */
const byId = id => state.tasks.find(t => t.id === id);
const sessionsByDay = () => { const m = {}; state.sessions.forEach(s => { m[s.date] = (m[s.date] || 0) + s.minutes; }); return m; };
const minutesOn = date => state.sessions.reduce((a, s) => a + (s.date === date ? s.minutes : 0), 0);
const totalMinutes = () => state.sessions.reduce((a, s) => a + s.minutes, 0);
const doneCount = () => state.tasks.filter(t => t.done).length;
const goalDays = () => Object.values(sessionsByDay()).filter(v => v >= state.settings.goal).length;
function streak() {
  const m = sessionsByDay();
  let d = new Date();
  if (!m[ymd(d)]) d = addDays(d, -1);
  let n = 0;
  while (m[ymd(d)]) { n++; d = addDays(d, -1); }
  return n;
}

/* ==========================================================================
   3. Achievements
   ========================================================================== */
const METRICS = {
  tasks:    { label: 'Tasks completed',  val: doneCount },
  sessions: { label: 'Focus sessions',   val: () => state.sessions.length },
  minutes:  { label: 'Minutes studied',  val: totalMinutes, time: true },
  streak:   { label: 'Day streak',       val: streak },
  notes:    { label: 'Notes written',    val: () => state.notes.filter(n => (n.title + n.body).trim().length > 2).length },
  goaldays: { label: 'Daily goals hit',  val: goalDays },
  reviews:  { label: 'Cards reviewed',   val: () => state.meta.reviews || 0 },
  cards:    { label: 'Cards created',    val: () => state.decks.reduce((a, d) => a + d.cards.length, 0) },
  exams:    { label: 'Exams added',      val: () => state.exams.length },
  goalsdone:{ label: 'Goals completed',  val: () => state.goals.filter(g => g.value >= g.target).length },
  journal:  { label: 'Journal entries',  val: () => state.journal.length },
  books:    { label: 'Books finished',   val: () => state.reading.filter(b => b.status === 'done').length },
  habitdays:{ label: 'Habit check-ins',  val: () => state.habits.reduce((a, h) => a + h.days.length, 0) },
  grades:   { label: 'Grades logged',    val: () => state.grades.length }
};
const GRADS = [['#34c759', '#30b0c7'], ['#ff9f0a', '#ff6a00'], ['#5e5ce6', '#bf5af2'], ['#0a84ff', '#5e5ce6'], ['#ff375f', '#ff9f0a'], ['#ffd60a', '#ff9f0a'], ['#40c8e0', '#0a84ff'], ['#bf5af2', '#ff375f'], ['#8e8e93', '#48484a'], ['#30d158', '#00b8a9']];
const ACH_ICONS = ['check', 'target', 'rocket', 'timer', 'leaf', 'book', 'flame', 'bolt', 'note', 'trophy', 'cards', 'exam', 'star', 'heart', 'crown', 'bulb'];
const ACH_BASE = [
  { id: 'first-task',   icon: 'check',  g: GRADS[0], name: 'First Step',   desc: 'Complete your first task',      goal: 1,   metric: 'tasks' },
  { id: 'ten-tasks',    icon: 'target', g: GRADS[1], name: 'Task Master',  desc: 'Complete 10 tasks',             goal: 10,  metric: 'tasks' },
  { id: 'fifty-tasks',  icon: 'rocket', g: GRADS[2], name: 'Unstoppable',  desc: 'Complete 50 tasks',             goal: 50,  metric: 'tasks' },
  { id: 'first-focus',  icon: 'timer',  g: GRADS[3], name: 'Locked In',    desc: 'Finish a focus session',        goal: 1,   metric: 'sessions' },
  { id: 'ten-sessions', icon: 'bulb',   g: GRADS[9], name: 'Deep Diver',   desc: 'Finish 10 focus sessions',      goal: 10,  metric: 'sessions' },
  { id: 'hour',         icon: 'leaf',   g: GRADS[6], name: 'Warming Up',   desc: 'Study for 1 hour in total',     goal: 60,  metric: 'minutes' },
  { id: 'ten-hours',    icon: 'book',   g: GRADS[7], name: 'Scholar',      desc: 'Study for 10 hours in total',   goal: 600, metric: 'minutes' },
  { id: 'streak3',      icon: 'flame',  g: GRADS[1], name: 'On a Roll',    desc: 'Reach a 3-day study streak',    goal: 3,   metric: 'streak' },
  { id: 'streak7',      icon: 'bolt',   g: GRADS[5], name: 'Week Warrior', desc: 'Reach a 7-day study streak',    goal: 7,   metric: 'streak' },
  { id: 'notes3',       icon: 'note',   g: GRADS[5], name: 'Note Taker',   desc: 'Write 3 notes',                 goal: 3,   metric: 'notes' },
  { id: 'goal',         icon: 'trophy', g: GRADS[4], name: 'Goal Getter',  desc: 'Hit your daily study goal',     goal: 1,   metric: 'goaldays' },
  { id: 'cards50',      icon: 'cards',  g: GRADS[6], name: 'Card Shark',   desc: 'Review 50 flashcards',          goal: 50,  metric: 'reviews' },
  { id: 'deck20',       icon: 'star',   g: GRADS[7], name: 'Deck Builder', desc: 'Create 20 flashcards',          goal: 20,  metric: 'cards' },
  { id: 'exam1',        icon: 'exam',   g: GRADS[1], name: 'Exam Planner', desc: 'Add an exam countdown',         goal: 1,   metric: 'exams' },
  { id: 'goal-done',    icon: 'rocket', g: GRADS[4], name: 'Goal Crusher', desc: 'Complete a goal',               goal: 1,   metric: 'goalsdone' },
  { id: 'journal5',     icon: 'heart',  g: GRADS[2], name: 'Reflective',   desc: 'Write 5 journal entries',       goal: 5,   metric: 'journal' },
  { id: 'book1',        icon: 'book',   g: GRADS[5], name: 'Bookworm',     desc: 'Finish a book',                 goal: 1,   metric: 'books' },
  { id: 'habit30',      icon: 'flame',  g: GRADS[0], name: 'Habit Builder',desc: 'Log 30 habit check-ins',        goal: 30,  metric: 'habitdays' },
  { id: 'grades5',      icon: 'crown',  g: GRADS[8], name: 'Grade Tracker',desc: 'Log 5 grades',                  goal: 5,   metric: 'grades' }
];
function buildAch(withHidden) {
  const cfg = state.ach || { over: {}, hidden: [], custom: [] };
  const mk = (a, base) => { const m = METRICS[a.metric] || METRICS.tasks; return { ...a, base, time: !!m.time, val: m.val, hidden: cfg.hidden.includes(a.id) }; };
  const all = [...ACH_BASE.map(a => mk({ ...a, ...(cfg.over[a.id] || {}) }, true)), ...cfg.custom.map(a => mk(a, false))];
  return withHidden ? all : all.filter(a => !a.hidden);
}
let ACH = [];
function rebuildAch() { ACH = buildAch(false); }
const achIcon = a => ic(ACH_ICONS.includes(a.icon) ? a.icon : 'star');
rebuildAch();

function checkAchievements(silent = false) {
  rebuildAch();
  let changed = false;
  ACH.forEach(a => {
    if (!state.achievements[a.id] && a.val() >= a.goal) {
      state.achievements[a.id] = Date.now();
      changed = true;
      if (!silent) toast({ title: 'Achievement unlocked', msg: `${a.name} — ${a.desc}`, icon: achIcon(a) });
    }
  });
  if (changed) save();
}

/* ==========================================================================
   4. Timer engine
   ========================================================================== */
const MODE_LABEL = { focus: 'Focus', short: 'Short Break', long: 'Long Break' };
const RING_C = 2 * Math.PI * 130;
const T = { mode: 'focus', total: 0, remaining: 0, running: false, endAt: 0, cycle: 0, taskId: '', iv: 0 };
const modeSecs = m => state.settings[m] * 60;

function timerSetMode(m) {
  stopTick();
  T.mode = m; T.total = T.remaining = modeSecs(m); T.running = false;
  updateTimerUI();
}
function startTick() { stopTick(); T.iv = setInterval(tick, 250); }
function stopTick()  { clearInterval(T.iv); T.iv = 0; }
function timerToggle() {
  if (T.running) {
    tick(); stopTick(); T.running = false;
  } else {
    if (T.remaining <= 0) T.remaining = T.total;
    T.running = true; T.endAt = Date.now() + T.remaining * 1000; startTick();
    try { if ('Notification' in window && Notification.permission === 'default') Promise.resolve(Notification.requestPermission()).catch(() => {}); } catch (e) { /* ignore */ }
  }
  updateTimerUI();
}
function tick() {
  if (!T.running) return;
  T.remaining = Math.max(0, Math.round((T.endAt - Date.now()) / 1000));
  updateTimerUI();
  if (T.remaining <= 0) timerComplete();
}
function nextAfterFocus() { return T.cycle % state.settings.until === 0 ? 'long' : 'short'; }
function timerComplete() {
  stopTick(); T.running = false;
  const wasFocus = T.mode === 'focus';
  if (wasFocus) {
    const minutes = state.settings.focus;
    state.sessions.push({ id: uid(), date: todayStr(), minutes, ts: Date.now(), taskId: T.taskId });
    const t = byId(T.taskId); if (t) t.focus = (t.focus || 0) + minutes;
    T.cycle++; save(); checkAchievements(); updateChrome();
  }
  chime();
  const next = wasFocus ? nextAfterFocus() : 'focus';
  toast({ title: wasFocus ? 'Focus session complete' : 'Break is over', msg: wasFocus ? `Nice work — time for a ${MODE_LABEL[next].toLowerCase()}.` : 'Ready for another round?', icon: wasFocus ? '🎉' : '☀️' });
  try { if ('Notification' in window && Notification.permission === 'granted') new Notification('StudyFlow', { body: wasFocus ? 'Focus session complete. Take a break!' : 'Break is over — back to it.' }); } catch (e) { /* ignore */ }
  timerSetMode(next);
  if (state.settings.autoNext) timerToggle();
  if (current === 'dashboard' || current === 'timer') mount(current, false);
}
function updateTimerUI() {
  syncAmbient();
  const txt = `${pad(Math.floor(T.remaining / 60))}:${pad(T.remaining % 60)}`;
  const label = MODE_LABEL[T.mode];
  const status = T.running ? label : (T.remaining < T.total ? `${label} · Paused` : label);

  const mini = $('#miniTimer');
  if (mini) { mini.classList.toggle('running', T.running); $('#miniTime').textContent = txt; $('#miniMode').textContent = T.mode === 'focus' ? 'Focus' : 'Break'; }
  document.title = T.running ? `${txt} · ${label} — StudyFlow` : 'StudyFlow';

  const fm = $('#fmOverlay');
  if (fm) { $('#fmTime').textContent = txt; $('#fmMode').textContent = status; $('#fmPlay').innerHTML = ic(T.running ? 'pause' : 'play'); $('#fmPlay').setAttribute('aria-label', T.running ? 'Pause timer' : 'Start timer'); $('#fmProg').style.strokeDashoffset = String(RING_C * (1 - (T.total ? T.remaining / T.total : 0))); fm.classList.toggle('running', T.running); }
  const card = $('#timerCard');
  if (!card) return;
  card.classList.toggle('running', T.running);
  $('#timeText').textContent = txt;
  $('#modeLabel').textContent = status;
  $('#ringProg').style.strokeDashoffset = String(RING_C * (1 - (T.total ? T.remaining / T.total : 0)));
  $('#playBtn').innerHTML = ic(T.running ? 'pause' : 'play');
  $('#playBtn').setAttribute('aria-label', T.running ? 'Pause timer' : 'Start timer');
  $$('#modes button').forEach(b => b.classList.toggle('on', b.dataset.action === `mode:${T.mode}`));
  $('#cycleDots').innerHTML = [...Array(state.settings.until)].map((_, i) => `<i class="${i < T.cycle % state.settings.until ? 'on' : ''}"></i>`).join('');
}
function chime() {
  if (!state.settings.sound) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ctx = new AC();
    [659.25, 783.99, 1046.5].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + i * 0.16;
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.18, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.65);
    });
    setTimeout(() => ctx.close(), 1500);
  } catch (e) { /* audio unavailable */ }
}
function updateChrome() { const el = $('#miniStreak'); if (el) el.textContent = streak(); }

/* ==========================================================================
   5. UI primitives — theme, toasts, modal, count-up
   ========================================================================== */
const darkMQ = media('(prefers-color-scheme: dark)');
function isDark() { const t = state.settings.theme; return t === 'dark' || (t === 'auto' && darkMQ.matches); }
const mixHex = (a, b, t) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
const LG_REFRACT = /Chrome|Chromium|Edg\//.test(navigator.userAgent) && !/iPhone|iPad|iPod/.test(navigator.userAgent); // SVG refraction in backdrop-filter is Chromium-only
function applyTheme() {
  const root = document.documentElement, s = state.settings, st = root.style;
  const styleKey = ['classic', 'neon', 'paper'].includes(s.style) ? s.style : 'campus';
  root.dataset.theme = { neon: 'dark', paper: 'light' }[styleKey] || (isDark() ? 'dark' : 'light'); // Neon is always dark, Paper always light
  root.dataset.accent = s.accent;
  root.dataset.style = styleKey;
  const lg = clamp(+s.liquid, 0, 100); // liquid-glass strength for the Glass style
  st.setProperty('--lg', (lg / 100).toFixed(2));
  const glassOn = styleKey === 'classic' || !!s.glass; root.dataset.glass = glassOn ? 'on' : 'off'; // glass works in every look
  root.dataset.refract = glassOn && LG_REFRACT && lg > 0 ? 'on' : 'off';
  st.setProperty('--tint', (clamp(+s.tint, 0, 100) / 100).toFixed(2));
  root.dataset.dyn = s.dynLight ? 'on' : 'off';
  st.setProperty('--op', (clamp(+s.glassOpacity, 20, 100) / 100).toFixed(2));
  st.setProperty('--spd', Math.max(.1, clamp(+s.drift, 0, 100) / 50).toFixed(2));
  root.dataset.drift = +s.drift > 0 ? 'on' : 'off';
  if (typeof s.wallpaper === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s.wallpaper)) { st.setProperty('--wall', `url("${s.wallpaper}")`); root.dataset.wall = 'on'; }
  else { st.removeProperty('--wall'); root.dataset.wall = 'off'; }
  st.setProperty('--dim', (clamp(+s.wallDim, 0, 90) / 100).toFixed(2));
  const disp = document.getElementById('lgDisp'); if (disp) disp.setAttribute('scale', String(Math.round(lg * 0.45)));
  const hex = /^#[0-9a-f]{6}$/i.test(s.customAccent || '') ? s.customAccent : '';
  if (s.accent === 'custom' && hex) {
    st.setProperty('--accent', hex); st.setProperty('--accent-2', mixHex(hex, '#5e5ce6', .4));
    st.setProperty('--accent-rgb', [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(', '));
  } else ['--accent', '--accent-2', '--accent-rgb'].forEach(p => st.removeProperty(p));
  const r = clamp(+s.radius || 22, 6, 36);
  const narrow = window.matchMedia && window.matchMedia('(max-width: 760px)').matches; // lighter glass on phones keeps scrolling smooth
  st.setProperty('--blur', `saturate(190%) blur(${Math.min(clamp(+s.blur, 0, 60), narrow ? 18 : 60)}px)`);
  st.setProperty('--r-lg', r + 'px'); st.setProperty('--r', Math.round(r * .73) + 'px'); st.setProperty('--r-sm', Math.round(r * .5) + 'px');
  st.setProperty('--font', FONTS[s.font] || FONTS.system);
  st.setProperty('--fs', clamp(+s.fontSize || 15, 12, 20) + 'px');
  root.dataset.density = s.density; root.dataset.bg = s.bg; root.dataset.motion = s.motion;
  root.dataset.window = s.windowFull ? 'full' : 'float'; root.dataset.sidebar = s.sidebarIcons ? 'icons' : 'full';
  root.dataset.kbd = s.sidebarKbd === false ? 'off' : 'on';
  reduceMotion = s.motion === 'reduce' || (s.motion !== 'full' && media('(prefers-reduced-motion: reduce)').matches);
  const b = $('#themeBtn'); if (b) b.innerHTML = ic(isDark() ? 'sun' : 'moon');
}
function toggleTheme() { state.settings.theme = isDark() ? 'light' : 'dark'; save(); applyTheme(); if (current === 'settings') mount('settings', false); }

function toast({ title, msg = '', icon = '✨', action, ms = 4600 }) {
  const box = $('#toasts'); if (!box) return;
  const el = document.createElement('div');
  el.className = 'toast'; el.setAttribute('role', 'status');
  el.innerHTML = `<div class="t-ico">${icon}</div><div class="t-txt"><b>${esc(title)}</b>${msg ? `<span>${esc(msg)}</span>` : ''}</div>${action ? `<button class="t-act">${esc(action.label)}</button>` : ''}`;
  const remove = () => { el.classList.remove('in'); setTimeout(() => el.remove(), 400); };
  if (action) $('.t-act', el).addEventListener('click', () => { action.fn(); remove(); });
  box.append(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  setTimeout(remove, ms);
}

let lastFocus = null;
const modalRoot = () => $('#modalRoot');
const modalOpen = () => modalRoot().classList.contains('open');
function openModal(html) {
  const root = modalRoot();
  lastFocus = document.activeElement;
  root.innerHTML = html;
  root.classList.remove('closing'); root.classList.add('open'); root.setAttribute('aria-hidden', 'false');
  setTimeout(() => { const f = $('[autofocus]', root) || $('input, textarea, button', root); if (f) f.focus(); }, 40);
  return root;
}
function closeModal() {
  const root = modalRoot();
  if (!root.classList.contains('open')) return;
  root.classList.add('closing');
  setTimeout(() => {
    root.classList.remove('open', 'closing'); root.innerHTML = ''; root.setAttribute('aria-hidden', 'true');
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }, reduceMotion ? 0 : 190);
}
function confirmDialog({ title, msg, ok = 'Confirm', danger = false }, onOk) {
  const root = openModal(`<div class="sheet small" role="alertdialog" aria-label="${esc(title)}"><h3>${esc(title)}</h3><p class="sub">${esc(msg)}</p><footer><button class="btn" data-action="close-modal">Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" id="confirmOk" autofocus>${esc(ok)}</button></footer></div>`);
  $('#confirmOk', root).addEventListener('click', () => { closeModal(); onOk(); });
}

function runCountUps(root) {
  $$('[data-count]', root).forEach(el => {
    const target = +el.dataset.count, fmt = el.dataset.fmt;
    const f = v => (fmt === 'min' ? fmtMin(v) : Math.round(v).toLocaleString());
    if (reduceMotion) { el.textContent = f(target); return; }
    el.textContent = f(0);
    const t0 = performance.now(), dur = 950;
    const step = now => {
      const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      el.textContent = f(target * e);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

/* ==========================================================================
   6. Router & views
   ========================================================================== */
const PRI = { high: { label: 'High', w: 0 }, med: { label: 'Medium', w: 1 }, low: { label: 'Low', w: 2 } };
const VIEWS = {
  dashboard:    { title: 'Dashboard',    icon: 'home',     render: renderDashboard },
  tasks:        { title: 'Tasks',        icon: 'check',    render: renderTasks },
  calendar:     { title: 'Calendar',     icon: 'calendar', render: renderCalendar },
  notes:        { title: 'Notes',        icon: 'note',     render: renderNotes },
  timer:        { title: 'Focus Timer',  icon: 'timer',    render: renderTimer },
  cards:        { title: 'Flashcards',   icon: 'cards',    render: renderCards },
  exams:        { title: 'Exams',        icon: 'exam',     render: renderExams },
  achievements: { title: 'Achievements', icon: 'trophy',   render: renderAchievements },
  settings:     { title: 'Settings',     icon: 'sliders',  render: renderSettings },
  more:         { title: 'More',         icon: 'apps',     render: renderMore },
  grades:       { title: 'Grades',       icon: 'chart',    render: renderGrades },
  habits:       { title: 'Habits',       icon: 'repeat',   render: renderHabits },
  goals:        { title: 'Goals',        icon: 'target',   render: renderGoals },
  journal:      { title: 'Journal',      icon: 'book',     render: renderJournal },
  insights:     { title: 'Insights',     icon: 'chart',    render: renderInsights },
  reading:      { title: 'Reading',      icon: 'bulb',     render: renderReading },
  timetable:    { title: 'Timetable',    icon: 'calendar', render: renderTimetable },
  calculator:   { title: 'Calculator',   icon: 'bolt',     render: renderCalc },
  planner:      { title: 'Planner',      icon: 'timer',    render: renderPlanner },
  wellbeing:    { title: 'Wellbeing',    icon: 'heart',    render: renderWell },
  sticky:       { title: 'Sticky Board', icon: 'note',     render: renderSticky },
  projects:     { title: 'Projects',     icon: 'rocket',   render: renderProjects },
  money:        { title: 'Money',        icon: 'crown',    render: renderMoney },
  convert:      { title: 'Converter',    icon: 'repeat',   render: renderConvert },
  clock:        { title: 'Clock',        icon: 'timer',    render: renderClock },
  formulas:     { title: 'Formulas',     icon: 'bulb',     render: renderFormulas },
  quiz:         { title: 'Quick Quiz',   icon: 'cards',    render: renderQuiz },
  random:       { title: 'Randomizer',   icon: 'bolt',     render: renderRandom },
  text:         { title: 'Text Tools',   icon: 'note',     render: renderText },
  maths:        { title: 'Maths Trainer', icon: 'target',  render: renderMaths },
  links:        { title: 'Links',        icon: 'pin',      render: renderLinks },
  mood:         { title: 'Mood',         icon: 'heart',    render: renderMood },
  matrix:       { title: 'Priority Matrix', icon: 'check', render: renderMatrix },
  level:        { title: 'Level',        icon: 'crown',    render: renderLevel },
  typing:       { title: 'Typing Test',  icon: 'bolt',     render: renderTyping },
  tips:         { title: 'Study Tips',   icon: 'bulb',     render: renderTips },
  events:       { title: 'Events',       icon: 'calendar', render: renderEvents },
  routines:     { title: 'Routines',     icon: 'repeat',   render: renderRoutines },
  log:          { title: 'Study Log',    icon: 'timer',    render: renderLog },
  reminders:    { title: 'Reminders',    icon: 'timer',    render: renderReminders },
  sketch:       { title: 'Sketchpad',    icon: 'edit',     render: renderSketch },
  subjects:     { title: 'Subjects',     icon: 'book',     render: renderSubjects },
  review:       { title: 'Day Review',   icon: 'bulb',     render: renderReview },
  inbox:        { title: 'Brain Dump',   icon: 'bulb',     render: renderInbox },
  glossary:     { title: 'Glossary',     icon: 'book',     render: renderGlossary },
  attend:       { title: 'Attendance',   icon: 'check',    render: renderAttend },
  target:       { title: 'Target Grade', icon: 'target',   render: renderTarget },
  scorecard:    { title: 'Scorecard',    icon: 'chart',    render: renderScore },
  periodic:     { title: 'Periodic Table', icon: 'exam',   render: renderPeriodic },
  assistant:    { title: 'Assistant',    icon: 'bolt',     render: renderAssistant }
};
const VIEW_ORDER = Object.keys(VIEWS);
let current = 'dashboard';
let mountToken = 0;

function mount(name, animate = true) {
  if (!VIEWS[name]) name = 'dashboard';
  const host = $('#viewHost'), old = host.firstElementChild, token = ++mountToken;
  const scroll = host.scrollTop;
  const sameView = name === current;
  current = name;

  const chrome = () => {
    $('#viewTitle').textContent = VIEWS[name].title;
    $$('.nav-item').forEach(b => { const on = b.dataset.view === name; b.classList.toggle('active', on); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); });
    const add = $('#addBtn span');
    if (add) add.textContent = { notes: 'New Note', cards: 'New Deck', exams: 'New Exam', grades: 'New Grade', habits: 'New Habit', goals: 'New Goal', journal: 'Write Entry', reading: 'Add Book', timetable: 'Add Class', planner: 'Add Block', sticky: 'New Sticky', projects: 'New Project', money: 'Add Entry', formulas: 'Add Formula', links: 'Add Link', glossary: 'Add Term', events: 'Add Event', routines: 'New Routine', log: 'Log Time' }[name] || 'New Task';
  };

  const vt = animate && old && !reduceMotion && typeof document.startViewTransition === 'function';
  const build = () => {
    if (token !== mountToken) return;
    chrome();
    const el = document.createElement('div');
    el.className = `view v-${name}${animate && !vt ? ' enter' : ''}`;
    rebuildAch(); VIEWS[name].render(el);
    host.replaceChildren(el);
    $$('.rise', el).forEach((n, i) => n.style.setProperty('--i', Math.min(i, 9)));
    if (animate) runCountUps(el);
    host.scrollTop = animate && !sameView ? 0 : scroll;
    updateTimerUI();
  };
  // View Transitions (Chromium / Safari 18+) cross-fade instantly; other browsers build immediately and play the enter animation — no dead wait either way
  if (vt) { try { document.startViewTransition(build); } catch (e) { build(); } } else build();
}
const rerender = () => mount(current, false);
document.addEventListener('click', e => { if (reduceMotion || !navigator.vibrate) return; if (e.target.closest && e.target.closest('.check, .round, .mood, .h-day, .switch')) { try { navigator.vibrate(8); } catch (x) { /* ignore */ } } }, true);
function go(name) {
  if (!VIEWS[name]) name = 'dashboard';
  if (location.hash.slice(1) === name) { if (current !== name) mount(name); return; }
  location.hash = name;
}
window.addEventListener('hashchange', () => {
  const n = location.hash.slice(1);
  if (VIEWS[n] && n !== current) mount(n);
});

/* ---------- Shared task helpers ---------- */
function sortTasks(list, mode = 'smart') {
  const pr = t => PRI[t.priority].w, due = t => t.due || '9999-99-99';
  return list.slice().sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    if (mode === 'deadline') return due(a).localeCompare(due(b)) || pr(a) - pr(b);
    if (mode === 'recent') return b.created - a.created;
    return pr(a) - pr(b) || due(a).localeCompare(due(b)) || b.created - a.created;
  });
}
function dueInfo(due, done) {
  if (!due) return null;
  const diff = Math.round((parseYmd(due) - parseYmd(todayStr())) / 864e5);
  let text, cls = '';
  if (diff < 0) { text = diff === -1 ? 'Yesterday' : `${-diff} days overdue`; cls = done ? '' : 'overdue'; }
  else if (diff === 0) { text = 'Today'; cls = 'today'; }
  else if (diff === 1) text = 'Tomorrow';
  else if (diff < 7) text = fmtDate(parseYmd(due), { weekday: 'long' });
  else text = fmtDate(parseYmd(due), { month: 'short', day: 'numeric' });
  return { text, cls };
}
function miniTask(t) {
  const di = dueInfo(t.due, t.done);
  const meta = [t.subject ? esc(t.subject) : '', di ? `<em class="${di.cls}">${di.text}</em>` : ''].filter(Boolean).join(' · ');
  return `<li class="mini-task pri-${t.priority} ${t.done ? 'done' : ''}">
    <button class="check" data-action="toggle:${t.id}" aria-label="${t.done ? 'Mark incomplete' : 'Complete'}: ${esc(t.title)}">${TICK}</button>
    <button class="mt-body" data-action="edit:${t.id}"><span class="mt-title">${esc(t.title)}</span><span class="mt-meta">${meta || 'No deadline'}</span></button>
  </li>`;
}

/* ---------- Dashboard ---------- */
function renderDashboard(el) {
  const s = state.settings, today = todayStr();
  const mToday = minutesOn(today), pct = clamp(mToday / s.goal, 0, 1);
  const st = streak(), total = totalMinutes();
  const weekAgo = Date.now() - 7 * 864e5;
  const doneWeek = state.tasks.filter(t => t.done && t.doneAt && t.doneAt >= weekAgo).length;
  const openTasks = state.tasks.filter(t => !t.done);
  const overdue = openTasks.filter(t => t.due && t.due < today).length;
  const upNext = sortTasks(openTasks).slice(0, 5);
  const hr = new Date().getHours();
  const greet = hr < 5 ? 'Good night' : hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
  const name = s.name.trim();

  const days = [...Array(7)].map((_, i) => { const d = addDays(new Date(), i - 6); return { label: fmtDate(d, { weekday: 'short' }), min: minutesOn(ymd(d)), today: i === 6 }; });
  const max = Math.max(s.goal, ...days.map(d => d.min), 30) * 1.08;
  const GC = 2 * Math.PI * 62;
  const recent = ACH.filter(a => state.achievements[a.id]).sort((a, b) => state.achievements[b.id] - state.achievements[a.id]).slice(0, 5);

  const tile = (icon, g1, g2, label, value, fmt, sub) =>
    `<div class="card stat lift rise span-3" data-ic="${icon}"><div class="stat-ico" style="--g1:${g1};--g2:${g2}">${ic(icon)}</div>
      <div class="stat-val" data-count="${value}" ${fmt ? `data-fmt="${fmt}"` : ''}>${fmt === 'min' ? fmtMin(value) : value.toLocaleString()}</div>
      <div class="stat-label">${label}</div><div class="stat-sub">${sub}</div></div>`;

  const parts = {
    hero: () => `<div class="card hero rise span-12">
      <h2>${greet}${name ? `, ${esc(name)}` : ''}</h2>
      <p>${openTasks.length ? `You have ${openTasks.length} open task${openTasks.length === 1 ? '' : 's'}${overdue ? `, ${overdue} overdue` : ' and nothing overdue'}.` : 'Your task list is clear — enjoy it, or plan something new.'} ${mToday ? `You've studied ${fmtMin(mToday)} today.` : 'A focus session is a great way to start.'}</p>
      <button class="btn glass" data-action="focus-now">${ic('play')} Start focus session</button>${totalDue() ? ` <button class="btn glass" data-action="study-all">${ic('cards')} Review ${plural(totalDue(), 'card')}</button>` : ''}
    </div>`,
    quick: () => quickAccess(),
    report: () => weeklyReport(),
    plan: () => todayPlan(),
    quote: () => quoteCard(),
    focus: () => `${tile('timer', '#30d158', '#00b8a9', 'Focus today', mToday, 'min', `Goal ${fmtMin(s.goal)}`)}`,
    streak: () => `${tile('flame', '#ff9f0a', '#ff453a', 'Day streak', st, '', st ? 'Keep it going!' : 'Study today to start one')}`,
    tasksdone: () => `${tile('check', '#0a84ff', '#5e5ce6', 'Tasks done this week', doneWeek, '', `${openTasks.length} still open`)}`,
    total: () => `${tile('trophy', '#bf5af2', '#ff375f', 'Total focus time', total, 'min', `${state.sessions.length} sessions`)}`,
    week: () => `<div class="card rise span-8">
      <div class="card-title"><h3>This week</h3><span class="sub" style="margin:0;font-size:13px">minutes per day</span></div>
      <div class="bars">
        <div class="goal-line" style="bottom:calc((100% - 39px) * ${(s.goal / max).toFixed(3)} + 25px)"><b>Goal ${s.goal}m</b></div>
        ${days.map((d, i) => `<div class="bar ${d.today ? 'today' : ''} ${d.min ? 'has' : ''}" title="${d.min} min">
          <div class="bar-track"><i style="--h:${((d.min / max) * 100).toFixed(1)}%;--k:${i}"></i></div><span>${d.label}</span></div>`).join('')}
      </div>
    </div>`,
    goal: () => `<div class="card rise span-4">
      <div class="card-title"><h3>Daily goal</h3></div>
      <div class="ring-sm">
        <svg viewBox="0 0 150 150"><defs><linearGradient id="gRing" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--accent)"/><stop offset="1" style="stop-color:var(--accent-2)"/></linearGradient></defs>
          <circle class="ring-bg" cx="75" cy="75" r="62" stroke-width="14"/>
          <circle class="ring-fg" cx="75" cy="75" r="62" stroke-width="14" stroke="url(#gRing)" stroke-dasharray="${GC.toFixed(2)}" style="--c:${GC.toFixed(2)};stroke-dashoffset:${(GC * (1 - pct)).toFixed(2)}"/></svg>
        <div class="ring-mid"><b>${Math.round(pct * 100)}%</b><span>${fmtMin(mToday)} / ${fmtMin(s.goal)}</span></div>
      </div>
      <p class="goal-note">${pct >= 1 ? 'Goal reached — brilliant! 🎉' : `${fmtMin(Math.max(0, s.goal - mToday))} to go today`}</p>
    </div>`,
    next: () => `<div class="card rise span-7">
      <div class="card-title"><h3>Up next</h3><button class="link" data-action="go:tasks">See all</button></div>
      ${upNext.length ? `<ul>${upNext.map(miniTask).join('')}</ul>` : `<div class="empty"><h4>All caught up</h4><p>Add a task to plan your next study block.</p><button class="btn primary sm" data-action="new-task">New Task</button></div>`}
    </div>`,
    ach: () => `<div class="card rise span-5">
      <div class="card-title"><h3>Achievements</h3><button class="link" data-action="go:achievements">View all</button></div>
      <p class="ach-count">${Object.keys(state.achievements).length} of ${ACH.length} unlocked</p>
      <div class="progress" style="margin-bottom:18px"><i style="--w:${(Object.keys(state.achievements).length / ACH.length * 100).toFixed(0)}%"></i></div>
      <div class="badge-row">${recent.length ? recent.map(a => `<div class="badge-mini" style="--g1:${a.g[0]};--g2:${a.g[1]}" title="${esc(a.name)}">${achIcon(a)}</div>`).join('') : '<p class="sub" style="margin:0">Complete a task or focus session to earn your first badge.</p>'}</div>
    </div>`,
    heat: () => heatmapCard(),
    exams: () => examsCard(),
    wclock: () => widgetClock(), wtop: () => widgetTop(), wwater: () => widgetWater(), wcards: () => widgetCards(), whabits: () => widgetHabits(),
    wexam: () => widgetExam(), wmoney: () => widgetMoney(), wproj: () => widgetProjects(), wsticky: () => widgetSticky(), wlevel: () => widgetLevel(), wevent: () => widgetEvent(), wremind: () => widgetReminder(), wscore: () => widgetScore(), winbox: () => widgetInbox(), wassist: () => widgetAssistant()
  };
  const shown = widgetList().filter(widgetShown);
  el.innerHTML = `<section class="grid">${backupCard()}${overdueCard()}${welcomeCard()}${shown.length ? shown.map(k => parts[k]()).join('') : `<div class="card span-12 empty rise"><h4>Your dashboard is empty</h4><p>Add some widgets to get started.</p><button class="btn primary sm" data-action="widgets">Add widgets</button></div>`}<div class="span-12 wg-foot rise"><button class="btn sm" data-action="widgets">${ic('apps')} Customize widgets</button></div></section>`;
  startWidgetClock(el);
}

/* ---------- Tasks ---------- */
const tasksUI = { filter: 'all', sort: 'smart', tag: '' };
const allTags = () => [...new Set(state.tasks.flatMap(t => t.tags || []))].sort((a, b) => a.localeCompare(b));
const cleanTags = s => [...new Set(String(s || '').split(/[,\s]+/).map(x => x.replace(/^[#@]+/, '').trim().toLowerCase().slice(0, 20)).filter(Boolean))].slice(0, 8);

function renderTasks(el) {
  el.innerHTML = `
    <div class="page-head rise"><div><h2>Tasks</h2><p class="sub" id="taskSub"></p></div>
      <div class="head-actions"><select id="taskSort" aria-label="Sort tasks">
        <option value="smart">Sort: Priority</option><option value="deadline">Sort: Deadline</option><option value="recent">Sort: Newest</option></select></div></div>
    <form class="card quick-add rise" id="quickAdd" autocomplete="off">
      <span style="color:var(--accent);display:grid">${ic('plus')}</span>
      <input type="text" id="qaTitle" placeholder="Add a task — try: Essay tomorrow !high #English @exam ~45m" aria-label="New task title">
      <select id="qaPri" aria-label="Priority"><option value="med">Medium</option><option value="high">High</option><option value="low">Low</option></select>
      <input type="date" id="qaDue" aria-label="Due date">
      <button class="btn primary" type="submit">Add</button>
    </form>
    <div class="filters rise"><div class="seg" id="taskFilter" role="tablist"></div></div>
    <div class="tag-bar rise" id="tagBar"></div>
    <div class="card list rise" id="taskList"></div>`;
  $('#taskSort', el).value = tasksUI.sort;
  drawTasks(el);
}

function drawTasks(root = document) {
  const today = todayStr(), f = tasksUI.filter;
  const counts = {
    all: state.tasks.filter(t => !t.done).length,
    today: state.tasks.filter(t => !t.done && t.due && t.due <= today).length,
    upcoming: state.tasks.filter(t => !t.done && t.due && t.due > today).length,
    completed: state.tasks.filter(t => t.done).length
  };
  const labels = { all: 'All', today: 'Today', upcoming: 'Upcoming', completed: 'Completed' };
  const seg = $('#taskFilter', root); if (!seg) return;
  seg.innerHTML = Object.keys(labels).map(k => `<button role="tab" class="${f === k ? 'on' : ''}" aria-selected="${f === k}" data-action="tfilter:${k}">${labels[k]} <span class="n">${counts[k]}</span></button>`).join('');

  const tags = allTags(); if (tasksUI.tag && !tags.includes(tasksUI.tag)) tasksUI.tag = '';
  const tb = $('#tagBar', root); if (tb) tb.innerHTML = tags.length ? `<button class="tag-chip ${tasksUI.tag ? '' : 'on'}" data-action="tagfilter:">All tags</button>${tags.map(g => `<button class="tag-chip ${tasksUI.tag === g ? 'on' : ''}" data-action="tagfilter:${esc(g)}">#${esc(g)}</button>`).join('')}` : '';
  // finished tasks stay visible (struck through, after the open ones) instead of vanishing
  const startToday = new Date(); startToday.setHours(0, 0, 0, 0);
  const doneRecent = t => t.done && ((t.doneAt || 0) >= startToday.getTime() - 864e5 || (t.due || '') >= today);
  const byDone = (a, b) => (b.doneAt || 0) - (a.doneAt || 0);
  let list;
  if (f === 'completed') list = state.tasks.filter(t => t.done).sort(byDone);
  else {
    const open = state.tasks.filter(t => !t.done && (f === 'all' || (f === 'today' && t.due && t.due <= today) || (f === 'upcoming' && t.due && t.due > today)));
    const done = state.tasks.filter(t => doneRecent(t) && (f === 'all' || (f === 'today' && (!t.due || t.due <= today)) || (f === 'upcoming' && t.due > today))).sort(byDone);
    list = [...sortTasks(open, tasksUI.sort), ...done];
  }
  if (tasksUI.tag) list = list.filter(t => (t.tags || []).includes(tasksUI.tag));

  $('#taskSub', root).textContent = `${counts.all} open · ${counts.completed} completed`;
  const empties = {
    all: ['No tasks yet', 'Add your first task above to get started.'], today: ['Nothing due today', 'Enjoy the breathing room.'],
    upcoming: ['No upcoming deadlines', 'Give a task a due date and it will show up here.'], completed: ['Nothing completed yet', 'Finished tasks will appear here.']
  };
  $('#taskList', root).innerHTML = list.length ? `<ul>${list.map(taskRow).join('')}</ul>` :
    `<div class="empty">${ic('check')}<h4>${empties[f][0]}</h4><p>${empties[f][1]}</p></div>`;
}

function taskRow(t) {
  const di = dueInfo(t.due, t.done);
  return `<li class="task pri-${t.priority} ${t.done ? 'done' : ''}">
    <button class="check" data-action="toggle:${t.id}" aria-label="${t.done ? 'Mark incomplete' : 'Complete'}: ${esc(t.title)}">${TICK}</button>
    <button class="task-body" data-action="edit:${t.id}">
      <span class="task-title">${esc(t.title)}</span>
      <span class="task-meta">
        <span class="pri-tag">${PRI[t.priority].label}</span>
        ${t.subject ? `<span class="chip-s">${esc(t.subject)}</span>` : ''}
        ${(t.tags || []).map(g => `<span class="chip-tag">#${esc(g)}</span>`).join('')}
        ${di ? `<span class="chip-due ${di.cls}">${ic('calendar').replace('class="ic ', 'style="width:13px;height:13px" class="ic ')}${di.text}</span>` : ''}
        ${t.focus ? `<span class="chip-due">${fmtMin(t.focus)} focused</span>` : ''}
        ${t.subs && t.subs.length ? `<span class="chip-due">${ic('check').replace('class="ic ', 'style="width:13px;height:13px" class="ic ')}${t.subs.filter(s => s.done).length}/${t.subs.length}</span>` : ''}
        ${t.est ? `<span class="chip-due">${ic('timer').replace('class="ic ', 'style="width:13px;height:13px" class="ic ')}${fmtMin(t.est)}</span>` : ''}
        ${t.repeat ? `<span class="chip-due">${ic('repeat').replace('class="ic ', 'style="width:13px;height:13px" class="ic ')}${{ daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' }[t.repeat]}</span>` : ''}
      </span>
    </button>
    <span class="task-actions">
      <button class="icon-btn" data-action="focus-task:${t.id}" aria-label="Focus on this task" title="Focus on this">${ic('timer')}</button>
      <button class="icon-btn danger" data-action="delete-task:${t.id}" aria-label="Delete task" title="Delete">${ic('trash')}</button>
    </span>
  </li>`;
}

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
function parseQuick(raw) {
  let s = ' ' + raw + ' ', out = { priority: '', subject: '', due: '', est: 0, tags: [] }, m;
  const take = (re, fn) => { const mm = s.match(re); if (mm) { fn(mm); s = s.replace(re, ' '); } };
  take(/\s!(high|h|med|m|low|l)(?=\s)/i, mm => { out.priority = { h: 'high', m: 'med', l: 'low' }[mm[1][0].toLowerCase()]; });
  take(/\s#([^\s#!~@]+)(?=\s)/, mm => { out.subject = mm[1].replace(/_/g, ' '); });
  for (let k = 0; k < 8 && /\s@[^\s#!~@]+(?=\s)/.test(s); k++) take(/\s@([^\s#!~@]+)(?=\s)/, mm => { out.tags.push(mm[1]); });
  out.tags = cleanTags(out.tags.join(' '));
  take(/\s~(\d+(?:\.\d+)?)\s?(h|m)(?:in|ins|r|rs)?(?=\s)/i, mm => { out.est = Math.round(parseFloat(mm[1]) * (mm[2].toLowerCase() === 'h' ? 60 : 1)); });
  const now = new Date();
  take(/\s(today|tonight)(?=\s)/i, () => { out.due = ymd(now); });
  take(/\s(tomorrow|tmr|tmrw)(?=\s)/i, () => { out.due = ymd(addDays(now, 1)); });
  take(/\sin\s(\d{1,3})\sdays?(?=\s)/i, mm => { out.due = ymd(addDays(now, +mm[1])); });
  take(/\s(?:on\s|next\s)?(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)(?=\s)/i, mm => {
    const want = DAYS.indexOf(mm[1].slice(0, 3).toLowerCase()); let diff = (want - now.getDay() + 7) % 7; if (diff === 0) diff = 7; out.due = ymd(addDays(now, diff));
  });
  out.title = s.replace(/\s+/g, ' ').trim();
  return out;
}
function openTaskModal(id, preset = {}) {
  const t = id ? byId(id) : null;
  const v = t || { title: '', subject: '', priority: 'med', due: preset.due || '', notes: '' };
  const subjects = [...new Set(state.tasks.map(x => x.subject).filter(Boolean))];
  const root = openModal(`<form class="sheet" id="taskForm" data-id="${t ? t.id : ''}" aria-label="${t ? 'Edit task' : 'New task'}">
    <header><h3>${t ? 'Edit Task' : 'New Task'}</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>
    <label class="field"><span>Title</span><input type="text" name="title" required maxlength="140" value="${esc(v.title)}" placeholder="What do you need to do?" autofocus autocomplete="off"></label>
    <div class="row2">
      <label class="field"><span>Subject</span><input type="text" name="subject" list="subjectList" maxlength="40" value="${esc(v.subject)}" placeholder="e.g. Physics" autocomplete="off"></label>
      <label class="field"><span>Due date</span><input type="date" name="due" value="${esc(v.due)}"></label>
    </div>
    <datalist id="subjectList">${subjects.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
    <div class="field"><span>Priority</span><div class="seg full" role="radiogroup">
      ${['high', 'med', 'low'].map(p => `<label class="seg-opt"><input type="radio" name="priority" value="${p}" ${v.priority === p ? 'checked' : ''}><span>${PRI[p].label}</span></label>`).join('')}
    </div></div>
    <div class="row2">
      <label class="field"><span>Estimate (minutes)</span><input type="number" name="est" min="0" max="1440" value="${v.est || ''}" placeholder="e.g. 45" inputmode="numeric"></label>
      <label class="field"><span>Repeat</span><select name="repeat">${[['', 'Never'], ['daily', 'Every day'], ['weekly', 'Every week'], ['monthly', 'Every month']].map(([k, l]) => `<option value="${k}" ${(v.repeat || '') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    </div>
    <div class="field"><span>Subtasks</span>
      ${(v.subs || []).map((s, i) => `<div class="sub-edit"><input type="checkbox" name="subdone${i}" ${s.done ? 'checked' : ''} aria-label="Done"><input type="text" name="subtext${i}" maxlength="120" value="${esc(s.text)}" autocomplete="off"></div>`).join('')}
      <textarea name="subnew" rows="2" placeholder="Add subtasks — one per line"></textarea></div>
    <label class="field"><span>Tags<small> — separate with commas</small></span><input type="text" name="tags" list="tagList" maxlength="120" value="${esc((v.tags || []).join(', '))}" placeholder="e.g. exam, revision" autocomplete="off"></label><datalist id="tagList">${allTags().map(g => `<option value="${esc(g)}">`).join('')}</datalist>
    <label class="field"><span>Notes</span><textarea name="notes" placeholder="Add details, links or a plan…">${esc(v.notes)}</textarea></label>
    <footer>${t ? `<button type="button" class="btn danger" data-action="delete-task:${t.id}">Delete</button>` : ''}<span class="spacer"></span>
      <button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn primary">${t ? 'Save' : 'Add Task'}</button></footer>
  </form>`);
  return root;
}

function saveTaskForm(form) {
  const fd = new FormData(form), id = form.dataset.id;
  const data = { title: String(fd.get('title')).trim(), subject: String(fd.get('subject')).trim(), due: String(fd.get('due') || ''), priority: String(fd.get('priority') || 'med'), notes: String(fd.get('notes') || '').trim() };
  if (!data.title) return;
  data.est = clamp(parseInt(fd.get('est'), 10) || 0, 0, 1440);
  data.tags = cleanTags(fd.get('tags'));
  data.repeat = ['daily', 'weekly', 'monthly'].includes(fd.get('repeat')) ? String(fd.get('repeat')) : '';
  const old = id && byId(id) ? byId(id) : null, subs = [];
  ((old && old.subs) || []).forEach((s, i) => { const txt = String(fd.get('subtext' + i) || '').trim(); if (txt) subs.push({ text: txt, done: fd.get('subdone' + i) !== null }); });
  String(fd.get('subnew') || '').split('\n').map(x => x.trim()).filter(Boolean).forEach(x => subs.push({ text: x.slice(0, 120), done: false }));
  data.subs = subs;
  if (id && byId(id)) Object.assign(byId(id), data);
  else state.tasks.push({ id: uid(), done: false, doneAt: null, created: Date.now(), focus: 0, ...data });
  save(); closeModal(); rerender();
}

function deleteTask(id) {
  const i = state.tasks.findIndex(t => t.id === id); if (i < 0) return;
  const [removed] = state.tasks.splice(i, 1);
  if (T.taskId === id) T.taskId = '';
  save(); closeModal(); rerender();
  toast({ title: 'Task deleted', msg: removed.title, icon: '🗑️', action: { label: 'Undo', fn: () => { state.tasks.splice(i, 0, removed); save(); rerender(); } } });
}

function toggleTask(id, btn) {
  const t = byId(id); if (!t) return;
  t.done = !t.done; t.doneAt = t.done ? Date.now() : null;
  if (t.done && t.repeat && !t.spawned) {
    const base = t.due ? new Date(t.due + 'T12:00:00') : new Date(), n = new Date(base);
    if (t.repeat === 'daily') n.setDate(n.getDate() + 1); else if (t.repeat === 'weekly') n.setDate(n.getDate() + 7); else n.setMonth(n.getMonth() + 1);
    t.spawned = true;
    state.tasks.push({ ...t, id: uid(), done: false, doneAt: null, spawned: false, created: Date.now(), focus: 0, due: ymd(n), subs: (t.subs || []).map(s => ({ text: s.text, done: false })) });
    toast({ title: 'Next one scheduled', msg: `${t.title} — ${fmtDate(n, { weekday: 'short', month: 'short', day: 'numeric' })}` });
  }
  save();
  const row = btn && btn.closest('.task, .mini-task'); if (row) row.classList.toggle('done', t.done);
  checkAchievements();
  setTimeout(rerender, t.done && !reduceMotion ? 420 : 0);
}

/* ---------- Calendar ---------- */
const cal = { y: new Date().getFullYear(), m: new Date().getMonth(), sel: todayStr() };

function renderCalendar(el) {
  el.innerHTML = `
    <div class="page-head rise"><div><h2 id="calTitle"></h2><p class="sub">Click a day to see what's due. Double-click to add a task.</p></div>
      <div class="head-actions"><div class="seg">
        <button data-action="cal-prev" aria-label="Previous month">${ic('chev-l')}</button>
        <button data-action="cal-today">Today</button>
        <button data-action="cal-next" aria-label="Next month">${ic('chev-r')}</button></div></div></div>
    <div class="cal-layout"><div class="card cal rise" id="calGrid"></div><aside class="card cal-side rise" id="calSide" aria-live="polite"></aside></div>`;
  drawCal(el);
}

function drawCal(root = document) {
  const grid = $('#calGrid', root); if (!grid) return;
  const ws = state.settings.weekStart, today = todayStr();
  const first = new Date(cal.y, cal.m, 1);
  const offset = (first.getDay() - ws + 7) % 7;
  const dim = new Date(cal.y, cal.m + 1, 0).getDate();
  const cells = Math.ceil((offset + dim) / 7) * 7;
  const mins = sessionsByDay();
  const byDue = {}; state.tasks.forEach(t => { if (t.due) (byDue[t.due] = byDue[t.due] || []).push(t); });

  $('#calTitle', root).textContent = fmtDate(first, { month: 'long', year: 'numeric' });
  const heads = [...Array(7)].map((_, i) => `<span>${fmtDate(new Date(2023, 0, 1 + ((ws + i) % 7)), { weekday: 'short' })}</span>`).join('');
  let body = '';
  for (let i = 0; i < cells; i++) {
    const date = new Date(cal.y, cal.m, i - offset + 1), ds = ymd(date);
    const list = sortTasks(byDue[ds] || []);
    const cls = ['day', date.getMonth() !== cal.m ? 'other' : '', ds === today ? 'today' : '', ds === cal.sel ? 'sel' : ''].filter(Boolean).join(' ');
    body += `<button class="${cls}" data-action="cal-sel:${ds}" data-date="${ds}" aria-label="${fmtDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}${list.length ? `, ${list.length} due` : ''}">
      <span class="day-num">${date.getDate()}</span>${mins[ds] ? `<span class="study-min">${mins[ds]}m</span>` : ''}
      <span class="chips">${list.slice(0, 2).map(t => `<span class="chip pri-${t.priority} ${t.done ? 'done' : ''}">${esc(t.title)}</span>`).join('')}</span>
      ${list.length > 2 ? `<span class="more">+${list.length - 2} more</span>` : ''}
      <span class="dots-row">${list.slice(0, 3).map(t => `<i class="pri-${t.priority}"></i>`).join('')}</span></button>`;
  }
  grid.innerHTML = `<div class="cal-head">${heads}</div><div class="cal-body">${body}</div>`;
  drawCalSide(root);
}

function drawCalSide(root = document) {
  const side = $('#calSide', root); if (!side) return;
  const d = parseYmd(cal.sel), tasks = sortTasks(state.tasks.filter(t => t.due === cal.sel)), m = minutesOn(cal.sel);
  side.innerHTML = `<h3>${fmtDate(d, { weekday: 'long' })}</h3><p class="sub">${fmtDate(d, { month: 'long', day: 'numeric', year: 'numeric' })}</p>
    ${m ? `<div class="side-stat">${ic('timer')} ${fmtMin(m)} focused</div>` : ''}
    ${tasks.length ? `<ul>${tasks.map(miniTask).join('')}</ul>` : `<div class="empty" style="padding:26px 10px"><h4>Nothing due</h4><p>A free day — or plan ahead.</p></div>`}
    <button class="btn primary" data-action="cal-add">${ic('plus')} Add task for this day</button>`;
}
function shiftMonth(delta) {
  cal.m += delta;
  if (cal.m < 0) { cal.m = 11; cal.y--; } else if (cal.m > 11) { cal.m = 0; cal.y++; }
  drawCal();
}

/* ---------- Notes ---------- */
const notesUI = { id: null, open: false, preview: false };
function md(src) {
  const inline = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  const out = []; let list = '', code = false;
  const close = () => { if (list) { out.push(`</${list}>`); list = ''; } };
  String(src).split('\n').forEach(line => {
    if (/^```/.test(line)) { close(); out.push(code ? '</pre>' : '<pre>'); code = !code; return; }
    if (code) { out.push(esc(line) + '\n'); return; }
    let m;
    if ((m = line.match(/^(#{1,3})\s+(.*)/))) { close(); out.push(`<h${m[1].length + 2}>${inline(m[2])}</h${m[1].length + 2}>`); }
    else if ((m = line.match(/^\s*[-*]\s+\[([ xX])\]\s+(.*)/))) { if (list !== 'ul') { close(); out.push('<ul class="tl">'); list = 'ul'; } out.push(`<li class="${m[1] === ' ' ? '' : 'done'}"><span class="bx"></span>${inline(m[2])}</li>`); }
    else if ((m = line.match(/^\s*[-*]\s+(.*)/))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); }
    else if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); }
    else if ((m = line.match(/^>\s?(.*)/))) { close(); out.push(`<blockquote>${inline(m[1])}</blockquote>`); }
    else if (!line.trim()) close();
    else { close(); out.push(`<p>${inline(line)}</p>`); }
  });
  close(); if (code) out.push('</pre>');
  return out.join('') || '<p class="sub">Nothing to preview yet.</p>';
}
const NOTE_COLORS = ['', '#ff9f0a', '#ff375f', '#bf5af2', '#0a84ff', '#30d158'];
const sortedNotes = () => state.notes.slice().sort((a, b) => (!!b.pin - !!a.pin) || b.updated - a.updated);

function renderNotes(el) {
  el.classList.add('fill');
  if (!state.notes.find(n => n.id === notesUI.id)) { notesUI.id = sortedNotes()[0] ? sortedNotes()[0].id : null; notesUI.open = false; }
  el.innerHTML = `<div class="card notes rise ${notesUI.open ? 'show-editor' : ''}" id="notes">
    <div class="notes-list"><div class="notes-head"><h3>All Notes</h3><button class="icon-btn" data-action="note-templates" aria-label="New note from template" title="Templates">${ic('note')}</button><button class="icon-btn" data-action="new-note" aria-label="New note" title="New note (N)">${ic('plus')}</button></div><div id="noteItems"></div></div>
    <div class="notes-editor" id="noteEditor"></div></div>`;
  drawNoteList(el); drawEditor(el);
}
function drawNoteList(root = document) {
  const box = $('#noteItems', root); if (!box) return;
  const notes = sortedNotes();
  box.innerHTML = notes.length ? notes.map(n => `<button class="note-item ${n.id === notesUI.id ? 'on' : ''}" data-action="open-note:${n.id}" ${n.color ? `style="--nc:${NOTE_COLORS[n.color] || ''}"` : ''}>
      <b>${n.pin ? ic('pin') + ' ' : ''}${esc(n.title.trim() || 'New Note')}</b><small><span>${esc(fmtRel(n.updated))}</span><span>${esc((n.body.trim().split('\n')[0] || 'No additional text').slice(0, 60))}</span></small></button>`).join('')
    : `<div class="empty" style="padding:40px 12px"><h4>No notes</h4><p>Tap + to write your first note.</p></div>`;
}
function drawEditor(root = document) {
  const host = $('#noteEditor', root); if (!host) return;
  const n = state.notes.find(x => x.id === notesUI.id);
  if (!n) { host.innerHTML = `<div class="empty" style="margin:auto">${ic('note')}<h4>No note selected</h4><p>Capture summaries, formulas and ideas.</p><button class="btn primary" data-action="new-note">New Note</button></div>`; return; }
  host.innerHTML = `<div class="ed-head"><button class="icon-btn back-btn" data-action="note-back" aria-label="Back to notes">${ic('back')}</button>
      <span class="ed-date" id="noteDate">Edited ${esc(fmtRel(n.updated))}</span>
      <button class="btn sm ${notesUI.preview ? 'primary' : ''}" data-action="note-preview" title="Preview formatting">${notesUI.preview ? 'Edit' : 'Preview'}</button>
      <span class="note-colors">${NOTE_COLORS.map((c, i) => `<button class="nc ${(n.color || 0) === i ? 'on' : ''}" style="--c:${c || 'var(--fill-2)'}" data-action="note-color:${n.id}|${i}" aria-label="Colour ${i ? i : 'none'}"></button>`).join('')}</span>
      <button class="icon-btn" data-action="note-export:${n.id}" aria-label="Download note" title="Download as .md">${ic('download')}</button>
      <button class="icon-btn ${n.pin ? 'on' : ''}" data-action="pin-note:${n.id}" aria-label="${n.pin ? 'Unpin' : 'Pin'} note" title="${n.pin ? 'Unpin' : 'Pin to top'}">${ic('pin')}</button>
      <button class="icon-btn danger" data-action="delete-note:${n.id}" aria-label="Delete note" title="Delete note">${ic('trash')}</button></div>
    <input type="text" id="noteTitle" class="ed-title" placeholder="Title" maxlength="120" value="${esc(n.title)}" aria-label="Note title">
    ${notesUI.preview ? `<div class="ed-preview md" id="noteBody">${md(n.body)}</div>` : `<textarea id="noteBody" class="ed-body" placeholder="Start writing…  (supports # headings, **bold**, - lists, - [ ] checklists)" aria-label="Note body">${esc(n.body)}</textarea>`}
    <div class="ed-foot" id="noteStats"></div>`;
  updateNoteStats(n);
}
function updateNoteStats(n) {
  const el = $('#noteStats'); if (!el) return;
  const words = (n.body.trim().match(/\S+/g) || []).length;
  el.textContent = `${words} word${words === 1 ? '' : 's'} · ${n.body.length} characters`;
}
function newNote(tpl) {
  const n = { id: uid(), title: (tpl && tpl.title) || '', body: (tpl && tpl.body) || '', updated: Date.now() };
  state.notes.push(n); notesUI.id = n.id; notesUI.open = true; save();
  if (current === 'notes') {
    $('#notes').classList.add('show-editor'); drawNoteList(); drawEditor();
    const t = $('#noteTitle'); if (t) t.focus();
  } else go('notes');
}
function deleteNote(id) {
  const i = state.notes.findIndex(n => n.id === id); if (i < 0) return;
  const [removed] = state.notes.splice(i, 1);
  notesUI.id = null; notesUI.open = false; save(); rerender();
  toast({ title: 'Note deleted', msg: removed.title || 'Untitled', icon: '🗑️', action: { label: 'Undo', fn: () => { state.notes.splice(i, 0, removed); save(); if (current === 'notes') rerender(); } } });
}

/* ---------- Timer view ---------- */
function renderTimer(el) {
  const open = sortTasks(state.tasks.filter(t => !t.done));
  if (T.taskId && !open.find(t => t.id === T.taskId)) T.taskId = '';
  const today = state.sessions.filter(s => s.date === todayStr()).sort((a, b) => b.ts - a.ts).slice(0, 6);
  const todayMin = minutesOn(todayStr());
  el.innerHTML = `
    <div class="page-head rise"><div><h2>Focus Timer</h2><p class="sub">Work in focused sprints, then recharge. Press <kbd>Space</kbd> to start or pause.</p></div></div>
    <div class="timer-wrap">
      <div class="card timer-card rise" id="timerCard">
        <div class="seg" id="modes" role="tablist">
          <button role="tab" data-action="mode:focus">Focus</button><button role="tab" data-action="mode:short">Short Break</button><button role="tab" data-action="mode:long">Long Break</button></div>
        <div class="ring">
          <svg viewBox="0 0 300 300"><defs><linearGradient id="gTimer" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--accent)"/><stop offset="1" style="stop-color:var(--accent-2)"/></linearGradient></defs>
            <circle class="ring-bg" cx="150" cy="150" r="130"/>
            <circle class="ring-fg" id="ringProg" cx="150" cy="150" r="130" stroke="url(#gTimer)" style="stroke-dashoffset:0"/></svg>
          <div class="ring-center"><div class="time" id="timeText" role="timer">25:00</div><div class="mode-label" id="modeLabel">Focus</div></div>
        </div>
        <div class="controls">
          <button class="round" data-action="timer-reset" aria-label="Reset timer" title="Reset">${ic('reset')}</button>
          <button class="round big" id="playBtn" data-action="timer-toggle" aria-label="Start timer">${ic('play')}</button>
          <button class="round" data-action="timer-skip" aria-label="Skip to next phase" title="Skip">${ic('skip')}</button>
        </div>
        <button class="btn sm fm-open" data-action="focus-mode">${ic('target')} Focus mode</button>
        <div class="cycle-dots" id="cycleDots" aria-hidden="true"></div>
        <label class="field"><span>Working on</span><select id="timerTask"><option value="">No task selected</option>
          ${open.map(t => `<option value="${t.id}" ${t.id === T.taskId ? 'selected' : ''}>${esc(t.title)}</option>`).join('')}</select></label>
        <label class="field"><span>Focus sound</span><select id="ambientSel" aria-label="Focus sound">
          ${[['off', 'Off'], ['brown', 'Brown noise'], ['white', 'White noise'], ['rain', 'Rain']].map(([v, l]) => `<option value="${v}" ${(state.settings.ambient || 'off') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      </div>
      <div style="display:flex;flex-direction:column;gap:16px">
        <div class="card rise"><div class="card-title"><h3>Today</h3><span class="sub" style="margin:0;font-size:13px">${fmtMin(todayMin)} focused</span></div>
          ${today.length ? today.map(s => { const t = byId(s.taskId); return `<div class="sess"><div class="sess-ico">${ic('timer')}</div><div><b>${t ? esc(t.title) : 'Focus session'}</b><small>${fmtTime(s.ts)}</small></div><span class="sess-min">${s.minutes}m</span></div>`; }).join('') : '<p class="sub" style="margin:0">No sessions yet today. Your completed sprints will show up here.</p>'}</div>
        <div class="card rise"><div class="card-title"><h3>Tips</h3></div><ul class="tips">
          <li>Pick one task and silence notifications.</li><li>After ${state.settings.until} focus sessions, take a long break.</li><li>Tweak session lengths in Settings.</li></ul></div>
      </div>
    </div>`;
}

/* ---------- Achievements ---------- */
/* ---------- Settings ---------- */
function renderSettingsBase(el) {
  const s = state.settings;
  const num = (key, label, hint, unit) => `<div class="row"><label for="s-${key}">${label}${hint ? `<small>${hint}</small>` : ''}</label><div class="num"><input type="number" id="s-${key}" data-set="${key}" min="${LIMITS[key][0]}" max="${LIMITS[key][1]}" value="${s[key]}" inputmode="numeric"> ${unit}</div></div>`;
  const swatch = { blue: ['#0a84ff', '#5e5ce6'], purple: ['#bf5af2', '#5e5ce6'], pink: ['#ff375f', '#ff9f0a'], orange: ['#ff9f0a', '#ff453a'], green: ['#30d158', '#00b8a9'] };
  const mod = isMac ? '⌘' : 'Ctrl';
  el.innerHTML = `<div class="page-head rise"><div><h2>Settings</h2><p class="sub">Make StudyFlow yours. Everything is saved on this device.</p></div></div>
  <div class="settings">
    ${accountSection()}<section class="rise"><h4>Profile</h4><div class="card group"><div class="row"><label for="setName">Your name<small>Used in your dashboard greeting</small></label><input type="text" id="setName" value="${esc(s.name)}" placeholder="Optional" maxlength="40" autocomplete="off"></div></div></section>
    <section class="rise"><h4>Appearance</h4><div class="card group">
      <div class="row"><span class="lbl">Theme</span><div class="seg">${['auto', 'light', 'dark'].map(t => `<button class="${s.theme === t ? 'on' : ''}" data-action="set-theme:${t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div></div>
      <div class="row"><span class="lbl">Accent colour</span><div class="swatches">${Object.keys(swatch).map(k => `<button class="swatch ${s.accent === k ? 'on' : ''}" style="--c1:${swatch[k][0]};--c2:${swatch[k][1]}" data-action="set-accent:${k}" aria-label="${k}" title="${k}"></button>`).join('')}</div></div></div></section>
    <section class="rise"><h4>Focus timer</h4><div class="card group">
      ${num('focus', 'Focus session', '', 'min')}${num('short', 'Short break', '', 'min')}${num('long', 'Long break', '', 'min')}
      ${num('until', 'Long break after', 'Number of focus sessions', 'sessions')}${num('goal', 'Daily study goal', '', 'min')}
      <div class="row"><label for="s-sound">Completion sound</label><label class="switch"><input type="checkbox" id="s-sound" data-set="sound" ${s.sound ? 'checked' : ''}><i></i></label></div>
      <div class="row"><label for="s-autoNext">Auto-start next phase<small>Roll straight into the break or the next focus session</small></label><label class="switch"><input type="checkbox" id="s-autoNext" data-set="autoNext" ${s.autoNext ? 'checked' : ''}><i></i></label></div></div></section>
    <section class="rise"><h4>Calendar</h4><div class="card group"><div class="row"><span class="lbl">Week starts on</span><div class="seg"><button class="${s.weekStart === 0 ? 'on' : ''}" data-action="set-week:0">Sunday</button><button class="${s.weekStart === 1 ? 'on' : ''}" data-action="set-week:1">Monday</button></div></div></div></section>
    <section class="rise"><h4>Data</h4><div class="card group">
      <div class="row"><span class="lbl">Backup<small>Export or import everything as a JSON file</small></span><div class="btn-row"><button class="btn sm" data-action="export">Export</button><button class="btn sm" data-action="import">Import</button></div></div>
      <div class="row"><span class="lbl">Backup as text<small>Copy &amp; paste — works even where downloads are blocked</small></span><button class="btn sm" data-action="text-backup">Copy / restore</button></div>
      <div class="row"><span class="lbl">Spreadsheet<small>Download as CSV for Excel or Sheets</small></span><div class="btn-row"><button class="btn sm" data-action="csv:tasks">Tasks</button><button class="btn sm" data-action="csv:grades">Grades</button><button class="btn sm" data-action="csv:sessions">Focus</button></div></div>
      <div class="row"><span class="lbl">Sample data<small>Reload the demo tasks, notes and stats</small></span><button class="btn sm" data-action="load-sample">Load sample</button></div>
      <div class="row"><span class="lbl">Erase everything<small>Deletes all tasks, notes and progress</small></span><button class="btn danger sm" data-action="reset-data">Erase all data</button></div></div></section>
    <section class="rise"><h4>Keyboard shortcuts</h4><div class="card group"><div class="sc-list">${shortcutRows(mod)}</div></div></section>
    <p class="about rise">StudyFlow · made for focused minds</p>
  </div>`;
}
function shortcutRows(mod) {
  const rows = [['Search', `<kbd>${mod}</kbd><kbd>K</kbd>`], ['Search (alternative)', '<kbd>/</kbd>'], ['New task / note', '<kbd>N</kbd>'], ['Go to page', '<kbd>1</kbd>–<kbd>9</kbd>'],
    ['Start / pause timer', '<kbd>Space</kbd>'], ['Flip card · rate (Flashcards)', '<kbd>Space</kbd><kbd>1</kbd>–<kbd>4</kbd>'], ['Toggle light / dark', '<kbd>D</kbd>'], ['Change calendar month', '<kbd>←</kbd><kbd>→</kbd>'], ['Show shortcuts', '<kbd>?</kbd>'], ['Close dialog / search', '<kbd>Esc</kbd>']];
  return rows.map(([a, b]) => `<span>${a}</span><div>${b}</div>`).join('');
}
function showShortcuts() {
  openModal(`<div class="sheet" role="dialog" aria-label="Keyboard shortcuts"><header><h3>Keyboard shortcuts</h3><button class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header><div class="sc-list">${shortcutRows(isMac ? '⌘' : 'Ctrl')}</div></div>`);
}

/* ==========================================================================
   7. Data actions
   ========================================================================== */
function csvDownload(name, rows) {
  const cell = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const blob = new Blob(['\ufeff' + rows.map(r => r.map(cell).join(',')).join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `studyflow-${name}-${todayStr()}.csv`;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast({ title: 'Spreadsheet exported', msg: `${name}.csv saved to your downloads.` });
}
function exportCsv(kind) {
  if (kind === 'tasks') csvDownload('tasks', [['Title', 'Subject', 'Priority', 'Due', 'Done', 'Repeat', 'Subtasks done', 'Subtasks', 'Notes'], ...state.tasks.map(t => [t.title, t.subject, t.priority, t.due, t.done ? 'yes' : 'no', t.repeat || '', (t.subs || []).filter(s => s.done).length, (t.subs || []).length, t.notes])]);
  else if (kind === 'grades') csvDownload('grades', [['Subject', 'Title', 'Date', 'Score', 'Out of', 'Percent', 'Weight'], ...state.grades.map(g => [g.subject, g.title, g.date, g.score, g.max, (g.score / g.max * 100).toFixed(1), g.weight || 1])]);
  else if (kind === 'sessions') csvDownload('focus-sessions', [['Date', 'Minutes'], ...state.sessions.map(s => [s.date, s.minutes])]);
}
function exportData() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `studyflow-backup-${todayStr()}.json`;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  state.meta.lastBackup = Date.now(); save();
  toast({ title: 'Backup exported', msg: 'Saved to your downloads.', icon: '💾' });
}
function importData(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      if (!parsed || !Array.isArray(parsed.tasks)) throw new Error('Not a StudyFlow backup');
      state = normalize(parsed); flush(); applyTheme(); timerSetMode('focus'); updateChrome(); rerender();
      toast({ title: 'Backup imported', msg: `${state.tasks.length} tasks · ${state.notes.length} notes`, icon: '📥' });
    } catch (err) { toast({ title: 'Import failed', msg: 'That file doesn’t look like a StudyFlow backup.', icon: '⚠️' }); }
    $('#importFile').value = '';
  };
  reader.readAsText(file);
}
function replaceState(next, message) {
  state = next; rebuildAch(); renderNav(); checkAchievements(true); flush(); applyTheme(); timerSetMode('focus'); T.cycle = 0; T.taskId = '';
  notesUI.id = null; notesUI.open = false; updateChrome(); rerender();
  toast({ title: message, icon: '✅' });
}

/* ==========================================================================
   8. Search
   ========================================================================== */
const searchEl = $('#search'), resultsEl = $('#results');
let sItems = [], sIdx = -1;

function runSearch() {
  const q = searchEl.value.trim().toLowerCase();
  const has = (...f) => f.some(x => String(x || '').toLowerCase().includes(q));
  const items = [];
  if (q) {
    sortTasks(state.tasks).filter(t => has(t.title, t.subject, t.notes)).slice(0, 6).forEach(t =>
      items.push({ type: 'task', id: t.id, icon: 'check', title: t.title, sub: `${t.done ? 'Completed' : 'Task'}${t.subject ? ' · ' + t.subject : ''}${t.due ? ' · ' + fmtDate(parseYmd(t.due), { month: 'short', day: 'numeric' }) : ''}` }));
    sortedNotes().filter(n => has(n.title, n.body)).slice(0, 5).forEach(n =>
      items.push({ type: 'note', id: n.id, icon: 'note', title: n.title.trim() || 'New Note', sub: (n.body.trim().split('\n')[0] || 'Note').slice(0, 70) }));
    state.decks.forEach(dk => dk.cards.filter(c => has(c.front, c.back)).slice(0, 3).forEach(c =>
      items.push({ type: 'card', id: dk.id, icon: 'cards', title: c.front, sub: 'Flashcard · ' + dk.name })));
    state.exams.filter(x => has(x.title, x.subject, x.notes)).slice(0, 3).forEach(x =>
      items.push({ type: 'exam', id: x.id, icon: 'exam', title: x.title, sub: 'Exam · ' + fmtDate(parseYmd(x.date), { month: 'short', day: 'numeric' }) }));
  }
  VIEW_ORDER.filter(v => !q || VIEWS[v].title.toLowerCase().includes(q)).forEach(v =>
    items.push({ type: 'view', id: v, icon: VIEWS[v].icon, title: VIEWS[v].title, sub: 'Go to page' }));
  sItems = items; sIdx = items.length && q ? 0 : -1;
  drawResults(q);
}
function drawResults(q) {
  const groups = { task: 'Tasks', note: 'Notes', card: 'Flashcards', exam: 'Exams', view: q ? 'Pages' : 'Jump to' };
  let html = '', last = '';
  sItems.forEach((it, i) => {
    if (it.type !== last) { html += `<div class="res-group">${groups[it.type]}</div>`; last = it.type; }
    html += `<button class="res ${i === sIdx ? 'sel' : ''}" role="option" data-action="search-pick:${i}"><span class="res-ico">${ic(it.icon)}</span><span class="res-txt"><span class="res-t">${esc(it.title)}</span><span class="res-s">${esc(it.sub)}</span></span></button>`;
  });
  if (q && !sItems.some(i => i.type !== 'view')) html = `<div class="res-empty">No tasks or notes match “${esc(searchEl.value.trim())}”</div>` + html;
  resultsEl.innerHTML = html; resultsEl.hidden = false;
  searchEl.setAttribute('aria-expanded', 'true');
}
function closeSearch() { resultsEl.hidden = true; searchEl.setAttribute('aria-expanded', 'false'); sIdx = -1; }
function focusSearch() { searchEl.focus(); searchEl.select(); runSearch(); }
function pickResult(i) {
  const it = sItems[i]; if (!it) return;
  closeSearch(); searchEl.value = ''; searchEl.blur();
  if (it.type === 'view') go(it.id);
  else if (it.type === 'task') openTaskModal(it.id);
  else if (it.type === 'card') { cardsUI.deck = it.id; cardsUI.studying = false; showCards(); }
  else if (it.type === 'exam') go('exams');
  else { notesUI.id = it.id; notesUI.open = true; if (current === 'notes') { rerender(); } else go('notes'); }
}
searchEl.addEventListener('input', runSearch);
searchEl.addEventListener('focus', runSearch);
searchEl.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault(); if (!sItems.length) return;
    sIdx = (sIdx + (e.key === 'ArrowDown' ? 1 : -1) + sItems.length) % sItems.length;
    $$('.res', resultsEl).forEach((r, i) => r.classList.toggle('sel', i === sIdx));
    const sel = $('.res.sel', resultsEl); if (sel && sel.scrollIntoView) sel.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter') { e.preventDefault(); pickResult(sIdx >= 0 ? sIdx : 0); }
  else if (e.key === 'Escape') { e.stopPropagation(); closeSearch(); searchEl.blur(); }
});
document.addEventListener('pointerdown', e => { if (!e.target.closest('.search')) closeSearch(); });

/* ==========================================================================
   9. Actions, events & shortcuts
   ========================================================================== */
const actions = {
  go: name => go(name),
  'focus-now': () => { go('timer'); if (!T.running) setTimeout(timerToggle, 350); },
  'new-task': () => openTaskModal(),
  toggle: (id, el) => toggleTask(id, el),
  edit: id => openTaskModal(id),
  'delete-task': id => deleteTask(id),
  'focus-task': id => { T.taskId = id; if (T.mode !== 'focus' && !T.running) timerSetMode('focus'); go('timer'); },
  tfilter: key => { tasksUI.filter = key; drawTasks(); },
  tagfilter: g => { tasksUI.tag = g || ''; drawTasks(); },
  'close-modal': () => closeModal(),
  'cal-prev': () => shiftMonth(-1),
  'cal-next': () => shiftMonth(1),
  'cal-today': () => { const n = new Date(); cal.y = n.getFullYear(); cal.m = n.getMonth(); cal.sel = todayStr(); drawCal(); },
  'cal-sel': ds => { cal.sel = ds; const d = parseYmd(ds); if (d.getMonth() !== cal.m) { cal.m = d.getMonth(); cal.y = d.getFullYear(); drawCal(); } else { $$('.day').forEach(b => b.classList.toggle('sel', b.dataset.date === ds)); drawCalSide(); } },
  'cal-add': () => openTaskModal(null, { due: cal.sel }),
  'new-note': () => newNote(),
  'open-note': id => { notesUI.id = id; notesUI.open = true; $('#notes').classList.add('show-editor'); drawNoteList(); drawEditor(); },
  'note-back': () => { notesUI.open = false; $('#notes').classList.remove('show-editor'); },
  'delete-note': id => deleteNote(id),
  'note-preview': () => { notesUI.preview = !notesUI.preview; drawEditor(); },
  csv: k => exportCsv(k),
  'pin-note': id => { const n = state.notes.find(x => x.id === id); if (!n) return; n.pin = !n.pin; save(); drawNoteList(); drawEditor(); },
  'note-color': arg => { const [id, i] = arg.split('|'), n = state.notes.find(x => x.id === id); if (!n) return; n.color = +i; save(); drawNoteList(); drawEditor(); },
  mode: m => timerSetMode(m),
  'timer-toggle': () => timerToggle(),
  'timer-reset': () => { timerSetMode(T.mode); },
  'timer-skip': () => timerSetMode(T.mode === 'focus' ? nextAfterFocus() : 'focus'),
  'set-theme': t => { state.settings.theme = t; save(); applyTheme(); rerender(); },
  'set-accent': a => { state.settings.accent = a; save(); applyTheme(); rerender(); },
  'set-week': w => { state.settings.weekStart = +w; save(); rerender(); },
  export: () => exportData(),
  import: () => $('#importFile').click(),
  'load-sample': () => confirmDialog({ title: 'Load sample data?', msg: 'This replaces your current tasks, notes and progress with demo content.', ok: 'Load sample' }, () => replaceState(sample(), 'Sample data loaded')),
  'reset-data': () => confirmDialog({ title: 'Erase all data?', msg: 'All tasks, notes, sessions and achievements will be permanently deleted. This can’t be undone.', ok: 'Erase everything', danger: true }, () => replaceState(blank(), 'All data erased')),
  'new-deck': () => openDeckModal(),
  'edit-deck': id => openDeckModal(id),
  'delete-deck': id => deleteDeck(id),
  'open-deck': id => { cardsUI.deck = id; rerender(); },
  'close-deck': () => { cardsUI.deck = null; rerender(); },
  study: id => { if (startStudy(id)) showCards(); },
  'study-all': () => { if (startStudy('all')) showCards(); },
  flip: () => flipCard(),
  rate: q => { if (cardsUI.flipped) rateCard(+q); },
  'exit-study': () => exitStudy(),
  'edit-card': arg => { const [d, c] = arg.split(':'); openCardModal(d, c); },
  'delete-card': arg => { const [d, c] = arg.split(':'); deleteCard(d, c); },
  'new-exam': () => openExamModal(),
  'edit-exam': id => openExamModal(id),
  'delete-exam': id => deleteExam(id),
  'edit-profile': () => openProfileModal(),
  'change-password': () => openPasswordModal(),
  'sign-out': () => confirmDialog({ title: 'Sign out?', msg: 'Your data stays saved on this device. Sign back in any time.', ok: 'Sign out' }, signOut),
  'delete-account': () => openDeleteModal(),
  'go-signin': () => { sessionSet('studyflow.authtab', 'signin'); endSession(); reloadApp(); },
  'go-signup': () => { sessionSet('studyflow.authtab', 'signup'); endSession(); reloadApp(); },
  'search-pick': i => pickResult(+i)
};

document.addEventListener('click', e => {
  const t = e.target.closest('[data-action]'); if (!t) return;
  const sep = t.dataset.action.indexOf(':');
  const name = sep < 0 ? t.dataset.action : t.dataset.action.slice(0, sep);
  const arg = sep < 0 ? undefined : t.dataset.action.slice(sep + 1);
  if (actions[name]) { e.preventDefault(); actions[name](arg, t, e); }
});
$('#nav').addEventListener('click', e => { const b = e.target.closest('[data-view]'); if (b) go(b.dataset.view); });
$('#addBtn').addEventListener('click', addForView);
$('#themeBtn').addEventListener('click', toggleTheme);
modalRoot().addEventListener('pointerdown', e => { if (e.target === modalRoot()) closeModal(); });
document.addEventListener('dblclick', e => { const d = e.target.closest('.day'); if (d && d.dataset.date) openTaskModal(null, { due: d.dataset.date }); });

document.addEventListener('submit', e => {
  if (e.target.id === 'taskForm') { e.preventDefault(); saveTaskForm(e.target); }
  else if (e.target.id === 'deckForm') { e.preventDefault(); saveDeckForm(e.target); }
  else if (e.target.id === 'cardForm') { e.preventDefault(); saveCardForm(e.target); }
  else if (e.target.id === 'cardAdd') { e.preventDefault(); addQuickCard(e.target); }
  else if (e.target.id === 'examForm') { e.preventDefault(); saveExamForm(e.target); }
  else if (e.target.id === 'profileForm') { e.preventDefault(); saveProfile(e.target); }
  else if (e.target.id === 'pwForm') { e.preventDefault(); savePassword(e.target); }
  else if (e.target.id === 'delForm') { e.preventDefault(); deleteAccount(e.target); }
  else if (e.target.id === 'quickAdd') {
    e.preventDefault();
    const raw = $('#qaTitle').value.trim(); if (!raw) { $('#qaTitle').focus(); return; }
    const q = parseQuick(raw), title = q.title || raw;
    state.tasks.push({ id: uid(), title, subject: q.subject, priority: q.priority || $('#qaPri').value, due: q.due || $('#qaDue').value, est: q.est, tags: q.tags, notes: '', done: false, doneAt: null, created: Date.now(), focus: 0 });
    save(); $('#qaTitle').value = ''; if (tasksUI.filter === 'completed') tasksUI.filter = 'all'; drawTasks(); $('#qaTitle').focus();
  }
});

document.addEventListener('input', e => {
  const id = e.target.id;
  if (id === 'noteTitle' || id === 'noteBody') {
    const n = state.notes.find(x => x.id === notesUI.id); if (!n) return;
    if (id === 'noteTitle') n.title = e.target.value; else n.body = e.target.value;
    n.updated = Date.now(); save(); drawNoteList(); updateNoteStats(n);
    const d = $('#noteDate'); if (d) d.textContent = 'Edited just now';
    checkAchievements();
  } else if (id === 'setName') { state.settings.name = e.target.value; save(); }
});

document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset && el.dataset.set) {
    const k = el.dataset.set;
    if (el.type === 'checkbox') state.settings[k] = el.checked;
    else {
      let v = parseInt(el.value, 10); if (Number.isNaN(v)) v = DEFAULT_SETTINGS[k];
      v = clamp(v, LIMITS[k][0], LIMITS[k][1]); el.value = v; state.settings[k] = v;
    }
    save();
    if (['focus', 'short', 'long'].includes(k) && !T.running && T.remaining === T.total) timerSetMode(T.mode);
    if (k === 'until') updateTimerUI();
  } else if (el.id === 'ambientSel') { state.settings.ambient = el.value; save(); syncAmbient(); }
  else if (el.id === 'timerTask') T.taskId = el.value;
  else if (el.id === 'taskSort') { tasksUI.sort = el.value; drawTasks(); }
  else if (el.id === 'importFile') importData(el.files[0]);
});

document.addEventListener('keydown', e => {
  if (!KEY) return;
  const tag = (e.target.tagName || '').toUpperCase();
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable;
  const mod = e.metaKey || e.ctrlKey;

  if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); if (modalOpen()) closeModal(); focusSearch(); return; }
  if (e.key === 'Escape') { if (modalOpen()) closeModal(); else if (!resultsEl.hidden) closeSearch(); else if (current === 'cards' && cardsUI.studying) exitStudy(); return; }
  if (modalOpen()) {
    if (mod && e.key === 'Enter') { const f = $('#taskForm'); if (f) { e.preventDefault(); saveTaskForm(f); } }
    return;
  }
  if (typing || mod || e.altKey) return;

  if (current === 'cards' && cardsUI.studying) {
    if (e.key === ' ') { e.preventDefault(); flipCard(); return; }
    if (/^[1-4]$/.test(e.key)) { if (cardsUI.flipped) rateCard(+e.key - 1); return; }
  }

  switch (e.key) {
    case '/': e.preventDefault(); focusSearch(); break;
    case '?': e.preventDefault(); openShortcuts(); break;
    case 'c': case 'C': e.preventDefault(); openCapture(); break;
    case 'n': case 'N': e.preventDefault(); addForView(); break;
    case 'd': case 'D': toggleTheme(); break;
    case '?': e.preventDefault(); showShortcuts(); break;
    case ' ': if (current === 'timer' && tag !== 'BUTTON') { e.preventDefault(); timerToggle(); } break;
    case 'ArrowLeft': if (current === 'calendar') { e.preventDefault(); shiftMonth(-1); } break;
    case 'ArrowRight': if (current === 'calendar') { e.preventDefault(); shiftMonth(1); } break;
    default: if (/^[1-9]$/.test(e.key)) { const v = visibleNav()[+e.key - 1]; if (v) go(v); }
  }
});

darkMQ.addEventListener && darkMQ.addEventListener('change', () => { if (state.settings.theme === 'auto') applyTheme(); });
window.addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); else if (T.running) tick(); });
window.addEventListener('storage', e => { if (e.key === KEY && e.newValue) { try { state = normalize(JSON.parse(e.newValue)); applyTheme(); updateChrome(); if (!['notes', 'timer'].includes(current)) rerender(); } catch (err) { /* ignore */ } } });

/* ==========================================================================
   9a. Flashcards, exams, activity heatmap, focus sounds
   ========================================================================== */
const DECK_COLORS = ['#0a84ff', '#bf5af2', '#ff375f', '#ff9f0a', '#30d158', '#40c8e0'];
const safeColor = c => (/^#[0-9a-f]{6}$/i.test(String(c)) ? c : DECK_COLORS[0]);
const cardsUI = { deck: null, studying: false, queue: [], flipped: false, total: 0, done: 0, reverse: false };
const deckById = id => state.decks.find(d => d.id === id);
const newCard = (front, back, due = todayStr()) => ({ id: uid(), front, back, due, interval: 0, ease: 2.5, reps: 0, lapses: 0, created: Date.now() });
const isDue = c => c.due <= todayStr();
const deckDue = d => d.cards.filter(isDue).length;
const totalDue = () => state.decks.reduce((a, d) => a + deckDue(d), 0);
const totalCards = () => state.decks.reduce((a, d) => a + d.cards.length, 0);
const daysUntil = ds => Math.round((parseYmd(ds) - parseYmd(todayStr())) / 864e5);
const examColor = n => (n < 0 ? 'var(--text-3)' : n <= 3 ? 'var(--red)' : n <= 7 ? 'var(--orange)' : 'var(--accent)');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/* ---------- Spaced repetition (SM-2 style) ---------- */
// q: 0 = Again, 1 = Hard, 2 = Good, 3 = Easy
function schedule(card, q) {
  const c = { ...card };
  if (q === 0) { c.lapses++; c.reps = 0; c.interval = 0; c.ease = Math.max(1.3, c.ease - 0.2); }
  else if (q === 1) { c.interval = Math.max(1, Math.round((c.interval || 1) * 1.2)); c.ease = Math.max(1.3, c.ease - 0.15); c.reps++; }
  else if (q === 2) { c.interval = c.reps === 0 ? 1 : c.reps === 1 ? 3 : Math.round(c.interval * c.ease); c.reps++; }
  else { c.interval = Math.max(c.reps === 0 ? 3 : 4, Math.round(Math.max(c.interval, 1) * c.ease * 1.3)); c.ease += 0.15; c.reps++; }
  c.due = q === 0 ? todayStr() : ymd(addDays(new Date(), c.interval));
  return c;
}
function fmtInterval(d) {
  if (d < 7) return `${d}d`;
  if (d < 30) return `${Math.round(d / 7)}w`;
  if (d < 365) return `${Math.round(d / 30)}mo`;
  return `${(d / 365).toFixed(1)}y`;
}
const findQ = h => { const deck = deckById(h.d), card = deck && deck.cards.find(c => c.id === h.c); return card ? { deck, card } : null; };

function startStudy(which) {
  const decks = which === 'all' ? state.decks : state.decks.filter(d => d.id === which);
  const q = [];
  decks.forEach(d => d.cards.filter(isDue).forEach(c => q.push({ d: d.id, c: c.id })));
  for (let i = q.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [q[i], q[j]] = [q[j], q[i]]; }
  if (!q.length) { toast({ title: 'Nothing due', msg: 'Come back later — or add more cards.', icon: '✅' }); return 0; }
  Object.assign(cardsUI, { studying: true, queue: q, flipped: false, total: q.length, done: 0 });
  return q.length;
}
const showCards = () => (current === 'cards' ? rerender() : go('cards'));
function flipCard() {
  cardsUI.flipped = !cardsUI.flipped;
  const f = $('#flash'), r = $('#rate');
  if (f) f.classList.toggle('flipped', cardsUI.flipped);
  if (r) r.classList.toggle('show', cardsUI.flipped);
}
function rateCard(q) {
  const head = cardsUI.queue[0]; if (!head) return;
  const hit = findQ(head);
  cardsUI.queue.shift();
  if (hit) {
    const i = hit.deck.cards.findIndex(c => c.id === hit.card.id);
    hit.deck.cards[i] = schedule(hit.card, q);
    state.meta.reviews = (state.meta.reviews || 0) + 1;
    if (q === 0) cardsUI.queue.push(head); else cardsUI.done++;
  }
  cardsUI.flipped = false;
  save();
  if (!cardsUI.queue.length) { cardsUI.studying = false; toast({ title: 'Session complete', msg: `${plural(cardsUI.done, 'card')} reviewed`, icon: '🎉' }); }
  checkAchievements();
  rerender();
}
function exitStudy() { cardsUI.studying = false; cardsUI.flipped = false; rerender(); }

/* ---------- Flashcards views ---------- */
function renderCards(el) {
  if (cardsUI.studying) {
    while (cardsUI.queue.length && !findQ(cardsUI.queue[0])) cardsUI.queue.shift();
    if (cardsUI.queue.length) return renderStudy(el);
    cardsUI.studying = false;
  }
  const deck = cardsUI.deck && deckById(cardsUI.deck);
  if (deck) return renderDeck(el, deck);
  cardsUI.deck = null;
  const due = totalDue();
  el.innerHTML = `<div class="page-head rise"><div><h2>Flashcards</h2><p class="sub">${due ? `${plural(due, 'card')} due for review today` : totalCards() ? 'You’re all caught up — nice work.' : 'Make a deck and let spaced repetition do the remembering.'}</p></div>
    <div class="head-actions">${due ? `<button class="btn primary" data-action="study-all">${ic('play')} Study ${due} due</button>` : ''}<button class="btn" data-action="new-deck">${ic('plus')} New Deck</button></div></div>
    ${state.decks.length ? `<div class="deck-grid">${state.decks.map(deckCard).join('')}</div>`
      : `<div class="card rise"><div class="empty">${ic('cards')}<h4>No decks yet</h4><p>Create a deck, add cards, and review them on a schedule.</p><button class="btn primary" data-action="new-deck">New Deck</button></div></div>`}`;
}
function deckCard(d) {
  const due = deckDue(d), mastered = d.cards.filter(c => c.interval >= 21).length;
  const pct = d.cards.length ? Math.round(mastered / d.cards.length * 100) : 0;
  return `<div class="card deck lift rise" style="--dc:${safeColor(d.color)}">
    <div class="deck-top"><span class="deck-ico">${ic('cards')}</span><div class="deck-name"><h3>${esc(d.name)}</h3><span>${plural(d.cards.length, 'card')}${due ? ` · <b>${due} due</b>` : ''}</span></div></div>
    <div><div class="progress"><i style="--w:${pct}%"></i></div><div class="deck-mastery">${pct}% mastered</div></div>
    <div class="deck-actions"><button class="btn primary sm" data-action="study:${d.id}" ${due ? '' : 'disabled'}>Study</button><button class="btn sm" data-action="open-deck:${d.id}">Manage</button></div></div>`;
}
function cardRow(d, c) {
  const n = daysUntil(c.due);
  return `<li class="task">
    <button class="task-body" data-action="edit-card:${d.id}:${c.id}"><span class="task-title">${esc(c.front)}</span>
      <span class="task-meta"><span class="chip-due">${esc(c.back.length > 70 ? c.back.slice(0, 70) + '…' : c.back)}</span><span class="chip-s">${n <= 0 ? 'Due now' : 'in ' + fmtInterval(n)}</span></span></button>
    <span class="task-actions"><button class="icon-btn danger" data-action="delete-card:${d.id}:${c.id}" aria-label="Delete card" title="Delete">${ic('trash')}</button></span></li>`;
}
function renderDeck(el, d) {
  const due = deckDue(d);
  el.innerHTML = `<div class="page-head rise"><div><button class="link" data-action="close-deck">‹ All decks</button><h2 style="margin-top:6px">${esc(d.name)}</h2><p class="sub">${plural(d.cards.length, 'card')} · ${due} due</p></div>
    <div class="head-actions">${due ? `<button class="btn primary" data-action="study:${d.id}">${ic('play')} Study ${due}</button>` : ''}<button class="btn" data-action="import-cards:${d.id}">Import</button>${d.cards.length ? `<button class="btn" data-action="export-deck:${d.id}">Export</button>` : ''}<button class="btn" data-action="edit-deck:${d.id}">Rename</button><button class="btn danger" data-action="delete-deck:${d.id}">Delete</button></div></div>
    <form class="card quick-add rise" id="cardAdd" data-deck="${d.id}" autocomplete="off">
      <span style="color:var(--accent);display:grid">${ic('plus')}</span>
      <input type="text" id="caFront" placeholder="Front — question or term" aria-label="Card front" maxlength="300">
      <input type="text" id="caBack" placeholder="Back — answer" aria-label="Card back" maxlength="600">
      <button class="btn primary" type="submit">Add</button></form>
    <div class="card list rise">${d.cards.length ? `<ul>${d.cards.map(c => cardRow(d, c)).join('')}</ul>` : `<div class="empty">${ic('cards')}<h4>No cards yet</h4><p>Type a question and its answer above, then press Add.</p></div>`}</div>`;
}
function renderStudy(el) {
  const head = cardsUI.queue[0], { deck, card } = findQ(head);
  const pct = cardsUI.total ? Math.round(cardsUI.done / cardsUI.total * 100) : 0;
  const labels = ['Again', 'Hard', 'Good', 'Easy'];
  el.innerHTML = `<div class="study">
    <div class="study-top rise"><button class="btn sm" data-action="exit-study">${ic('x')} End session</button><button class="btn sm ${cardsUI.reverse ? 'primary' : ''}" data-action="flip-dir" aria-pressed="${cardsUI.reverse}" title="Show the answer first">${ic('repeat')} Reverse</button><div class="progress"><i style="--w:${pct}%"></i></div><span class="sub" style="margin:0">${cardsUI.done} / ${cardsUI.total}</span></div>
    <div class="flash rise ${cardsUI.flipped ? 'flipped' : ''}" id="flash" data-action="flip" role="button" tabindex="0" aria-label="Flip card" style="--dc:${safeColor(deck.color)}">
      <div class="flash-in">
        <div class="face front"><small>${esc(deck.name)} · ${cardsUI.reverse ? 'Answer' : 'Question'}</small><span>${esc(cardsUI.reverse ? card.back : card.front)}</span></div>
        <div class="face back"><small>${cardsUI.reverse ? 'Question' : 'Answer'}</small><span>${esc(cardsUI.reverse ? card.front : card.back)}</span></div>
      </div></div>
    <div class="rate ${cardsUI.flipped ? 'show' : ''}" id="rate">${labels.map((l, q) =>
      `<button class="r${q}" data-action="rate:${q}"><span>${l}</span><small>${q === 0 ? 'soon' : fmtInterval(schedule(card, q).interval)}</small></button>`).join('')}</div>
    <p class="study-hint">Click the card or press <kbd>Space</kbd> to flip · <kbd>1</kbd>–<kbd>4</kbd> to rate</p></div>`;
}

/* ---------- Deck & card dialogs ---------- */
function openDeckModal(id) {
  const d = id ? deckById(id) : null;
  const color = d ? safeColor(d.color) : DECK_COLORS[state.decks.length % DECK_COLORS.length];
  openModal(`<form class="sheet" id="deckForm" data-id="${d ? d.id : ''}" novalidate aria-label="${d ? 'Rename deck' : 'New deck'}">
    <header><h3>${d ? 'Edit Deck' : 'New Deck'}</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>
    <label class="field"><span>Name</span><input type="text" name="name" maxlength="60" value="${esc(d ? d.name : '')}" placeholder="e.g. Spanish Basics" autofocus autocomplete="off"></label>
    <div class="field"><span>Colour</span><div class="swatches">${DECK_COLORS.map(c => `<label class="swatch-opt"><input type="radio" name="color" value="${c}" ${c === color ? 'checked' : ''}><span class="swatch" style="--c1:${c};--c2:${c}"></span></label>`).join('')}</div></div>
    <footer><span class="spacer"></span><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn primary">${d ? 'Save' : 'Create Deck'}</button></footer></form>`);
}
function saveDeckForm(form) {
  const name = form.elements.name.value.trim();
  if (!name) { form.elements.name.focus(); return; }
  const color = (form.elements.color && form.elements.color.value) || DECK_COLORS[0], id = form.dataset.id;
  if (id && deckById(id)) Object.assign(deckById(id), { name, color });
  else { const d = { id: uid(), name, color, cards: [] }; state.decks.push(d); cardsUI.deck = d.id; }
  save(); closeModal(); checkAchievements(); showCards();
}
function deleteDeck(id) {
  const d = deckById(id); if (!d) return;
  confirmDialog({ title: `Delete “${d.name}”?`, msg: `This removes the deck and its ${plural(d.cards.length, 'card')}.`, ok: 'Delete deck', danger: true }, () => {
    state.decks = state.decks.filter(x => x.id !== id);
    if (cardsUI.deck === id) cardsUI.deck = null;
    cardsUI.queue = cardsUI.queue.filter(h => h.d !== id);
    save(); rerender();
  });
}
function openCardModal(deckId, cardId) {
  const d = deckById(deckId); if (!d) return;
  const c = d.cards.find(x => x.id === cardId);
  openModal(`<form class="sheet" id="cardForm" data-deck="${d.id}" data-id="${c ? c.id : ''}" novalidate aria-label="Edit card">
    <header><h3>Edit Card</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>
    <label class="field"><span>Front</span><textarea name="front" maxlength="300" autofocus>${esc(c ? c.front : '')}</textarea></label>
    <label class="field"><span>Back</span><textarea name="back" maxlength="600">${esc(c ? c.back : '')}</textarea></label>
    <footer>${c ? `<button type="button" class="btn danger" data-action="delete-card:${d.id}:${c.id}">Delete</button>` : ''}<span class="spacer"></span><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn primary">Save</button></footer></form>`);
}
function saveCardForm(form) {
  const d = deckById(form.dataset.deck), front = form.elements.front.value.trim(), back = form.elements.back.value.trim();
  if (!d || !front || !back) { (!front ? form.elements.front : form.elements.back).focus(); return; }
  const c = d.cards.find(x => x.id === form.dataset.id);
  if (c) { c.front = front; c.back = back; } else d.cards.push(newCard(front, back));
  save(); closeModal(); checkAchievements(); rerender();
}
function addQuickCard(form) {
  const d = deckById(form.dataset.deck), f = $('#caFront'), b = $('#caBack');
  const front = f.value.trim(), back = b.value.trim();
  if (!d) return;
  if (!front) { f.focus(); return; }
  if (!back) { b.focus(); return; }
  d.cards.push(newCard(front, back));
  save(); checkAchievements(); rerender();
  const nf = $('#caFront'); if (nf) nf.focus();
}
function deleteCard(deckId, cardId) {
  const d = deckById(deckId); if (!d) return;
  const i = d.cards.findIndex(c => c.id === cardId); if (i < 0) return;
  const [removed] = d.cards.splice(i, 1);
  cardsUI.queue = cardsUI.queue.filter(h => h.c !== cardId);
  save(); closeModal(); rerender();
  toast({ title: 'Card deleted', msg: removed.front, icon: '🗑️', action: { label: 'Undo', fn: () => { d.cards.splice(i, 0, removed); save(); if (current === 'cards') rerender(); } } });
}

/* ---------- Exams ---------- */
function renderExams(el) {
  const list = state.exams.slice().sort((a, b) => a.date.localeCompare(b.date));
  const up = list.filter(x => daysUntil(x.date) >= 0), past = list.filter(x => daysUntil(x.date) < 0).reverse();
  const nextN = up.length ? daysUntil(up[0].date) : 0;
  el.innerHTML = `<div class="page-head rise"><div><h2>Exams</h2><p class="sub">${up.length ? `Next: ${esc(up[0].title)} ${nextN === 0 ? 'is today' : `in ${plural(nextN, 'day')}`}` : 'Add your exams and watch the countdown.'}</p></div>
    <div class="head-actions"><button class="btn primary" data-action="new-exam">${ic('plus')} New Exam</button></div></div>
    ${up.length ? `<div class="exam-list">${up.map(examCard).join('')}</div>` : `<div class="card rise"><div class="empty">${ic('exam')}<h4>No upcoming exams</h4><p>Add an exam date to start a countdown and plan your revision.</p><button class="btn primary" data-action="new-exam">New Exam</button></div></div>`}
    ${past.length ? `<h3 class="sec-h rise">Past</h3><div class="exam-list past">${past.map(examCard).join('')}</div>` : ''}`;
}
function examCard(x) {
  const n = daysUntil(x.date);
  return `<div class="card exam lift rise" style="--ec:${examColor(n)}">
    <div class="days"><b>${Math.abs(n)}</b><span>${n === 0 ? 'today' : n < 0 ? (Math.abs(n) === 1 ? 'day ago' : 'days ago') : (n === 1 ? 'day' : 'days')}</span></div>
    <div class="exam-body"><h3>${esc(x.title)}</h3>
      <div class="task-meta">${x.subject ? `<span class="chip-s">${esc(x.subject)}</span>` : ''}<span class="chip-due">${ic('calendar').replace('class="ic ', 'style="width:13px;height:13px" class="ic ')}${fmtDate(parseYmd(x.date), { weekday: 'long', month: 'long', day: 'numeric' })}</span></div>
      ${x.notes ? `<p class="exam-notes">${esc(x.notes)}</p>` : ''}</div>
    <div class="task-actions" style="opacity:1">${daysUntil(x.date) > 0 ? `<button class="icon-btn" data-action="plan-exam:${x.id}" aria-label="Plan revision" title="Plan revision">${ic('target')}</button>` : ''}<button class="icon-btn" data-action="edit-exam:${x.id}" aria-label="Edit exam" title="Edit">${ic('edit')}</button><button class="icon-btn danger" data-action="delete-exam:${x.id}" aria-label="Delete exam" title="Delete">${ic('trash')}</button></div></div>`;
}
function openExamModal(id) {
  const x = id ? state.exams.find(e => e.id === id) : null;
  const subjects = [...new Set(state.tasks.map(t => t.subject).filter(Boolean))];
  openModal(`<form class="sheet" id="examForm" data-id="${x ? x.id : ''}" novalidate aria-label="${x ? 'Edit exam' : 'New exam'}">
    <header><h3>${x ? 'Edit Exam' : 'New Exam'}</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>
    <label class="field"><span>Title</span><input type="text" name="title" maxlength="100" value="${esc(x ? x.title : '')}" placeholder="e.g. Physics midterm" autofocus autocomplete="off"></label>
    <div class="row2">
      <label class="field"><span>Subject</span><input type="text" name="subject" list="examSubjects" maxlength="40" value="${esc(x ? x.subject : '')}" autocomplete="off"></label>
      <label class="field"><span>Date</span><input type="date" name="date" value="${esc(x ? x.date : '')}"></label>
    </div>
    <datalist id="examSubjects">${subjects.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
    <label class="field"><span>Notes</span><textarea name="notes" placeholder="Topics, room, what to bring…">${esc(x ? x.notes : '')}</textarea></label>
    <p class="form-err" id="formErr" role="alert"></p>
    <footer>${x ? `<button type="button" class="btn danger" data-action="delete-exam:${x.id}">Delete</button>` : ''}<span class="spacer"></span><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn primary">${x ? 'Save' : 'Add Exam'}</button></footer></form>`);
}
function saveExamForm(form) {
  const v = n => form.elements[n].value.trim(), err = $('#formErr');
  if (!v('title')) { err.textContent = 'Give the exam a title.'; return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v('date'))) { err.textContent = 'Pick the exam date.'; return; }
  const data = { title: v('title'), subject: v('subject'), date: v('date'), notes: v('notes') };
  const x = state.exams.find(e => e.id === form.dataset.id);
  if (x) Object.assign(x, data); else state.exams.push({ id: uid(), ...data });
  save(); closeModal(); checkAchievements(); rerender();
}
function deleteExam(id) {
  const i = state.exams.findIndex(e => e.id === id); if (i < 0) return;
  const [removed] = state.exams.splice(i, 1);
  save(); closeModal(); rerender();
  toast({ title: 'Exam deleted', msg: removed.title, icon: '🗑️', action: { label: 'Undo', fn: () => { state.exams.splice(i, 0, removed); save(); rerender(); } } });
}

/* ---------- Dashboard extras ---------- */
function heatmapCard() {
  const ws = state.settings.weekStart, today = new Date(); today.setHours(0, 0, 0, 0);
  const weeks = 16, mins = sessionsByDay();
  const start = addDays(addDays(today, -((today.getDay() - ws + 7) % 7)), -(weeks - 1) * 7);
  let cells = '', total = 0, active = 0;
  for (let i = 0; i < weeks * 7; i++) {
    const d = addDays(start, i), m = mins[ymd(d)] || 0, future = d > today;
    if (m) { total += m; active++; }
    const lvl = m === 0 ? 0 : m < 30 ? 1 : m < 60 ? 2 : m < 120 ? 3 : 4;
    cells += `<i class="l${lvl}${future ? ' future' : ''}" title="${fmtDate(d, { month: 'short', day: 'numeric' })}: ${m} min"></i>`;
  }
  return `<div class="card rise span-7"><div class="card-title"><h3>Study activity</h3><span class="sub" style="margin:0;font-size:13px">${plural(active, 'active day')} · ${fmtMin(total)}</span></div>
    <div class="heat" style="--cols:${weeks}">${cells}</div>
    <div class="heat-legend"><span>Less</span><i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i><span>More</span></div></div>`;
}
function examsCard() {
  const up = state.exams.filter(x => daysUntil(x.date) >= 0).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 3);
  const rows = up.map(x => {
    const n = daysUntil(x.date);
    return `<div class="exam-mini" style="--ec:${examColor(n)}"><span class="days-mini"><b>${n}</b><small>${n === 1 ? 'day' : 'days'}</small></span>
      <div class="mt-body"><span class="mt-title">${esc(x.title)}</span><span class="mt-meta">${x.subject ? esc(x.subject) + ' · ' : ''}${fmtDate(parseYmd(x.date), { weekday: 'short', month: 'short', day: 'numeric' })}</span></div></div>`;
  }).join('');
  return `<div class="card rise span-5"><div class="card-title"><h3>Upcoming exams</h3><button class="link" data-action="go:exams">${state.exams.length ? 'See all' : 'Add'}</button></div>
    ${rows || '<p class="sub" style="margin:0">No exams scheduled. Add one to start a countdown.</p>'}</div>`;
}

/* ---------- Focus sounds (generated in the browser, no files) ---------- */
const Amb = { ctx: null, node: null, gain: null, kind: '' };
function ambientStop() {
  if (!Amb.node) return;
  const n = Amb.node, g = Amb.gain, ctx = Amb.ctx;
  try { g.gain.setTargetAtTime(0, ctx.currentTime, 0.15); } catch (e) { /* ignore */ }
  setTimeout(() => { try { n.stop(); } catch (e) { /* ignore */ } }, 600);
  Amb.node = null; Amb.kind = '';
}
function ambientStart(kind) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    Amb.ctx = Amb.ctx || new AC();
    const ctx = Amb.ctx; if (ctx.state === 'suspended') ctx.resume();
    const len = ctx.sampleRate * 3, buf = ctx.createBuffer(1, len, ctx.sampleRate), data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'brown') { last = (last + 0.02 * w) / 1.02; data[i] = last * 3.5; } else data[i] = w;
    }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const gain = ctx.createGain(); gain.gain.value = 0;
    let tail = src;
    if (kind === 'rain') {
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7000;
      src.connect(hp); hp.connect(lp); tail = lp;
    } else if (kind === 'white') {
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 9000;
      src.connect(lp); tail = lp;
    }
    tail.connect(gain); gain.connect(ctx.destination); src.start();
    gain.gain.setTargetAtTime(kind === 'brown' ? 0.22 : 0.1, ctx.currentTime, 0.4);
    Amb.node = src; Amb.gain = gain; Amb.kind = kind;
  } catch (e) { /* audio unavailable */ }
}
function syncAmbient() {
  const a = state.settings.ambient;
  const want = T.running && T.mode === 'focus' && a && a !== 'off' ? a : '';
  if (want === Amb.kind) return;
  ambientStop();
  if (want) ambientStart(want);
}

/* ---------- Add button / N shortcut depends on the page ---------- */
function addForView() {
  const f = { notes: newNote, cards: () => openDeckModal(), exams: () => openExamModal(), grades: () => openGradeModal(), habits: () => openHabitModal(), goals: () => openGoalModal(), journal: () => { const t = $('#jText'); if (t) t.focus(); }, reading: () => openBookModal(), timetable: () => openClassModal(), planner: () => openBlockModal(), sticky: () => openStickyModal(), projects: () => openProjectModal(), money: () => openMoneyModal(), formulas: () => openFormulaModal(), links: () => openLinkModal(), assistant: () => { const i = $('#asInput'); if (i) i.focus(); }, glossary: () => openTermModal(), inbox: () => { const i = $('#inboxForm input'); if (i) i.focus(); }, events: () => openEventModal(), routines: () => openRoutineModal(), log: () => openLogModal() }[current];
  if (f) f(); else openTaskModal();
}

/* ==========================================================================
   9b. Accounts (stored on this device only)
   ========================================================================== */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const hasSubtle = () => !!(window.crypto && window.crypto.subtle && window.TextEncoder);
const randHex = n => {
  const a = new Uint8Array(n);
  if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(a);
  else for (let i = 0; i < n; i++) a[i] = Math.floor(Math.random() * 256);
  return hex(a);
};
const initials = name => (String(name).trim().split(/\s+/).map(w => w[0] || '').slice(0, 2).join('') || '?').toUpperCase();
const sessionGet = k => safeGet(sessionStorage, k);
const sessionSet = (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) { /* ignore */ } };

function weakHash(str) {          // only used when WebCrypto is unavailable (insecure context)
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}
async function hashPassword(pw, salt, algo = hasSubtle() ? 'pbkdf2' : 'weak') {
  if (algo === 'pbkdf2') {
    if (!hasSubtle()) throw new Error('This account needs a secure page (https:// or localhost) to sign in.');
    const enc = new TextEncoder();
    const key = await window.crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
    const bits = await window.crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode(salt), iterations: 150000, hash: 'SHA-256' }, key, 256);
    return 'pbkdf2:' + hex(bits);
  }
  return 'weak:' + weakHash(salt + ':' + pw);
}
const algoOf = acc => String(acc.hash).split(':')[0];

function startSession(id, remember) {
  try { localStorage.removeItem(SESS_KEY); sessionStorage.removeItem(SESS_KEY); (remember ? localStorage : sessionStorage).setItem(SESS_KEY, id); } catch (e) { /* ignore */ }
}
function endSession() { try { localStorage.removeItem(SESS_KEY); sessionStorage.removeItem(SESS_KEY); } catch (e) { /* ignore */ } }
/* Reload after signing in. Some viewers (sandboxed previews) silently ignore reload(), which would leave the
   sign-in form on screen — so if the page is still locked a moment later, open the app in place instead. */
function sessionKey() {
  const sid = safeGet(localStorage, SESS_KEY) || safeGet(sessionStorage, SESS_KEY) || '';
  if (sid === 'guest') return { sid, acc: null, key: KEY_BASE };
  const acc = sid ? getAccounts().find(a => a.id === sid) || null : null;
  return { sid: acc ? sid : '', acc, key: acc ? `${KEY_BASE}.${acc.id}` : null };
}
function enterApp() {
  const s = sessionKey(); if (!s.key || KEY) return;
  sessionId = s.sid; account = s.acc; KEY = s.key; state = load();
  document.body.classList.remove('locked'); const a = $('#auth'); if (a) a.remove();
  init();
}
const reloadApp = () => {
  try { window.location.reload(); } catch (e) { /* ignore */ }
  setTimeout(enterApp, 900);
};
// After signing in / creating an account: open the app right here. (Reloading can wipe a preview's storage, which looked like "the account wasn't created".)
const authNote = (msg) => { try { const n = document.querySelector('#auth .auth-ver'); if (n) { n.textContent = msg; n.style.color = '#f59e0b'; n.style.opacity = '1'; } } catch (e) { /* ignore */ } };
const afterAuth = () => {
  authNote('Opening…');
  try { enterApp(); } catch (e) { authNote('Error: ' + (e && e.message || e)); try { document.body.classList.remove('locked'); const a = document.getElementById('auth'); if (a) a.remove(); } catch (x) { /* ignore */ } return; }
  if (!KEY) { authNote('Could not save your sign-in (' + (safeGet(localStorage, SESS_KEY) || safeGet(sessionStorage, SESS_KEY) || 'no session') + '). Retrying…'); reloadApp(); }
};
window.addEventListener('error', ev => { if (document.getElementById('auth')) authNote('Error: ' + (ev.message || 'unknown')); });

async function createAccount({ name, email, password, importExisting }) {
  const accounts = getAccounts();
  if (accounts.some(a => a.email === email)) throw new Error('An account with this email already exists. Try signing in.');
  const salt = randHex(16);
  const acc = { id: uid(), name, email, salt, hash: await hashPassword(password, salt), created: Date.now() };

  let data = null;
  if (importExisting) { try { data = normalize(JSON.parse(localStorage.getItem(KEY_BASE))); } catch (e) { data = null; } }
  if (!data) data = blank(); // new accounts start empty
  if (!String(data.settings.name || '').trim()) data.settings.name = name.split(/\s+/)[0];
  try {
    localStorage.setItem(`${KEY_BASE}.${acc.id}`, JSON.stringify(data));
    accounts.push(acc);
    localStorage.setItem(ACC_KEY, JSON.stringify(accounts));
  } catch (e) { throw new Error('Could not save — browser storage is full or blocked.'); }
  return acc;
}

async function verifyLogin(email, password) {
  const acc = getAccounts().find(a => a.email === email);
  if (acc && !acc.hash) { await sleep(250); throw new Error('This account uses Google sign-in. Tap “Continue with Google”.'); }
  if (!acc) { await hashPassword(password, 'x'); await sleep(350); throw new Error('Incorrect email or password.'); }
  const h = await hashPassword(password, acc.salt, algoOf(acc));
  if (h !== acc.hash) { await sleep(350); throw new Error('Incorrect email or password.'); }
  return acc;
}

function signOut() {
  flush(); endSession(); reloadApp();
}

/* ---------- Sign-in / create-account screen ---------- */
function pendingAuthTab() {
  const t = sessionGet('studyflow.authtab');
  try { sessionStorage.removeItem('studyflow.authtab'); } catch (e) { /* ignore */ }
  return t || 'signin';
}
function showFlash() {
  const m = sessionGet('studyflow.flash');
  if (!m) return;
  try { sessionStorage.removeItem('studyflow.flash'); } catch (e) { /* ignore */ }
  setTimeout(() => toast({ title: m, icon: '👋' }), 700);
}

/* ==========================================================================
   First-run welcome tour (swipeable slides)
   ========================================================================== */
const ONB_SLIDES = [
  { t: 'Welcome to StudyFlow', d: 'Your all-in-one study space: tasks, notes, focus timer, flashcards and more — simple, private and free.',
    svg: `<svg viewBox="0 0 360 300" aria-hidden="true"><ellipse cx="180" cy="262" rx="150" ry="16" fill="#d9defb"/><g class="onb-fl1"><rect x="214" y="46" width="96" height="64" rx="16" fill="#fff" stroke="#c9d0fb" stroke-width="2"/><circle cx="244" cy="78" r="15" fill="#2fcf8f"/><path d="M237 78l5 5 9-10" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/><rect x="266" y="68" width="32" height="7" rx="3.5" fill="#d9defb"/><rect x="266" y="82" width="22" height="7" rx="3.5" fill="#e8ebfd"/></g>
      <g class="onb-fl2"><rect x="42" y="64" width="86" height="58" rx="16" fill="#fff" stroke="#c9d0fb" stroke-width="2"/><path d="M85 76l5.5 11.5 12.5 1.6-9.2 8.7 2.4 12.4L85 104l-11.2 5.2 2.4-12.4-9.2-8.7 12.5-1.6z" fill="#ffd60a"/></g>
      <path d="M62 196c40-4 82 6 118 26V132C146 112 102 102 62 108z" fill="#fff" stroke="#4857b2" stroke-width="3" stroke-linejoin="round"/><path d="M298 196c-40-4-82 6-118 26V132c34-20 78-30 118-24z" fill="#eef0ff" stroke="#4857b2" stroke-width="3" stroke-linejoin="round"/>
      <path d="M86 140c24-3 50 2 76 14M86 160c24-3 50 2 76 14M86 180c24-3 50 2 76 14" fill="none" stroke="#c9d0fb" stroke-width="5" stroke-linecap="round"/><path d="M274 140c-24-3-50 2-76 14M274 160c-24-3-50 2-76 14" fill="none" stroke="#d9defb" stroke-width="5" stroke-linecap="round"/>
      <path d="M180 132v90" stroke="#4857b2" stroke-width="3"/><circle cx="296" cy="188" r="26" fill="#fff" stroke="#ff7a59" stroke-width="6"/><path d="M296 174v14l9 6" fill="none" stroke="#ff7a59" stroke-width="4" stroke-linecap="round"/>
      <path d="M180 56l5 12 12 5-12 5-5 12-5-12-12-5 12-5z" fill="#4857b2"/><path d="M330 130l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="#7b8cf0"/><path d="M36 170l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="#ffd60a"/></svg>` },
  { t: 'Plan your day', d: 'Add tasks in seconds, block out your time in the planner and see your week at a glance. Nothing slips through.',
    svg: `<svg viewBox="0 0 360 300" aria-hidden="true"><ellipse cx="180" cy="266" rx="150" ry="14" fill="#d9defb"/><g class="onb-fl1"><rect x="40" y="52" width="170" height="170" rx="22" fill="#fff" stroke="#c9d0fb" stroke-width="2"/><rect x="40" y="52" width="170" height="42" rx="22" fill="#4857b2"/><rect x="40" y="76" width="170" height="18" fill="#4857b2"/><circle cx="76" cy="52" r="6" fill="#fff"/><circle cx="174" cy="52" r="6" fill="#fff"/>
      ${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19].map(i => `<circle cx="${62 + (i % 5) * 31.5}" cy="${118 + Math.floor(i / 5) * 28}" r="${i === 7 ? 12 : 4}" fill="${i === 7 ? '#ff7a59' : '#d9defb'}"/>`).join('')}</g>
      <g class="onb-fl2"><rect x="168" y="120" width="152" height="124" rx="20" fill="#fff" stroke="#c9d0fb" stroke-width="2"/>
      <rect x="186" y="140" width="22" height="22" rx="7" fill="#2fcf8f"/><path d="M191 151l4 4 8-9" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/><rect x="218" y="145" width="84" height="10" rx="5" fill="#c9d0fb"/>
      <rect x="186" y="174" width="22" height="22" rx="7" fill="#2fcf8f"/><path d="M191 185l4 4 8-9" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/><rect x="218" y="179" width="64" height="10" rx="5" fill="#c9d0fb"/>
      <rect x="186" y="208" width="22" height="22" rx="7" fill="none" stroke="#7b8cf0" stroke-width="3"/><rect x="218" y="213" width="76" height="10" rx="5" fill="#e8ebfd"/></g>
      <g transform="rotate(32 304 70)"><rect x="290" y="30" width="22" height="86" rx="6" fill="#ffd60a"/><path d="M290 116h22l-11 24z" fill="#ffe9a0"/><path d="M296 140h10l-5 10z" fill="#4857b2"/><rect x="290" y="30" width="22" height="14" rx="6" fill="#ff7a59"/></g>
      <path d="M326 214l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="#7b8cf0"/></svg>` },
  { t: 'Focus & remember', d: 'Stay in the zone with the focus timer, then lock in what you learn with smart flashcards that know when to quiz you.',
    svg: `<svg viewBox="0 0 360 300" aria-hidden="true"><ellipse cx="180" cy="266" rx="150" ry="14" fill="#d9defb"/><g class="onb-fl1"><circle cx="130" cy="140" r="86" fill="#fff" stroke="#c9d0fb" stroke-width="2"/><circle cx="130" cy="140" r="66" fill="none" stroke="#e8ebfd" stroke-width="16"/><path d="M130 74a66 66 0 1 1-62 88" fill="none" stroke="#4857b2" stroke-width="16" stroke-linecap="round"/><path d="M130 112v30l22 14" fill="none" stroke="#ff7a59" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><rect x="114" y="42" width="32" height="12" rx="6" fill="#4857b2"/></g>
      <g class="onb-fl2"><rect x="236" y="92" width="86" height="116" rx="16" fill="#e8ebfd" stroke="#c9d0fb" stroke-width="2" transform="rotate(10 279 150)"/><rect x="226" y="86" width="86" height="116" rx="16" fill="#fff" stroke="#4857b2" stroke-width="3" transform="rotate(-6 269 144)"/>
      <g transform="rotate(-6 269 144)"><rect x="244" y="112" width="50" height="9" rx="4.5" fill="#c9d0fb"/><rect x="244" y="130" width="38" height="9" rx="4.5" fill="#e8ebfd"/><path d="M269 156l6 12 13 2-9.5 9 2.5 13-12-6-12 6 2.5-13-9.5-9 13-2z" fill="#ffd60a"/></g></g>
      <path d="M50 248c-8-30 10-46 30-52-4 22-12 36-30 52zM64 252c8-26 26-36 44-38-6 18-18 30-44 38z" fill="#2fcf8f" opacity=".85"/><path d="M330 40l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="#7b8cf0"/></svg>` },
  { t: 'See your progress', d: 'Build streaks, earn levels and badges, track grades and habits. Watch yourself get better every single day.',
    svg: `<svg viewBox="0 0 360 300" aria-hidden="true"><ellipse cx="180" cy="266" rx="150" ry="14" fill="#d9defb"/><g class="onb-fl1"><rect x="40" y="70" width="210" height="170" rx="22" fill="#fff" stroke="#c9d0fb" stroke-width="2"/>
      <rect x="64" y="170" width="26" height="46" rx="8" fill="#c9d0fb"/><rect x="104" y="148" width="26" height="68" rx="8" fill="#9aa8f5"/><rect x="144" y="124" width="26" height="92" rx="8" fill="#7b8cf0"/><rect x="184" y="98" width="26" height="118" rx="8" fill="#4857b2"/><path d="M62 160l44-26 40-18 52-26" fill="none" stroke="#ff7a59" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="2 10"/></g>
      <g class="onb-fl2"><path d="M264 84h-16c0 18 9 30 22 33M332 84h16c0 18-9 30-22 33" fill="none" stroke="#ffc400" stroke-width="7" stroke-linecap="round"/><path d="M262 66h72v38c0 24-16 40-36 40s-36-16-36-40z" fill="#ffd60a"/><path d="M276 74v30c0 14 6 24 14 30" fill="none" stroke="#fff3b0" stroke-width="6" stroke-linecap="round"/><path d="M298 82l5 10 11 1.5-8 7.5 2 11-10-5.500-10 5.500 2-11-8-7.500 11-1.500z" fill="#fff"/><rect x="291" y="144" width="14" height="24" rx="3" fill="#ffc400"/><rect x="270" y="168" width="56" height="14" rx="7" fill="#4857b2"/></g>
      <path d="M32 44l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="#ffd60a"/><path d="M330 150l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="#7b8cf0"/></svg>` },
  { t: 'Private by design', d: 'Everything is saved on your device. No ads, no tracking, no sign-up needed to start. Back up anytime as a simple text.',
    svg: `<svg viewBox="0 0 360 300" aria-hidden="true"><ellipse cx="180" cy="266" rx="150" ry="14" fill="#d9defb"/><g class="onb-fl1"><rect x="106" y="40" width="148" height="226" rx="26" fill="#fff" stroke="#4857b2" stroke-width="4"/><rect x="156" y="52" width="48" height="8" rx="4" fill="#c9d0fb"/><rect x="126" y="76" width="108" height="170" rx="14" fill="#eef0ff"/></g>
      <g class="onb-fl2"><path d="M180 96l56 20v44c0 36-24 62-56 76-32-14-56-40-56-76v-44z" fill="#2fcf8f" stroke="#fff" stroke-width="6" stroke-linejoin="round"/><rect x="156" y="150" width="48" height="40" rx="9" fill="#fff"/><path d="M165 150v-10a15 15 0 0 1 30 0v10" fill="none" stroke="#fff" stroke-width="7"/><circle cx="180" cy="166" r="6" fill="#2fcf8f"/><rect x="177" y="168" width="6" height="12" rx="3" fill="#2fcf8f"/></g>
      <circle cx="64" cy="110" r="30" fill="#fff" stroke="#c9d0fb" stroke-width="2"/><rect x="50" y="102" width="28" height="9" rx="4.5" fill="#c9d0fb"/><rect x="50" y="116" width="18" height="9" rx="4.5" fill="#e8ebfd"/><circle cx="300" cy="204" r="30" fill="#fff" stroke="#c9d0fb" stroke-width="2"/><path d="M286 204l9 9 19-20" fill="none" stroke="#2fcf8f" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M312 74l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="#ffd60a"/><path d="M40 220l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="#7b8cf0"/></svg>` }
];
const ONB_MS = 4800;
let onbTimer = null;
function showOnboarding(force) {
  if (document.getElementById('onb')) return;
  if (!force && (safeGet(localStorage, 'studyflow.intro') || getAccounts().length)) return;
  const el = document.createElement('div'); el.id = 'onb'; el.className = 'onb'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Welcome to StudyFlow'); el.setAttribute('aria-modal', 'true');
  el.innerHTML = `<button class="onb-skip" data-onb="skip">Skip</button>
    <div class="onb-track" tabindex="0">${ONB_SLIDES.map((s, i) => `<section class="onb-slide" aria-roledescription="slide" aria-label="${i + 1} of ${ONB_SLIDES.length}"><div class="onb-art">${s.svg}</div><h2>${esc(s.t)}</h2><p>${esc(s.d)}</p></section>`).join('')}</div>
    <div class="onb-dots" role="tablist" aria-label="Slides">${ONB_SLIDES.map((_, i) => `<button class="onb-dot" role="tab" data-onb="go:${i}" aria-label="Slide ${i + 1}"><i></i></button>`).join('')}</div>
    <p class="onb-note">Your tasks, notes and progress stay on this device.</p>
    <button class="onb-cta" data-onb="next">Next</button>`;
  document.body.append(el);
  const track = el.querySelector('.onb-track'), dots = [...el.querySelectorAll('.onb-dot')], cta = el.querySelector('.onb-cta');
  let idx = 0, auto = !reduceMotion, t0 = Date.now();
  const paint = () => { dots.forEach((d, i) => { d.classList.toggle('on', i === idx); d.classList.toggle('past', i < idx); d.setAttribute('aria-selected', i === idx); if (i !== idx) d.firstElementChild.style.width = ''; }); cta.textContent = idx === ONB_SLIDES.length - 1 ? 'Get started' : 'Next'; };
  const go = i => { idx = Math.max(0, Math.min(ONB_SLIDES.length - 1, i)); t0 = Date.now(); try { track.scrollTo({ left: idx * track.clientWidth, behavior: reduceMotion ? 'auto' : 'smooth' }); } catch (e) { track.scrollLeft = idx * track.clientWidth; } paint(); };
  const done = () => { clearInterval(onbTimer); onbTimer = null; try { localStorage.setItem('studyflow.intro', '1'); } catch (e) { /* ignore */ } el.classList.add('out'); setTimeout(() => el.remove(), 380); };
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-onb]'); if (!b) return; const a = b.dataset.onb; auto = false;
    if (a === 'skip') done(); else if (a === 'next') { if (idx >= ONB_SLIDES.length - 1) done(); else go(idx + 1); } else if (a.startsWith('go:')) go(+a.slice(3));
  });
  track.addEventListener('scroll', () => { const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth)); if (i !== idx) { idx = i; t0 = Date.now(); paint(); } }, { passive: true });
  ['pointerdown', 'touchstart', 'wheel', 'keydown'].forEach(ev => track.addEventListener(ev, () => { auto = false; }, { passive: true }));
  el.addEventListener('keydown', e => { if (e.key === 'ArrowRight') { auto = false; go(idx + 1); } else if (e.key === 'ArrowLeft') { auto = false; go(idx - 1); } else if (e.key === 'Escape') done(); });
  clearInterval(onbTimer);
  onbTimer = setInterval(() => { if (!document.getElementById('onb')) { clearInterval(onbTimer); onbTimer = null; return; } const p = Math.min(1, (Date.now() - t0) / ONB_MS), f = dots[idx] && dots[idx].firstElementChild;
    if (auto && f) { f.style.width = (p * 100) + '%'; if (p >= 1) { if (idx < ONB_SLIDES.length - 1) go(idx + 1); else { auto = false; if (f) f.style.width = '100%'; } } } else if (!auto && f) f.style.width = '100%'; }, 80);
  paint();
}

function showAuth(tab = 'signin') {
  document.body.classList.add('locked');
  const hasAccounts = getAccounts().length > 0;
  if (!hasAccounts) tab = 'signup';
  const hasLegacy = !!safeGet(localStorage, KEY_BASE);
  const signup = tab === 'signup';
  let el = $('#auth');
  if (!el) {
    el = document.createElement('div');
    el.id = 'auth'; el.className = 'auth';
    document.body.append(el);
    el.addEventListener('click', e => {
      const t = e.target.closest('[data-auth-tab]');
      if (t) { e.preventDefault(); showAuth(t.dataset.authTab); return; }
      if (e.target.closest('[data-pw-toggle]')) {
        e.preventDefault();
        const inp = $('input[name=password]', el), show = inp.type === 'password';
        inp.type = show ? 'text' : 'password'; e.target.closest('[data-pw-toggle]').textContent = show ? 'Hide' : 'Show';
        return;
      }
      if (e.target.closest('#guestBtn')) { e.preventDefault(); authNote('Guest tapped…'); try { startSession('guest', true); afterAuth(); } catch (x) { authNote('Error: ' + x.message); } }
      if (e.target.closest('#gSetup')) { e.preventDefault(); setupGoogleId(); }
      if (e.target.closest('#gReset')) { e.preventDefault(); try { localStorage.removeItem('studyflow.gcid'); } catch (x) { /* ignore */ } mountGoogle(); }
    });
    el.addEventListener('submit', e => { e.preventDefault(); onAuthSubmit(e.target); });
  }
  el.innerHTML = `<div class="auth-card" role="dialog" aria-label="${signup ? 'Create your StudyFlow account' : 'Sign in to StudyFlow'}">
    <div class="auth-brand">
      <span class="logo"><svg viewBox="0 0 32 32"><path d="M5 20c4-8 8 8 11 0s7 8 11 0" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="16" cy="9" r="3" fill="#fff"/></svg></span>
      <h2>${signup ? 'Create your account' : 'Welcome back'}</h2>
      <p>${signup ? 'Keep your tasks, notes and progress in your own workspace.' : 'Sign in to pick up where you left off.'}</p>
    </div>
    ${hasAccounts ? `<div class="seg full" role="tablist"><button type="button" role="tab" class="${signup ? '' : 'on'}" data-auth-tab="signin">Sign in</button><button type="button" role="tab" class="${signup ? 'on' : ''}" data-auth-tab="signup">Create account</button></div>` : ''}
    <form id="authForm" data-mode="${tab}" novalidate>
      ${signup ? '<label class="field"><span>Name</span><input type="text" name="name" maxlength="60" autocomplete="name" placeholder="Your name" autofocus></label>' : ''}
      <label class="field"><span>Email</span><input type="email" name="email" maxlength="120" autocomplete="${signup ? 'email' : 'username'}" placeholder="you@example.com" ${signup ? '' : 'autofocus'}></label>
      <label class="field"><span>Password</span><span class="pw-wrap"><input type="password" name="password" maxlength="128" autocomplete="${signup ? 'new-password' : 'current-password'}" placeholder="${signup ? 'At least 8 characters' : 'Your password'}"><button type="button" class="pw-toggle" data-pw-toggle>Show</button></span></label>
      <label class="check-row"><input type="checkbox" name="remember" checked> Keep me signed in on this device</label>
      ${signup && hasLegacy ? '<label class="check-row"><input type="checkbox" name="importExisting" checked> Import the tasks and notes already saved in this browser</label>' : ''}
      <p class="auth-err" id="authErr" role="alert"></p>
      <button class="btn primary block" type="submit">${signup ? 'Create account' : 'Sign in'}</button>
    </form>
    <div class="auth-or"><span>or</span></div>
    <div id="googleSlot" class="g-slot"></div>
    <button class="btn block" type="button" id="guestBtn">Continue as guest</button>
    <p class="auth-note">Accounts are stored only in this browser — there’s no server and no password recovery. Use Settings → Export to keep a backup.</p>
    <p class="auth-note auth-ver">Build 40 · ${(() => { try { localStorage.setItem('__p', '1'); localStorage.removeItem('__p'); return 'storage ok'; } catch (e) { return 'storage blocked'; } })()} · ${window.isSecureContext ? 'secure' : 'not secure'}</p>
  </div>`;
  const first = $('[autofocus]', el); if (first) setTimeout(() => first.focus(), 60);
  mountGoogle();
  showOnboarding();
}

/* ---------- Sign in with Google (Google Identity Services) ----------
   Google needs a free OAuth "Client ID" for the website this app is hosted on.
   Paste it into GOOGLE_CLIENT_ID below, or tap “Continue with Google” once and paste it there. */
const GOOGLE_CLIENT_ID = '';
const gClientId = () => safeGet(localStorage, 'studyflow.gcid') || GOOGLE_CLIENT_ID;
const GID_RE = /^[\w-]+\.apps\.googleusercontent\.com$/;
const G_LOGO = '<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.2 7-17.6z"/><path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>';
function setupGoogleId() {
  const v = (window.prompt('Paste your Google Client ID (it ends with .apps.googleusercontent.com).\n\nCreate one for free at console.cloud.google.com → APIs & Services → Credentials → OAuth client ID → Web application. Add this website’s address under “Authorized JavaScript origins”.') || '').trim();
  if (!v) return;
  if (!GID_RE.test(v)) { const e = $('#authErr'); if (e) e.textContent = 'That doesn’t look like a Google Client ID.'; return; }
  try { localStorage.setItem('studyflow.gcid', v); } catch (x) { /* ignore */ }
  mountGoogle();
}
function loadGsi() {
  return new Promise((res, rej) => {
    if (window.google && window.google.accounts && window.google.accounts.id) return res();
    const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => res(); s.onerror = () => rej(new Error('offline')); document.head.append(s);
  });
}
function decodeJwt(t) {
  const b = String(t).split('.')[1]; if (!b) throw new Error('bad token');
  const bin = atob(b.replace(/-/g, '+').replace(/_/g, '/'));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))));
}
async function mountGoogle() {
  const slot = $('#googleSlot'); if (!slot) return;
  const id = gClientId();
  if (!id) {
    slot.innerHTML = `<button class="btn block g-btn" type="button" id="gSetup">${G_LOGO}<span>Continue with Google</span></button><p class="auth-note" style="margin-top:6px">One-time setup: you need a free Google Client ID.</p>`;
    return;
  }
  slot.innerHTML = '<div id="gsiBtn" class="g-render"></div><p class="auth-note" style="margin-top:6px"><a href="#" id="gReset">Use a different Client ID</a></p>';
  try {
    await loadGsi();
    window.google.accounts.id.initialize({ client_id: id, callback: onGoogleCredential, ux_mode: 'popup' });
    window.google.accounts.id.renderButton($('#gsiBtn'), { theme: 'outline', size: 'large', width: 280, text: 'continue_with', shape: 'pill' });
  } catch (e) {
    slot.innerHTML = `<button class="btn block g-btn" type="button" disabled>${G_LOGO}<span>Google isn’t reachable right now</span></button><p class="auth-note" style="margin-top:6px">Check your internet connection. Google sign-in also needs the app to be opened from its https web address.</p>`;
  }
}
async function onGoogleCredential(resp) {
  const err = $('#authErr');
  try {
    const p = decodeJwt(resp && resp.credential);
    if (p.aud !== gClientId()) throw new Error('This Google sign-in was meant for a different app.');
    if (!/accounts\.google\.com$/.test(String(p.iss || ''))) throw new Error('Google sign-in could not be verified.');
    if (!(p.exp * 1000 > Date.now())) throw new Error('Google sign-in expired — try again.');
    if (!p.email || p.email_verified === false) throw new Error('Your Google email is not verified.');
    const email = String(p.email).toLowerCase(), name = String(p.name || email.split('@')[0]).slice(0, 60);
    const accounts = getAccounts();
    let acc = accounts.find(a => a.email === email);
    if (acc) { acc.google = p.sub; putAccounts(accounts); }
    else {
      acc = { id: uid(), name, email, salt: '', hash: '', google: p.sub, created: Date.now() };
      let data = null;
      try { const old = normalize(JSON.parse(localStorage.getItem(KEY_BASE))); if (old.tasks.length || old.notes.length || old.sessions.length || old.decks.length) data = old; } catch (x) { data = null; }
      if (!data) data = blank();
      if (!String(data.settings.name || '').trim()) data.settings.name = name.split(/\s+/)[0];
      localStorage.setItem(`${KEY_BASE}.${acc.id}`, JSON.stringify(data));
      accounts.push(acc); putAccounts(accounts);
    }
    sessionSet('studyflow.flash', `Welcome, ${acc.name.split(/\s+/)[0]}`);
    startSession(acc.id, true);
    afterAuth();
  } catch (e) { if (err) err.textContent = e.message || 'Google sign-in failed.'; }
}

async function onAuthSubmit(form) {
  const mode = form.dataset.mode, err = $('#authErr'), btn = $('button[type=submit]', form);
  const val = n => (form.elements[n] ? String(form.elements[n].value).trim() : '');
  const label = mode === 'signup' ? 'Create account' : 'Sign in';
  err.textContent = '';
  try {
    const email = val('email').toLowerCase(), password = form.elements.password.value;
    if (mode === 'signup' && !val('name')) throw new Error('Please enter your name.');
    if (!EMAIL_RE.test(email)) throw new Error('Enter a valid email address.');
    if (mode === 'signup' && password.length < 8) throw new Error('Use at least 8 characters for your password.');
    if (!password) throw new Error('Enter your password.');
    btn.disabled = true; btn.textContent = 'Please wait…';
    let acc;
    if (mode === 'signup') {
      acc = await createAccount({ name: val('name'), email, password, importExisting: !!(form.elements.importExisting && form.elements.importExisting.checked) });
      sessionSet('studyflow.flash', `Welcome to StudyFlow, ${acc.name.split(/\s+/)[0]}`);
    } else {
      acc = await verifyLogin(email, password);
      sessionSet('studyflow.flash', `Welcome back, ${acc.name.split(/\s+/)[0]}`);
    }
    startSession(acc.id, !!form.elements.remember.checked);
    afterAuth();
  } catch (e) {
    err.textContent = e.message || 'Something went wrong.';
    btn.disabled = false; btn.textContent = label;
    const card = $('.auth-card'); if (card) { card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake'); }
  }
}

/* ---------- In-app account management ---------- */
function drawAvatar() {
  const b = $('#avatarBtn'); if (!b) return;
  b.textContent = initials(account ? account.name : 'Guest');
  b.title = account ? `${account.name} — account settings` : 'Guest — account settings';
}

function accountSection() {
  const guest = !account, nm = guest ? 'Guest' : account.name;
  const rows = guest
    ? `<div class="row"><span class="lbl">Create an account<small>Keep your data in a private workspace</small></span><div class="btn-row"><button class="btn sm" data-action="go-signin">Sign in</button><button class="btn primary sm" data-action="go-signup">Create account</button></div></div>`
    : `<div class="row"><span class="lbl">Profile<small>Change your name or email</small></span><button class="btn sm" data-action="edit-profile">Edit</button></div>
       <div class="row"><span class="lbl">Password<small>Update your sign-in password</small></span><button class="btn sm" data-action="change-password">Change</button></div>
       <div class="row"><span class="lbl">Session<small>Your data stays saved on this device</small></span><button class="btn sm" data-action="sign-out">Sign out</button></div>
       <div class="row"><span class="lbl">Delete account<small>Removes this account and all of its data</small></span><button class="btn danger sm" data-action="delete-account">Delete…</button></div>`;
  return `<section class="rise"><h4>Account</h4><div class="card group">
    <div class="acct"><span class="avatar">${esc(initials(nm))}</span><div class="acct-txt"><b>${esc(nm)}</b><span>${guest ? 'Guest mode · data stays in this browser only' : esc(account.email)}</span></div></div>
    ${rows}</div></section>`;
}

function openProfileModal() {
  if (!account) return;
  openModal(`<form class="sheet" id="profileForm" novalidate aria-label="Edit profile">
    <header><h3>Edit Profile</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>
    <label class="field"><span>Name</span><input type="text" name="name" maxlength="60" value="${esc(account.name)}" autofocus></label>
    <label class="field"><span>Email</span><input type="email" name="email" maxlength="120" value="${esc(account.email)}"></label>
    <p class="form-err" id="formErr" role="alert"></p>
    <footer><span class="spacer"></span><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn primary">Save</button></footer>
  </form>`);
}
function saveProfile(form) {
  const name = form.elements.name.value.trim(), email = form.elements.email.value.trim().toLowerCase(), err = $('#formErr');
  if (!name) { err.textContent = 'Please enter your name.'; return; }
  if (!EMAIL_RE.test(email)) { err.textContent = 'Enter a valid email address.'; return; }
  const accounts = getAccounts();
  if (accounts.some(a => a.id !== account.id && a.email === email)) { err.textContent = 'Another account already uses that email.'; return; }
  const i = accounts.findIndex(a => a.id === account.id); if (i < 0) return;
  accounts[i] = { ...accounts[i], name, email };
  if (!putAccounts(accounts)) { err.textContent = 'Could not save — browser storage is unavailable.'; return; }
  account = accounts[i];
  state.settings.name = name.split(/\s+/)[0]; save();
  closeModal(); drawAvatar(); rerender();
  toast({ title: 'Profile updated', icon: '✅' });
}

function openPasswordModal() {
  if (!account) return;
  if (!account.hash) { toast({ title: 'Signed in with Google', msg: 'There is no StudyFlow password to change.' }); return; }
  openModal(`<form class="sheet" id="pwForm" novalidate aria-label="Change password">
    <header><h3>Change Password</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>
    <label class="field"><span>Current password</span><input type="password" name="current" autocomplete="current-password" autofocus></label>
    <label class="field"><span>New password</span><input type="password" name="next" autocomplete="new-password" placeholder="At least 8 characters"></label>
    <label class="field"><span>Confirm new password</span><input type="password" name="confirm" autocomplete="new-password"></label>
    <p class="form-err" id="formErr" role="alert"></p>
    <footer><span class="spacer"></span><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn primary">Update</button></footer>
  </form>`);
}
async function savePassword(form) {
  const err = $('#formErr'), cur = form.elements.current.value, next = form.elements.next.value, again = form.elements.confirm.value;
  err.textContent = '';
  try {
    if (!cur) throw new Error('Enter your current password.');
    if (next.length < 8) throw new Error('Use at least 8 characters for the new password.');
    if (next !== again) throw new Error('The new passwords don’t match.');
    const accounts = getAccounts(), i = accounts.findIndex(a => a.id === account.id);
    if (i < 0) throw new Error('Account not found.');
    if (await hashPassword(cur, accounts[i].salt, algoOf(accounts[i])) !== accounts[i].hash) throw new Error('Your current password is incorrect.');
    const salt = randHex(16);
    accounts[i] = { ...accounts[i], salt, hash: await hashPassword(next, salt) };
    if (!putAccounts(accounts)) throw new Error('Could not save — browser storage is unavailable.');
    account = accounts[i];
    closeModal(); toast({ title: 'Password updated', icon: '🔒' });
  } catch (e) { err.textContent = e.message; }
}

function openDeleteModal() {
  if (!account) return;
  openModal(`<form class="sheet small" id="delForm" novalidate aria-label="Delete account">
    <h3>Delete this account?</h3>
    <p class="sub">All tasks, notes and progress saved under <b>${esc(account.email)}</b> will be permanently removed from this browser. ${account.hash ? 'Enter your password to confirm.' : 'This cannot be undone.'}</p>
    ${account.hash ? '<label class="field" style="text-align:left"><span>Password</span><input type="password" name="password" autocomplete="current-password" autofocus></label>' : ''}
    <p class="form-err" id="formErr" role="alert"></p>
    <footer><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn danger">Delete account</button></footer>
  </form>`);
}
async function deleteAccount(form) {
  const err = $('#formErr'); err.textContent = '';
  try {
    const accounts = getAccounts(), acc = accounts.find(a => a.id === account.id);
    if (!acc) throw new Error('Account not found.');
    if (acc.hash && await hashPassword(form.elements.password.value, acc.salt, algoOf(acc)) !== acc.hash) throw new Error('Incorrect password.');
    putAccounts(accounts.filter(a => a.id !== acc.id));
    try { localStorage.removeItem(`${KEY_BASE}.${acc.id}`); } catch (e) { /* ignore */ }
    skipFlush = true; clearTimeout(saveTimer);
    endSession(); sessionSet('studyflow.flash', 'Your account was deleted');
    reloadApp();
  } catch (e) { err.textContent = e.message; }
}

/* ==========================================================================
   9c. Customisation — layout, appearance, editable achievements
   ========================================================================== */
const PAGE_GROUP = { dashboard: 'Overview', tasks: 'Study', calendar: 'Study', notes: 'Study', timer: 'Study', cards: 'Study', exams: 'Study', achievements: 'Progress', more: 'Progress', settings: 'Progress', grades: 'More', habits: 'More', goals: 'More', journal: 'More', insights: 'Progress', reading: 'More', timetable: 'Study', calculator: 'More', planner: 'Study', wellbeing: 'More', sticky: 'More', projects: 'Study', money: 'More', convert: 'More', clock: 'More', formulas: 'Study', quiz: 'Study', random: 'More', text: 'Study', maths: 'Study', links: 'More', mood: 'More', matrix: 'Study', level: 'Progress', typing: 'More', tips: 'Study', events: 'More', routines: 'More', log: 'Progress', reminders: 'More', sketch: 'More', subjects: 'Study', review: 'Progress', inbox: 'More', glossary: 'Study', attend: 'Study', target: 'Study', scorecard: 'Progress', periodic: 'Study', assistant: 'Overview' };
const PAGE_COLORS = { dashboard: ['#0a84ff', '#5e5ce6'], tasks: ['#ff9f0a', '#ff6a00'], calendar: ['#ff453a', '#ff2d55'], notes: ['#ffd60a', '#ff9f0a'], timer: ['#30d158', '#00b8a9'], cards: ['#40c8e0', '#0a84ff'], exams: ['#ff375f', '#bf5af2'], achievements: ['#bf5af2', '#5e5ce6'], settings: ['#98989f', '#636366'], more: ['#ff9f0a', '#ff375f'], grades: ['#30b0c7', '#0a84ff'], habits: ['#34c759', '#a3e635'], goals: ['#ff9f0a', '#ff375f'], journal: ['#bf5af2', '#ff6bd6'], insights: ['#5e5ce6', '#0a84ff'], reading: ['#ffd60a', '#ff9f0a'], timetable: ['#0a84ff', '#30d158'], calculator: ['#636366', '#98989f'], planner: ['#0a84ff', '#5e5ce6'], wellbeing: ['#40c8e0', '#30d158'], sticky: ['#ffd60a', '#ff6b8a'], projects: ['#ff6a00', '#ff375f'], money: ['#30d158', '#00b8a9'], convert: ['#5e5ce6', '#40c8e0'], clock: ['#ff453a', '#ff9f0a'], formulas: ['#bf5af2', '#5e5ce6'], quiz: ['#0a84ff', '#bf5af2'], random: ['#ff9f0a', '#ff375f'], text: ['#30b0c7', '#0a84ff'], maths: ['#5e5ce6', '#bf5af2'], links: ['#0a84ff', '#40c8e0'], mood: ['#ff6bd6', '#ff9f0a'], matrix: ['#ff453a', '#ff9f0a'], level: ['#ffd60a', '#ff9f0a'], typing: ['#30b0c7', '#5e5ce6'], tips: ['#30d158', '#a3e635'], events: ['#ff375f', '#bf5af2'], routines: ['#40c8e0', '#30d158'], log: ['#0a84ff', '#30d158'], reminders: ['#ff9f0a', '#ff375f'], sketch: ['#bf5af2', '#ff6bd6'], subjects: ['#30b0c7', '#34c759'], review: ['#5e5ce6', '#0a84ff'], inbox: ['#ffd60a', '#ff9f0a'], glossary: ['#bf5af2', '#5e5ce6'], attend: ['#30d158', '#00b8a9'], target: ['#ff375f', '#ff9f0a'], scorecard: ['#0a84ff', '#5e5ce6'], periodic: ['#40c8e0', '#bf5af2'], assistant: ['#5e5ce6', '#bf5af2'] };
const WIDGETS = { hero: 'Greeting', quick: 'Quick access', focus: 'Focus today', streak: 'Day streak', tasksdone: 'Tasks done this week', total: 'Total focus time', week: 'Weekly chart', goal: 'Daily goal ring', next: 'Up next', ach: 'Achievements', heat: 'Activity heatmap', exams: 'Exam countdowns', report: 'Weekly report', plan: 'Today’s plan', quote: 'Quote of the day', wclock: 'Clock & date', wtop: 'Top 3 today', wwater: 'Water tracker', wcards: 'Cards due', whabits: 'Habits today', wexam: 'Next exam', wmoney: 'Money this month', wproj: 'Projects', wsticky: 'Pinned stickies', wlevel: 'Level & XP', wevent: 'Next event', wremind: 'Next reminder', wscore: 'Weekly score', winbox: 'Brain dump', wassist: 'Ask Assistant' };
const NEW_WIDGETS = ['wclock', 'wtop', 'wwater', 'wcards', 'whabits', 'wexam', 'wmoney', 'wproj', 'wsticky', 'wlevel', 'wevent', 'wremind', 'wscore', 'winbox'];
const FONTS = {
  system: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Inter", "Segoe UI", system-ui, sans-serif',
  rounded: 'ui-rounded, "SF Pro Rounded", "Nunito", "Varela Round", system-ui, sans-serif',
  serif: '"New York", "Iowan Old Style", "Palatino Linotype", Georgia, serif',
  mono: '"SF Mono", ui-monospace, Menlo, Consolas, monospace'
};

const orderedKeys = (saved, all) => { const s = (saved || []).filter(k => all.includes(k)); return [...new Set([...s, ...all])]; };
const navPages = () => orderedKeys(state.settings.navOrder, VIEW_ORDER);
const NAV_LOCKED = ['settings', 'more'];
const EXTRA_PAGES = ['exams', 'achievements', 'grades', 'habits', 'goals', 'journal', 'insights', 'reading', 'timetable', 'calculator', 'planner', 'wellbeing', 'sticky', 'projects', 'money', 'convert', 'clock', 'formulas', 'quiz', 'random', 'text', 'maths', 'links', 'mood', 'matrix', 'level', 'typing', 'tips', 'events', 'routines', 'log', 'reminders', 'sketch', 'subjects', 'review', 'inbox', 'glossary', 'attend', 'target', 'scorecard', 'periodic'];
const visibleNav = () => navPages().filter(k => NAV_LOCKED.includes(k) || !(state.settings.navHidden || []).includes(k));
const widgetList = () => orderedKeys(state.settings.widgetOrder, Object.keys(WIDGETS));
const widgetShown = k => !(state.settings.widgetHidden || []).includes(k);

function renderNav() {
  const nav = $('#nav'); if (!nav) return;
  let last = '', n = 0, out = '';
  visibleNav().forEach(k => {
    const g = PAGE_GROUP[k]; if (g !== last) { out += `<p class="nav-label">${g}</p>`; last = g; }
    n++;
    const c = PAGE_COLORS[k];
    out += `<button class="nav-item${k === current ? ' active' : ''}" data-view="${k}" title="${esc(VIEWS[k].title)}"><span class="nav-ico" style="--g1:${c[0]};--g2:${c[1]}">${ic(VIEWS[k].icon)}</span><span class="nav-text">${esc(VIEWS[k].title)}</span>${n <= 9 ? `<kbd>${n}</kbd>` : ''}</button>`;
  });
  nav.innerHTML = out;
}

/* ---------- Achievements: edit / add / hide ---------- */
function achColour(i) { return GRADS[i] || GRADS[0]; }
function openAchModal(id) {
  const all = buildAch(true), a = id ? all.find(x => x.id === id) : null;
  const metric = a ? a.metric : 'tasks', cur = a || { name: '', desc: '', goal: 5, icon: 'star', g: GRADS[3] };
  const gi = Math.max(0, GRADS.findIndex(g => g[0] === cur.g[0] && g[1] === cur.g[1]));
  openModal(`<form class="sheet" id="achForm" data-id="${a ? a.id : ''}" novalidate aria-label="${a ? 'Edit achievement' : 'New achievement'}">
    <header><h3>${a ? 'Edit achievement' : 'New achievement'}</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>
    <label class="field"><span>Name</span><input type="text" name="name" maxlength="40" value="${esc(cur.name)}" placeholder="e.g. Night Owl" autocomplete="off"></label>
    <label class="field"><span>Description</span><input type="text" name="desc" maxlength="90" value="${esc(cur.desc)}" placeholder="What does it take?" autocomplete="off"></label>
    <div class="row2">
      <label class="field"><span>Tracks</span><select name="metric" ${a && a.base ? 'disabled' : ''}>${Object.entries(METRICS).map(([k, m]) => `<option value="${k}" ${k === metric ? 'selected' : ''}>${m.label}</option>`).join('')}</select></label>
      <label class="field"><span>Goal</span><input type="number" name="goal" min="1" max="100000" value="${cur.goal}" inputmode="numeric"></label>
    </div>
    <div class="field"><span>Icon</span><div class="pick-grid">${ACH_ICONS.map(n => `<label class="pick"><input type="radio" name="icon" value="${n}" ${n === cur.icon ? 'checked' : ''}><span>${ic(n)}</span></label>`).join('')}</div></div>
    <div class="field"><span>Colour</span><div class="pick-grid">${GRADS.map((g, i) => `<label class="pick"><input type="radio" name="grad" value="${i}" ${i === gi ? 'checked' : ''}><span class="sw" style="--g1:${g[0]};--g2:${g[1]}"></span></label>`).join('')}</div></div>
    <p class="form-err" id="formErr" role="alert"></p>
    <footer>${a ? (a.base ? `<button type="button" class="btn" data-action="ach-hide:${a.id}">Hide</button>` : `<button type="button" class="btn danger" data-action="ach-delete:${a.id}">Delete</button>`) : ''}<span class="spacer"></span><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn primary">${a ? 'Save' : 'Add'}</button></footer></form>`);
}
function saveAchForm(form) {
  const f = new FormData(form), name = String(f.get('name') || '').trim();
  const err = $('#formErr', form);
  if (!name) { err.textContent = 'Give the achievement a name.'; return; }
  const goal = clamp(parseInt(f.get('goal'), 10) || 1, 1, 100000);
  const vals = { name, desc: String(f.get('desc') || '').trim(), goal, icon: ACH_ICONS.includes(f.get('icon')) ? f.get('icon') : 'star', g: achColour(+f.get('grad')) };
  const id = form.dataset.id, cfg = state.ach;
  if (!id) cfg.custom.push({ id: 'c-' + uid(), metric: METRICS[f.get('metric')] ? f.get('metric') : 'tasks', ...vals });
  else if (ACH_BASE.some(b => b.id === id)) cfg.over[id] = vals;
  else { const i = cfg.custom.findIndex(c => c.id === id); if (i >= 0) cfg.custom[i] = { ...cfg.custom[i], ...vals, metric: METRICS[f.get('metric')] ? f.get('metric') : cfg.custom[i].metric }; }
  save(); closeModal(); rebuildAch(); checkAchievements(); rerender();
}

function renderAchievements(el) {
  const all = buildAch(true), hid = all.filter(a => a.hidden);
  const unlocked = ACH.filter(a => state.achievements[a.id]).length;
  el.innerHTML = `
    <div class="page-head rise"><div><h2>Achievements</h2><p class="sub">Small wins add up. Edit, hide or add your own goals.</p></div>
      <div class="head-actions"><button class="btn primary sm" data-action="ach-new">${ic('plus')} New achievement</button></div></div>
    <div class="card ach-hero rise"><div class="big">${unlocked}<span style="font-size:22px;color:var(--text-3);font-weight:600"> / ${ACH.length}</span></div>
      <div><b>${ACH.length && unlocked === ACH.length ? 'You unlocked everything — legendary!' : 'Keep going!'}</b><div class="progress"><i style="--w:${ACH.length ? (unlocked / ACH.length * 100).toFixed(0) : 0}%"></i></div></div></div>
    <div class="ach-grid">${ACH.map(a => {
      const v = a.val(), ts = state.achievements[a.id], p = clamp(v / a.goal, 0, 1);
      const shown = a.time ? `${fmtMin(Math.min(v, a.goal))} / ${fmtMin(a.goal)}` : `${Math.min(v, a.goal)} / ${a.goal}`;
      return `<div class="card ach lift rise ${ts ? 'unlocked' : 'locked'}"><div class="ach-tools"><button class="icon-btn" data-action="ach-edit:${a.id}" aria-label="Edit ${esc(a.name)}" title="Edit">${ic('edit')}</button></div>
        <div class="ach-top"><div class="badge" style="--g1:${a.g[0]};--g2:${a.g[1]}">${achIcon(a)}</div><div><h4>${esc(a.name)}</h4><p>${esc(a.desc)}</p></div></div>
        <div class="progress"><i style="--w:${(p * 100).toFixed(0)}%"></i></div>
        <div class="ach-foot"><span>${shown}</span><span>${ts ? `Unlocked ${fmtDate(new Date(ts), { month: 'short', day: 'numeric' })}` : 'Locked'}</span></div></div>`;
    }).join('')}</div>
    ${hid.length ? `<h4 class="ach-sub rise">Hidden</h4><div class="chip-row rise">${hid.map(a => `<button class="chip" data-action="ach-show:${a.id}" title="Show again">${ic('plus')} ${esc(a.name)}</button>`).join('')}</div>` : ''}
    <p class="ach-reset rise"><button class="link" data-action="ach-reset">Reset achievements to defaults</button></p>`;
}

/* ---------- Settings ---------- */
const setUI = { tab: 'general' };
const LOOKS = [
  { id: 'sunrise', name: 'Sunrise', c: ['#ff9f0a', '#ff375f'], s: { style: 'classic', accent: 'school', bg: 'sunset', liquid: 70, tint: 20, glassOpacity: 90, theme: 'light' } },
  { id: 'ocean', name: 'Ocean glass', c: ['#0a84ff', '#40c8e0'], s: { style: 'classic', accent: 'blue', bg: 'ocean', liquid: 85, tint: 25, glassOpacity: 80, theme: 'light' } },
  { id: 'forest', name: 'Forest calm', c: ['#30d158', '#00b8a9'], s: { style: 'classic', accent: 'green', bg: 'forest', liquid: 50, tint: 15, glassOpacity: 100, theme: 'light' } },
  { id: 'night', name: 'Night neon', c: ['#bf5af2', '#5e5ce6'], s: { style: 'neon', accent: 'purple', bg: 'aurora' } },
  { id: 'paper', name: 'Pastel paper', c: ['#ffb3c1', '#f5efe2'], s: { style: 'paper', accent: 'pink' } },
  { id: 'campus', name: 'Campus', c: ['#f07a0a', '#ff9f45'], s: { style: 'campus', accent: 'school', theme: 'auto' } },
  { id: 'campus-glass', name: 'Campus glass', c: ['#f07a0a', '#bf5af2'], s: { style: 'campus', accent: 'school', theme: 'auto', glass: true, bg: 'sunset', liquid: 60, tint: 10, glassOpacity: 85 } },
  { id: 'neon-glass', name: 'Neon glass', c: ['#5e5ce6', '#40c8e0'], s: { style: 'neon', accent: 'blue', bg: 'ocean', glass: true, liquid: 70, tint: 15, glassOpacity: 70 } },
  { id: 'paper-glass', name: 'Paper glass', c: ['#ffb3c1', '#ffd8a8'], s: { style: 'paper', accent: 'pink', bg: 'sunset', glass: true, liquid: 55, tint: 10, glassOpacity: 80 } }
];
const SET_TABS = [['general', 'General'], ['appearance', 'Appearance'], ['layout', 'Layout'], ['timer', 'Timer'], ['data', 'Data']];

function listEditor(kind, keys, label, hidden) {
  return keys.map((k, i) => {
    const locked = kind === 'nav' && NAV_LOCKED.includes(k), on = locked || !hidden.includes(k);
    return `<div class="row li"><span class="lbl">${esc(label(k))}</span><div class="btn-row">
      <button class="icon-btn mv up" data-action="move:${kind}|${k}|-1" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>${ic('chev-r')}</button>
      <button class="icon-btn mv dn" data-action="move:${kind}|${k}|1" aria-label="Move down" ${i === keys.length - 1 ? 'disabled' : ''}>${ic('chev-r')}</button>
      <label class="switch"><input type="checkbox" data-tgl="${kind}|${k}" aria-label="Show ${esc(label(k))}" ${on ? 'checked' : ''} ${locked ? 'disabled' : ''}><i></i></label></div></div>`;
  }).join('');
}

function renderSettings(el) {
  const s = state.settings;
  const tmp = document.createElement('div'); renderSettingsBase(tmp);
  const secs = [...tmp.querySelectorAll('.settings > section')];
  const title = n => (n.querySelector('h4') || {}).textContent || '';
  const take = re => secs.filter(n => re.test(title(n))).map(n => n.outerHTML).join('');
  const seg = (key, opts) => `<div class="seg">${opts.map(([v, l]) => `<button class="${String(s[key]) === String(v) ? 'on' : ''}" data-action="pref:${key}=${v}">${l}</button>`).join('')}</div>`;
  const slider = (key, label, min, max, unit, hint) => `<div class="row"><label for="p-${key}">${label}${hint ? `<small>${hint}</small>` : ''}</label><div class="range"><input type="range" id="p-${key}" data-pref="${key}" data-num="1" data-unit="${unit}" min="${min}" max="${max}" value="${s[key]}"><output>${s[key]}${unit}</output></div></div>`;
  const toggle = (key, label, hint) => `<div class="row"><label for="p-${key}">${label}${hint ? `<small>${hint}</small>` : ''}</label><label class="switch"><input type="checkbox" id="p-${key}" data-pref="${key}" ${s[key] ? 'checked' : ''}><i></i></label></div>`;
  const swatch = { school: ['#f07a0a', '#ff9f45'], blue: ['#0a84ff', '#5e5ce6'], purple: ['#bf5af2', '#5e5ce6'], pink: ['#ff375f', '#ff9f0a'], orange: ['#ff9f0a', '#ff453a'], green: ['#30d158', '#00b8a9'] };
  let body = '';
  if (setUI.tab === 'general') body = take(/^(?!Appearance|Focus timer|Data|Keyboard)/);
  else if (setUI.tab === 'timer') body = take(/Focus timer/);
  else if (setUI.tab === 'data') body = take(/Data|Keyboard/);
  else if (setUI.tab === 'appearance') body = `
    <section class="rise"><h4>Looks</h4><div class="looks">${LOOKS.map(l => `<button class="look" data-action="look:${l.id}" style="--c1:${l.c[0]};--c2:${l.c[1]}"><i></i><span>${l.name}</span></button>`).join('')}</div></section>
    <section class="rise"><h4>Colour</h4><div class="card group">
      <div class="row"><span class="lbl">Theme</span>${seg('theme', [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']])}</div>
      <div class="row"><span class="lbl">Accent colour</span><div class="swatches">${Object.keys(swatch).map(k => `<button class="swatch ${s.accent === k ? 'on' : ''}" style="--c1:${swatch[k][0]};--c2:${swatch[k][1]}" data-action="set-accent:${k}" aria-label="${k}" title="${k}"></button>`).join('')}<label class="swatch custom ${s.accent === 'custom' ? 'on' : ''}" title="Custom colour" style="--c1:${s.customAccent || '#0a84ff'};--c2:${s.customAccent || '#0a84ff'}"><input type="color" id="p-customAccent" data-pref="customAccent" value="${esc(s.customAccent || '#0a84ff')}" aria-label="Custom accent colour"></label></div></div>
      <div class="row"><span class="lbl">Background</span>${seg('bg', [['aurora', 'Aurora'], ['sunset', 'Sunset'], ['ocean', 'Ocean'], ['forest', 'Forest'], ['calm', 'Calm'], ['plain', 'Plain']])}</div></div></section>
    <section class="rise"><h4>Shape &amp; glass</h4><div class="card group">
      ${slider('blur', 'Glass blur', 0, 60, 'px', 'Frosted-glass strength')}${slider('radius', 'Corner radius', 6, 34, 'px')}
      <div class="row"><span class="lbl">Density</span>${seg('density', [['compact', 'Compact'], ['comfortable', 'Comfortable'], ['spacious', 'Spacious']])}</div>
      ${s.style !== 'classic' ? toggle('glass', 'Glass effect', 'Frosted, see-through panels in this look') : ''}
      ${toggle('windowFull', 'Fill the whole screen', 'Turn off the floating-window frame on large displays')}</div></section>
    ${s.style === 'classic' || s.glass ? `<section class="rise"><h4>Glass extras</h4><div class="card group">
      ${slider('liquid', 'Liquid glass', 0, 100, '%', 'Shine, depth and light bending — drag to taste')}${slider('glassOpacity', 'Glass opacity', 20, 100, '%', 'Lower = more see-through')}${slider('tint', 'Glass tint', 0, 100, '%', 'Colour the glass with your accent')}${toggle('dynLight', 'Moving light', 'Shine follows your cursor or finger across cards')}</div></section>` : ''}
    ${s.style === 'classic' || s.style === 'neon' || s.glass ? `<section class="rise"><h4>Wallpaper</h4><div class="card group">
      <div class="row"><span class="lbl">Your picture<small>Shows behind the glass · stays on this device</small></span><div class="btn-row">${s.wallpaper ? `<span class="wall-thumb" style="background-image:url('${esc(s.wallpaper)}')"></span>` : ''}<button class="btn sm" data-action="pick-wall">${s.wallpaper ? 'Change' : 'Choose image'}</button>${s.wallpaper ? '<button class="btn sm danger" data-action="clear-wall">Remove</button>' : ''}</div></div>
      ${s.wallpaper ? slider('wallDim', 'Dim', 0, 90, '%', 'Darken the picture so text stays readable') : ''}
      <input type="file" id="wallFile" accept="image/*" hidden></div></section>` : ''}
    <section class="rise"><h4>Text</h4><div class="card group">
      <div class="row"><span class="lbl">Font</span>${seg('font', [['system', 'System'], ['rounded', 'Rounded'], ['serif', 'Serif'], ['mono', 'Mono']])}</div>
      ${slider('fontSize', 'Text size', 12, 20, 'px')}</div></section>
    <section class="rise"><h4>Motion &amp; sidebar</h4><div class="card group">
      <div class="row"><span class="lbl">Animations</span>${seg('motion', [['auto', 'Automatic'], ['full', 'Full'], ['reduce', 'Reduced']])}</div>
      ${slider('drift', 'Background drift', 0, 100, '%', 'Speed of the moving glow — 0 holds it still')}
      ${toggle('sidebarIcons', 'Icons-only sidebar', 'Hide the page names')}${toggle('sidebarKbd', 'Show shortcut numbers', 'The small 1–9 hints beside each page')}</div></section>
    <section class="rise"><div class="btn-row"><button class="btn" data-action="reset-appearance">Reset appearance</button></div></section>`;
  else if (setUI.tab === 'layout') body = `
    <section class="rise"><h4>Start</h4><div class="card group"><div class="row"><label for="p-startPage">Open StudyFlow on</label>
      <select id="p-startPage" data-pref="startPage">${VIEW_ORDER.map(k => `<option value="${k}" ${s.startPage === k ? 'selected' : ''}>${esc(VIEWS[k].title)}</option>`).join('')}</select></div></div></section>
    <section class="rise"><h4>Sidebar pages</h4><div class="card group">${listEditor('nav', navPages(), k => VIEWS[k].title, s.navHidden || [])}</div></section>
    <section class="rise"><h4>Dashboard widgets</h4><div class="card group">${listEditor('widget', widgetList(), k => WIDGETS[k], s.widgetHidden || [])}</div></section>
    <section class="rise"><div class="btn-row"><button class="btn" data-action="reset-layout">Reset layout</button></div></section>`;
  el.innerHTML = `<div class="page-head rise"><div><h2>Settings</h2><p class="sub">Make StudyFlow yours. Everything is saved on this device.</p></div></div>
    <div class="set-tabs rise"><div class="seg" role="tablist">${SET_TABS.map(([k, l]) => `<button role="tab" class="${setUI.tab === k ? 'on' : ''}" data-action="settings-tab:${k}">${l}</button>`).join('')}</div></div>
    <div class="settings">${body}<p class="about rise">StudyFlow · made for focused minds</p></div>`;
}

Object.assign(actions, {
  'settings-tab': t => { setUI.tab = t; rerender(); },
  pref: arg => {
    const i = arg.indexOf('='), k = arg.slice(0, i); let v = arg.slice(i + 1);
    if (/^-?\d+$/.test(v)) v = +v;
    state.settings[k] = v; save(); applyTheme(); rerender();
  },
  move: arg => {
    const [kind, key, d] = arg.split('|'), nav = kind === 'nav';
    const list = nav ? navPages() : widgetList(), i = list.indexOf(key), j = i + (+d);
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    state.settings[nav ? 'navOrder' : 'widgetOrder'] = list; save(); if (nav) renderNav(); rerender();
  },
  'reset-layout': () => { Object.assign(state.settings, { navOrder: [], navHidden: [...EXTRA_PAGES], navV2: true, navV3: true, navV4: true, navV5: true, navV6: true, navV7: true, navV8: true, wgV2: true, lgV2: true, wgV1: true, widgetOrder: [], widgetHidden: [...NEW_WIDGETS], startPage: 'dashboard' }); save(); renderNav(); rerender(); },
  'reset-appearance': () => {
    ['style', 'accent', 'customAccent', 'bg', 'blur', 'liquid', 'tint', 'glassOpacity', 'drift', 'dynLight', 'wallpaper', 'wallDim', 'radius', 'density', 'windowFull', 'font', 'fontSize', 'motion', 'sidebarIcons', 'sidebarKbd'].forEach(k => { state.settings[k] = DEFAULT_SETTINGS[k]; });
    save(); applyTheme(); rerender();
  },
  look: id => { const l = LOOKS.find(x => x.id === id); if (!l) return; Object.assign(state.settings, { glass: false }, l.s); save(); applyTheme(); rerender(); toast({ title: `${l.name} applied`, msg: 'Your wallpaper and other settings are kept.' }); },
  'pick-wall': () => { const f = $('#wallFile'); if (f) f.click(); },
  'clear-wall': () => { state.settings.wallpaper = ''; save(); applyTheme(); rerender(); },
  'ach-new': () => openAchModal(''),
  'ach-edit': id => openAchModal(id),
  'ach-hide': id => { if (!state.ach.hidden.includes(id)) state.ach.hidden.push(id); save(); closeModal(); rebuildAch(); rerender(); },
  'ach-show': id => { state.ach.hidden = state.ach.hidden.filter(x => x !== id); save(); rebuildAch(); checkAchievements(true); rerender(); },
  'ach-delete': id => { state.ach.custom = state.ach.custom.filter(c => c.id !== id); delete state.achievements[id]; save(); closeModal(); rebuildAch(); rerender(); },
  'ach-reset': () => confirmDialog({ title: 'Reset achievements?', msg: 'Your edits, hidden badges and custom achievements are removed. Unlocked default badges stay unlocked.', ok: 'Reset' }, () => {
    state.ach.custom.forEach(c => delete state.achievements[c.id]);
    state.ach = { over: {}, hidden: [], custom: [] }; save(); rebuildAch(); rerender();
  })
});

function onPrefInput(e) {
  const el = e.target, k = el.dataset && el.dataset.pref; if (!k) return;
  let v = el.type === 'checkbox' ? el.checked : el.dataset.num ? +el.value : el.value;
  if (k === 'customAccent') state.settings.accent = 'custom';
  state.settings[k] = v; save(); applyTheme();
  const o = el.parentElement && el.parentElement.querySelector('output'); if (o) o.textContent = v + (el.dataset.unit || '');
  if (k === 'sidebarKbd') renderNav();
  if (e.type === 'change' && (k === 'customAccent' || k === 'startPage' || k === 'glass')) rerender();
}
function loadWallpaper(file) {
  if (!file || !/^image\//.test(file.type)) { toast({ title: 'Please choose an image file' }); return; }
  const img = new Image(), url = URL.createObjectURL(file);
  img.onload = () => {
    const k = Math.min(1, 1600 / Math.max(img.width, img.height)), cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(img.width * k)); cv.height = Math.max(1, Math.round(img.height * k));
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
    let q = .8, data = cv.toDataURL('image/jpeg', q);
    while (data.length > 700000 && q > .35) { q -= .1; data = cv.toDataURL('image/jpeg', q); }
    if (data.length > 1000000) { toast({ title: 'That picture is too large', msg: 'Try a smaller one.' }); return; }
    state.settings.wallpaper = data; save(); applyTheme(); rerender(); toast({ title: 'Wallpaper set' });
  };
  img.onerror = () => { URL.revokeObjectURL(url); toast({ title: 'Couldn’t read that image' }); };
  img.src = url;
}
document.addEventListener('change', e => { if (e.target.id === 'wallFile') loadWallpaper(e.target.files && e.target.files[0]); });
let mxFrame = 0;
document.addEventListener('pointermove', e => {
  const root = document.documentElement; if (root.dataset.glass !== 'on' || root.dataset.dyn !== 'on' || mxFrame) return;
  const c = e.target.closest && e.target.closest('.card'); if (!c) return;
  mxFrame = requestAnimationFrame(() => { mxFrame = 0; const r = c.getBoundingClientRect(); c.style.setProperty('--mx', (e.clientX - r.left) + 'px'); c.style.setProperty('--my', (e.clientY - r.top) + 'px'); });
}, { passive: true });
document.addEventListener('input', onPrefInput);
document.addEventListener('change', onPrefInput);
document.addEventListener('change', e => {
  const t = e.target.dataset && e.target.dataset.tgl; if (!t) return;
  const [kind, key] = t.split('|'), prop = kind === 'nav' ? 'navHidden' : 'widgetHidden';
  const h = new Set(state.settings[prop] || []); e.target.checked ? h.delete(key) : h.add(key);
  state.settings[prop] = [...h]; save(); if (kind === 'nav') renderNav(); 
});
document.addEventListener('submit', e => { if (e.target.id === 'achForm') { e.preventDefault(); saveAchForm(e.target); } });

function todayPlan() {
  const t0 = todayStr(), rank = { high: 0, med: 1, low: 2 };
  const doneToday = state.tasks.filter(t => t.done && t.doneAt && ymd(new Date(t.doneAt)) === t0).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  const list = state.tasks.filter(t => !t.done && t.due && t.due <= t0).sort((a, b) => (a.due < t0 ? 0 : 1) - (b.due < t0 ? 0 : 1) || rank[a.priority] - rank[b.priority]);
  const est = list.reduce((a, t) => a + (t.est || 0), 0), left = Math.max(0, state.settings.goal - minutesOn(t0));
  return `<div class="card rise span-12"><div class="card-title"><h3>Today’s plan</h3><button class="link" data-action="go:tasks">All tasks</button></div>
    ${list.length || doneToday.length ? `<ul>${[...list.slice(0, 6), ...doneToday.slice(0, 4)].map(miniTask).join('')}</ul>${list.length > 6 ? `<p class="sub">+${list.length - 6} more</p>` : ''}
      <p class="plan-foot">${est ? `${fmtMin(est)} planned` : 'No time estimates yet'}${doneToday.length ? ` · ${doneToday.length} done today` : ''} · ${left ? `${fmtMin(left)} left of today’s focus goal` : 'Daily goal already reached'}</p>`
      : `<div class="empty"><h4>Nothing due today</h4><p>Add a due date to a task, or type “tomorrow” or “fri” in the quick-add box.</p></div>`}</div>`;
}
function weeklyReport() {
  const now = Date.now(), wk = 7 * 864e5;
  const mins = (from, to) => [...Array(7)].reduce((a, _, i) => a + minutesOn(ymd(addDays(new Date(), -(from + i)))), 0);
  const tw = mins(0), lw = mins(7);
  const dn = (a, b) => state.tasks.filter(t => t.done && t.doneAt && t.doneAt >= now - b * wk && t.doneAt < now - a * wk).length;
  const tdw = dn(0, 1), tdl = dn(1, 2);
  const days = [...Array(7)].map((_, i) => { const d = addDays(new Date(), -i); return { d, m: minutesOn(ymd(d)) }; }).sort((a, b) => b.m - a.m);
  const best = days[0].m ? fmtDate(days[0].d, { weekday: 'long' }) : '—';
  const delta = (a, b, f) => { const x = a - b; return `<small class="${x > 0 ? 'up' : x < 0 ? 'down' : ''}">${x === 0 ? 'Same as last week' : `${x > 0 ? '▲' : '▼'} ${f(Math.abs(x))} vs last week`}</small>`; };
  return `<div class="card rise span-12"><div class="card-title"><h3>Weekly report</h3><span class="sub" style="margin:0;font-size:13px">last 7 days</span></div>
    <div class="report"><div><b>${fmtMin(tw)}</b><span>Focus time</span>${delta(tw, lw, fmtMin)}</div>
    <div><b>${tdw}</b><span>Tasks completed</span>${delta(tdw, tdl, n => n)}</div>
    <div><b>${esc(best)}</b><span>Best day</span><small>${days[0].m ? fmtMin(days[0].m) + ' focused' : 'No sessions yet'}</small></div></div></div>`;
}
function quickAccess() {
  const pages = visibleNav().filter(k => k !== 'dashboard' && k !== 'settings');
  return `<div class="card rise span-12"><div class="card-title"><h3>Quick access</h3></div><div class="mod-grid">${pages.map(k => { const c = PAGE_COLORS[k]; return `<button class="mod" data-action="go:${k}"><i style="--g1:${c[0]};--g2:${c[1]}">${ic(VIEWS[k].icon)}</i><span>${esc(VIEWS[k].title)}</span></button>`; }).join('')}</div></div>`;
}

/* ==========================================================================
   9d. Grades & habits
   ========================================================================== */
const pctOf = (s, m) => (m > 0 ? s / m * 100 : 0);
const wavg = items => { const w = items.reduce((a, g) => a + (g.weight || 1), 0); return w ? items.reduce((a, g) => a + pctOf(g.score, g.max) * (g.weight || 1), 0) / w : 0; };
const letterOf = p => (p >= 90 ? 'A' : p >= 80 ? 'B' : p >= 70 ? 'C' : p >= 60 ? 'D' : 'F');
const gpaOf = p => (p >= 90 ? 4 : p >= 80 ? 3 : p >= 70 ? 2 : p >= 60 ? 1 : 0);
function gradeSubjects() {
  const m = {};
  state.grades.forEach(g => { (m[g.subject || 'General'] = m[g.subject || 'General'] || []).push(g); });
  return Object.entries(m).map(([name, items]) => ({ name, items: items.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')), avg: wavg(items) })).sort((a, b) => a.name.localeCompare(b.name));
}
function renderGrades(el) {
  const subs = gradeSubjects();
  const overall = subs.length ? subs.reduce((a, s) => a + s.avg, 0) / subs.length : 0;
  const gpa = subs.length ? subs.reduce((a, s) => a + gpaOf(s.avg), 0) / subs.length : 0;
  const best = subs.slice().sort((a, b) => b.avg - a.avg)[0];
  el.innerHTML = `<div class="page-head rise"><div><h2>Grades</h2><p class="sub">${subs.length ? `${plural(state.grades.length, 'result')} across ${plural(subs.length, 'subject')}` : 'Log marks to see averages and a GPA estimate.'}</p></div>
    <div class="head-actions"><button class="btn primary" data-action="new-grade">${ic('plus')} New Grade</button></div></div>
    ${subs.length ? `<div class="grid">
      <div class="card gstat rise span-4"><b>${overall.toFixed(1)}%</b><span>Overall average</span></div>
      <div class="card gstat rise span-4"><b>${gpa.toFixed(2)}</b><span>GPA estimate (4.0 scale)</span></div>
      <div class="card gstat rise span-4"><b>${esc(best.name)}</b><span>Strongest subject · ${best.avg.toFixed(0)}%</span></div>
      ${subs.map(s => `<div class="card rise span-6"><div class="g-head"><h3>${esc(s.name)}</h3><span class="g-letter">${letterOf(s.avg)}</span></div>
        <div class="g-avg"><b>${s.avg.toFixed(1)}%</b><div class="progress"><i style="--w:${clamp(s.avg, 0, 100).toFixed(0)}%"></i></div></div>
        <button class="btn sm need-btn" data-action="need:${esc(s.name)}">${ic('target')} What do I need?</button>
        ${s.items.map(g => `<button class="g-row" data-action="edit-grade:${g.id}"><span class="g-t">${esc(g.title)}${g.weight && g.weight !== 1 ? ` <small>×${g.weight}</small>` : ''}</span><span>${g.score}/${g.max}</span><b>${pctOf(g.score, g.max).toFixed(0)}%</b></button>`).join('')}</div>`).join('')}
    </div>` : `<div class="card rise"><div class="empty">${ic('chart')}<h4>No grades yet</h4><p>Add a test or assignment result to start tracking.</p><button class="btn primary sm" data-action="new-grade">New Grade</button></div></div>`}`;
}
function openGradeModal(id) {
  const g = id ? state.grades.find(x => x.id === id) : null;
  const subjects = [...new Set([...state.tasks.map(t => t.subject), ...state.grades.map(x => x.subject)].filter(Boolean))];
  openModal(`<form class="sheet" id="gradeForm" data-id="${g ? g.id : ''}" novalidate aria-label="${g ? 'Edit grade' : 'New grade'}">
    <header><h3>${g ? 'Edit Grade' : 'New Grade'}</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>
    <label class="field"><span>Title</span><input type="text" name="title" maxlength="80" value="${esc(g ? g.title : '')}" placeholder="e.g. Unit test 2" autocomplete="off"></label>
    <div class="row2"><label class="field"><span>Subject</span><input type="text" name="subject" list="gradeSubjects" maxlength="40" value="${esc(g ? g.subject : '')}" autocomplete="off"></label>
      <label class="field"><span>Date</span><input type="date" name="date" value="${esc(g ? g.date : todayStr())}"></label></div>
    <datalist id="gradeSubjects">${subjects.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
    <div class="row2"><label class="field"><span>Score</span><input type="number" name="score" step="any" min="0" value="${g ? g.score : ''}" inputmode="decimal"></label>
      <label class="field"><span>Out of</span><input type="number" name="max" step="any" min="1" value="${g ? g.max : 100}" inputmode="decimal"></label></div>
    <label class="field"><span>Weight<small> — how much it counts (1 = normal)</small></span><input type="number" name="weight" step="any" min="0.1" max="100" value="${g ? g.weight : 1}"></label>
    <p class="form-err" id="formErr" role="alert"></p>
    <footer>${g ? `<button type="button" class="btn danger" data-action="del-grade:${g.id}">Delete</button>` : ''}<span class="spacer"></span><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn primary">${g ? 'Save' : 'Add'}</button></footer></form>`);
}
function saveGradeForm(form) {
  const f = n => form.elements[n].value.trim(), err = $('#formErr');
  const score = parseFloat(f('score')), max = parseFloat(f('max')), weight = parseFloat(f('weight')) || 1;
  if (!f('title')) { err.textContent = 'Give it a title.'; return; }
  if (!(score >= 0)) { err.textContent = 'Enter your score.'; return; }
  if (!(max > 0)) { err.textContent = '“Out of” must be above zero.'; return; }
  const data = { title: f('title'), subject: f('subject'), date: f('date'), score, max, weight: clamp(weight, 0.1, 100) };
  const g = state.grades.find(x => x.id === form.dataset.id);
  if (g) Object.assign(g, data); else state.grades.push({ id: uid(), ...data });
  save(); closeModal(); rerender();
}

const lastDays = n => [...Array(n)].map((_, i) => ymd(addDays(new Date(), i - n + 1)));
function habitBest(h) {
  const days = [...new Set(h.days)].sort(); let best = 0, run = 0, prev = null;
  days.forEach(d => { run = prev && Math.round((parseYmd(d) - parseYmd(prev)) / 864e5) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = d; });
  return best;
}
function habitStreak(h) {
  const set = new Set(h.days); let d = new Date(), n = 0;
  if (!set.has(ymd(d))) d = addDays(d, -1);
  while (set.has(ymd(d))) { n++; d = addDays(d, -1); }
  return n;
}
function renderHabits(el) {
  const t = todayStr(), done = state.habits.filter(h => h.days.includes(t)).length, days = lastDays(7);
  el.innerHTML = `<div class="page-head rise"><div><h2>Habits</h2><p class="sub">${state.habits.length ? `${done} of ${state.habits.length} done today` : 'Build small daily routines and keep the streak alive.'}</p></div>
    <div class="head-actions"><button class="btn primary" data-action="new-habit">${ic('plus')} New Habit</button></div></div>
    ${state.habits.length ? `<div class="habit-list">${state.habits.map(h => { const c = h.g || GRADS[0], st = habitStreak(h);
      return `<div class="card habit rise" style="--g1:${c[0]};--g2:${c[1]}"><div class="h-top"><span class="h-dot">${ic('check')}</span><div class="h-name"><h3>${esc(h.name)}</h3><small>${st ? `${plural(st, 'day')} streak` : 'No streak yet'} · best ${habitBest(h)} · ${Math.round(lastDays(30).filter(d => h.days.includes(d)).length / 30 * 100)}% last 30 days</small></div>
        <button class="icon-btn" data-action="edit-habit:${h.id}" aria-label="Edit ${esc(h.name)}">${ic('edit')}</button></div>
        <div class="h-days">${days.map(d => `<button class="h-day ${h.days.includes(d) ? 'on' : ''} ${d === t ? 'today' : ''}" data-action="habit-day:${h.id}|${d}" aria-pressed="${h.days.includes(d)}" aria-label="${esc(h.name)} ${d}"><em>${fmtDate(new Date(d + 'T12:00:00'), { weekday: 'narrow' })}</em><i>${ic('check')}</i></button>`).join('')}</div></div>`; }).join('')}</div>`
    : `<div class="card rise"><div class="empty">${ic('repeat')}<h4>No habits yet</h4><p>Try “Read 20 minutes” or “Review flashcards”.</p><button class="btn primary sm" data-action="new-habit">New Habit</button></div></div>`}`;
}
function openHabitModal(id) {
  const h = id ? state.habits.find(x => x.id === id) : null, c = h ? h.g || GRADS[0] : GRADS[0];
  const gi = Math.max(0, GRADS.findIndex(g => g[0] === c[0]));
  openModal(`<form class="sheet small" id="habitForm" data-id="${h ? h.id : ''}" novalidate aria-label="${h ? 'Edit habit' : 'New habit'}">
    <header><h3>${h ? 'Edit Habit' : 'New Habit'}</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>
    <label class="field"><span>Name</span><input type="text" name="name" maxlength="50" value="${esc(h ? h.name : '')}" placeholder="e.g. Read for 20 minutes" autocomplete="off"></label>
    <div class="field"><span>Colour</span><div class="pick-grid">${GRADS.map((g, i) => `<label class="pick"><input type="radio" name="grad" value="${i}" ${i === gi ? 'checked' : ''}><span class="sw" style="--g1:${g[0]};--g2:${g[1]}"></span></label>`).join('')}</div></div>
    <p class="form-err" id="formErr" role="alert"></p>
    <footer>${h ? `<button type="button" class="btn danger" data-action="del-habit:${h.id}">Delete</button>` : ''}<span class="spacer"></span><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn primary">${h ? 'Save' : 'Add'}</button></footer></form>`);
}
function saveHabitForm(form) {
  const name = form.elements.name.value.trim(); if (!name) { $('#formErr').textContent = 'Give the habit a name.'; return; }
  const g = achColour(+(new FormData(form).get('grad'))), h = state.habits.find(x => x.id === form.dataset.id);
  if (h) { h.name = name; h.g = g; } else state.habits.push({ id: uid(), name, g, days: [], created: Date.now() });
  save(); closeModal(); rerender();
}
Object.assign(actions, {
  'new-grade': () => openGradeModal(), 'edit-grade': id => openGradeModal(id),
  'del-grade': id => { state.grades = state.grades.filter(g => g.id !== id); save(); closeModal(); rerender(); },
  'new-habit': () => openHabitModal(), 'edit-habit': id => openHabitModal(id),
  'del-habit': id => confirmDialog({ title: 'Delete this habit?', msg: 'Its check-in history will be removed.', ok: 'Delete', danger: true }, () => { state.habits = state.habits.filter(h => h.id !== id); save(); closeModal(); rerender(); }),
  'habit-day': arg => {
    const [id, day] = arg.split('|'), h = state.habits.find(x => x.id === id); if (!h || day > todayStr()) return;
    h.days = h.days.includes(day) ? h.days.filter(d => d !== day) : [...h.days, day]; save(); rerender();
  }
});
document.addEventListener('submit', e => {
  if (e.target.id === 'gradeForm') { e.preventDefault(); saveGradeForm(e.target); }
  else if (e.target.id === 'habitForm') { e.preventDefault(); saveHabitForm(e.target); }
});

/* ==========================================================================
   9e. Goals & journal
   ========================================================================== */
const MOODS = [['😞', 'Rough'], ['😕', 'Meh'], ['😐', 'Okay'], ['🙂', 'Good'], ['😄', 'Great']];
const daysLeft = d => d ? Math.round((new Date(d + 'T12:00:00') - new Date(todayStr() + 'T12:00:00')) / 864e5) : null;
function weekMinutes() {
  const from = ymd(addDays(new Date(), -6));
  return Math.round(state.sessions.filter(s => s && s.date >= from && s.mode !== 'break').reduce((a, s) => a + (s.minutes || 0), 0));
}
function renderGoals(el) {
  const wk = weekMinutes(), wg = +state.settings.weeklyGoal || 0;
  const open = state.goals.filter(g => g.value < g.target), done = state.goals.filter(g => g.value >= g.target);
  const card = g => { const p = clamp(g.value / g.target * 100, 0, 100), dl = daysLeft(g.due), fin = g.value >= g.target;
    return `<div class="card goal rise span-6 ${fin ? 'fin' : ''}"><div class="g-head"><h3>${esc(g.title)}</h3><button class="icon-btn" data-action="edit-goal:${g.id}" aria-label="Edit ${esc(g.title)}">${ic('edit')}</button></div>
      <div class="g-avg"><b>${+g.value.toFixed(1)}<small> / ${g.target}${g.unit ? ' ' + esc(g.unit) : ''}</small></b><div class="progress"><i style="--w:${p.toFixed(0)}%"></i></div></div>
      <div class="goal-foot"><span>${fin ? 'Completed 🎉' : dl === null ? 'No deadline' : dl < 0 ? `${plural(-dl, 'day')} overdue` : dl === 0 ? 'Due today' : `${plural(dl, 'day')} left`}</span>
      <span class="goal-btns"><button class="btn sm" data-action="goal-step:${g.id}|-1" aria-label="Decrease">−</button><button class="btn sm primary" data-action="goal-step:${g.id}|1" aria-label="Increase">+${+g.step || 1}</button></span></div></div>`; };
  el.innerHTML = `<div class="page-head rise"><div><h2>Goals</h2><p class="sub">Set targets and watch your progress fill up.</p></div>
    <div class="head-actions"><button class="btn primary" data-action="new-goal">${ic('plus')} New Goal</button></div></div>
    <div class="grid"><div class="card rise span-12 wk-goal"><div class="g-head"><h3>Weekly focus goal</h3><button class="btn sm" data-action="weekly-goal">${wg ? 'Change' : 'Set goal'}</button></div>
      ${wg ? `<div class="g-avg"><b>${wk}<small> / ${wg} min this week</small></b><div class="progress"><i style="--w:${clamp(wk / wg * 100, 0, 100).toFixed(0)}%"></i></div></div><p class="sub">${wk >= wg ? 'Goal reached — great work!' : `${wg - wk} minutes to go over the last 7 days.`}</p>`
      : `<p class="sub">Choose how many minutes you want to focus each week. Timer sessions count automatically.</p>`}</div>
    ${open.map(card).join('')}${done.length ? `<h3 class="sec-title span-12">Completed</h3>${done.map(card).join('')}` : ''}
    ${state.goals.length ? '' : `<div class="card rise span-12"><div class="empty">${ic('target')}<h4>No goals yet</h4><p>Try “Read 5 books” or “Finish 30 practice papers”.</p><button class="btn primary sm" data-action="new-goal">New Goal</button></div></div>`}</div>`;
}
function openGoalModal(id) {
  const g = id ? state.goals.find(x => x.id === id) : null;
  openModal(`<form class="sheet" id="goalForm" data-id="${g ? g.id : ''}" novalidate aria-label="${g ? 'Edit goal' : 'New goal'}">
    <header><h3>${g ? 'Edit Goal' : 'New Goal'}</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>
    <label class="field"><span>Goal</span><input type="text" name="title" maxlength="80" value="${esc(g ? g.title : '')}" placeholder="e.g. Solve 100 maths problems" autocomplete="off"></label>
    <div class="row2"><label class="field"><span>Target</span><input type="number" name="target" min="1" step="any" value="${g ? g.target : ''}" inputmode="decimal"></label>
      <label class="field"><span>Unit<small> — optional</small></span><input type="text" name="unit" maxlength="20" value="${esc(g ? g.unit || '' : '')}" placeholder="problems"></label></div>
    <div class="row2"><label class="field"><span>Progress so far</span><input type="number" name="value" min="0" step="any" value="${g ? g.value : 0}" inputmode="decimal"></label>
      <label class="field"><span>Step size</span><input type="number" name="step" min="0.1" step="any" value="${g ? g.step || 1 : 1}" inputmode="decimal"></label></div>
    <label class="field"><span>Deadline<small> — optional</small></span><input type="date" name="due" value="${esc(g ? g.due || '' : '')}"></label>
    <p class="form-err" id="formErr" role="alert"></p>
    <footer>${g ? `<button type="button" class="btn danger" data-action="del-goal:${g.id}">Delete</button>` : ''}<span class="spacer"></span><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn primary">${g ? 'Save' : 'Add'}</button></footer></form>`);
}
function saveGoalForm(form) {
  const f = n => form.elements[n].value.trim(), err = $('#formErr'), target = parseFloat(f('target'));
  if (!f('title')) { err.textContent = 'Give the goal a name.'; return; }
  if (!(target > 0)) { err.textContent = 'Target must be above zero.'; return; }
  const data = { title: f('title'), target, unit: f('unit'), value: Math.max(0, parseFloat(f('value')) || 0), step: Math.max(0.1, parseFloat(f('step')) || 1), due: f('due') };
  const g = state.goals.find(x => x.id === form.dataset.id);
  if (g) Object.assign(g, data); else state.goals.push({ id: uid(), created: Date.now(), ...data });
  save(); closeModal(); rerender();
}
const journalOn = d => state.journal.find(x => x.date === d);
const jSel = { date: null };
function renderJournal(el) {
  const day = jSel.date || todayStr(), cur = journalOn(day) || { mood: 0, text: '' }, week = lastDays(14);
  const entries = state.journal.slice().sort((a, b) => b.date.localeCompare(a.date));
  const rated = entries.filter(x => x.mood).slice(0, 14), avg = rated.length ? rated.reduce((a, x) => a + x.mood, 0) / rated.length : 0;
  el.innerHTML = `<div class="page-head rise"><div><h2>Journal</h2><p class="sub">${entries.length ? `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}${avg ? ` · recent mood ${MOODS[Math.round(avg) - 1][0]}` : ''}` : 'A private place to reflect on how study is going.'}</p></div></div>
    <div class="card rise journal-card"><div class="j-top"><b>${day === todayStr() ? 'Today' : esc(fmtDate(new Date(day + 'T12:00:00'), { weekday: 'long', month: 'short', day: 'numeric' }))}</b>
      <input type="date" id="jDate" value="${day}" max="${todayStr()}" aria-label="Entry date"></div>
      <div class="moods" role="radiogroup" aria-label="Mood">${MOODS.map((m, i) => `<button class="mood ${cur.mood === i + 1 ? 'on' : ''}" data-action="mood:${i + 1}" role="radio" aria-checked="${cur.mood === i + 1}" aria-label="${m[1]}"><span>${m[0]}</span><small>${m[1]}</small></button>`).join('')}</div>
      <textarea id="jText" rows="6" maxlength="5000" placeholder="What did you learn today? What was hard? What will you do tomorrow?">${esc(cur.text)}</textarea>
      <div class="j-foot"><small id="jSaved">${cur.text || cur.mood ? 'Saved' : ''}</small>${journalOn(day) ? '<button class="btn danger sm" data-action="del-entry">Delete entry</button>' : ''}</div></div>
    ${rated.length ? `<div class="card rise"><h3>Mood · last 14 days</h3><div class="mood-strip">${week.map(d => { const e = journalOn(d); return `<button class="ms ${e && e.mood ? 'has' : ''}" data-action="j-open:${d}" title="${d}" aria-label="${d}">${e && e.mood ? MOODS[e.mood - 1][0] : '·'}</button>`; }).join('')}</div></div>` : ''}
    ${entries.length ? `<div class="card rise"><h3>Past entries</h3>${entries.map(x => `<button class="j-row" data-action="j-open:${x.date}"><span>${x.mood ? MOODS[x.mood - 1][0] : '📝'}</span><span class="j-d">${esc(fmtDate(new Date(x.date + 'T12:00:00'), { month: 'short', day: 'numeric', year: 'numeric' }))}</span><span class="j-p">${esc((x.text || '').replace(/\s+/g, ' ').slice(0, 90)) || '—'}</span></button>`).join('')}</div>` : ''}`;
}
function journalSet(patch) {
  const day = jSel.date || todayStr(); let e = journalOn(day);
  if (!e) { e = { id: uid(), date: day, mood: 0, text: '' }; state.journal.push(e); }
  Object.assign(e, patch);
  if (!e.mood && !e.text.trim()) state.journal = state.journal.filter(x => x !== e);
  save(); return e;
}
let jTimer = 0;
Object.assign(actions, {
  'new-goal': () => openGoalModal(), 'edit-goal': id => openGoalModal(id),
  'del-goal': id => { state.goals = state.goals.filter(g => g.id !== id); save(); closeModal(); rerender(); },
  'goal-step': arg => { const [id, dir] = arg.split('|'), g = state.goals.find(x => x.id === id); if (!g) return;
    g.value = Math.max(0, +(g.value + (+dir) * (g.step || 1)).toFixed(2)); save(); rerender(); },
  'weekly-goal': () => { const v = window.prompt('Weekly focus goal in minutes (0 to turn off):', state.settings.weeklyGoal || 300);
    if (v === null) return; state.settings.weeklyGoal = clamp(parseInt(v, 10) || 0, 0, 5000); save(); rerender(); },
  mood: n => { journalSet({ mood: (journalOn(jSel.date || todayStr()) || {}).mood === +n ? 0 : +n }); rerender(); },
  'j-open': d => { jSel.date = d; rerender(); window.scrollTo({ top: 0, behavior: 'smooth' }); },
  'del-entry': () => confirmDialog({ title: 'Delete this entry?', msg: 'This cannot be undone.', ok: 'Delete', danger: true }, () => { const d = jSel.date || todayStr(); state.journal = state.journal.filter(x => x.date !== d); save(); rerender(); })
});
document.addEventListener('input', e => {
  if (e.target.id !== 'jText') return;
  const v = e.target.value; clearTimeout(jTimer);
  jTimer = setTimeout(() => { journalSet({ text: v }); const s = $('#jSaved'); if (s) s.textContent = 'Saved'; }, 400);
});
document.addEventListener('change', e => { if (e.target.id === 'jDate' && e.target.value) { clearTimeout(jTimer); jSel.date = e.target.value; rerender(); } });
document.addEventListener('submit', e => { if (e.target.id === 'goalForm') { e.preventDefault(); saveGoalForm(e.target); } });

/* ==========================================================================
   9f. Insights & reading list
   ========================================================================== */
function renderInsights(el) {
  const ss = state.sessions.filter(s => s && s.date), total = ss.reduce((a, s) => a + (s.minutes || 0), 0);
  const byDay = {}; ss.forEach(s => { byDay[s.date] = (byDay[s.date] || 0) + (s.minutes || 0); });
  const subj = {}; ss.forEach(s => { const t = state.tasks.find(x => x.id === s.taskId), k = (t && t.subject) || 'No subject'; subj[k] = (subj[k] || 0) + (s.minutes || 0); });
  const subjects = Object.entries(subj).sort((a, b) => b[1] - a[1]).slice(0, 6), maxS = subjects.length ? subjects[0][1] : 1;
  const dow = [0, 0, 0, 0, 0, 0, 0]; Object.entries(byDay).forEach(([d, m]) => { dow[new Date(d + 'T12:00:00').getDay()] += m; });
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], bi = dow.indexOf(Math.max(...dow)), maxD = Math.max(1, ...dow);
  const activeDays = Object.keys(byDay).length, longest = Math.max(0, ...Object.values(byDay));
  const hm = [...Array(84)].map((_, i) => { const d = ymd(addDays(new Date(), i - 83)); return [d, byDay[d] || 0]; });
  const lvl = m => (m <= 0 ? 0 : m < 25 ? 1 : m < 60 ? 2 : m < 120 ? 3 : 4);
  const hrs = m => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`);
  el.innerHTML = `<div class="page-head rise"><div><h2>Insights</h2><p class="sub">${ss.length ? 'Your study habits at a glance.' : 'Complete a few focus sessions and your patterns will show up here.'}</p></div></div>
    <div class="grid">
      <div class="card gstat rise span-3"><b>${hrs(Math.round(total))}</b><span>Total focus time</span></div>
      <div class="card gstat rise span-3"><b>${ss.length}</b><span>Sessions</span></div>
      <div class="card gstat rise span-3"><b>${activeDays}</b><span>Active days</span></div>
      <div class="card gstat rise span-3"><b>${ss.length ? names[bi] : '—'}</b><span>Best day · ${ss.length ? hrs(Math.round(dow[bi])) : ''}</span></div>
      <div class="card rise span-12"><h3>Last 12 weeks</h3><div class="heat" role="img" aria-label="Study activity heatmap">${hm.map(([d, m]) => `<i class="l${lvl(m)}" title="${d}: ${Math.round(m)} min"></i>`).join('')}</div>
        <div class="heat-key"><small>Less</small><i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i><small>More</small></div></div>
      <div class="card rise span-6"><h3>By subject</h3>${subjects.length ? subjects.map(([n, m]) => `<div class="bar-row"><span>${esc(n)}</span><div class="progress"><i style="--w:${(m / maxS * 100).toFixed(0)}%"></i></div><b>${hrs(Math.round(m))}</b></div>`).join('') : '<p class="sub">Link timer sessions to tasks with a subject to see this.</p>'}</div>
      <div class="card rise span-6"><h3>By weekday</h3>${[1, 2, 3, 4, 5, 6, 0].map(i => `<div class="bar-row"><span>${names[i]}</span><div class="progress"><i style="--w:${(dow[i] / maxD * 100).toFixed(0)}%"></i></div><b>${hrs(Math.round(dow[i]))}</b></div>`).join('')}
        ${longest ? `<p class="sub" style="margin-top:10px">Longest day: ${hrs(Math.round(longest))}</p>` : ''}</div>
    </div>`;
}
const BOOK_ST = [['want', 'Want to read'], ['reading', 'Reading'], ['done', 'Finished']];
function renderReading(el) {
  const by = s => state.reading.filter(b => b.status === s);
  el.innerHTML = `<div class="page-head rise"><div><h2>Reading</h2><p class="sub">${state.reading.length ? `${by('done').length} finished · ${by('reading').length} in progress` : 'Keep track of books, papers and articles.'}</p></div>
    <div class="head-actions"><button class="btn primary" data-action="new-book">${ic('plus')} Add Book</button></div></div>
    ${state.reading.length ? `<div class="grid">${BOOK_ST.map(([k, label]) => by(k).length ? `<h3 class="sec-title span-12">${label}</h3>${by(k).map(b => { const p = b.pages ? clamp(b.page / b.pages * 100, 0, 100) : (b.status === 'done' ? 100 : 0);
      return `<div class="card book rise span-6"><div class="g-head"><div><h3>${esc(b.title)}</h3>${b.author ? `<small>${esc(b.author)}</small>` : ''}</div><button class="icon-btn" data-action="edit-book:${b.id}" aria-label="Edit ${esc(b.title)}">${ic('edit')}</button></div>
        ${b.pages ? `<div class="g-avg"><b>${b.page || 0}<small> / ${b.pages} pages</small></b><div class="progress"><i style="--w:${p.toFixed(0)}%"></i></div></div>` : ''}
        ${b.status === 'reading' && b.pages ? `<div class="goal-foot"><span>${Math.round(p)}%</span><span class="goal-btns"><button class="btn sm" data-action="book-page:${b.id}|-10">−10</button><button class="btn sm primary" data-action="book-page:${b.id}|10">+10</button></span></div>` : ''}</div>`; }).join('')}` : '').join('')}</div>`
    : `<div class="card rise"><div class="empty">${ic('bulb')}<h4>Your shelf is empty</h4><p>Add what you’re reading and track pages as you go.</p><button class="btn primary sm" data-action="new-book">Add Book</button></div></div>`}`;
}
function openBookModal(id) {
  const b = id ? state.reading.find(x => x.id === id) : null;
  openModal(`<form class="sheet" id="bookForm" data-id="${b ? b.id : ''}" novalidate aria-label="${b ? 'Edit book' : 'Add book'}">
    <header><h3>${b ? 'Edit Book' : 'Add Book'}</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>
    <label class="field"><span>Title</span><input type="text" name="title" maxlength="100" value="${esc(b ? b.title : '')}" autocomplete="off"></label>
    <label class="field"><span>Author<small> — optional</small></span><input type="text" name="author" maxlength="60" value="${esc(b ? b.author || '' : '')}" autocomplete="off"></label>
    <div class="row2"><label class="field"><span>Total pages</span><input type="number" name="pages" min="0" value="${b ? b.pages || '' : ''}" inputmode="numeric"></label>
      <label class="field"><span>Current page</span><input type="number" name="page" min="0" value="${b ? b.page || 0 : 0}" inputmode="numeric"></label></div>
    <label class="field"><span>Status</span><select name="status">${BOOK_ST.map(([k, l]) => `<option value="${k}" ${(b ? b.status : 'reading') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <p class="form-err" id="formErr" role="alert"></p>
    <footer>${b ? `<button type="button" class="btn danger" data-action="del-book:${b.id}">Delete</button>` : ''}<span class="spacer"></span><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn primary">${b ? 'Save' : 'Add'}</button></footer></form>`);
}
function saveBookForm(form) {
  const f = n => form.elements[n].value.trim(); if (!f('title')) { $('#formErr').textContent = 'Enter a title.'; return; }
  const pages = Math.max(0, parseInt(f('pages'), 10) || 0); let page = Math.max(0, parseInt(f('page'), 10) || 0), status = f('status');
  if (pages) page = Math.min(page, pages);
  if (pages && page >= pages) status = 'done';
  const data = { title: f('title'), author: f('author'), pages, page, status };
  const b = state.reading.find(x => x.id === form.dataset.id);
  if (b) Object.assign(b, data); else state.reading.push({ id: uid(), created: Date.now(), ...data });
  save(); closeModal(); rerender();
}
Object.assign(actions, {
  'new-book': () => openBookModal(), 'edit-book': id => openBookModal(id),
  'del-book': id => { state.reading = state.reading.filter(b => b.id !== id); save(); closeModal(); rerender(); },
  'book-page': arg => { const [id, n] = arg.split('|'), b = state.reading.find(x => x.id === id); if (!b) return;
    b.page = clamp((b.page || 0) + (+n), 0, b.pages || 1e5); if (b.pages && b.page >= b.pages) { b.status = 'done'; toast({ title: 'Finished!', msg: b.title }); } save(); rerender(); }
});
document.addEventListener('submit', e => { if (e.target.id === 'bookForm') { e.preventDefault(); saveBookForm(e.target); } });

/* ==========================================================================
   9g. Timetable & calculator
   ========================================================================== */
const DAYN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const tt = { day: null };
function renderTimetable(el) {
  const today = new Date().getDay(), sel = tt.day === null ? today : tt.day;
  const order = [1, 2, 3, 4, 5, 6, 0], list = d => state.classes.filter(c => c.day === d).sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  const items = list(sel), nowT = `${String(new Date().getHours()).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}`;
  el.innerHTML = `<div class="page-head rise"><div><h2>Timetable</h2><p class="sub">${state.classes.length ? `${plural(state.classes.length, 'class')} each week` : 'Add your weekly classes so you always know what’s next.'}</p></div>
    <div class="head-actions"><button class="btn primary" data-action="new-class">${ic('plus')} Add Class</button></div></div>
    <div class="tt-tabs rise" role="tablist">${order.map(d => `<button class="tt-tab ${d === sel ? 'on' : ''} ${d === today ? 'today' : ''}" role="tab" aria-selected="${d === sel}" data-action="tt-day:${d}">${DAYN[d].slice(0, 3)}<small>${list(d).length || ''}</small></button>`).join('')}</div>
    <div class="card rise">${items.length ? items.map(c => { const on = sel === today && c.start && c.end && c.start <= nowT && nowT < c.end;
      return `<button class="class-row ${on ? 'now' : ''}" data-action="edit-class:${c.id}" style="--cc:${safeColor(c.color || '#0a84ff')}"><span class="c-time">${esc(c.start || '—')}<small>${esc(c.end || '')}</small></span><span class="c-bar"></span><span class="c-info"><b>${esc(c.name)}</b><small>${[c.room, c.teacher].filter(Boolean).map(esc).join(' · ')}</small></span>${on ? '<em class="c-now">Now</em>' : ''}</button>`; }).join('')
      : `<div class="empty">${ic('calendar')}<h4>No classes on ${DAYN[sel]}</h4><p>Enjoy the free time, or add a class.</p><button class="btn primary sm" data-action="new-class">Add Class</button></div>`}</div>`;
}
function openClassModal(id) {
  const c = id ? state.classes.find(x => x.id === id) : null, day = c ? c.day : (tt.day === null ? new Date().getDay() : tt.day);
  const cols = ['#0a84ff', '#30d158', '#ff9f0a', '#ff375f', '#bf5af2', '#40c8e0'];
  openModal(`<form class="sheet" id="classForm" data-id="${c ? c.id : ''}" novalidate aria-label="${c ? 'Edit class' : 'Add class'}">
    <header><h3>${c ? 'Edit Class' : 'Add Class'}</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>
    <label class="field"><span>Subject</span><input type="text" name="name" maxlength="50" value="${esc(c ? c.name : '')}" placeholder="e.g. Physics" autocomplete="off"></label>
    <label class="field"><span>Day(s)</span><div class="day-pick">${[1, 2, 3, 4, 5, 6, 0].map(d => `<label><input type="${c ? 'radio' : 'checkbox'}" name="day" value="${d}" ${d === day ? 'checked' : ''}><span>${DAYN[d].slice(0, 3)}</span></label>`).join('')}</div></label>
    <div class="row2"><label class="field"><span>Starts</span><input type="time" name="start" value="${esc(c ? c.start || '' : '09:00')}"></label><label class="field"><span>Ends</span><input type="time" name="end" value="${esc(c ? c.end || '' : '10:00')}"></label></div>
    <div class="row2"><label class="field"><span>Room<small> — optional</small></span><input type="text" name="room" maxlength="30" value="${esc(c ? c.room || '' : '')}"></label><label class="field"><span>Teacher<small> — optional</small></span><input type="text" name="teacher" maxlength="40" value="${esc(c ? c.teacher || '' : '')}"></label></div>
    <div class="field"><span>Colour</span><div class="pick-grid">${cols.map((x, i) => `<label class="pick"><input type="radio" name="color" value="${x}" ${(c ? (c.color || cols[0]) : cols[0]) === x ? 'checked' : ''}><span class="sw" style="--g1:${x};--g2:${x}"></span></label>`).join('')}</div></div>
    <p class="form-err" id="formErr" role="alert"></p>
    <footer>${c ? `<button type="button" class="btn danger" data-action="del-class:${c.id}">Delete</button>` : ''}<span class="spacer"></span><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn primary">${c ? 'Save' : 'Add'}</button></footer></form>`);
}
function saveClassForm(form) {
  const fd = new FormData(form), name = String(fd.get('name') || '').trim(), days = fd.getAll('day').map(Number), err = $('#formErr');
  const start = fd.get('start') || '', end = fd.get('end') || '';
  if (!name) { err.textContent = 'Enter a subject.'; return; }
  if (!days.length) { err.textContent = 'Pick at least one day.'; return; }
  if (start && end && end <= start) { err.textContent = 'End time must be after the start.'; return; }
  const base = { name, start, end, room: String(fd.get('room') || '').trim(), teacher: String(fd.get('teacher') || '').trim(), color: fd.get('color') || '#0a84ff' };
  const c = state.classes.find(x => x.id === form.dataset.id);
  if (c) Object.assign(c, base, { day: days[0] }); else days.forEach(d => state.classes.push({ id: uid(), day: d, ...base }));
  save(); closeModal(); rerender();
}
const calc = { expr: '', out: '0', hist: [] };
function calcEval(src) {
  const s = src.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/π/g, `(${Math.PI})`).replace(/\^/g, '**').replace(/√\(/g, 'Math.sqrt(').replace(/%/g, '/100');
  if (!/^[0-9+\-*/().\sMathsqrt*e]*$/.test(s)) throw new Error('bad');
  const v = Function(`"use strict"; return (${s || 0});`)();
  if (typeof v !== 'number' || !isFinite(v)) throw new Error('bad');
  return +v.toPrecision(12);
}
function renderCalc(el) {
  const keys = ['C', '(', ')', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '0', '.', '⌫', '=', '√(', '^', '%', 'π'];
  el.innerHTML = `<div class="page-head rise"><div><h2>Calculator</h2><p class="sub">Quick sums without leaving your notes.</p></div></div>
    <div class="card rise calc"><div class="calc-screen" aria-live="polite"><small id="cExpr">${esc(calc.expr) || '&nbsp;'}</small><b id="cOut">${esc(calc.out)}</b></div>
    <div class="calc-keys">${keys.map(k => `<button class="ck ${/[÷×−+=]/.test(k) ? 'op' : ''} ${k === 'C' ? 'clr' : ''} ${k === '=' ? 'eq' : ''}" data-action="ck:${k}">${k}</button>`).join('')}</div>
    ${calc.hist.length ? `<div class="calc-hist">${calc.hist.slice(-4).reverse().map(h => `<button data-action="ck-use:${esc(h[1])}">${esc(h[0])} = <b>${esc(h[1])}</b></button>`).join('')}</div>` : ''}</div>`;
}
function calcKey(k) {
  if (k === 'C') { calc.expr = ''; calc.out = '0'; }
  else if (k === '⌫') calc.expr = calc.expr.slice(0, -1);
  else if (k === '=') { try { const r = String(calcEval(calc.expr)); if (calc.expr) calc.hist.push([calc.expr, r]); calc.expr = r; calc.out = r; } catch (e) { calc.out = 'Error'; } return; }
  else calc.expr += k;
  try { if (calc.expr) calc.out = String(calcEval(calc.expr)); } catch (e) { /* keep last */ }
  if (!calc.expr) calc.out = '0';
}
Object.assign(actions, {
  'tt-day': d => { tt.day = +d; rerender(); },
  'new-class': () => openClassModal(), 'edit-class': id => openClassModal(id),
  'del-class': id => { state.classes = state.classes.filter(c => c.id !== id); save(); closeModal(); rerender(); },
  ck: k => { calcKey(k); rerender(); }, 'ck-use': v => { calc.expr = v; calc.out = v; rerender(); }
});
document.addEventListener('submit', e => { if (e.target.id === 'classForm') { e.preventDefault(); saveClassForm(e.target); } });

/* ==========================================================================
   9g2. Planner (time blocks) · Wellbeing (water & sleep) · Sticky board
   ========================================================================== */
const pl = { date: null }, ST_COLS = ['#ffd60a', '#ff9f0a', '#ff6b8a', '#bf5af2', '#40c8e0', '#30d158'];
const plDate = () => pl.date || todayStr();
const hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
function renderPlanner(el) {
  const day = plDate(), isToday = day === todayStr(), list = (state.planner[day] || []).slice().sort((a, b) => a.start.localeCompare(b.start));
  const nowT = hm(new Date()), mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const total = list.reduce((s, b) => s + Math.max(0, mins(b.end) - mins(b.start)), 0);
  const dueTasks = state.tasks.filter(t => !t.done && t.due === day && !list.some(b => b.taskId === t.id));
  el.innerHTML = `<div class="page-head rise"><div><h2>Planner</h2><p class="sub">${list.length ? `${plural(list.length, 'block')} · ${Math.floor(total / 60)}h ${total % 60}m planned` : 'Plan your day in time blocks.'}</p></div>
    <div class="head-actions"><button class="btn primary" data-action="new-block">${ic('plus')} Add Block</button></div></div>
    <div class="pl-nav rise"><button class="icon-btn" data-action="pl-go:-1" aria-label="Previous day">${ic('chev-l')}</button>
      <button class="pl-date" data-action="pl-today">${isToday ? 'Today · ' : ''}${fmtDate(parseYmd(day), { weekday: 'long', day: 'numeric', month: 'short' })}</button>
      <button class="icon-btn" data-action="pl-go:1" aria-label="Next day">${ic('chev-r')}</button></div>
    <div class="card rise">${list.length ? list.map(b => { const on = isToday && b.start <= nowT && nowT < b.end;
      return `<div class="pl-row ${on ? 'now' : ''} ${b.done ? 'done' : ''}" style="--cc:${safeColor(b.color || '#0a84ff')}"><button class="pl-chk" data-action="pl-done:${b.id}" aria-label="Mark done">${b.done ? ic('check') : ''}</button>
        <button class="pl-main" data-action="edit-block:${b.id}"><span class="c-time">${esc(b.start)}<small>${esc(b.end)}</small></span><span class="c-bar"></span><span class="c-info"><b>${esc(b.title)}</b><small>${Math.max(0, mins(b.end) - mins(b.start))} min</small></span></button>${on ? '<em class="c-now">Now</em>' : ''}</div>`; }).join('')
      : `<div class="empty">${ic('calendar')}<h4>Nothing planned</h4><p>Block out time for study, breaks and rest.</p><button class="btn primary sm" data-action="new-block">Add Block</button></div>`}</div>
    ${top3Card(day)}
    ${dueTasks.length ? `<div class="card rise pl-tasks"><h3>Tasks due this day</h3>${dueTasks.slice(0, 6).map(t => `<button class="pl-t" data-action="pl-addtask:${t.id}"><span>${esc(t.title)}</span><small>+ Add as block</small></button>`).join('')}</div>` : ''}`;
}
function openBlockModal(id) {
  const day = plDate(), b = id ? (state.planner[day] || []).find(x => x.id === id) : null, cols = ['#0a84ff', '#30d158', '#ff9f0a', '#ff375f', '#bf5af2', '#40c8e0'];
  const now = new Date(), s0 = `${pad(Math.min(23, now.getHours() + 1))}:00`, e0 = `${pad(Math.min(23, now.getHours() + 2))}:00`;
  openModal(`<form class="sheet" id="blockForm" data-id="${b ? b.id : ''}" novalidate aria-label="${b ? 'Edit block' : 'Add block'}">
    <header><h3>${b ? 'Edit Block' : 'Add Block'}</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>
    <label class="field"><span>What are you doing?</span><input type="text" name="title" maxlength="60" value="${esc(b ? b.title : '')}" placeholder="e.g. Revise Chapter 4" autocomplete="off"></label>
    <div class="row2"><label class="field"><span>Starts</span><input type="time" name="start" value="${esc(b ? b.start : s0)}"></label><label class="field"><span>Ends</span><input type="time" name="end" value="${esc(b ? b.end : e0)}"></label></div>
    <div class="field"><span>Colour</span><div class="pick-grid">${cols.map(x => `<label class="pick"><input type="radio" name="color" value="${x}" ${(b ? (b.color || cols[0]) : cols[0]) === x ? 'checked' : ''}><span class="sw" style="--g1:${x};--g2:${x}"></span></label>`).join('')}</div></div>
    <p class="form-err" id="formErr" role="alert"></p>
    <footer>${b ? `<button type="button" class="btn danger" data-action="del-block:${b.id}">Delete</button>` : ''}<span class="spacer"></span><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn primary">${b ? 'Save' : 'Add'}</button></footer></form>`);
}
function saveBlockForm(form) {
  const fd = new FormData(form), title = String(fd.get('title') || '').trim(), start = fd.get('start') || '', end = fd.get('end') || '', err = $('#formErr');
  if (!title) { err.textContent = 'Enter a title.'; return; }
  if (!start || !end) { err.textContent = 'Pick a start and end time.'; return; }
  if (end <= start) { err.textContent = 'End time must be after the start.'; return; }
  const day = plDate(), arr = state.planner[day] || (state.planner[day] = []), cur = arr.find(x => x.id === form.dataset.id);
  const base = { title, start, end, color: fd.get('color') || '#0a84ff' };
  if (cur) Object.assign(cur, base); else arr.push({ id: uid(), done: false, ...base });
  save(); closeModal(); rerender();
}
const WATER_GOAL = 8, wellDay = d => state.well[d] || (state.well[d] = { water: 0, sleep: 0 });
function renderWell(el) {
  const t = todayStr(), w = state.well[t] || { water: 0, sleep: 0 }, days = Array.from({ length: 7 }, (_, i) => ymd(addDays(new Date(), i - 6)));
  const g = state.settings.sleepGoal || 8, avg = (() => { const v = days.map(d => (state.well[d] || {}).sleep || 0).filter(Boolean); return v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : '—'; })();
  const bar = (v, max, col) => `<i style="height:${Math.min(100, Math.round(v / max * 100))}%;background:${col}"></i>`;
  el.innerHTML = `<div class="page-head rise"><div><h2>Wellbeing</h2><p class="sub">Water and sleep keep your focus sharp.</p></div></div>
    <div class="grid-2 rise"><div class="card well"><h3>Water</h3><div class="glasses">${Array.from({ length: WATER_GOAL }, (_, i) => `<button class="wglass ${i < w.water ? 'on' : ''}" data-action="water-set:${i + 1}" aria-label="${i + 1} glasses">💧</button>`).join('')}</div>
      <p class="well-big"><b>${w.water}</b> / ${WATER_GOAL} glasses</p><div class="btn-row"><button class="btn sm" data-action="water-add:-1">− 1</button><button class="btn primary sm" data-action="water-add:1">+ 1 glass</button></div></div>
    <div class="card well"><h3>Sleep last night</h3><p class="well-big"><b>${w.sleep || '—'}</b> hours</p>
      <input type="range" min="0" max="12" step="0.5" value="${w.sleep || 0}" id="sleepRange" aria-label="Hours slept"><p class="sub">Goal: ${g} h · 7-day average: ${avg} h</p></div></div>
    <div class="card rise"><h3>This week</h3><div class="well-bars">${days.map(d => { const x = state.well[d] || {}; return `<div class="wb"><div class="wb-col">${bar(x.water || 0, WATER_GOAL, '#40c8e0')}${bar(x.sleep || 0, 10, '#bf5af2')}</div><small>${fmtDate(parseYmd(d), { weekday: 'short' }).slice(0, 2)}</small></div>`; }).join('')}</div>
      <p class="sub"><span class="dot" style="background:#40c8e0"></span> Water <span class="dot" style="background:#bf5af2"></span> Sleep</p></div>`;
}
function renderSticky(el) {
  const list = state.sticky.slice().sort((a, b) => (b.pin ? 1 : 0) - (a.pin ? 1 : 0) || b.updated - a.updated);
  el.innerHTML = `<div class="page-head rise"><div><h2>Sticky Board</h2><p class="sub">${list.length ? `${list.length} ${list.length === 1 ? 'sticky' : 'stickies'} · tap one to edit` : 'Quick thoughts, reminders and ideas.'}</p></div>
    <div class="head-actions"><button class="btn primary" data-action="new-sticky">${ic('plus')} New Sticky</button></div></div>
    ${list.length ? `<div class="sticky-grid rise">${list.map(s => `<button class="sticky" data-action="edit-sticky:${s.id}" style="--sc:${safeColor(s.color)}">${s.pin ? `<span class="s-pin">${ic('pin')}</span>` : ''}<p>${esc(s.text).replace(/\n/g, '<br>')}</p></button>`).join('')}</div>`
      : `<div class="card rise"><div class="empty">${ic('note')}<h4>No stickies yet</h4><p>Jot something down — it stays here.</p><button class="btn primary sm" data-action="new-sticky">New Sticky</button></div></div>`}`;
}
function openStickyModal(id) {
  const s = id ? state.sticky.find(x => x.id === id) : null;
  openModal(`<form class="sheet" id="stickyForm" data-id="${s ? s.id : ''}" novalidate aria-label="${s ? 'Edit sticky' : 'New sticky'}">
    <header><h3>${s ? 'Edit Sticky' : 'New Sticky'}</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>
    <label class="field"><span>Note</span><textarea name="text" rows="5" maxlength="400" placeholder="Write something…">${esc(s ? s.text : '')}</textarea></label>
    <div class="field"><span>Colour</span><div class="pick-grid">${ST_COLS.map(x => `<label class="pick"><input type="radio" name="color" value="${x}" ${(s ? s.color : ST_COLS[0]) === x ? 'checked' : ''}><span class="sw" style="--g1:${x};--g2:${x}"></span></label>`).join('')}</div></div>
    <label class="check"><input type="checkbox" name="pin" ${s && s.pin ? 'checked' : ''}><span>Pin to top</span></label>
    <p class="form-err" id="formErr" role="alert"></p>
    <footer>${s ? `<button type="button" class="btn danger" data-action="del-sticky:${s.id}">Delete</button>` : ''}<span class="spacer"></span><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn primary">${s ? 'Save' : 'Add'}</button></footer></form>`);
  const t = $('#stickyForm textarea'); if (t) t.focus();
}
function saveStickyForm(form) {
  const fd = new FormData(form), text = String(fd.get('text') || '').trim();
  if (!text) { $('#formErr').textContent = 'Write something first.'; return; }
  const cur = state.sticky.find(x => x.id === form.dataset.id), base = { text, color: ST_COLS.includes(fd.get('color')) ? fd.get('color') : ST_COLS[0], pin: !!fd.get('pin'), updated: Date.now() };
  if (cur) Object.assign(cur, base); else state.sticky.push({ id: uid(), ...base });
  save(); closeModal(); rerender();
}
Object.assign(actions, {
  'pl-go': n => { pl.date = ymd(addDays(parseYmd(plDate()), +n)); rerender(); }, 'pl-today': () => { pl.date = null; rerender(); },
  'new-block': () => openBlockModal(), 'edit-block': id => openBlockModal(id),
  'del-block': id => { const d = plDate(); state.planner[d] = (state.planner[d] || []).filter(b => b.id !== id); if (!state.planner[d].length) delete state.planner[d]; save(); closeModal(); rerender(); },
  'pl-done': id => { const b = (state.planner[plDate()] || []).find(x => x.id === id); if (b) { b.done = !b.done; save(); rerender(); } },
  'pl-addtask': id => { const t = state.tasks.find(x => x.id === id); if (!t) return; const d = plDate(), arr = state.planner[d] || (state.planner[d] = []); const last = arr.reduce((m, b) => b.end > m ? b.end : m, '08:00'); const sh = Math.min(22, +last.slice(0, 2)); arr.push({ id: uid(), title: t.title.slice(0, 60), start: `${pad(sh)}:${last.slice(3)}`, end: `${pad(sh + 1)}:${last.slice(3)}`, color: '#0a84ff', done: false, taskId: t.id }); save(); rerender(); },
  'water-add': n => { const w = wellDay(todayStr()); w.water = Math.max(0, Math.min(20, w.water + +n)); save(); rerender(); },
  'water-set': n => { const w = wellDay(todayStr()); w.water = w.water === +n ? +n - 1 : +n; save(); rerender(); },
  'new-sticky': () => openStickyModal(), 'edit-sticky': id => openStickyModal(id),
  'del-sticky': id => { state.sticky = state.sticky.filter(s => s.id !== id); save(); closeModal(); rerender(); }
});
document.addEventListener('submit', e => { const id = e.target.id; if (id === 'blockForm') { e.preventDefault(); saveBlockForm(e.target); } else if (id === 'stickyForm') { e.preventDefault(); saveStickyForm(e.target); } });
document.addEventListener('input', e => { if (e.target.id === 'sleepRange') { wellDay(todayStr()).sleep = +e.target.value; const b = e.target.closest('.well').querySelector('.well-big b'); if (b) b.textContent = +e.target.value || '—'; save(); } });

/* ==========================================================================
   9g3. Projects · Money · Converter · Clock · Formulas · Quick quiz · Top 3
   ========================================================================== */
const PJ_COLS = ['#0a84ff', '#30d158', '#ff9f0a', '#ff375f', '#bf5af2', '#40c8e0'];
const colorPicker = (cols, cur) => `<div class="field"><span>Colour</span><div class="pick-grid">${cols.map(x => `<label class="pick"><input type="radio" name="color" value="${x}" ${cur === x ? 'checked' : ''}><span class="sw" style="--g1:${x};--g2:${x}"></span></label>`).join('')}</div></div>`;
const sheetHead = t => `<header><h3>${t}</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>`;
const sheetFoot = (id, delAct, label) => `<p class="form-err" id="formErr" role="alert"></p><footer>${id ? `<button type="button" class="btn danger" data-action="${delAct}:${id}">Delete</button>` : ''}<span class="spacer"></span><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn primary">${id ? 'Save' : label}</button></footer>`;

/* ---- Projects ---- */
function renderProjects(el) {
  const list = state.projects.slice().sort((a, b) => (pjPct(a) === 100) - (pjPct(b) === 100) || (a.due || '9').localeCompare(b.due || '9'));
  el.innerHTML = `<div class="page-head rise"><div><h2>Projects</h2><p class="sub">${list.length ? `${plural(list.length, 'project')} · break big work into steps` : 'Break big assignments into small steps.'}</p></div>
    <div class="head-actions"><button class="btn primary" data-action="new-project">${ic('plus')} New Project</button></div></div>
    ${list.length ? `<div class="pj-grid rise">${list.map(p => { const pc = pjPct(p), left = p.due ? Math.round((parseYmd(p.due) - parseYmd(todayStr())) / 864e5) : null;
      return `<div class="card pj" style="--cc:${safeColor(p.color)}"><div class="pj-top"><b>${esc(p.title)}</b><button class="icon-btn" data-action="edit-project:${p.id}" aria-label="Edit project">${ic('edit')}</button></div>
        <div class="pj-meta">${p.due ? `<span class="${left < 0 && pc < 100 ? 'late' : ''}">${left < 0 ? `${-left}d overdue` : left === 0 ? 'Due today' : `${left}d left`}</span>` : '<span>No deadline</span>'}<span>${pc}%</span></div>
        <div class="pj-bar"><i style="width:${pc}%"></i></div>
        <div class="pj-steps">${p.steps.map(s => `<button class="pj-step ${s.done ? 'done' : ''}" data-action="pj-step:${p.id}:${s.id}"><span class="pj-box">${s.done ? ic('check') : ''}</span><span>${esc(s.text)}</span></button>`).join('')}</div>
        <form class="pj-add" data-pid="${p.id}"><input type="text" maxlength="80" placeholder="Add a step…" aria-label="Add a step" autocomplete="off"><button class="btn sm" type="submit">Add</button></form></div>`; }).join('')}</div>`
      : `<div class="card rise"><div class="empty">${ic('rocket')}<h4>No projects yet</h4><p>Try “Science fair”, then add steps like research, build, present.</p><button class="btn primary sm" data-action="new-project">New Project</button></div></div>`}`;
}
const pjPct = p => p.steps.length ? Math.round(p.steps.filter(s => s.done).length / p.steps.length * 100) : 0;
function openProjectModal(id) {
  const p = id ? state.projects.find(x => x.id === id) : null;
  openModal(`<form class="sheet" id="projectForm" data-id="${p ? p.id : ''}" novalidate aria-label="${p ? 'Edit project' : 'New project'}">${sheetHead(p ? 'Edit Project' : 'New Project')}
    <label class="field"><span>Project name</span><input type="text" name="title" maxlength="60" value="${esc(p ? p.title : '')}" placeholder="e.g. Science fair" autocomplete="off"></label>
    <label class="field"><span>Deadline<small> — optional</small></span><input type="date" name="due" value="${esc(p ? p.due || '' : '')}"></label>
    ${p ? '' : '<label class="field"><span>Steps<small> — one per line, optional</small></span><textarea name="steps" rows="4" placeholder="Research&#10;Build model&#10;Write report"></textarea></label>'}
    ${colorPicker(PJ_COLS, p ? safeColor(p.color) : PJ_COLS[0])}${sheetFoot(p && p.id, 'del-project', 'Create')}</form>`);
}
function saveProjectForm(form) {
  const fd = new FormData(form), title = String(fd.get('title') || '').trim();
  if (!title) { $('#formErr').textContent = 'Enter a project name.'; return; }
  const base = { title, due: fd.get('due') || '', color: PJ_COLS.includes(fd.get('color')) ? fd.get('color') : PJ_COLS[0] }, cur = state.projects.find(x => x.id === form.dataset.id);
  if (cur) Object.assign(cur, base);
  else state.projects.push({ id: uid(), ...base, steps: String(fd.get('steps') || '').split('\n').map(x => x.trim()).filter(Boolean).slice(0, 30).map(text => ({ id: uid(), text: text.slice(0, 80), done: false })) });
  save(); closeModal(); rerender();
}

/* ---- Money ---- */
const MONEY_CATS = ['Food', 'Transport', 'Books', 'Fun', 'Fees', 'Other'];
const fmtMoney = n => `${state.settings.currency || '₹'}${(Math.round(n * 100) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
const mon = { month: null };
function renderMoney(el) {
  const m = mon.month || todayStr().slice(0, 7), all = state.money, inMonth = all.filter(x => x.date.startsWith(m));
  const sum = (l, t) => l.filter(x => x.type === t).reduce((s, x) => s + x.amt, 0), bal = sum(all, 'in') - sum(all, 'out'), mi = sum(inMonth, 'in'), mo = sum(inMonth, 'out');
  const cats = MONEY_CATS.map(c => [c, inMonth.filter(x => x.type === 'out' && x.cat === c).reduce((s, x) => s + x.amt, 0)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
  const [y, mm] = m.split('-').map(Number), step = n => { const d = new Date(y, mm - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
  el.innerHTML = `<div class="page-head rise"><div><h2>Money</h2><p class="sub">Track pocket money and spending.</p></div>
    <div class="head-actions"><select id="curSel" aria-label="Currency">${['₹', '$', '€', '£', '¥'].map(c => `<option ${((state.settings.currency || '₹') === c) ? 'selected' : ''}>${c}</option>`).join('')}</select><button class="btn primary" data-action="new-money">${ic('plus')} Add</button></div></div>
    <div class="card rise money-bal"><small>Balance</small><b class="${bal < 0 ? 'neg' : ''}">${fmtMoney(bal)}</b></div>
    <div class="pl-nav rise"><button class="icon-btn" data-action="mon-go:${step(-1)}" aria-label="Previous month">${ic('chev-l')}</button><span class="pl-date">${fmtDate(new Date(y, mm - 1, 1), { month: 'long', year: 'numeric' })}</span><button class="icon-btn" data-action="mon-go:${step(1)}" aria-label="Next month">${ic('chev-r')}</button></div>
    <div class="grid-2 rise"><div class="card well"><h3>In</h3><p class="well-big pos"><b>${fmtMoney(mi)}</b></p></div><div class="card well"><h3>Spent</h3><p class="well-big"><b>${fmtMoney(mo)}</b></p></div></div>
    ${cats.length ? `<div class="card rise"><h3>Where it went</h3>${cats.map(([c, v]) => `<div class="bar-row"><span>${c}</span><div class="progress"><i style="--w:${Math.round(v / cats[0][1] * 100)}%"></i></div><b>${fmtMoney(v)}</b></div>`).join('')}</div>` : ''}
    <div class="card rise">${inMonth.length ? inMonth.slice().sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)).map(x => `<button class="mn-row" data-action="edit-money:${x.id}"><span class="mn-ico ${x.type}">${x.type === 'in' ? '↓' : '↑'}</span><span class="c-info"><b>${esc(x.note || x.cat)}</b><small>${esc(x.cat)} · ${fmtDate(parseYmd(x.date), { day: 'numeric', month: 'short' })}</small></span><b class="${x.type === 'in' ? 'pos' : ''}">${x.type === 'in' ? '+' : '−'}${fmtMoney(x.amt)}</b></button>`).join('')
      : `<div class="empty">${ic('star')}<h4>Nothing this month</h4><p>Add income or an expense.</p><button class="btn primary sm" data-action="new-money">Add</button></div>`}</div>`;
}
function openMoneyModal(id) {
  const x = id ? state.money.find(v => v.id === id) : null, t = x ? x.type : 'out';
  openModal(`<form class="sheet" id="moneyForm" data-id="${x ? x.id : ''}" novalidate aria-label="${x ? 'Edit entry' : 'Add entry'}">${sheetHead(x ? 'Edit Entry' : 'Add Entry')}
    <div class="seg full"><label class="seg-opt"><input type="radio" name="type" value="out" ${t === 'out' ? 'checked' : ''}><span>Spent</span></label><label class="seg-opt"><input type="radio" name="type" value="in" ${t === 'in' ? 'checked' : ''}><span>Received</span></label></div>
    <div class="row2"><label class="field"><span>Amount</span><input type="number" name="amt" min="0" step="0.01" inputmode="decimal" value="${x ? x.amt : ''}" placeholder="0"></label>
      <label class="field"><span>Date</span><input type="date" name="date" value="${esc(x ? x.date : todayStr())}"></label></div>
    <label class="field"><span>Category</span><select name="cat">${MONEY_CATS.map(c => `<option ${x && x.cat === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
    <label class="field"><span>Note<small> — optional</small></span><input type="text" name="note" maxlength="50" value="${esc(x ? x.note || '' : '')}" autocomplete="off"></label>
    ${sheetFoot(x && x.id, 'del-money', 'Add')}</form>`);
}
function saveMoneyForm(form) {
  const fd = new FormData(form), amt = parseFloat(fd.get('amt')), err = $('#formErr');
  if (!(amt > 0) || amt > 1e9) { err.textContent = 'Enter an amount above 0.'; return; }
  if (!fd.get('date')) { err.textContent = 'Pick a date.'; return; }
  const base = { type: fd.get('type') === 'in' ? 'in' : 'out', amt, date: fd.get('date'), cat: MONEY_CATS.includes(fd.get('cat')) ? fd.get('cat') : 'Other', note: String(fd.get('note') || '').trim() }, cur = state.money.find(v => v.id === form.dataset.id);
  if (cur) Object.assign(cur, base); else state.money.push({ id: uid(), ...base });
  mon.month = base.date.slice(0, 7); save(); closeModal(); rerender();
}

/* ---- Unit converter ---- */
const UNITS = {
  Length: { m: 1, km: 1000, cm: .01, mm: .001, mile: 1609.344, yard: .9144, foot: .3048, inch: .0254 },
  Mass: { kg: 1, g: .001, mg: 1e-6, tonne: 1000, lb: .45359237, oz: .028349523 },
  Volume: { L: 1, mL: .001, 'm³': 1000, gallon: 3.785411784, cup: .2365882365, 'fl oz': .0295735296 },
  Speed: { 'm/s': 1, 'km/h': 1 / 3.6, mph: .44704, knot: .514444 },
  Data: { B: 1, KB: 1024, MB: 1048576, GB: 1073741824, TB: 1099511627776 },
  Time: { sec: 1, min: 60, hour: 3600, day: 86400, week: 604800 },
  Temp: { '°C': 1, '°F': 1, K: 1 }
};
const cv = { cat: 'Length', from: 'm', to: 'km', val: '1' };
function convert(cat, v, from, to) {
  if (cat === 'Temp') { const c = from === '°C' ? v : from === '°F' ? (v - 32) * 5 / 9 : v - 273.15; return to === '°C' ? c : to === '°F' ? c * 9 / 5 + 32 : c + 273.15; }
  return v * UNITS[cat][from] / UNITS[cat][to];
}
const cvOut = () => { const v = parseFloat(cv.val); if (!isFinite(v)) return '—'; const r = convert(cv.cat, v, cv.from, cv.to); return String(+r.toPrecision(10)); };
function renderConvert(el) {
  const us = Object.keys(UNITS[cv.cat]);
  el.innerHTML = `<div class="page-head rise"><div><h2>Converter</h2><p class="sub">Length, weight, temperature and more.</p></div></div>
    <div class="card rise cv"><div class="tt-tabs cv-tabs" role="tablist">${Object.keys(UNITS).map(k => `<button class="tt-tab ${k === cv.cat ? 'on' : ''}" role="tab" aria-selected="${k === cv.cat}" data-action="cv-cat:${k}">${k}</button>`).join('')}</div>
      <div class="row2"><label class="field"><span>From</span><select id="cvFrom">${us.map(u => `<option ${u === cv.from ? 'selected' : ''}>${u}</option>`).join('')}</select></label>
      <label class="field"><span>To</span><select id="cvTo">${us.map(u => `<option ${u === cv.to ? 'selected' : ''}>${u}</option>`).join('')}</select></label></div>
      <label class="field"><span>Value</span><input type="number" id="cvVal" step="any" inputmode="decimal" value="${esc(cv.val)}"></label>
      <div class="cv-out" aria-live="polite"><b id="cvOut">${esc(cvOut())}</b><small id="cvUnit">${esc(cv.to)}</small></div><button class="btn sm" data-action="cv-swap">⇄ Swap</button></div>`;
}

/* ---- Clock: stopwatch + countdown ---- */
const clk = { sw: { run: false, start: 0, acc: 0, laps: [] }, cd: { run: false, end: 0, left: 300000, total: 300000 } };
let clkTimer = null;
const fmtClk = (ms, tenths) => { const t = Math.max(0, ms), h = Math.floor(t / 3600000), m = Math.floor(t / 60000) % 60, s = Math.floor(t / 1000) % 60; return `${h ? h + ':' + pad(m) : pad(m)}:${pad(s)}${tenths ? '.' + Math.floor(t / 100) % 10 : ''}`; };
const swNow = () => clk.sw.acc + (clk.sw.run ? Date.now() - clk.sw.start : 0), cdLeft = () => clk.cd.run ? Math.max(0, clk.cd.end - Date.now()) : clk.cd.left;
function clkTick() {
  const a = $('#swOut'), b = $('#cdOut'); if (a) a.textContent = fmtClk(swNow(), true); if (b) b.textContent = fmtClk(cdLeft());
  if (clk.cd.run && cdLeft() <= 0) { clk.cd.run = false; clk.cd.left = 0; chime(); try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (e) { /* ignore */ } toast({ title: 'Time’s up!', msg: 'Your countdown has finished.', icon: '⏰' }); if (current === 'clock') rerender(); }
  if (!(clk.sw.run || clk.cd.run) && current !== 'clock') { clearInterval(clkTimer); clkTimer = null; }
}
const clkEnsure = () => { if (!clkTimer) clkTimer = setInterval(clkTick, 100); };
function renderClock(el) {
  const sw = clk.sw, cd = clk.cd; clkEnsure();
  el.innerHTML = `<div class="page-head rise"><div><h2>Clock</h2><p class="sub">Stopwatch and countdown timer.</p></div></div>
    <div class="grid-2 rise"><div class="card clock"><h3>Stopwatch</h3><div class="clk-big" id="swOut">${fmtClk(swNow(), true)}</div>
      <div class="btn-row"><button class="btn primary sm" data-action="sw-toggle">${sw.run ? 'Pause' : swNow() ? 'Resume' : 'Start'}</button><button class="btn sm" data-action="sw-lap" ${sw.run ? '' : 'disabled'}>Lap</button><button class="btn sm" data-action="sw-reset">Reset</button></div>
      ${sw.laps.length ? `<ol class="laps">${sw.laps.slice().reverse().map((l, i) => `<li><span>Lap ${sw.laps.length - i}</span><b>${fmtClk(l[0], true)}</b><small>${fmtClk(l[1], true)}</small></li>`).join('')}</ol>` : ''}</div>
    <div class="card clock"><h3>Countdown</h3><div class="clk-big" id="cdOut">${fmtClk(cdLeft())}</div>
      <div class="chips">${[1, 5, 10, 15, 25, 45].map(m => `<button class="chip ${cd.total === m * 60000 ? 'on' : ''}" data-action="cd-set:${m}">${m}m</button>`).join('')}</div>
      <div class="btn-row"><button class="btn primary sm" data-action="cd-toggle">${cd.run ? 'Pause' : 'Start'}</button><button class="btn sm" data-action="cd-reset">Reset</button></div></div></div>`;
}

/* ---- Formula sheet ---- */
const fm = { q: '' };
function renderFormulas(el) {
  el.innerHTML = `<div class="page-head rise"><div><h2>Formulas</h2><p class="sub">${state.formulas.length ? `${plural(state.formulas.length, 'saved item')} · tap to copy` : 'Keep formulas, definitions and key facts handy.'}</p></div>
    <div class="head-actions"><button class="btn primary" data-action="new-formula">${ic('plus')} Add</button></div></div>
    ${state.formulas.length ? `<div class="search-box rise"><input type="search" id="fmSearch" placeholder="Search formulas…" value="${esc(fm.q)}" aria-label="Search formulas"></div>` : ''}
    <div id="fmList" class="rise"></div>`;
  drawFormulas(el);
}
function drawFormulas(root) {
  const box = (root || document).querySelector('#fmList'); if (!box) return; const q = fm.q.trim().toLowerCase();
  const l = state.formulas.filter(f => !q || (f.title + ' ' + f.body + ' ' + (f.subject || '')).toLowerCase().includes(q)).sort((a, b) => a.title.localeCompare(b.title));
  box.innerHTML = l.length ? l.map(f => `<div class="card fm-item"><div class="fm-top"><b>${esc(f.title)}</b>${f.subject ? `<em>${esc(f.subject)}</em>` : ''}<button class="icon-btn" data-action="edit-formula:${f.id}" aria-label="Edit">${ic('edit')}</button></div><button class="fm-body" data-action="copy-formula:${f.id}" title="Tap to copy">${esc(f.body)}</button></div>`).join('')
    : `<div class="card"><div class="empty">${ic('bulb')}<h4>${state.formulas.length ? 'No matches' : 'Nothing saved yet'}</h4><p>${state.formulas.length ? 'Try another word.' : 'Add E = mc², quadratic formula, definitions…'}</p>${state.formulas.length ? '' : '<button class="btn primary sm" data-action="new-formula">Add</button>'}</div></div>`;
}
function openFormulaModal(id) {
  const f = id ? state.formulas.find(x => x.id === id) : null;
  openModal(`<form class="sheet" id="formulaForm" data-id="${f ? f.id : ''}" novalidate aria-label="${f ? 'Edit formula' : 'Add formula'}">${sheetHead(f ? 'Edit' : 'Add Formula')}
    <label class="field"><span>Title</span><input type="text" name="title" maxlength="60" value="${esc(f ? f.title : '')}" placeholder="e.g. Quadratic formula" autocomplete="off"></label>
    <label class="field"><span>Subject<small> — optional</small></span><input type="text" name="subject" maxlength="30" value="${esc(f ? f.subject || '' : '')}" placeholder="Maths" autocomplete="off"></label>
    <label class="field"><span>Formula / text</span><textarea name="body" rows="4" maxlength="500" placeholder="x = (−b ± √(b² − 4ac)) / 2a">${esc(f ? f.body : '')}</textarea></label>
    ${sheetFoot(f && f.id, 'del-formula', 'Add')}</form>`);
}
function saveFormulaForm(form) {
  const fd = new FormData(form), title = String(fd.get('title') || '').trim(), body = String(fd.get('body') || '').trim();
  if (!title || !body) { $('#formErr').textContent = 'Add a title and the formula.'; return; }
  const base = { title, body, subject: String(fd.get('subject') || '').trim() }, cur = state.formulas.find(x => x.id === form.dataset.id);
  if (cur) Object.assign(cur, base); else state.formulas.push({ id: uid(), ...base });
  save(); closeModal(); rerender();
}

/* ---- Quick quiz (from flashcard decks) ---- */
const qz = { deck: null, qs: [], i: 0, score: 0, picked: null, wrong: [] };
const shuf = a => { const x = a.slice(); for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };
const clip = (s, n) => { s = String(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
function startQuiz(deckId) {
  const d = state.decks.find(x => x.id === deckId); if (!d) return;
  const pool = d.cards.filter(c => c.front && c.back);
  const qs = shuf(pool).slice(0, 10).map(c => { const others = shuf([...new Set(pool.filter(o => o.id !== c.id && o.back !== c.back).map(o => o.back))]).slice(0, 3); return { q: c.front, a: c.back, opts: shuf([c.back, ...others]) }; });
  Object.assign(qz, { deck: deckId, qs, i: 0, score: 0, picked: null, wrong: [] });
}
function renderQuiz(el) {
  const decks = state.decks.filter(d => d.cards.filter(c => c.front && c.back).length >= 4);
  let body;
  if (qz.deck && qz.qs.length && qz.i >= qz.qs.length) {
    const pc = Math.round(qz.score / qz.qs.length * 100);
    body = `<div class="card rise qz"><div class="empty"><h4>${pc >= 80 ? '🎉 Great job!' : pc >= 50 ? '👍 Good effort' : '📚 Keep practising'}</h4><p class="qz-score"><b>${qz.score}</b> / ${qz.qs.length} correct (${pc}%)</p>
      ${qz.wrong.length ? `<div class="qz-wrong"><h4>To review</h4>${qz.wrong.map(w => `<p><b>${esc(clip(w.q, 80))}</b><br><small>${esc(clip(w.a, 80))}</small></p>`).join('')}</div>` : ''}
      <div class="btn-row"><button class="btn primary" data-action="qz-start:${qz.deck}">Play again</button><button class="btn" data-action="qz-exit">Choose deck</button></div></div></div>`;
  } else if (qz.deck && qz.qs.length) {
    const q = qz.qs[qz.i];
    body = `<div class="card rise qz"><div class="qz-top"><small>Question ${qz.i + 1} of ${qz.qs.length}</small><small>Score ${qz.score}</small></div><div class="pj-bar"><i style="width:${Math.round(qz.i / qz.qs.length * 100)}%"></i></div>
      <h3 class="qz-q">${esc(clip(q.q, 200))}</h3><div class="qz-opts">${q.opts.map((o, k) => `<button class="qz-opt ${qz.picked === null ? '' : o === q.a ? 'ok' : k === qz.picked ? 'bad' : ''}" data-action="qz-pick:${k}" ${qz.picked === null ? '' : 'disabled'}>${esc(clip(o, 120))}</button>`).join('')}</div>
      ${qz.picked !== null ? `<button class="btn primary" data-action="qz-next">${qz.i + 1 >= qz.qs.length ? 'See results' : 'Next'}</button>` : ''}</div>`;
  } else {
    body = decks.length ? `<div class="card rise"><h3>Pick a deck</h3>${decks.map(d => `<button class="pl-t" data-action="qz-start:${d.id}"><span>${esc(d.name)}</span><small>${d.cards.length} cards · Play</small></button>`).join('')}</div>`
      : `<div class="card rise"><div class="empty">${ic('cards')}<h4>Need a deck with 4+ cards</h4><p>Quick Quiz turns your flashcards into multiple-choice questions.</p><button class="btn primary sm" data-action="go-cards">Open Flashcards</button></div></div>`;
  }
  el.innerHTML = `<div class="page-head rise"><div><h2>Quick Quiz</h2><p class="sub">Test yourself with multiple choice.</p></div></div>${body}`;
}

/* ---- Top 3 for the day (shown on the Planner) ---- */
function top3Card(day) {
  const l = state.top[day] || [];
  return `<div class="card rise top3"><h3>Top 3 for the day</h3>${l.map(t => `<div class="t3 ${t.done ? 'done' : ''}"><button class="pl-chk" style="--cc:var(--accent)" data-action="t3-done:${t.id}" aria-label="Toggle">${t.done ? ic('check') : ''}</button><span>${esc(t.text)}</span><button class="icon-btn" data-action="t3-del:${t.id}" aria-label="Remove">${ic('x')}</button></div>`).join('')}
    ${l.length < 3 ? `<form class="pj-add" id="t3Form"><input type="text" maxlength="70" placeholder="${l.length ? 'Another priority…' : 'What matters most today?'}" aria-label="Add priority" autocomplete="off"><button class="btn sm" type="submit">Add</button></form>` : '<p class="sub">Three is plenty. Nice focus!</p>'}</div>`;
}

Object.assign(actions, {
  'go-cards': () => { location.hash = 'cards'; },
  'new-project': () => openProjectModal(), 'edit-project': id => openProjectModal(id),
  'del-project': id => { state.projects = state.projects.filter(p => p.id !== id); save(); closeModal(); rerender(); },
  'pj-step': arg => { const [pid, sid] = arg.split(':'), p = state.projects.find(x => x.id === pid), s = p && p.steps.find(x => x.id === sid); if (s) { s.done = !s.done; save(); rerender(); } },
  'new-money': () => openMoneyModal(), 'edit-money': id => openMoneyModal(id),
  'del-money': id => { state.money = state.money.filter(x => x.id !== id); save(); closeModal(); rerender(); },
  'mon-go': m => { mon.month = m; rerender(); },
  'cv-cat': k => { if (!UNITS[k]) return; const us = Object.keys(UNITS[k]); Object.assign(cv, { cat: k, from: us[0], to: us[1] }); rerender(); },
  'cv-swap': () => { [cv.from, cv.to] = [cv.to, cv.from]; rerender(); },
  'sw-toggle': () => { const s = clk.sw; if (s.run) { s.acc += Date.now() - s.start; s.run = false; } else { s.start = Date.now(); s.run = true; } clkEnsure(); rerender(); },
  'sw-lap': () => { const s = clk.sw, t = swNow(), prev = s.laps.length ? s.laps[s.laps.length - 1][1] : 0; s.laps.push([t - prev, t]); rerender(); },
  'sw-reset': () => { clk.sw = { run: false, start: 0, acc: 0, laps: [] }; rerender(); },
  'cd-set': m => { if (clk.cd.run) return; clk.cd.total = clk.cd.left = +m * 60000; rerender(); },
  'cd-toggle': () => { const c = clk.cd; if (c.run) { c.left = cdLeft(); c.run = false; } else { if (c.left <= 0) c.left = c.total; c.end = Date.now() + c.left; c.run = true; } clkEnsure(); rerender(); },
  'cd-reset': () => { clk.cd.run = false; clk.cd.left = clk.cd.total; rerender(); },
  'new-formula': () => openFormulaModal(), 'edit-formula': id => openFormulaModal(id),
  'del-formula': id => { state.formulas = state.formulas.filter(x => x.id !== id); save(); closeModal(); rerender(); },
  'copy-formula': id => { const f = state.formulas.find(x => x.id === id); if (!f) return; const done = () => toast({ title: 'Copied', msg: clip(f.body, 60), icon: '📋', ms: 1800 }); try { navigator.clipboard.writeText(f.body).then(done, () => toast({ title: 'Couldn’t copy', msg: 'Select the text and copy it manually.', icon: '⚠️' })); } catch (e) { toast({ title: 'Couldn’t copy', msg: 'Select the text and copy it manually.', icon: '⚠️' }); } },
  'qz-start': id => { startQuiz(id); rerender(); }, 'qz-exit': () => { qz.deck = null; qz.qs = []; rerender(); },
  'qz-pick': k => { if (qz.picked !== null) return; const q = qz.qs[qz.i]; qz.picked = +k; if (q.opts[+k] === q.a) qz.score++; else qz.wrong.push(q); rerender(); },
  'qz-next': () => { qz.i++; qz.picked = null; rerender(); },
  't3-done': id => { const t = (state.top[plDate()] || []).find(x => x.id === id); if (t) { t.done = !t.done; save(); rerender(); } },
  't3-del': id => { const d = plDate(); state.top[d] = (state.top[d] || []).filter(x => x.id !== id); if (!state.top[d].length) delete state.top[d]; save(); rerender(); }
});
document.addEventListener('submit', e => {
  const f = e.target, id = f.id;
  if (id === 'projectForm') { e.preventDefault(); saveProjectForm(f); }
  else if (id === 'moneyForm') { e.preventDefault(); saveMoneyForm(f); }
  else if (id === 'formulaForm') { e.preventDefault(); saveFormulaForm(f); }
  else if (f.classList && f.classList.contains('pj-add') && f.dataset.pid) {
    e.preventDefault(); const p = state.projects.find(x => x.id === f.dataset.pid), v = f.elements[0].value.trim();
    if (p && v && p.steps.length < 40) { p.steps.push({ id: uid(), text: v.slice(0, 80), done: false }); save(); rerender(); }
  } else if (id === 't3Form') {
    e.preventDefault(); const v = f.elements[0].value.trim(), d = plDate(), l = state.top[d] || (state.top[d] = []);
    if (v && l.length < 3) { l.push({ id: uid(), text: v, done: false }); save(); rerender(); } else if (!l.length) delete state.top[d];
  }
});
document.addEventListener('input', e => {
  const id = e.target.id;
  if (id === 'cvVal') { cv.val = e.target.value; const o = $('#cvOut'); if (o) o.textContent = cvOut(); }
  else if (id === 'fmSearch') { fm.q = e.target.value; drawFormulas(); }
});
document.addEventListener('change', e => {
  const id = e.target.id;
  if (id === 'cvFrom' || id === 'cvTo') { cv[id === 'cvFrom' ? 'from' : 'to'] = e.target.value; const o = $('#cvOut'), u = $('#cvUnit'); if (o) o.textContent = cvOut(); if (u) u.textContent = cv.to; }
  else if (id === 'curSel') { state.settings.currency = e.target.value; save(); rerender(); }
});


/* ==========================================================================
   Extra dashboard widgets + gallery
   ========================================================================== */
const wcard = (span, title, link, body, cls = '') => `<div class="card rise wg ${cls} span-${span}"><div class="card-title"><h3>${title}</h3>${link || ''}</div>${body}</div>`;
const goLink = (page, label = 'Open') => `<button class="link" data-action="go:${page}">${label}</button>`;
function widgetClock() {
  const n = new Date();
  return `<div class="card rise wg wg-clock span-4"><b id="wgTime">${n.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</b><small>${fmtDate(n, { weekday: 'long', day: 'numeric', month: 'long' })}</small></div>`;
}
let wgClockTimer = null;
function startWidgetClock(root) {
  clearInterval(wgClockTimer); wgClockTimer = null;
  if (!root || !root.querySelector('#wgTime')) return;
  wgClockTimer = setInterval(() => { const e = document.getElementById('wgTime'); if (!e) { clearInterval(wgClockTimer); wgClockTimer = null; return; } e.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }, 10000);
}
function widgetTop() {
  const l = state.top[todayStr()] || [];
  return wcard(4, 'Top 3 today', goLink('planner', l.length ? 'Edit' : 'Add'), l.length ? l.map(t => `<button class="wg-row ${t.done ? 'done' : ''}" data-action="wg-top:${t.id}"><span class="pj-box" style="--cc:var(--accent)">${t.done ? ic('check') : ''}</span><span>${esc(t.text)}</span></button>`).join('') : '<p class="sub" style="margin:0">Pick up to three priorities for today.</p>');
}
function widgetWater() {
  const w = (state.well[todayStr()] || {}).water || 0;
  return wcard(4, 'Water', goLink('wellbeing', 'Details'), `<p class="wg-big"><b>${w}</b> / ${WATER_GOAL} glasses</p><div class="progress"><i style="--w:${Math.min(100, w / WATER_GOAL * 100)}%"></i></div><div class="btn-row" style="margin-top:12px"><button class="btn sm" data-action="wg-water:-1" aria-label="Remove a glass">− 1</button><button class="btn primary sm" data-action="wg-water:1">+ 1 glass 💧</button></div>`);
}
function widgetCards() {
  const n = totalDue();
  return wcard(4, 'Flashcards', goLink('cards', 'Decks'), n ? `<p class="wg-big"><b>${n}</b> ${n === 1 ? 'card' : 'cards'} due</p><button class="btn primary sm" data-action="study-all">${ic('cards')} Review now</button>` : `<p class="sub" style="margin:0">${state.decks.length ? 'All caught up. Nice work!' : 'Create a deck to start reviewing.'}</p>`);
}
function widgetHabits() {
  const t = todayStr(), l = state.habits.slice(0, 6), done = state.habits.filter(h => h.days.includes(t)).length;
  return wcard(4, 'Habits today', goLink('habits', l.length ? `${done}/${state.habits.length}` : 'Add'), l.length ? l.map(h => `<button class="wg-row ${h.days.includes(t) ? 'done' : ''}" data-action="habit-day:${h.id}|${t}"><span class="pj-box" style="--cc:var(--accent)">${h.days.includes(t) ? ic('check') : ''}</span><span>${esc(h.name)}</span></button>`).join('') : '<p class="sub" style="margin:0">Add a habit to track it daily.</p>');
}
function widgetExam() {
  const x = state.exams.filter(e => daysUntil(e.date) >= 0).sort((a, b) => a.date.localeCompare(b.date))[0];
  return wcard(4, 'Next exam', goLink('exams', x ? 'All' : 'Add'), x ? `<p class="wg-big"><b>${daysUntil(x.date)}</b> ${daysUntil(x.date) === 1 ? 'day' : 'days'}</p><p class="sub" style="margin:0">${esc(x.title)} · ${fmtDate(parseYmd(x.date), { day: 'numeric', month: 'short' })}</p>` : '<p class="sub" style="margin:0">No exams scheduled.</p>');
}
function widgetMoney() {
  const m = todayStr().slice(0, 7), sum = (l, t) => l.filter(x => x.type === t).reduce((a, x) => a + x.amt, 0), bal = sum(state.money, 'in') - sum(state.money, 'out'), spent = sum(state.money.filter(x => x.date.startsWith(m)), 'out');
  return wcard(4, 'Money', goLink('money', state.money.length ? 'Open' : 'Add'), state.money.length ? `<p class="wg-big"><b class="${bal < 0 ? 'neg' : ''}">${fmtMoney(bal)}</b></p><p class="sub" style="margin:0">${fmtMoney(spent)} spent this month</p>` : '<p class="sub" style="margin:0">Track pocket money and spending.</p>');
}
function widgetProjects() {
  const l = state.projects.filter(p => pjPct(p) < 100).sort((a, b) => (a.due || '9').localeCompare(b.due || '9')).slice(0, 3);
  return wcard(4, 'Projects', goLink('projects', l.length ? 'All' : 'Add'), l.length ? l.map(p => `<div class="wg-proj" style="--cc:${safeColor(p.color)}"><div><span>${esc(p.title)}</span><small>${pjPct(p)}%</small></div><div class="pj-bar"><i style="width:${pjPct(p)}%"></i></div></div>`).join('') : '<p class="sub" style="margin:0">No active projects.</p>');
}
function widgetSticky() {
  const l = state.sticky.filter(x => x.pin).slice(0, 4), l2 = l.length ? l : state.sticky.slice().sort((a, b) => b.updated - a.updated).slice(0, 3);
  return wcard(4, 'Stickies', goLink('sticky', l2.length ? 'Board' : 'Add'), l2.length ? `<div class="wg-stk">${l2.map(x => `<span style="--sc:${safeColor(x.color)}">${esc(clip(x.text, 70))}</span>`).join('')}</div>` : '<p class="sub" style="margin:0">Pin quick notes here.</p>');
}
function openWidgetGallery() {
  const hid = state.settings.widgetHidden || [];
  const desc = { hero: 'Greeting', quick: 'Shortcuts', focus: 'Minutes today', streak: 'Your streak', tasksdone: 'Weekly tasks', total: 'Total focus', week: 'Weekly chart', goal: 'Goal ring', next: 'Up next', ach: 'Badges', heat: 'Heatmap', exams: 'Exam list', report: 'Weekly report', plan: 'Today’s plan', quote: 'Daily quote', wclock: 'Time and date', wtop: 'Three priorities', wwater: 'Glasses of water', wcards: 'Review cards', whabits: 'Tick habits', wexam: 'Countdown', wmoney: 'Balance', wproj: 'Progress bars', wsticky: 'Pinned notes', wlevel: 'Your level', wevent: 'Event countdown', wremind: 'Upcoming alert', wscore: 'Week grade', winbox: 'Unsorted thoughts', wassist: 'Quick questions' };
  openModal(`<div class="sheet" role="dialog" aria-label="Customize widgets"><header><h3>Widgets</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>
    <p class="sub" style="margin-top:0">Turn dashboard widgets on or off. Reorder them in Settings → Layout.</p>
    <div class="wg-gal">${Object.keys(WIDGETS).map(k => `<button class="wg-opt ${hid.includes(k) ? '' : 'on'}" data-action="wg-toggle:${k}" aria-pressed="${!hid.includes(k)}"><span><b>${esc(WIDGETS[k])}</b><small>${esc(desc[k] || '')}</small></span><i>${hid.includes(k) ? '' : ic('check')}</i></button>`).join('')}</div>
    <footer><span class="spacer"></span><button type="button" class="btn primary" data-action="close-modal">Done</button></footer></div>`);
}
Object.assign(actions, {
  widgets: () => openWidgetGallery(),
  'wg-toggle': k => { if (!WIDGETS[k]) return; const h = state.settings.widgetHidden || []; state.settings.widgetHidden = h.includes(k) ? h.filter(x => x !== k) : [...h, k]; save(); const m = $('.wg-gal'), top = m ? m.scrollTop : 0; openWidgetGallery(); const g = $('.wg-gal'); if (g) g.scrollTop = top; if (current === 'dashboard') rerender(); },
  'wg-top': id => { const t = (state.top[todayStr()] || []).find(x => x.id === id); if (t) { t.done = !t.done; save(); rerender(); } },
  'wg-water': n => { const w = wellDay(todayStr()); w.water = Math.max(0, Math.min(20, w.water + +n)); save(); rerender(); }
});

/* ==========================================================================
   9g4. Randomizer · Text tools · Maths trainer · Links · Mood · Priority matrix
   ========================================================================== */
/* ---- Randomizer ---- */
const rnd = { coin: null, flips: 0, sides: 6, count: 2, dice: [], min: 1, max: 100, num: null, list: '', pick: null, order: [] };
const rint = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const rndLines = () => rnd.list.split('\n').map(x => x.trim()).filter(Boolean);
function renderRandom(el) {
  el.innerHTML = `<div class="page-head rise"><div><h2>Randomizer</h2><p class="sub">Coin, dice, numbers and a name picker.</p></div></div>
    <div class="grid-2 rise"><div class="card well"><h3>Coin flip</h3><div class="rnd-big" id="rndCoin">${rnd.coin ? (rnd.coin === 'H' ? '🪙 Heads' : '🪙 Tails') : '🪙'}</div><button class="btn primary sm" data-action="rnd-coin">Flip</button>${rnd.flips ? `<p class="sub" style="margin:8px 0 0">${plural(rnd.flips, 'flip')} this session</p>` : ''}</div>
    <div class="card well"><h3>Dice</h3><div class="rnd-big">${rnd.dice.length ? rnd.dice.map(d => `<span class="die">${d}</span>`).join('') + (rnd.dice.length > 1 ? `<small class="sub">Total ${rnd.dice.reduce((a, b) => a + b, 0)}</small>` : '') : '🎲'}</div>
      <div class="row2"><label class="field"><span>Dice</span><select id="rndCount">${[1, 2, 3, 4, 5, 6].map(n => `<option ${n === rnd.count ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="field"><span>Sides</span><select id="rndSides">${[4, 6, 8, 10, 12, 20].map(n => `<option ${n === rnd.sides ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div><button class="btn primary sm" data-action="rnd-dice">Roll</button></div></div>
    <div class="grid-2 rise"><div class="card well"><h3>Random number</h3><div class="rnd-big">${rnd.num === null ? '🔢' : rnd.num}</div>
      <div class="row2"><label class="field"><span>Min</span><input type="number" id="rndMin" value="${rnd.min}"></label><label class="field"><span>Max</span><input type="number" id="rndMax" value="${rnd.max}"></label></div><button class="btn primary sm" data-action="rnd-num">Generate</button></div>
    <div class="card well"><h3>Name picker</h3><textarea id="rndList" rows="5" placeholder="One name or option per line" aria-label="Options">${esc(rnd.list)}</textarea>
      <div class="btn-row" style="margin:10px 0"><button class="btn primary sm" data-action="rnd-pick">Pick one</button><button class="btn sm" data-action="rnd-shuffle">Shuffle order</button></div>
      ${rnd.pick ? `<div class="rnd-pick">🎯 ${esc(rnd.pick)}</div>` : ''}${rnd.order.length ? `<ol class="rnd-order">${rnd.order.map(x => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}</div></div>`;
}

/* ---- Text tools ---- */
const tx = { text: '' };
const txStats = t => { const words = (t.trim().match(/\S+/g) || []).length, sentences = (t.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || []).filter(s => s.trim()).length, paras = t.split(/\n\s*\n/).filter(s => s.trim()).length;
  return [['Words', words], ['Characters', t.length], ['No spaces', t.replace(/\s/g, '').length], ['Sentences', sentences], ['Paragraphs', paras], ['Reading time', words ? `${Math.max(1, Math.round(words / 200))} min` : '0 min']]; };
const txStatHtml = t => txStats(t).map(([k, v]) => `<div class="tx-stat"><b>${v}</b><small>${k}</small></div>`).join('');
function renderText(el) {
  el.innerHTML = `<div class="page-head rise"><div><h2>Text Tools</h2><p class="sub">Count words and tidy up your writing.</p></div></div>
    <div class="card rise"><textarea id="txArea" rows="9" placeholder="Paste or type your text here…" aria-label="Text">${esc(tx.text)}</textarea>
      <div class="tx-stats" id="txStats">${txStatHtml(tx.text)}</div>
      <div class="chips"><button class="chip" data-action="tx-op:upper">UPPERCASE</button><button class="chip" data-action="tx-op:lower">lowercase</button><button class="chip" data-action="tx-op:title">Title Case</button><button class="chip" data-action="tx-op:sentence">Sentence case</button><button class="chip" data-action="tx-op:spaces">Fix spaces</button></div>
      <div class="btn-row" style="margin-top:12px"><button class="btn primary sm" data-action="tx-copy">Copy</button><button class="btn sm" data-action="tx-op:clear">Clear</button></div></div>`;
}
function txApply(op) {
  const t = tx.text;
  tx.text = op === 'upper' ? t.toUpperCase() : op === 'lower' ? t.toLowerCase() : op === 'title' ? t.toLowerCase().replace(/(^|[\s(\-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase())
    : op === 'sentence' ? t.toLowerCase().replace(/(^\s*|[.!?]\s+|\n\s*)(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) : op === 'spaces' ? t.replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim() : '';
}

/* ---- Maths trainer ---- */
const MQ_LEVELS = { easy: 10, medium: 20, hard: 50 };
const mq = { level: 'easy', ops: ['+', '−', '×'], qs: [], i: 0, ok: 0, started: 0, qStart: 0, times: [], fb: null, done: false };
function mqMake(level, ops) {
  const m = MQ_LEVELS[level], op = ops[rint(0, ops.length - 1)];
  let a = rint(2, m), b = rint(2, level === 'hard' && op === '×' ? 15 : m);
  if (op === '−') { if (b > a) [a, b] = [b, a]; return { t: `${a} − ${b}`, a: a - b }; }
  if (op === '×') { b = Math.min(b, level === 'easy' ? 10 : 15); return { t: `${a} × ${b}`, a: a * b }; }
  if (op === '÷') { b = rint(2, Math.min(12, m)); const q = rint(2, Math.min(12, m)); return { t: `${b * q} ÷ ${b}`, a: q }; }
  return { t: `${a} + ${b}`, a: a + b };
}
function mqStart() { Object.assign(mq, { qs: Array.from({ length: 10 }, () => mqMake(mq.level, mq.ops)), i: 0, ok: 0, times: [], fb: null, done: false, started: Date.now(), qStart: Date.now() }); }
function renderMaths(el) {
  const best = (state.meta.mathBest || {})[mq.level];
  let body;
  if (mq.qs.length && mq.done) {
    const avg = mq.times.length ? (mq.times.reduce((a, b) => a + b, 0) / mq.times.length / 1000).toFixed(1) : '0';
    body = `<div class="card rise qz"><div class="empty"><h4>${mq.ok >= 9 ? '🔥 Brilliant!' : mq.ok >= 6 ? '👍 Nice work' : '💪 Keep practising'}</h4><p class="qz-score"><b>${mq.ok}</b> / 10 correct</p><p class="sub">Average ${avg}s per question · total ${Math.round((mq.times.reduce((a, b) => a + b, 0)) / 1000)}s</p>
      <div class="btn-row"><button class="btn primary" data-action="mq-start">Play again</button><button class="btn" data-action="mq-exit">Settings</button></div></div></div>`;
  } else if (mq.qs.length) {
    body = `<div class="card rise qz"><div class="qz-top"><small>Question ${mq.i + 1} of 10</small><small>Correct ${mq.ok}</small></div><div class="pj-bar"><i style="width:${mq.i * 10}%"></i></div>
      <h3 class="mq-q">${esc(mq.qs[mq.i].t)} = ?</h3>
      <form id="mathForm" autocomplete="off"><input type="number" id="mqAns" inputmode="numeric" step="1" aria-label="Your answer" placeholder="Answer" ${mq.fb ? 'disabled' : ''}><button class="btn primary" type="submit" ${mq.fb ? 'disabled' : ''}>Check</button></form>
      ${mq.fb ? `<p class="mq-fb ${mq.fb.ok ? 'ok' : 'bad'}">${mq.fb.ok ? '✅ Correct!' : `❌ Answer: ${mq.fb.a}`}</p>` : ''}</div>`;
  } else {
    body = `<div class="card rise"><h3>Mental maths</h3><p class="sub">10 quick questions. Beat your best score!</p>
      <div class="field"><span>Level</span><div class="seg full">${Object.keys(MQ_LEVELS).map(k => `<button class="${k === mq.level ? 'on' : ''}" data-action="mq-level:${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div></div>
      <div class="field"><span>Operations</span><div class="chips">${['+', '−', '×', '÷'].map(o => `<button class="chip ${mq.ops.includes(o) ? 'on' : ''}" data-action="mq-op:${o}">${o}</button>`).join('')}</div></div>
      ${best ? `<p class="sub">Best on ${mq.level}: <b>${best.ok}/10</b> in ${best.secs}s</p>` : ''}<button class="btn primary" data-action="mq-start">Start</button></div>`;
  }
  el.innerHTML = `<div class="page-head rise"><div><h2>Maths Trainer</h2><p class="sub">Sharpen your speed and accuracy.</p></div></div>${body}`;
  if (mq.qs.length && !mq.done && !mq.fb) setTimeout(() => { const i = document.getElementById('mqAns'); if (i) i.focus(); }, 60);
}
function mqSubmit(form) {
  if (mq.fb || mq.done) return; const raw = form.elements.mqAns ? form.elements.mqAns.value : document.getElementById('mqAns').value; if (raw === '') return;
  const q = mq.qs[mq.i], ok = parseInt(raw, 10) === q.a; mq.times.push(Date.now() - mq.qStart); if (ok) mq.ok++; mq.fb = { ok, a: q.a }; rerender();
  setTimeout(() => {
    if (current !== 'maths' || !mq.fb) return; mq.fb = null; mq.i++;
    if (mq.i >= 10) { mq.done = true; const secs = Math.round(mq.times.reduce((a, b) => a + b, 0) / 1000), b = state.meta.mathBest || (state.meta.mathBest = {}), cur = b[mq.level];
      if (!cur || mq.ok > cur.ok || (mq.ok === cur.ok && secs < cur.secs)) { b[mq.level] = { ok: mq.ok, secs }; toast({ title: 'New best!', msg: `${mq.ok}/10 in ${secs}s`, icon: '🏆' }); } save(); }
    else mq.qStart = Date.now();
    rerender();
  }, ok ? 500 : 1100);
}

/* ---- Links ---- */
function cleanUrl(u) { u = String(u || '').trim(); if (!u) return ''; if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u; try { const x = new URL(u); return /^https?:$/.test(x.protocol) && x.hostname.includes('.') ? x.href : ''; } catch (e) { return ''; } }
function renderLinks(el) {
  const l = state.links.slice().sort((a, b) => a.title.localeCompare(b.title));
  el.innerHTML = `<div class="page-head rise"><div><h2>Links</h2><p class="sub">${l.length ? `${plural(l.length, 'saved link')}` : 'Keep your favourite study sites in one place.'}</p></div><div class="head-actions"><button class="btn primary" data-action="new-link">${ic('plus')} Add Link</button></div></div>
    ${l.length ? `<div class="card rise">${l.map(x => { let host = ''; try { host = new URL(x.url).hostname.replace(/^www\./, ''); } catch (e) { /* ignore */ }
      return `<div class="link-row"><a class="link-main" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer"><span class="mn-ico in">${esc((x.title[0] || '•').toUpperCase())}</span><span class="c-info"><b>${esc(x.title)}</b><small>${esc(host)}${x.tag ? ' · ' + esc(x.tag) : ''}</small></span></a><button class="icon-btn" data-action="edit-link:${x.id}" aria-label="Edit">${ic('edit')}</button></div>`; }).join('')}</div>`
      : `<div class="card rise"><div class="empty">${ic('bulb')}<h4>No links yet</h4><p>Save Khan Academy, your school portal, notes…</p><button class="btn primary sm" data-action="new-link">Add Link</button></div></div>`}`;
}
function openLinkModal(id) {
  const x = id ? state.links.find(v => v.id === id) : null;
  openModal(`<form class="sheet" id="linkForm" data-id="${x ? x.id : ''}" novalidate aria-label="${x ? 'Edit link' : 'Add link'}">${sheetHead(x ? 'Edit Link' : 'Add Link')}
    <label class="field"><span>Title</span><input type="text" name="title" maxlength="50" value="${esc(x ? x.title : '')}" placeholder="e.g. Khan Academy" autocomplete="off"></label>
    <label class="field"><span>Web address</span><input type="text" name="url" inputmode="url" value="${esc(x ? x.url : '')}" placeholder="khanacademy.org" autocomplete="off" autocapitalize="off"></label>
    <label class="field"><span>Tag<small> — optional</small></span><input type="text" name="tag" maxlength="20" value="${esc(x ? x.tag || '' : '')}" placeholder="Maths" autocomplete="off"></label>
    ${sheetFoot(x && x.id, 'del-link', 'Add')}</form>`);
}
function saveLinkForm(form) {
  const fd = new FormData(form), title = String(fd.get('title') || '').trim(), url = cleanUrl(fd.get('url'));
  if (!title) { $('#formErr').textContent = 'Enter a title.'; return; }
  if (!url) { $('#formErr').textContent = 'Enter a valid web address, like khanacademy.org'; return; }
  const base = { title, url, tag: String(fd.get('tag') || '').trim() }, cur = state.links.find(v => v.id === form.dataset.id);
  if (cur) Object.assign(cur, base); else state.links.push({ id: uid(), ...base });
  save(); closeModal(); rerender();
}

/* ---- Mood ---- */
const MOOD5 = [['😞', 'Awful', '#ff453a'], ['🙁', 'Low', '#ff9f0a'], ['😐', 'Okay', '#ffd60a'], ['🙂', 'Good', '#7bd44a'], ['😄', 'Great', '#30d158']];
function renderMood(el) {
  const t = todayStr(), cur = state.mood[t], days = Array.from({ length: 30 }, (_, i) => ymd(addDays(new Date(), i - 29)));
  const vals = days.map(d => state.mood[d] && state.mood[d].v).filter(Boolean), avg = vals.length ? (vals.reduce((a, b) => a + b, 0) / vals.length) : 0;
  const best = vals.length ? MOOD5[[1, 2, 3, 4, 5].map(v => [v, vals.filter(x => x === v).length]).sort((a, b) => b[1] - a[1])[0][0] - 1] : null;
  el.innerHTML = `<div class="page-head rise"><div><h2>Mood</h2><p class="sub">A quick daily check-in.</p></div></div>
    <div class="card rise"><h3>How are you feeling today?</h3><div class="mood-pick">${MOOD5.map((m, i) => `<button class="mood-btn ${cur && cur.v === i + 1 ? 'on' : ''}" style="--mc:${m[2]}" data-action="mood-set:${i + 1}" aria-label="${m[1]}" aria-pressed="${!!cur && cur.v === i + 1}"><span>${m[0]}</span><small>${m[1]}</small></button>`).join('')}</div>
      <label class="field" style="margin-top:14px"><span>Note<small> — optional</small></span><input type="text" id="moodNote" maxlength="120" value="${esc(cur ? cur.note || '' : '')}" placeholder="What’s on your mind?" ${cur ? '' : 'disabled'} autocomplete="off"></label></div>
    <div class="card rise"><h3>Last 30 days</h3><div class="mood-strip">${days.map(d => { const m = state.mood[d]; return `<i title="${d}${m ? ' · ' + MOOD5[m.v - 1][1] : ''}" style="${m ? `background:${MOOD5[m.v - 1][2]}` : ''}"></i>`; }).join('')}</div>
      <p class="sub">${vals.length ? `${plural(vals.length, 'check-in')} · average ${MOOD5[Math.round(avg) - 1][0]} ${avg.toFixed(1)}/5 · most often ${best[0]} ${best[1]}` : 'Check in each day to see patterns.'}</p></div>`;
}

/* ---- Priority matrix (Eisenhower) ---- */
function renderMatrix(el) {
  const lim = ymd(addDays(new Date(), 2)), open = state.tasks.filter(t => !t.done), urgent = t => !!t.due && t.due <= lim, important = t => t.priority !== 'low';
  const Q = [['Do first', 'Urgent · Important', t => urgent(t) && important(t), '#ff453a'], ['Schedule', 'Not urgent · Important', t => !urgent(t) && important(t), '#0a84ff'], ['Quick wins', 'Urgent · Less important', t => urgent(t) && !important(t), '#ff9f0a'], ['Later', 'Neither', t => !urgent(t) && !important(t), '#98989f']];
  el.innerHTML = `<div class="page-head rise"><div><h2>Priority Matrix</h2><p class="sub">${open.length ? 'Urgent = due within 2 days. Important = high or medium priority.' : 'Add tasks to see them sorted by urgency.'}</p></div></div>
    <div class="mx rise">${Q.map(([n, s, f, c]) => { const l = sortTasks(open.filter(f)); return `<div class="card mx-q" style="--qc:${c}"><div class="mx-h"><b>${n}</b><small>${s}</small><em>${l.length}</em></div>
      ${l.length ? l.slice(0, 8).map(t => `<button class="wg-row" data-action="toggle:${t.id}"><span class="pj-box" style="--cc:${c}"></span><span>${esc(t.title)}${t.due ? `<small class="mx-due"> · ${fmtDate(parseYmd(t.due), { day: 'numeric', month: 'short' })}</small>` : ''}</span></button>`).join('') + (l.length > 8 ? `<p class="sub">+${l.length - 8} more</p>` : '') : '<p class="sub" style="margin:0">Nothing here.</p>'}</div>`; }).join('')}</div>`;
}

Object.assign(actions, {
  'rnd-coin': () => { rnd.coin = Math.random() < .5 ? 'H' : 'T'; rnd.flips++; rerender(); },
  'rnd-dice': () => { rnd.dice = Array.from({ length: rnd.count }, () => rint(1, rnd.sides)); rerender(); },
  'rnd-num': () => { let a = parseInt(rnd.min, 10), b = parseInt(rnd.max, 10); if (isNaN(a)) a = 1; if (isNaN(b)) b = 100; if (a > b) [a, b] = [b, a]; rnd.min = a; rnd.max = b; rnd.num = rint(a, b); rerender(); },
  'rnd-pick': () => { const l = rndLines(); if (!l.length) { toast({ title: 'Add some options', msg: 'Type one per line.', icon: '✍️', ms: 2200 }); return; } rnd.pick = l[rint(0, l.length - 1)]; rnd.order = []; rerender(); },
  'rnd-shuffle': () => { const l = rndLines(); if (l.length < 2) { toast({ title: 'Add 2+ options', msg: 'Type one per line.', icon: '✍️', ms: 2200 }); return; } rnd.order = shuf(l); rnd.pick = null; rerender(); },
  'tx-op': op => { txApply(op); rerender(); },
  'tx-copy': () => { if (!tx.text) return; const ok = () => toast({ title: 'Copied', icon: '📋', ms: 1600 }); try { navigator.clipboard.writeText(tx.text).then(ok, () => toast({ title: 'Couldn’t copy', msg: 'Select the text and copy it manually.', icon: '⚠️' })); } catch (e) { toast({ title: 'Couldn’t copy', msg: 'Select the text and copy it manually.', icon: '⚠️' }); } },
  'mq-level': k => { if (MQ_LEVELS[k]) { mq.level = k; rerender(); } },
  'mq-op': o => { const has = mq.ops.includes(o); if (has && mq.ops.length === 1) return; mq.ops = has ? mq.ops.filter(x => x !== o) : [...mq.ops, o]; rerender(); },
  'mq-start': () => { mqStart(); rerender(); }, 'mq-exit': () => { mq.qs = []; mq.done = false; rerender(); },
  'new-link': () => openLinkModal(), 'edit-link': id => openLinkModal(id),
  'del-link': id => { state.links = state.links.filter(x => x.id !== id); save(); closeModal(); rerender(); },
  'mood-set': v => { const t = todayStr(), n = +v; if (!(n >= 1 && n <= 5)) return; const cur = state.mood[t]; if (cur && cur.v === n) delete state.mood[t]; else state.mood[t] = { v: n, note: cur ? cur.note || '' : '' }; save(); rerender(); }
});
document.addEventListener('submit', e => {
  const f = e.target;
  if (f.id === 'linkForm') { e.preventDefault(); saveLinkForm(f); } else if (f.id === 'mathForm') { e.preventDefault(); mqSubmit(f); }
});
document.addEventListener('input', e => {
  const id = e.target.id;
  if (id === 'txArea') { tx.text = e.target.value; const s = $('#txStats'); if (s) s.innerHTML = txStatHtml(tx.text); }
  else if (id === 'rndList') rnd.list = e.target.value;
  else if (id === 'rndMin') rnd.min = e.target.value; else if (id === 'rndMax') rnd.max = e.target.value;
  else if (id === 'moodNote') { const m = state.mood[todayStr()]; if (m) { m.note = e.target.value; save(); } }
});
document.addEventListener('change', e => {
  if (e.target.id === 'rndCount') rnd.count = +e.target.value || 2; else if (e.target.id === 'rndSides') rnd.sides = +e.target.value || 6;
});

/* ==========================================================================
   9g5. Level & XP · Typing test · Study tips · Events · Routines · Study log
   ========================================================================== */
/* ---- Level & XP (derived from what you already do) ---- */
const LEVEL_TITLES = ['Newcomer', 'Beginner', 'Learner', 'Student', 'Scholar', 'Achiever', 'Specialist', 'Expert', 'Master', 'Sage', 'Legend'];
function xpBreakdown() {
  const rows = [['Tasks completed', doneCount(), 10], ['Minutes studied', totalMinutes(), 1], ['Cards reviewed', state.meta.reviews || 0, 1], ['Habit check-ins', state.habits.reduce((a, h) => a + h.days.length, 0), 5],
    ['Journal entries', state.journal.length, 5], ['Notes written', state.notes.filter(n => (n.title + n.body).trim().length > 2).length, 3], ['Goals completed', state.goals.filter(g => g.value >= g.target).length, 25],
    ['Books finished', state.reading.filter(b => b.status === 'done').length, 30], ['Achievements unlocked', Object.keys(state.achievements).length, 50]];
  return rows.map(([l, n, per]) => ({ label: l, n, per, xp: n * per }));
}
const xpTotal = () => xpBreakdown().reduce((a, r) => a + r.xp, 0);
const xpNeed = L => 50 * L * (L - 1);
function levelInfo(xp = xpTotal()) {
  const L = Math.max(1, Math.floor((1 + Math.sqrt(1 + xp / 12.5)) / 2)), lo = xpNeed(L), hi = xpNeed(L + 1);
  return { L, xp, lo, hi, pct: Math.round((xp - lo) / (hi - lo) * 100), title: LEVEL_TITLES[Math.min(L - 1, LEVEL_TITLES.length - 1)] };
}
function renderLevel(el) {
  const i = levelInfo(), rows = xpBreakdown().sort((a, b) => b.xp - a.xp), C = 2 * Math.PI * 62;
  el.innerHTML = `<div class="page-head rise"><div><h2>Level</h2><p class="sub">Every study action earns XP.</p></div></div>
    <div class="card rise lvl"><div class="ring-sm"><svg viewBox="0 0 150 150"><defs><linearGradient id="gLvl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--accent)"/><stop offset="1" style="stop-color:var(--accent-2)"/></linearGradient></defs>
      <circle class="ring-bg" cx="75" cy="75" r="62" stroke-width="14"/><circle class="ring-fg" cx="75" cy="75" r="62" stroke-width="14" stroke="url(#gLvl)" stroke-dasharray="${C.toFixed(2)}" style="--c:${C.toFixed(2)};stroke-dashoffset:${(C * (1 - i.pct / 100)).toFixed(2)}"/></svg>
      <div class="ring-mid"><b>${i.L}</b><span>Level</span></div></div>
      <h3 class="lvl-title">${esc(i.title)}</h3><p class="sub" style="margin:0">${i.xp.toLocaleString()} XP · ${(i.hi - i.xp).toLocaleString()} XP to level ${i.L + 1}</p></div>
    <div class="card rise xp-rows"><h3>Where your XP comes from</h3>${rows.map(r => `<div class="bar-row"><span>${esc(r.label)}</span><div class="progress"><i style="--w:${i.xp ? Math.round(r.xp / (rows[0].xp || 1) * 100) : 0}%"></i></div><b>${r.xp.toLocaleString()}</b></div>`).join('')}
      <p class="sub" style="margin-top:12px">Per item: task 10 · minute 1 · card 1 · habit 5 · journal 5 · note 3 · goal 25 · book 30 · achievement 50.</p></div>`;
}
function widgetLevel() {
  const i = levelInfo();
  return wcard(4, 'Level', goLink('level', 'Details'), `<p class="wg-big"><b>${i.L}</b> ${esc(i.title)}</p><div class="progress"><i style="--w:${i.pct}%"></i></div><p class="sub" style="margin:8px 0 0">${(i.hi - i.xp).toLocaleString()} XP to level ${i.L + 1}</p>`);
}

/* ---- Typing test ---- */
const TYPE_TEXTS = ['Consistent practice beats last minute cramming every single time.', 'Break big tasks into small steps and finish one before starting the next.', 'A calm mind and a clear desk make it much easier to focus on your work.', 'Reading a chapter twice and then explaining it aloud helps you remember it.', 'Good notes are short, clear and written in your own words for later review.', 'Take a short break every twenty five minutes to keep your energy high.'];
const tp = { text: TYPE_TEXTS[0], start: 0, done: false, wpm: 0, acc: 0 };
function tpNew() { let t; do { t = TYPE_TEXTS[rint(0, TYPE_TEXTS.length - 1)]; } while (t === tp.text && TYPE_TEXTS.length > 1); Object.assign(tp, { text: t, start: 0, done: false, wpm: 0, acc: 0 }); }
const tpChars = typed => [...tp.text].map((c, i) => `<span class="${i >= typed.length ? '' : typed[i] === c ? 'ok' : 'bad'} ${i === typed.length ? 'cur' : ''}">${esc(c)}</span>`).join('');
function renderTyping(el) {
  const best = state.meta.typeBest;
  el.innerHTML = `<div class="page-head rise"><div><h2>Typing Test</h2><p class="sub">${best ? `Best: ${best} WPM` : 'Type the text as fast and accurately as you can.'}</p></div></div>
    <div class="card rise tp"><div class="tp-text" id="tpText" aria-label="Text to type">${tpChars('')}</div>
      <textarea id="tpInput" rows="3" placeholder="Start typing here…" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Type here" ${tp.done ? 'disabled' : ''}></textarea>
      ${tp.done ? `<div class="tp-res"><div><b>${tp.wpm}</b><small>WPM</small></div><div><b>${tp.acc}%</b><small>Accuracy</small></div></div>` : ''}
      <div class="btn-row" style="margin-top:12px"><button class="btn primary sm" data-action="tp-new">${tp.done ? 'Try another' : 'New text'}</button></div></div>`;
  if (!tp.done) setTimeout(() => { const i = document.getElementById('tpInput'); if (i) i.focus(); }, 60);
}
function tpInput(val) {
  if (tp.done) return; if (!tp.start && val) tp.start = Date.now();
  const typed = val.slice(0, tp.text.length), box = $('#tpText'); if (box) box.innerHTML = tpChars(typed);
  if (typed.length >= tp.text.length) {
    const mins = Math.max((Date.now() - tp.start) / 60000, 1 / 600), right = [...tp.text].filter((c, i) => typed[i] === c).length;
    tp.wpm = Math.round(right / 5 / mins); tp.acc = Math.round(right / tp.text.length * 100); tp.done = true;
    if (!state.meta.typeBest || tp.wpm > state.meta.typeBest) { state.meta.typeBest = tp.wpm; toast({ title: 'New best!', msg: `${tp.wpm} WPM`, icon: '⌨️' }); } save(); rerender();
  }
}

/* ---- Study tips ---- */
const TIPS = [
  ['🍅', 'Pomodoro technique', 'Work in focused 25-minute blocks.', ['Pick one task.', 'Set a 25-minute timer and work with no distractions.', 'Take a 5-minute break.', 'After four rounds, take a longer 15-minute break.']],
  ['🧠', 'Active recall', 'Test yourself instead of re-reading.', ['Close the book.', 'Write down everything you remember.', 'Check what you missed.', 'Turn gaps into flashcards.']],
  ['⏳', 'Spaced repetition', 'Review just before you forget.', ['Learn something today.', 'Review it tomorrow, then in 3 days, a week, a month.', 'Use flashcard decks: they schedule this for you.']],
  ['👩‍🏫', 'Feynman technique', 'Explain it simply to learn it deeply.', ['Pick a topic and explain it like you’re teaching a child.', 'Notice where you get stuck.', 'Go back, learn that part, and explain again.']],
  ['📝', 'Cornell notes', 'A note layout built for review.', ['Draw a margin on the left for questions and keywords.', 'Take notes on the right during class.', 'Write a 2-sentence summary at the bottom.']],
  ['🔀', 'Interleaving', 'Mix subjects instead of one long block.', ['Split study time into 30–45 minute sections.', 'Rotate between topics or problem types.', 'It feels harder but helps you remember more.']],
  ['🗓️', 'Time blocking', 'Give every task a slot in your day.', ['List what must be done.', 'Assign each task a time block in the Planner.', 'Protect your hardest work for your best energy time.']],
  ['😴', 'Sleep & movement', 'The easiest grade boost there is.', ['Aim for consistent sleep and wake times.', 'Walk or stretch during breaks.', 'Avoid all-nighters before exams.']],
  ['🎯', 'Eat the frog', 'Do the hardest task first.', ['Pick the task you’re avoiding most.', 'Do it first, before email or messages.', 'The rest of the day feels lighter.']],
  ['📵', 'Beat distractions', 'Make focus the easy choice.', ['Put your phone in another room or on Do Not Disturb.', 'Use Focus mode and ambient noise.', 'Keep a “distraction list” and handle it later.']]
];
function renderTips(el) {
  const day = Math.floor(Date.now() / 864e5), tip = TIPS[day % TIPS.length];
  el.innerHTML = `<div class="page-head rise"><div><h2>Study Tips</h2><p class="sub">Proven ways to learn faster.</p></div></div>
    <div class="card rise tip-day"><small>Tip of the day</small><h3>${tip[0]} ${esc(tip[1])}</h3><p>${esc(tip[2])}</p></div>
    <div class="rise">${TIPS.map(t => `<details class="card tip"><summary><span class="tip-ic">${t[0]}</span><span><b>${esc(t[1])}</b><small>${esc(t[2])}</small></span></summary><ol>${t[3].map(s => `<li>${esc(s)}</li>`).join('')}</ol></details>`).join('')}</div>`;
}

/* ---- Events countdown ---- */
const EV_ICONS = ['🎉', '🎂', '✈️', '🎓', '🏆', '📅', '❤️', '⚽'];
function evNext(e) { // next occurrence (yearly events roll forward)
  let d = parseYmd(e.date); if (e.yearly) { const n = new Date(); d.setFullYear(n.getFullYear()); if (d < parseYmd(todayStr())) d.setFullYear(n.getFullYear() + 1); } return d;
}
const evDays = e => Math.round((evNext(e) - parseYmd(todayStr())) / 864e5);
function renderEvents(el) {
  const l = state.events.slice().sort((a, b) => evDays(a) - evDays(b)), up = l.filter(e => evDays(e) >= 0), past = l.filter(e => evDays(e) < 0).reverse();
  const row = e => { const n = evDays(e); return `<button class="ev-row" data-action="edit-event:${e.id}"><span class="ev-ico">${esc(e.icon || '📅')}</span><span class="c-info"><b>${esc(e.title)}</b><small>${fmtDate(evNext(e), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}${e.yearly ? ' · every year' : ''}</small></span><span class="ev-days ${n === 0 ? 'today' : ''}"><b>${n === 0 ? '🎉' : Math.abs(n)}</b><small>${n === 0 ? 'Today' : n > 0 ? (n === 1 ? 'day' : 'days') : 'ago'}</small></span></button>`; };
  el.innerHTML = `<div class="page-head rise"><div><h2>Events</h2><p class="sub">${l.length ? 'Count down to what matters.' : 'Trips, birthdays, results day — count the days.'}</p></div><div class="head-actions"><button class="btn primary" data-action="new-event">${ic('plus')} Add Event</button></div></div>
    ${l.length ? `<div class="card rise">${up.map(row).join('') || '<p class="sub" style="margin:0">No upcoming events.</p>'}</div>${past.length ? `<div class="card rise"><h3>Past</h3>${past.map(row).join('')}</div>` : ''}`
      : `<div class="card rise"><div class="empty">${ic('calendar')}<h4>No events yet</h4><p>Add one to see how many days are left.</p><button class="btn primary sm" data-action="new-event">Add Event</button></div></div>`}`;
}
function openEventModal(id) {
  const e = id ? state.events.find(x => x.id === id) : null;
  openModal(`<form class="sheet" id="eventForm" data-id="${e ? e.id : ''}" novalidate aria-label="${e ? 'Edit event' : 'Add event'}">${sheetHead(e ? 'Edit Event' : 'Add Event')}
    <label class="field"><span>Event</span><input type="text" name="title" maxlength="50" value="${esc(e ? e.title : '')}" placeholder="e.g. Summer holiday" autocomplete="off"></label>
    <label class="field"><span>Date</span><input type="date" name="date" value="${esc(e ? e.date : '')}"></label>
    <div class="field"><span>Icon</span><div class="pick-grid">${EV_ICONS.map(x => `<label class="pick"><input type="radio" name="icon" value="${x}" ${(e ? e.icon || EV_ICONS[0] : EV_ICONS[0]) === x ? 'checked' : ''}><span class="sw emo">${x}</span></label>`).join('')}</div></div>
    <label class="check"><input type="checkbox" name="yearly" ${e && e.yearly ? 'checked' : ''}><span>Repeats every year</span></label>
    ${sheetFoot(e && e.id, 'del-event', 'Add')}</form>`);
}
function saveEventForm(form) {
  const fd = new FormData(form), title = String(fd.get('title') || '').trim(), date = fd.get('date');
  if (!title) { $('#formErr').textContent = 'Enter an event name.'; return; }
  if (!date) { $('#formErr').textContent = 'Pick a date.'; return; }
  const base = { title, date, icon: EV_ICONS.includes(fd.get('icon')) ? fd.get('icon') : EV_ICONS[0], yearly: !!fd.get('yearly') }, cur = state.events.find(x => x.id === form.dataset.id);
  if (cur) Object.assign(cur, base); else state.events.push({ id: uid(), ...base });
  save(); closeModal(); rerender();
}
function widgetEvent() {
  const e = state.events.filter(x => evDays(x) >= 0).sort((a, b) => evDays(a) - evDays(b))[0];
  return wcard(4, 'Next event', goLink('events', e ? 'All' : 'Add'), e ? `<p class="wg-big"><b>${evDays(e)}</b> ${evDays(e) === 1 ? 'day' : 'days'}</p><p class="sub" style="margin:0">${esc(e.icon || '')} ${esc(e.title)}</p>` : '<p class="sub" style="margin:0">Count down to a special day.</p>');
}

/* ---- Routines ---- */
const ROUTINE_TPL = { Morning: ['Drink water', 'Stretch for 5 minutes', 'Review today’s plan', 'Pack your bag'], Evening: ['Tidy your desk', 'Plan tomorrow', 'Pack your bag', 'Screens off 30 min before bed'], 'Study session': ['Phone on silent', 'Water and snack ready', 'Open notes and materials', 'Set a 25-minute timer'] };
const rDone = () => state.rdone[todayStr()] || [];
function renderRoutines(el) {
  const done = new Set(rDone());
  el.innerHTML = `<div class="page-head rise"><div><h2>Routines</h2><p class="sub">Daily checklists that reset every morning.</p></div><div class="head-actions"><button class="btn primary" data-action="new-routine">${ic('plus')} New Routine</button></div></div>
    ${state.routines.length ? `<div class="pj-grid rise">${state.routines.map(r => { const n = r.steps.filter(s => done.has(s.id)).length, pc = r.steps.length ? Math.round(n / r.steps.length * 100) : 0;
      return `<div class="card pj" style="--cc:${pc === 100 ? '#30d158' : 'var(--accent)'}"><div class="pj-top"><b>${esc(r.name)}</b><button class="icon-btn" data-action="edit-routine:${r.id}" aria-label="Edit routine">${ic('edit')}</button></div>
        <div class="pj-meta"><span>${pc === 100 ? 'All done! 🎉' : `${n} of ${r.steps.length}`}</span><span>${pc}%</span></div><div class="pj-bar"><i style="width:${pc}%"></i></div>
        <div class="pj-steps">${r.steps.map(s => `<button class="pj-step ${done.has(s.id) ? 'done' : ''}" data-action="rt-step:${s.id}"><span class="pj-box">${done.has(s.id) ? ic('check') : ''}</span><span>${esc(s.text)}</span></button>`).join('')}</div></div>`; }).join('')}</div>`
      : `<div class="card rise"><div class="empty">${ic('repeat')}<h4>No routines yet</h4><p>Start from a template:</p><div class="chips" style="justify-content:center">${Object.keys(ROUTINE_TPL).map(k => `<button class="chip" data-action="rt-tpl:${k}">${k}</button>`).join('')}</div><button class="btn primary sm" style="margin-top:12px" data-action="new-routine">Create your own</button></div></div>`}`;
}
function openRoutineModal(id) {
  const r = id ? state.routines.find(x => x.id === id) : null;
  openModal(`<form class="sheet" id="routineForm" data-id="${r ? r.id : ''}" novalidate aria-label="${r ? 'Edit routine' : 'New routine'}">${sheetHead(r ? 'Edit Routine' : 'New Routine')}
    <label class="field"><span>Name</span><input type="text" name="name" maxlength="40" value="${esc(r ? r.name : '')}" placeholder="e.g. Morning" autocomplete="off"></label>
    <label class="field"><span>Steps<small> — one per line</small></span><textarea name="steps" rows="6" placeholder="Drink water&#10;Stretch&#10;Review plan">${esc(r ? r.steps.map(s => s.text).join('\n') : '')}</textarea></label>
    ${sheetFoot(r && r.id, 'del-routine', 'Create')}</form>`);
}
function saveRoutineForm(form) {
  const fd = new FormData(form), name = String(fd.get('name') || '').trim(), lines = String(fd.get('steps') || '').split('\n').map(x => x.trim().slice(0, 70)).filter(Boolean).slice(0, 20);
  if (!name) { $('#formErr').textContent = 'Enter a name.'; return; }
  if (!lines.length) { $('#formErr').textContent = 'Add at least one step.'; return; }
  const cur = state.routines.find(x => x.id === form.dataset.id), old = cur ? cur.steps.slice() : [];
  const steps = lines.map(text => { const i = old.findIndex(s => s.text === text); return i >= 0 ? old.splice(i, 1)[0] : { id: uid(), text }; });
  if (cur) Object.assign(cur, { name, steps }); else state.routines.push({ id: uid(), name, steps });
  save(); closeModal(); rerender();
}

/* ---- Study log ---- */
function renderLog(el) {
  const t = todayStr(), wk = ymd(addDays(new Date(), -6)), list = state.sessions.slice().sort((a, b) => b.date.localeCompare(a.date) || (b.ts || 0) - (a.ts || 0)).slice(0, 60);
  const sum = f => state.sessions.filter(f).reduce((a, s) => a + s.minutes, 0);
  const groups = []; list.forEach(s => { const g = groups[groups.length - 1]; if (g && g.date === s.date) g.items.push(s); else groups.push({ date: s.date, items: [s] }); });
  el.innerHTML = `<div class="page-head rise"><div><h2>Study Log</h2><p class="sub">Every focus session, plus time you add by hand.</p></div><div class="head-actions"><button class="btn primary" data-action="new-log">${ic('plus')} Log Time</button></div></div>
    <div class="grid-2 rise"><div class="card well"><h3>Today</h3><p class="well-big"><b>${fmtMin(sum(s => s.date === t))}</b></p></div><div class="card well"><h3>Last 7 days</h3><p class="well-big"><b>${fmtMin(sum(s => s.date >= wk))}</b></p></div></div>
    ${groups.length ? groups.map(g => `<div class="card rise"><h3>${g.date === t ? 'Today' : fmtDate(parseYmd(g.date), { weekday: 'long', day: 'numeric', month: 'short' })} · ${fmtMin(g.items.reduce((a, s) => a + s.minutes, 0))}</h3>
      ${g.items.map(s => `<div class="log-row"><span class="mn-ico in">${s.manual ? '✎' : '⏱'}</span><span class="c-info"><b>${s.minutes} min</b><small>${esc(s.note || (s.manual ? 'Added manually' : 'Focus session'))}</small></span><button class="icon-btn" data-action="del-log:${s.id}" aria-label="Delete entry">${ic('trash')}</button></div>`).join('')}</div>`).join('')
      : `<div class="card rise"><div class="empty">${ic('timer')}<h4>No study time yet</h4><p>Finish a focus session or log time by hand.</p><button class="btn primary sm" data-action="new-log">Log Time</button></div></div>`}`;
}
function openLogModal() {
  openModal(`<form class="sheet" id="logForm" novalidate aria-label="Log study time">${sheetHead('Log Study Time')}
    <div class="row2"><label class="field"><span>Minutes</span><input type="number" name="minutes" min="1" max="600" step="1" inputmode="numeric" placeholder="45"></label><label class="field"><span>Date</span><input type="date" name="date" value="${todayStr()}" max="${todayStr()}"></label></div>
    <label class="field"><span>Note<small> — optional</small></span><input type="text" name="note" maxlength="60" placeholder="e.g. Maths past paper" autocomplete="off"></label>
    <p class="form-err" id="formErr" role="alert"></p><footer><span class="spacer"></span><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn primary">Add</button></footer></form>`);
}
function saveLogForm(form) {
  const fd = new FormData(form), m = parseInt(fd.get('minutes'), 10), date = fd.get('date'), err = $('#formErr');
  if (!(m >= 1 && m <= 600)) { err.textContent = 'Enter minutes between 1 and 600.'; return; }
  if (!date || date > todayStr()) { err.textContent = 'Pick today or an earlier date.'; return; }
  state.sessions.push({ id: uid(), date, minutes: m, ts: parseYmd(date).getTime() + 43200000, taskId: '', manual: true, note: String(fd.get('note') || '').trim() });
  save(); checkAchievements(); closeModal(); rerender();
}

Object.assign(actions, {
  'tp-new': () => { tpNew(); rerender(); },
  'new-event': () => openEventModal(), 'edit-event': id => openEventModal(id),
  'del-event': id => { state.events = state.events.filter(x => x.id !== id); save(); closeModal(); rerender(); },
  'new-routine': () => openRoutineModal(), 'edit-routine': id => openRoutineModal(id),
  'del-routine': id => { state.routines = state.routines.filter(x => x.id !== id); save(); closeModal(); rerender(); },
  'rt-step': id => { const t = todayStr(), l = state.rdone[t] || (state.rdone[t] = []); const i = l.indexOf(id); if (i >= 0) l.splice(i, 1); else l.push(id);
    Object.keys(state.rdone).sort().slice(0, -45).forEach(k => delete state.rdone[k]); save(); rerender(); },
  'rt-tpl': k => { const s = ROUTINE_TPL[k]; if (s) { state.routines.push({ id: uid(), name: k, steps: s.map(text => ({ id: uid(), text })) }); save(); rerender(); } },
  'new-log': () => openLogModal(),
  'del-log': id => { state.sessions = state.sessions.filter(s => s.id !== id); save(); rerender(); }
});
document.addEventListener('submit', e => {
  const id = e.target.id;
  if (id === 'eventForm') { e.preventDefault(); saveEventForm(e.target); } else if (id === 'routineForm') { e.preventDefault(); saveRoutineForm(e.target); } else if (id === 'logForm') { e.preventDefault(); saveLogForm(e.target); }
});
document.addEventListener('input', e => { if (e.target.id === 'tpInput') tpInput(e.target.value); });

/* ==========================================================================
   9g6. Reminders · Sketchpad · Subjects · Day review
   ========================================================================== */
/* ---- Reminders ---- */
const localDT = d => `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const fmtDT = s => { const d = new Date(s); return isNaN(d) ? '' : d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
const remDue = r => !r.fired && !isNaN(new Date(r.at)) && new Date(r.at) <= new Date();
function checkReminders() {
  if (!KEY) return; let changed = false;
  state.reminders.filter(remDue).forEach(r => {
    changed = true; toast({ title: `⏰ ${r.title}`, msg: 'Reminder', icon: '🔔', ms: 12000 }); chime();
    try { navigator.vibrate && navigator.vibrate([150, 80, 150]); } catch (e) { /* ignore */ }
    try { if ('Notification' in window && Notification.permission === 'granted') new Notification('StudyFlow reminder', { body: r.title }); } catch (e) { /* ignore */ }
    if (r.repeat === 'daily') { const d = new Date(r.at); while (d <= new Date()) d.setDate(d.getDate() + 1); r.at = localDT(d); } else r.fired = true;
  });
  if (changed) { save(); if (current === 'reminders') rerender(); }
}
let remTimer = null;
function startReminders() { if (remTimer) return; remTimer = setInterval(checkReminders, 15000); setTimeout(checkReminders, 1500); }
function renderReminders(el) {
  const l = state.reminders.slice().sort((a, b) => a.at.localeCompare(b.at)), up = l.filter(r => !r.fired), past = l.filter(r => r.fired).reverse().slice(0, 10);
  const canNotify = 'Notification' in window && Notification.permission === 'default';
  const quick = [['10 min', 10], ['30 min', 30], ['1 hour', 60], ['Tomorrow 9am', -1]];
  el.innerHTML = `<div class="page-head rise"><div><h2>Reminders</h2><p class="sub">${up.length ? `${plural(up.length, 'upcoming reminder')}` : 'Get nudged at the right time.'}</p></div></div>
    <form class="card rise" id="remForm" autocomplete="off"><label class="field"><span>Remind me to…</span><input type="text" name="title" maxlength="80" placeholder="e.g. Submit assignment"></label>
      <div class="row2"><label class="field"><span>When</span><input type="datetime-local" name="at" value="${localDT(new Date(Date.now() + 3600000))}"></label>
      <label class="field"><span>Repeat</span><select name="repeat"><option value="">Once</option><option value="daily">Every day</option></select></label></div>
      <div class="chips">${quick.map(([l2, m]) => `<button type="button" class="chip" data-action="rem-quick:${m}">${l2}</button>`).join('')}</div>
      <p class="form-err" id="remErr" role="alert"></p><button class="btn primary" type="submit">${ic('plus')} Add reminder</button></form>
    ${canNotify ? `<div class="card rise rem-note"><span>Get phone/desktop alerts even when this tab is in the background.</span><button class="btn sm" data-action="rem-notify">Enable</button></div>` : ''}
    <div class="card rise">${up.length ? up.map(r => `<div class="log-row"><span class="mn-ico in">🔔</span><span class="c-info"><b>${esc(r.title)}</b><small>${esc(fmtDT(r.at))}${r.repeat ? ' · every day' : ''}</small></span><button class="icon-btn" data-action="rem-del:${r.id}" aria-label="Delete reminder">${ic('trash')}</button></div>`).join('')
      : `<div class="empty">${ic('timer')}<h4>No reminders</h4><p>Reminders ring while StudyFlow is open.</p></div>`}</div>
    ${past.length ? `<div class="card rise"><h3>Done</h3>${past.map(r => `<div class="log-row"><span class="mn-ico">✓</span><span class="c-info"><b>${esc(r.title)}</b><small>${esc(fmtDT(r.at))}</small></span><button class="icon-btn" data-action="rem-del:${r.id}" aria-label="Delete">${ic('x')}</button></div>`).join('')}</div>` : ''}`;
}
function widgetReminder() {
  const r = state.reminders.filter(x => !x.fired).sort((a, b) => a.at.localeCompare(b.at))[0];
  return wcard(4, 'Next reminder', goLink('reminders', r ? 'All' : 'Add'), r ? `<p class="wg-big" style="font-size:17px"><b style="font-size:19px">${esc(r.title)}</b></p><p class="sub" style="margin:0">🔔 ${esc(fmtDT(r.at))}</p>` : '<p class="sub" style="margin:0">Nothing scheduled.</p>');
}

/* ---- Sketchpad ---- */
const SK_COLS = ['#1c1c1e', '#ff3b30', '#ff9500', '#34c759', '#0a84ff', '#af52de'];
const sk = { color: SK_COLS[0], size: 4, eraser: false, undo: [] };
function renderSketch(el) {
  el.innerHTML = `<div class="page-head rise"><div><h2>Sketchpad</h2><p class="sub">Doodle, diagram, think. Saves automatically.</p></div></div>
    <div class="card rise sk"><div class="sk-bar"><div class="sk-cols">${SK_COLS.map(c => `<button class="sk-col ${!sk.eraser && sk.color === c ? 'on' : ''}" style="--c:${c}" data-action="sk-color:${c}" aria-label="Pen colour"></button>`).join('')}<button class="sk-col sk-er ${sk.eraser ? 'on' : ''}" data-action="sk-eraser" aria-label="Eraser">⌫</button></div>
      <input type="range" id="skSize" min="1" max="24" value="${sk.size}" aria-label="Brush size"></div>
      <canvas id="skCanvas" width="900" height="600" aria-label="Drawing area"></canvas>
      <div class="btn-row" style="margin-top:12px"><button class="btn sm" data-action="sk-undo">Undo</button><button class="btn sm" data-action="sk-clear">Clear</button><button class="btn primary sm" data-action="sk-save">${ic('download')} Save image</button></div></div>`;
  const cv = el.querySelector('#skCanvas'), g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 900, 600);
  if (state.sketch) { const im = new Image(); im.onload = () => g.drawImage(im, 0, 0, 900, 600); im.src = state.sketch; }
  let drawing = false, last = null;
  const pt = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * 900 / r.width, (e.clientY - r.top) * 600 / r.height]; };
  const snap = () => { try { sk.undo.push(g.getImageData(0, 0, 900, 600)); if (sk.undo.length > 12) sk.undo.shift(); } catch (e) { /* ignore */ } };
  cv.addEventListener('pointerdown', e => { e.preventDefault(); snap(); drawing = true; last = pt(e); try { cv.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
    g.fillStyle = sk.eraser ? '#fff' : sk.color; g.beginPath(); g.arc(last[0], last[1], (sk.eraser ? sk.size * 2.5 : sk.size) / 2, 0, 7); g.fill(); });
  cv.addEventListener('pointermove', e => { if (!drawing) return; const p = pt(e); g.strokeStyle = sk.eraser ? '#fff' : sk.color; g.lineWidth = sk.eraser ? sk.size * 2.5 : sk.size; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(last[0], last[1]); g.lineTo(p[0], p[1]); g.stroke(); last = p; });
  const end = () => { if (!drawing) return; drawing = false; skPersist(cv); };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end); cv.addEventListener('pointerleave', end);
  sk.cv = cv;
}
function skPersist(cv) { try { const u = cv.toDataURL('image/jpeg', .8); if (u.length < 700000) { state.sketch = u; save(); } } catch (e) { /* ignore */ } }

/* ---- Subjects overview (derived) ---- */
const subjColor = n => { let h = 0; for (const c of n.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h} 70% 52%)`; };
function subjectData() {
  const m = new Map(), get = n => { n = String(n || '').trim(); if (!n) return null; const k = n.toLowerCase(); if (!m.has(k)) m.set(k, { name: n, open: 0, done: 0, focus: 0, exams: [], grades: [], classes: 0 }); return m.get(k); };
  state.tasks.forEach(t => { const s = get(t.subject); if (s) { t.done ? s.done++ : s.open++; s.focus += t.focus || 0; } });
  state.exams.forEach(x => { const s = get(x.subject); if (s && daysUntil(x.date) >= 0) s.exams.push(x); });
  state.grades.forEach(g => { const s = get(g.subject); if (s) s.grades.push(g.score / g.max * 100); });
  state.classes.forEach(c => { const s = get(c.name); if (s) s.classes++; });
  return [...m.values()].sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));
}
function renderSubjects(el) {
  const l = subjectData();
  el.innerHTML = `<div class="page-head rise"><div><h2>Subjects</h2><p class="sub">${l.length ? `${plural(l.length, 'subject')} · tasks, exams and grades in one place` : 'Add a subject to a task, exam or grade and it appears here.'}</p></div></div>
    ${l.length ? `<div class="pj-grid rise">${l.map(s => { const next = s.exams.sort((a, b) => a.date.localeCompare(b.date))[0], avg = s.grades.length ? Math.round(s.grades.reduce((a, b) => a + b, 0) / s.grades.length) : null, tot = s.open + s.done;
      return `<div class="card pj" style="--cc:${subjColor(s.name)}"><div class="pj-top"><b>${esc(s.name)}</b></div>
        <div class="pj-meta"><span>${s.open} open · ${s.done} done</span><span>${tot ? Math.round(s.done / tot * 100) : 0}%</span></div><div class="pj-bar"><i style="width:${tot ? Math.round(s.done / tot * 100) : 0}%"></i></div>
        <div class="sj-stats"><div><b>${s.focus ? fmtMin(s.focus) : '—'}</b><small>Focus</small></div><div><b>${avg === null ? '—' : avg + '%'}</b><small>Avg grade</small></div><div><b>${next ? daysUntil(next.date) + 'd' : '—'}</b><small>Next exam</small></div></div></div>`; }).join('')}</div>`
      : `<div class="card rise"><div class="empty">${ic('book')}<h4>No subjects yet</h4><p>Try adding a task like “Essay #English”.</p><button class="btn primary sm" data-action="new-task">New Task</button></div></div>`}`;
}

/* ---- Day review ---- */
const dr = { date: null };
const drDay = () => dr.date || todayStr();
function renderReview(el) {
  const day = drDay(), isT = day === todayStr(), rv = state.reviews[day] || {};
  const doneT = state.tasks.filter(t => t.done && t.doneAt && ymd(new Date(t.doneAt)) === day).length, mins = minutesOn(day), habits = state.habits.filter(h => h.days.includes(day)).length, mood = state.mood[day], water = (state.well[day] || {}).water || 0;
  const stat = (v, l, i) => `<div class="tx-stat"><b>${v}</b><small>${i} ${l}</small></div>`;
  el.innerHTML = `<div class="page-head rise"><div><h2>Day Review</h2><p class="sub">Look back, learn, plan the next day.</p></div></div>
    <div class="pl-nav rise"><button class="icon-btn" data-action="dr-go:-1" aria-label="Previous day">${ic('chev-l')}</button><button class="pl-date" data-action="dr-today">${isT ? 'Today · ' : ''}${fmtDate(parseYmd(day), { weekday: 'long', day: 'numeric', month: 'short' })}</button><button class="icon-btn" data-action="dr-go:1" aria-label="Next day" ${isT ? 'disabled' : ''}>${ic('chev-r')}</button></div>
    <div class="card rise"><div class="tx-stats">${stat(doneT, 'tasks done', '✅')}${stat(fmtMin(mins), 'focused', '⏱️')}${stat(habits + '/' + state.habits.length, 'habits', '🔁')}${stat(water, 'glasses', '💧')}${stat(mood ? MOOD5[mood.v - 1][0] : '—', 'mood', '🙂')}</div></div>
    <div class="card rise"><label class="field"><span>What went well?</span><textarea rows="2" maxlength="300" data-rv="a" placeholder="A win, big or small">${esc(rv.a || '')}</textarea></label>
      <label class="field"><span>What could be better?</span><textarea rows="2" maxlength="300" data-rv="b" placeholder="One thing to improve">${esc(rv.b || '')}</textarea></label>
      <label class="field"><span>Focus for tomorrow</span><textarea rows="2" maxlength="300" data-rv="c" placeholder="Your top priority">${esc(rv.c || '')}</textarea></label>
      <div class="btn-row"><button class="btn primary sm" data-action="dr-journal">Save to journal</button></div></div>`;
}

Object.assign(actions, {
  'rem-quick': m => { const f = $('#remForm'); if (!f) return; const d = new Date(); if (+m === -1) { d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); } else d.setMinutes(d.getMinutes() + +m); f.elements.at.value = localDT(d); },
  'rem-del': id => { state.reminders = state.reminders.filter(r => r.id !== id); save(); rerender(); },
  'rem-notify': () => { try { Notification.requestPermission().then(() => rerender()); } catch (e) { /* ignore */ } },
  'sk-color': c => { if (SK_COLS.includes(c)) { sk.color = c; sk.eraser = false; rerender(); } },
  'sk-eraser': () => { sk.eraser = !sk.eraser; rerender(); },
  'sk-undo': () => { const cv = sk.cv; if (!cv || !sk.undo.length) return; cv.getContext('2d').putImageData(sk.undo.pop(), 0, 0); skPersist(cv); },
  'sk-clear': () => { const cv = sk.cv; if (!cv) return; const g = cv.getContext('2d'); try { sk.undo.push(g.getImageData(0, 0, 900, 600)); } catch (e) { /* ignore */ } g.fillStyle = '#fff'; g.fillRect(0, 0, 900, 600); state.sketch = ''; save(); },
  'sk-save': () => { const cv = sk.cv; if (!cv) return; try { const a = document.createElement('a'); a.href = cv.toDataURL('image/png'); a.download = 'studyflow-sketch.png'; document.body.append(a); a.click(); a.remove(); toast({ title: 'Image saved', msg: 'Check your downloads.', icon: '🖼️', ms: 2500 }); } catch (e) { toast({ title: 'Couldn’t save image', msg: 'This view blocks downloads.', icon: '⚠️' }); } },
  'dr-go': n => { const d = ymd(addDays(parseYmd(drDay()), +n)); if (d > todayStr()) return; dr.date = d === todayStr() ? null : d; rerender(); },
  'dr-today': () => { dr.date = null; rerender(); },
  'dr-journal': () => { const day = drDay(), rv = state.reviews[day] || {}, parts = [rv.a && `Went well: ${rv.a}`, rv.b && `Could be better: ${rv.b}`, rv.c && `Tomorrow: ${rv.c}`].filter(Boolean);
    if (!parts.length) { toast({ title: 'Write something first', icon: '✍️', ms: 2200 }); return; }
    let e = state.journal.find(x => x.date === day); if (!e) { e = { id: uid(), date: day, mood: 0, text: '' }; state.journal.push(e); }
    e.text = (e.text ? e.text.trimEnd() + '\n\n' : '') + `— Day review —\n${parts.join('\n')}`; save(); checkAchievements(); toast({ title: 'Saved to journal', icon: '📔', ms: 2500 }); }
});
document.addEventListener('submit', e => {
  if (e.target.id !== 'remForm') return; e.preventDefault(); const f = e.target, title = f.elements.title.value.trim(), at = f.elements.at.value, err = $('#remErr');
  if (!title) { err.textContent = 'What should I remind you about?'; return; }
  if (!at || isNaN(new Date(at))) { err.textContent = 'Pick a date and time.'; return; }
  if (new Date(at) <= new Date()) { err.textContent = 'Pick a time in the future.'; return; }
  state.reminders.push({ id: uid(), title: title.slice(0, 80), at, repeat: f.elements.repeat.value === 'daily' ? 'daily' : '', fired: false }); save(); startReminders(); rerender();
});
document.addEventListener('input', e => {
  const k = e.target.dataset && e.target.dataset.rv; if (k) { const d = drDay(), r = state.reviews[d] || (state.reviews[d] = {}); r[k] = e.target.value; if (!r.a && !r.b && !r.c) delete state.reviews[d]; save(); }
  else if (e.target.id === 'skSize') sk.size = +e.target.value || 4;
});

/* ==========================================================================
   9h. “More” page — every page that isn't pinned to the sidebar
   ========================================================================== */
const PAGE_DESC = { notes: 'Notes & Markdown', cards: 'Flashcard decks', exams: 'Exam countdowns', achievements: 'Badges & progress', grades: 'Marks & GPA', habits: 'Daily streaks', goals: 'Targets & weekly goal', journal: 'Mood & reflections', insights: 'Heatmap & stats', reading: 'Books & articles', timetable: 'Weekly classes', calculator: 'Quick maths', planner: 'Time blocks', wellbeing: 'Water & sleep', sticky: 'Colour notes', projects: 'Steps & deadlines', money: 'Pocket money', convert: 'Units', clock: 'Stopwatch & timer', formulas: 'Formula sheet', quiz: 'Test your cards', random: 'Coin, dice, picker', text: 'Word count & case', maths: 'Mental maths', links: 'Saved sites', mood: 'Daily check-in', matrix: 'Urgent vs important', level: 'XP & titles', typing: 'Speed & accuracy', tips: 'Study techniques', events: 'Count the days', routines: 'Daily checklists', log: 'Sessions & manual time', reminders: 'Timed alerts', sketch: 'Draw & doodle', subjects: 'Per-subject stats', review: 'Reflect on your day', inbox: 'Capture ideas fast', glossary: 'Terms & meanings', attend: 'Never fall short', target: 'Score you need', scorecard: 'Your week, graded', periodic: 'All 118 elements', assistant: 'Ask, plan, add tasks', timer: 'Focus sessions', calendar: 'Your month', tasks: 'To-do list', dashboard: 'Today at a glance' };
function renderMore(el) {
  const rest = VIEW_ORDER.filter(k => !['more', 'settings', 'dashboard', 'tasks', 'calendar', 'timer'].includes(k));
  const tile = k => { const c = PAGE_COLORS[k]; return `<button class="more-tile" data-action="go:${k}"><span class="nav-ico" style="--g1:${c[0]};--g2:${c[1]}">${ic(VIEWS[k].icon)}</span><b>${esc(VIEWS[k].title)}</b><small>${esc(PAGE_DESC[k] || '')}</small></button>`; };
  el.innerHTML = `<div class="page-head rise"><div><h2>More</h2><p class="sub">Everything else, one tap away. Pin favourites to the sidebar in Settings → Layout.</p></div></div>
    <div class="more-grid rise">${rest.map(tile).join('')}${tile('settings')}<button class="more-tile" data-action="text-backup"><span class="nav-ico" style="--g1:#30b0c7;--g2:#0a84ff">${ic('download')}</span><b>Backup as text</b><small>Copy &amp; restore</small></button><button class="more-tile" data-action="capture"><span class="nav-ico" style="--g1:#ffd60a;--g2:#ff9f0a">${ic('bolt')}</span><b>Quick capture</b><small>Task, note or journal</small></button><button class="more-tile" data-action="shortcuts"><span class="nav-ico" style="--g1:#636366;--g2:#98989f">${ic('bolt')}</span><b>Shortcuts</b><small>Keyboard cheat sheet</small></button></div>`;
}
Object.assign(actions, { go: k => { if (VIEWS[k]) go(k); } });

/* ==========================================================================
   9i. Quotes, shortcuts sheet, flashcard import / export
   ========================================================================== */
const QUOTES = [
  ['The expert in anything was once a beginner.', 'Helen Hayes'], ['It always seems impossible until it’s done.', 'Nelson Mandela'],
  ['Well begun is half done.', 'Aristotle'], ['Small steps every day add up to big results.', ''],
  ['The secret of getting ahead is getting started.', 'Mark Twain'], ['Whether you think you can or you think you can’t, you’re right.', 'Henry Ford'],
  ['Learning never exhausts the mind.', 'Leonardo da Vinci'], ['Genius is one percent inspiration and ninety-nine percent perspiration.', 'Thomas Edison'],
  ['Don’t watch the clock; do what it does. Keep going.', 'Sam Levenson'], ['You don’t have to be great to start, but you have to start to be great.', 'Zig Ziglar'],
  ['An investment in knowledge pays the best interest.', 'Benjamin Franklin'], ['Success is the sum of small efforts repeated day in and day out.', 'Robert Collier'],
  ['What we learn with pleasure we never forget.', 'Alfred Mercier'], ['Focus on progress, not perfection.', ''],
  ['The only way to do great work is to love what you do.', 'Steve Jobs'], ['Mistakes are proof that you are trying.', ''],
  ['Education is the most powerful weapon which you can use to change the world.', 'Nelson Mandela'], ['Do something today that your future self will thank you for.', ''],
  ['Discipline is choosing between what you want now and what you want most.', ''], ['Study hard what interests you the most in the most undisciplined, irreverent and original manner possible.', 'Richard Feynman'],
  ['Energy and persistence conquer all things.', 'Benjamin Franklin'], ['A little progress each day adds up to big results.', ''],
  ['The beautiful thing about learning is that no one can take it away from you.', 'B.B. King'], ['Rest when you’re weary. Refresh and renew yourself, then get back to work.', ''],
  ['Quality is not an act, it is a habit.', 'Aristotle'], ['Believe you can and you’re halfway there.', 'Theodore Roosevelt'],
  ['It does not matter how slowly you go as long as you do not stop.', 'Confucius'], ['Tell me and I forget, teach me and I may remember, involve me and I learn.', 'Benjamin Franklin'],
  ['The harder I work, the luckier I get.', 'Samuel Goldwyn'], ['Start where you are. Use what you have. Do what you can.', 'Arthur Ashe']
];
function quoteCard() {
  const n = Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 0)) / 864e5), q = QUOTES[(n + new Date().getFullYear()) % QUOTES.length];
  return `<div class="card quote-card rise span-12"><p>“${esc(q[0])}”</p>${q[1] ? `<small>— ${esc(q[1])}</small>` : ''}</div>`;
}
function openShortcuts() {
  const mac = isMac ? '⌘' : 'Ctrl', rows = [
    ['/', 'Search everything'], ['C', 'Quick capture a task, note or thought'], [`${mac} K`, 'Command search'], ['N', 'New item on this page'], ['D', 'Toggle dark mode'], ['1 – 9', 'Jump to a sidebar page'], ['?', 'Show this sheet'],
    ['Space', 'Flip flashcard / start timer'], ['1 – 4', 'Rate a flashcard (Again → Easy)'], ['Esc', 'Close or exit']];
  openModal(`<div class="sheet small" role="dialog" aria-label="Keyboard shortcuts"><header><h3>Keyboard shortcuts</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>
    <div class="kb-list">${rows.map(r => `<div class="kb-row"><kbd>${esc(r[0])}</kbd><span>${esc(r[1])}</span></div>`).join('')}</div></div>`);
}
function parseCardLines(text) {
  const out = []; let skipped = 0;
  String(text).split(/\r?\n/).forEach(line => {
    const l = line.trim(); if (!l) return;
    const seps = ['\t', ' :: ', ' | ', ' - ', ' – ', ' — ', ';', ','];
    for (const s of seps) { const i = l.indexOf(s); if (i > 0) { let f = l.slice(0, i).trim(), b = l.slice(i + s.length).trim(); f = f.replace(/^"|"$/g, ''); b = b.replace(/^"|"$/g, '');
      if (f && b) { out.push([f.slice(0, 300), b.slice(0, 600)]); return; } } }
    skipped++;
  });
  return { cards: out, skipped };
}
Object.assign(actions, {
  shortcuts: () => openShortcuts(),
  'import-cards': id => { const d = deckById(id); if (!d) return;
    openModal(`<form class="sheet" id="importForm" data-deck="${d.id}" novalidate aria-label="Import cards">
      <header><h3>Import cards</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>
      <p class="sub" style="margin:0 0 10px">One card per line: <b>front – back</b>. Tab, “ - ”, “ | ”, “;” or a comma all work, so you can paste straight from a spreadsheet.</p>
      <textarea id="importText" rows="9" placeholder="Photosynthesis - How plants turn light into energy&#10;Capital of France - Paris" style="width:100%;font:inherit;color:inherit;background:var(--fill);border:1px solid var(--sep);border-radius:14px;padding:12px"></textarea>
      <p class="form-err" id="formErr" role="alert"></p>
      <footer><span class="spacer"></span><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn primary">Import</button></footer></form>`); },
  'export-deck': id => { const d = deckById(id); if (d) csvDownload('deck-' + d.name.replace(/[^\w]+/g, '-').toLowerCase().slice(0, 30), [['Front', 'Back'], ...d.cards.map(c => [c.front, c.back])]); }
});
document.addEventListener('submit', e => {
  if (e.target.id !== 'importForm') return; e.preventDefault();
  const d = deckById(e.target.dataset.deck), { cards, skipped } = parseCardLines($('#importText').value);
  if (!d) return;
  if (!cards.length) { $('#formErr').textContent = 'No cards found — put the front and back on each line, separated by “ - ” or a tab.'; return; }
  const have = new Set(d.cards.map(c => c.front.toLowerCase() + '\u0000' + c.back.toLowerCase())); let added = 0;
  cards.forEach(([f, b]) => { const k = f.toLowerCase() + '\u0000' + b.toLowerCase(); if (!have.has(k)) { have.add(k); d.cards.push(newCard(f, b)); added++; } });
  save(); checkAchievements(); closeModal(); rerender();
  toast({ title: `${plural(added, 'card')} imported`, msg: skipped ? `${plural(skipped, 'line')} skipped` : (cards.length - added ? `${cards.length - added} duplicates ignored` : ''), icon: '📥' });
});

/* ==========================================================================
   9j. Focus mode & welcome checklist
   ========================================================================== */
function openFocusMode() {
  if ($('#fmOverlay')) return;
  const t = byId(T.taskId), o = document.createElement('div');
  o.id = 'fmOverlay'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-label', 'Focus mode'); o.setAttribute('aria-modal', 'true');
  o.innerHTML = `<button class="fm-x" data-action="exit-focus" aria-label="Exit focus mode">${ic('x')}</button>
    <div class="fm-body"><p class="fm-task">${t ? esc(t.title) : 'Stay with one thing'}</p>
      <div class="fm-ring"><svg viewBox="0 0 300 300"><defs><linearGradient id="gFm" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--accent)"/><stop offset="1" style="stop-color:var(--accent-2)"/></linearGradient></defs>
        <circle class="ring-bg" cx="150" cy="150" r="130"/><circle class="ring-fg" id="fmProg" cx="150" cy="150" r="130" stroke="url(#gFm)"/></svg>
        <div class="fm-center"><div class="fm-time" id="fmTime" role="timer">25:00</div><div class="fm-mode" id="fmMode">Focus</div></div></div>
      <div class="controls"><button class="round" data-action="timer-reset" aria-label="Reset timer">${ic('reset')}</button><button class="round big" id="fmPlay" data-action="timer-toggle" aria-label="Start timer">${ic('play')}</button><button class="round" data-action="timer-skip" aria-label="Skip to next phase">${ic('skip')}</button></div>
      <small class="fm-hint">Press Esc to leave</small></div>`;
  document.body.append(o); document.documentElement.classList.add('fm-on');
  requestAnimationFrame(() => o.classList.add('in'));
  try { if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {}); } catch (e) { /* ignore */ }
  updateTimerUI();
}
function closeFocusMode() {
  const o = $('#fmOverlay'); if (!o) return;
  o.classList.remove('in'); document.documentElement.classList.remove('fm-on');
  setTimeout(() => o.remove(), reduceMotion ? 0 : 250);
  try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {}); } catch (e) { /* ignore */ }
}
Object.assign(actions, { 'focus-mode': () => openFocusMode(), 'exit-focus': () => closeFocusMode() });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#fmOverlay')) { e.stopPropagation(); closeFocusMode(); } }, true);

function welcomeSteps() {
  const s = state.settings;
  return [
    ['Add your name', !!String(s.name || '').trim(), 'settings'], ['Add your first task', state.tasks.length > 0, 'tasks'],
    ['Finish a focus session', state.sessions.length > 0, 'timer'], ['Make a flashcard', state.decks.some(d => d.cards.length), 'cards'],
    ['Set a goal, habit or exam', state.goals.length + state.habits.length + state.exams.length > 0, 'goals']];
}
function welcomeCard() {
  if (state.settings.welcomeHide) return '';
  const steps = welcomeSteps(), done = steps.filter(x => x[1]).length;
  if (done === steps.length) return '';
  return `<div class="card welcome rise span-12"><div class="card-title"><div><h3>Get started with StudyFlow</h3><span class="sub" style="margin:0;font-size:13px">${done} of ${steps.length} done</span></div><button class="link" data-action="welcome-hide">Dismiss</button></div>
    <div class="progress" style="margin:4px 0 12px"><i style="--w:${(done / steps.length * 100).toFixed(0)}%"></i></div>
    <div class="w-steps">${steps.map(([l, ok, to]) => `<button class="w-step ${ok ? 'ok' : ''}" data-action="go:${to}"><span class="w-dot">${ok ? ic('check') : ''}</span>${esc(l)}</button>`).join('')}</div></div>`;
}
Object.assign(actions, { 'welcome-hide': () => { state.settings.welcomeHide = true; save(); rerender(); } });

/* ==========================================================================
   9k. Note templates, backup reminder, overdue rescue
   ========================================================================== */
const NOTE_TPLS = [
  ['Cornell notes', '📝', 'Topic — Cornell notes', '**Date:** \n**Subject:** \n\n## Cues / Questions\n- \n\n## Notes\n- \n\n## Summary\n'],
  ['Lecture notes', '🎓', 'Lecture — ', '**Lecture:** \n**Date:** \n\n## Key ideas\n- \n\n## Definitions\n- \n\n## Examples\n- \n\n## To follow up\n- [ ] '],
  ['Exam revision', '🧠', 'Revision — ', '## Topics to cover\n- [ ] \n- [ ] \n\n## Formulas & facts\n- \n\n## Weak spots\n- \n\n## Practice questions\n1. '],
  ['Book summary', '📚', 'Book summary — ', '**Title:** \n**Author:** \n\n## Big idea\n\n## Key takeaways\n1. \n2. \n3. \n\n## Favourite quotes\n> \n\n## How I’ll use this\n'],
  ['Weekly plan', '🗓️', 'Week plan', '## Goals this week\n- [ ] \n- [ ] \n\n## Mon\n- \n## Tue\n- \n## Wed\n- \n## Thu\n- \n## Fri\n- \n## Weekend\n- \n\n## Reflection\n'],
  ['Checklist', '✅', 'Checklist', '- [ ] \n- [ ] \n- [ ] \n']
];
Object.assign(actions, {
  'note-templates': () => openModal(`<div class="sheet" role="dialog" aria-label="Note templates"><header><h3>New note from template</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>
    <div class="tpl-grid">${NOTE_TPLS.map((t, i) => `<button class="tpl" data-action="use-tpl:${i}"><span>${t[1]}</span><b>${esc(t[0])}</b></button>`).join('')}</div></div>`),
  'use-tpl': i => { const t = NOTE_TPLS[+i]; if (!t) return; closeModal(); newNote({ title: t[2], body: t[3] }); }
});
function backupCard() {
  const m = state.meta, hasData = state.tasks.length + state.notes.length + state.decks.length + state.sessions.length + state.grades.length > 4;
  const ref = m.lastBackup || m.since || 0, snooze = m.backupSnooze || 0;
  if (!hasData || Date.now() - ref < 14 * 864e5 || Date.now() < snooze) return '';
  const days = Math.floor((Date.now() - ref) / 864e5);
  return `<div class="card nudge rise span-12"><div class="nudge-txt"><b>Back up your data</b><span>${m.lastBackup ? `Your last backup was ${days} days ago.` : 'You haven’t made a backup yet.'} Your work lives only on this device, so a quick backup keeps it safe.</span></div>
    <div class="nudge-btns"><button class="btn primary sm" data-action="backup-now">Back up now</button><button class="btn sm" data-action="backup-later">Later</button></div></div>`;
}
function overdueCard() {
  const today = todayStr(), od = state.tasks.filter(t => !t.done && t.due && t.due < today);
  if (!od.length) return '';
  return `<div class="card nudge rise span-12"><div class="nudge-txt"><b>${plural(od.length, 'overdue task')}</b><span>Missed a deadline? Move ${od.length === 1 ? 'it' : 'them'} to a new day and keep going.</span></div>
    <div class="nudge-btns"><button class="btn primary sm" data-action="resched:0">Today</button><button class="btn sm" data-action="resched:1">Tomorrow</button><button class="btn sm" data-action="resched:7">Next week</button></div></div>`;
}
Object.assign(actions, {
  'backup-now': () => { exportData(); rerender(); },
  'backup-later': () => { state.meta.backupSnooze = Date.now() + 7 * 864e5; save(); rerender(); },
  resched: n => { const today = todayStr(), to = ymd(addDays(new Date(), +n)); let c = 0;
    state.tasks.forEach(t => { if (!t.done && t.due && t.due < today) { t.due = to; c++; } });
    save(); rerender(); toast({ title: `${plural(c, 'task')} rescheduled`, msg: +n === 0 ? 'Moved to today.' : +n === 1 ? 'Moved to tomorrow.' : 'Moved to next week.', icon: '📅' }); }
});

/* ==========================================================================
   9l. Quick capture
   ========================================================================== */
const cap = { kind: 'task' };
function openCapture(kind) {
  if (kind) cap.kind = kind;
  const K = [['task', 'Task', 'check'], ['note', 'Note', 'note'], ['journal', 'Journal', 'book']];
  const ph = { task: 'e.g. Read chapter 4 tomorrow !high #History @exam', note: 'Jot something down…', journal: 'How is study going today?' }[cap.kind];
  openModal(`<form class="sheet small" id="capForm" novalidate aria-label="Quick capture">
    <header><h3>Quick capture</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>
    <div class="seg full cap-seg" role="radiogroup">${K.map(([k, l, i]) => `<button type="button" class="${cap.kind === k ? 'on' : ''}" role="radio" aria-checked="${cap.kind === k}" data-action="cap-kind:${k}">${ic(i)} ${l}</button>`).join('')}</div>
    <textarea id="capText" rows="${cap.kind === 'task' ? 2 : 5}" maxlength="2000" placeholder="${esc(ph)}" autofocus style="width:100%;margin-top:12px;font:inherit;color:inherit;background:var(--fill);border:1px solid var(--sep);border-radius:14px;padding:12px"></textarea>
    <p class="form-err" id="formErr" role="alert"></p>
    <footer><small style="color:var(--text-3)">Ctrl/⌘ + Enter to save</small><span class="spacer"></span><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn primary">Save</button></footer></form>`);
}
function saveCapture(form) {
  const txt = $('#capText').value.trim(); if (!txt) { $('#formErr').textContent = 'Type something first.'; return; }
  if (cap.kind === 'task') {
    const q = parseQuick(txt);
    state.tasks.push({ id: uid(), title: q.title || txt, subject: q.subject, priority: q.priority || 'med', due: q.due || '', est: q.est, tags: q.tags, notes: '', done: false, doneAt: null, created: Date.now(), focus: 0 });
  } else if (cap.kind === 'note') {
    const lines = txt.split('\n'); state.notes.push({ id: uid(), title: lines[0].slice(0, 60), body: lines.slice(1).join('\n').trim(), updated: Date.now() });
  } else {
    const day = todayStr(); let e = state.journal.find(x => x.date === day);
    if (!e) { e = { id: uid(), date: day, mood: 0, text: '' }; state.journal.push(e); }
    e.text = (e.text ? e.text + '\n\n' : '') + txt;
  }
  save(); checkAchievements(); closeModal(); rerender();
  toast({ title: { task: 'Task added', note: 'Note saved', journal: 'Added to today’s journal' }[cap.kind], icon: '⚡' });
}
Object.assign(actions, {
  capture: () => openCapture(),
  'cap-kind': k => { const keep = ($('#capText') || {}).value || ''; cap.kind = k; openCapture(); const t = $('#capText'); if (t) t.value = keep; },
  'flip-dir': () => { cardsUI.reverse = !cardsUI.reverse; rerender(); }
});
document.addEventListener('submit', e => { if (e.target.id === 'capForm') { e.preventDefault(); saveCapture(e.target); } });
document.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && e.target.id === 'capText') { e.preventDefault(); saveCapture($('#capForm')); } });

/* ==========================================================================
   9m. Grade target calculator, note export, habit stats
   ========================================================================== */
function needScore(items, target, w) {
  const tw = items.reduce((a, g) => a + (g.weight || 1), 0), cur = wavg(items);
  return w > 0 ? (target * (tw + w) - cur * tw) / w : NaN;
}
function openNeedModal(name) {
  const items = state.grades.filter(g => (g.subject || 'General') === name); if (!items.length) return;
  const cur = wavg(items), saved = (state.settings.gradeTargets || {})[name] || 90;
  openModal(`<form class="sheet small" id="needForm" data-subject="${esc(name)}" novalidate aria-label="Grade target calculator">
    <header><h3>What do I need in ${esc(name)}?</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>
    <p class="sub" style="margin:0 0 12px">You’re at <b>${cur.toFixed(1)}%</b> across ${plural(items.length, 'result')}.</p>
    <div class="row2"><label class="field"><span>Target average (%)</span><input type="number" id="needTarget" min="1" max="100" step="any" value="${saved}" inputmode="decimal"></label>
      <label class="field"><span>Next test counts as<small> — weight</small></span><input type="number" id="needW" min="0.1" step="any" value="1" inputmode="decimal"></label></div>
    <div class="need-out" id="needOut" aria-live="polite"></div>
    <footer><span class="spacer"></span><button type="button" class="btn primary" data-action="close-modal">Done</button></footer></form>`);
  updateNeed(name);
}
function updateNeed(name) {
  const out = $('#needOut'); if (!out) return;
  const items = state.grades.filter(g => (g.subject || 'General') === name), t = parseFloat($('#needTarget').value), w = parseFloat($('#needW').value);
  if (!(t > 0) || !(w > 0)) { out.innerHTML = '<span class="sub">Enter a target and weight.</span>'; return; }
  const need = needScore(items, t, w);
  state.settings.gradeTargets = { ...(state.settings.gradeTargets || {}), [name]: t }; save();
  out.className = 'need-out ' + (need > 100 ? 'hard' : need <= 0 ? 'easy' : '');
  out.innerHTML = need <= 0 ? `<b>You’ve already got it</b><span>Even a 0% next time keeps you above ${t}%.</span>`
    : need > 100 ? `<b>${need.toFixed(0)}% needed</b><span>That’s above 100% — try a lower target or more upcoming tests.</span>`
    : `<b>${need.toFixed(1)}%</b><span>needed on your next test to reach a ${t}% average.</span>`;
}
document.addEventListener('input', e => { if (e.target.id === 'needTarget' || e.target.id === 'needW') { const f = $('#needForm'); if (f) updateNeed(f.dataset.subject); } });
function noteToMd(n) { return `# ${n.title || 'Untitled'}\n\n${n.body || ''}\n`; }
Object.assign(actions, {
  need: name => openNeedModal(name),
  'note-export': id => { const n = state.notes.find(x => x.id === id); if (!n) return;
    const blob = new Blob([noteToMd(n)], { type: 'text/markdown' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = (n.title || 'note').replace(/[^\w\- ]+/g, '').trim().slice(0, 40).replace(/\s+/g, '-').toLowerCase() + '.md';
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast({ title: 'Note downloaded', msg: a.download, icon: '📄' }); }
});

/* ==========================================================================
   9n. Exam revision planner
   ========================================================================== */
function openPlanModal(id) {
  const x = state.exams.find(e => e.id === id); if (!x) return;
  const left = daysUntil(x.date);
  openModal(`<form class="sheet" id="planForm" data-id="${x.id}" novalidate aria-label="Plan revision">
    <header><h3>Plan revision — ${esc(x.title)}</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>
    <p class="sub" style="margin:0 0 10px">${plural(left, 'day')} to go. List the topics (one per line) and StudyFlow spreads them as tasks across the days before the exam, with a full review on the last day.</p>
    <textarea id="planTopics" rows="7" placeholder="Chapter 1 – Forces&#10;Chapter 2 – Energy&#10;Past paper 2019" style="width:100%;font:inherit;color:inherit;background:var(--fill);border:1px solid var(--sep);border-radius:14px;padding:12px"></textarea>
    <label class="field"><span>Study minutes per topic<small> — optional estimate</small></span><input type="number" id="planEst" min="0" max="600" value="45" inputmode="numeric"></label>
    <p class="form-err" id="formErr" role="alert"></p>
    <footer><span class="spacer"></span><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="btn primary">Create plan</button></footer></form>`);
}
function buildPlan(exam, topics, est) {
  const left = daysUntil(exam.date), days = Math.max(1, left - 1), out = [];   // revise on days 0 … left-2, review the day before
  topics.forEach((t, i) => {
    const day = Math.min(days - 1, Math.floor(i * days / topics.length));
    out.push({ title: `${exam.subject || exam.title}: ${t}`, due: ymd(addDays(new Date(), day)) });
  });
  out.push({ title: `${exam.subject || exam.title}: full review`, due: ymd(addDays(new Date(), Math.max(0, left - 1))) });
  return out.map(o => ({ id: uid(), title: o.title.slice(0, 120), subject: exam.subject || '', priority: 'med', due: o.due, est, tags: ['exam'], notes: `Revision for ${exam.title}`, done: false, doneAt: null, created: Date.now(), focus: 0 }));
}
Object.assign(actions, { 'plan-exam': id => openPlanModal(id) });
document.addEventListener('submit', e => {
  if (e.target.id !== 'planForm') return; e.preventDefault();
  const x = state.exams.find(q => q.id === e.target.dataset.id); if (!x) return;
  const topics = $('#planTopics').value.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 60);
  if (!topics.length) { $('#formErr').textContent = 'Add at least one topic.'; return; }
  const tasks = buildPlan(x, topics, clamp(parseInt($('#planEst').value, 10) || 0, 0, 600));
  state.tasks.push(...tasks); save(); checkAchievements(); closeModal();
  toast({ title: `${plural(tasks.length, 'task')} planned`, msg: `Spread across the days before ${x.title}.`, icon: '🗓️', action: { label: 'View', fn: () => go('tasks') } });
});

/* ==========================================================================
   9o. Backup as text (works where downloads and storage are blocked)
   ========================================================================== */
const b64enc = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
const b64dec = str => Uint8Array.from(atob(str), c => c.charCodeAt(0));
async function gz(bytes, mode) {
  const S = mode === 'z' ? window.CompressionStream : window.DecompressionStream; if (!S) throw new Error('nogzip');
  const out = new Response(new Blob([bytes]).stream().pipeThrough(new S('gzip')));
  return new Uint8Array(await out.arrayBuffer());
}
async function makeBackupText() {
  const copy = JSON.parse(JSON.stringify(state)); if (copy.settings) copy.settings.wallpaper = ''; // pictures would make the text huge
  const bytes = new TextEncoder().encode(JSON.stringify(copy));
  try { return 'SF2:' + b64enc(await gz(bytes, 'z')); } catch (e) { return 'SF1:' + b64enc(bytes); }
}
async function readBackupText(txt) {
  const t = String(txt || '').replace(/\s+/g, ''); let bytes;
  if (t.startsWith('SF2:')) bytes = await gz(b64dec(t.slice(4)), 'd');
  else if (t.startsWith('SF1:')) bytes = b64dec(t.slice(4));
  else throw new Error('bad');
  const parsed = JSON.parse(new TextDecoder().decode(bytes));
  if (!parsed || !Array.isArray(parsed.tasks)) throw new Error('bad');
  return parsed;
}
function openTextBackup() {
  openModal(`<div class="sheet" role="dialog" aria-label="Backup as text"><header><h3>Backup as text</h3><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${ic('x')}</button></header>
    <p class="sub" style="margin:0 0 8px"><b>1. Save</b> — copy this code and keep it in any notes app. Your wallpaper picture isn’t included.</p>
    <textarea id="bkOut" class="bk-box" rows="4" readonly placeholder="Press “Copy backup”…"></textarea>
    <div class="btn-row" style="margin:8px 0 16px"><button type="button" class="btn primary sm" data-action="bk-copy">Copy backup</button><small id="bkMsg" style="color:var(--text-3)"></small></div>
    <p class="sub" style="margin:0 0 8px"><b>2. Restore</b> — paste a code you saved earlier. This <b>replaces</b> what’s in the app now.</p>
    <textarea id="bkIn" class="bk-box" rows="4" placeholder="Paste your backup code here (starts with SF2: or SF1:)"></textarea>
    <p class="form-err" id="formErr" role="alert"></p>
    <footer><span class="spacer"></span><button type="button" class="btn" data-action="close-modal">Close</button><button type="button" class="btn danger" data-action="bk-restore">Restore</button></footer></div>`);
}
Object.assign(actions, {
  'text-backup': () => openTextBackup(),
  'bk-copy': async () => {
    const box = $('#bkOut'), msg = $('#bkMsg'); if (!box) return;
    box.value = await makeBackupText(); box.focus(); box.select();
    let ok = false;
    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(box.value); ok = true; } } catch (e) { ok = false; }
    if (!ok) { try { ok = document.execCommand('copy'); } catch (e) { ok = false; } }
    state.meta.lastBackup = Date.now(); save();
    if (msg) msg.textContent = ok ? 'Copied! Paste it into a notes app.' : 'Select all the text above and copy it.';
  },
  'bk-restore': async () => {
    const err = $('#formErr'); err.textContent = '';
    try { const parsed = await readBackupText($('#bkIn').value);
      state = normalize(parsed); flush(); applyTheme(); timerSetMode('focus'); updateChrome(); closeModal(); rerender();
      toast({ title: 'Backup restored', msg: `${state.tasks.length} tasks · ${state.notes.length} notes`, icon: '📥' });
    } catch (e) { err.textContent = 'That doesn’t look like a StudyFlow backup code. Paste the whole code, starting with SF2: or SF1:.'; }
  }
});

/* ==========================================================================
   10. Boot
   ========================================================================== */
/* ==========================================================================
   9j. Build 38 — Brain Dump, Glossary, Attendance, Target Grade, Scorecard, Periodic Table
   ========================================================================== */

/* ---- Brain Dump ---- */
function renderInbox(el) {
  const l = state.inbox.slice().sort((a, b) => b.ts - a.ts);
  el.innerHTML = `<div class="page-head rise"><div><h2>Brain Dump</h2><p class="sub">${l.length ? `${plural(l.length, 'thing')} waiting to be sorted` : 'Get everything out of your head. Sort it later.'}</p></div>${l.length ? '<div class="head-actions"><button class="btn" data-action="inbox-clear">Clear all</button></div>' : ''}</div>
    <form class="card rise bd-form" id="inboxForm" novalidate><input type="text" name="text" maxlength="200" placeholder="What’s on your mind?" autocomplete="off" aria-label="New thought"><button class="btn primary" type="submit">${ic('plus')} Add</button></form>
    ${l.length ? `<div class="card rise">${l.map(x => `<div class="bd-row"><span class="bd-text">${esc(x.text)}</span><span class="bd-btns"><button class="btn sm" data-action="inbox-task:${x.id}">→ Task</button><button class="btn sm" data-action="inbox-note:${x.id}">→ Note</button><button class="icon-btn" data-action="inbox-del:${x.id}" aria-label="Delete">${ic('x')}</button></span></div>`).join('')}</div>`
      : `<div class="card rise"><div class="empty">${ic('bulb')}<h4>Your mind is clear</h4><p>Type a thought above. Turn it into a task or note with one tap.</p></div></div>`}`;
}
function widgetInbox() {
  const l = state.inbox.slice().sort((a, b) => b.ts - a.ts);
  return wcard(4, 'Brain dump', goLink('inbox', l.length ? 'Sort' : 'Open'), l.length ? `<p class="wg-big"><b>${l.length}</b> ${l.length === 1 ? 'thought' : 'thoughts'}</p><p class="sub" style="margin:0">${esc(l[0].text.slice(0, 60))}</p>` : '<p class="sub" style="margin:0">Nothing waiting. Capture an idea.</p>');
}

/* ---- Glossary ---- */
const gl = { drill: null, show: false };
function renderGlossary(el) {
  const l = state.glossary.slice().sort((a, b) => a.term.localeCompare(b.term)), d = gl.drill && state.glossary.find(x => x.id === gl.drill);
  let last = '';
  el.innerHTML = `<div class="page-head rise"><div><h2>Glossary</h2><p class="sub">${l.length ? `${plural(l.length, 'term')} saved` : 'Keep key terms and definitions together.'}</p></div><div class="head-actions"><button class="btn primary" data-action="new-term">${ic('plus')} Add Term</button></div></div>
    ${l.length ? `<div class="card rise gl-drill"><h3>Test yourself</h3>${d ? `<p class="gl-q">${esc(d.term)}</p>${gl.show ? `<p class="gl-a">${esc(d.def)}</p>` : ''}<div class="btn-row"><button class="btn" data-action="gl-reveal">${gl.show ? 'Hide' : 'Show'} answer</button><button class="btn primary" data-action="gl-drill">Next term</button></div>` : `<p class="sub" style="margin:0 0 10px">See a term, recall the meaning, then check.</p><button class="btn primary" data-action="gl-drill">${ic('bolt')} Start</button>`}</div>
    <label class="field rise"><span class="sr">Search</span><input type="search" id="glSearch" placeholder="Search terms…" autocomplete="off"></label>
    <div class="card rise" id="glList">${l.map(x => { const L = (x.term[0] || '#').toUpperCase(), h = L !== last ? `<div class="gl-letter">${esc(L)}</div>` : ''; last = L; return `${h}<div class="gl-row" data-t="${esc((x.term + ' ' + x.def + ' ' + (x.tag || '')).toLowerCase())}"><div class="c-info"><b>${esc(x.term)}</b><small>${esc(x.def)}</small>${x.tag ? `<em class="gl-tag">${esc(x.tag)}</em>` : ''}</div><button class="icon-btn" data-action="edit-term:${x.id}" aria-label="Edit">${ic('edit')}</button></div>`; }).join('')}</div>`
      : `<div class="card rise"><div class="empty">${ic('book')}<h4>No terms yet</h4><p>Add words like “photosynthesis — how plants make food”.</p><button class="btn primary sm" data-action="new-term">Add Term</button></div></div>`}`;
}
function openTermModal(id) {
  const x = id ? state.glossary.find(v => v.id === id) : null;
  openModal(`<form class="sheet" id="termForm" data-id="${x ? x.id : ''}" novalidate aria-label="${x ? 'Edit term' : 'Add term'}">${sheetHead(x ? 'Edit Term' : 'Add Term')}
    <label class="field"><span>Term</span><input type="text" name="term" maxlength="60" value="${esc(x ? x.term : '')}" placeholder="e.g. Photosynthesis" autocomplete="off"></label>
    <label class="field"><span>Meaning</span><textarea name="def" rows="3" maxlength="400" placeholder="Write it in your own words">${esc(x ? x.def : '')}</textarea></label>
    <label class="field"><span>Subject<small> — optional</small></span><input type="text" name="tag" maxlength="24" value="${esc(x ? x.tag || '' : '')}" placeholder="Biology" autocomplete="off"></label>
    ${sheetFoot(x && x.id, 'del-term', 'Add')}</form>`);
}
function saveTermForm(form) {
  const fd = new FormData(form), term = String(fd.get('term') || '').trim(), def = String(fd.get('def') || '').trim();
  if (!term) { $('#formErr').textContent = 'Enter a term.'; return; }
  if (!def) { $('#formErr').textContent = 'Write the meaning.'; return; }
  const base = { term, def, tag: String(fd.get('tag') || '').trim() }, cur = state.glossary.find(v => v.id === form.dataset.id);
  if (cur) Object.assign(cur, base); else state.glossary.push({ id: uid(), ...base });
  save(); closeModal(); rerender();
}

/* ---- Attendance ---- */
const ATT = { p: ['Present', '#30d158'], l: ['Late', '#ff9f0a'], a: ['Absent', '#ff453a'] };
function attStats() {
  const m = {};
  state.attend.forEach(r => { const o = m[r.subject] || (m[r.subject] = { subject: r.subject, p: 0, l: 0, a: 0 }); o[r.s]++; });
  const T = (state.settings.attTarget || 75) / 100;
  return Object.values(m).map(o => { const n = o.p + o.l + o.a, a = o.p + o.l, pct = n ? a / n * 100 : 0; return { ...o, n, pct, can: pct >= T * 100 ? Math.floor(a / T - n + 1e-9) : 0, need: pct >= T * 100 ? 0 : Math.ceil((T * n - a) / (1 - T) - 1e-9) }; }).sort((x, y) => x.pct - y.pct);
}
function renderAttend(el) {
  const st = attStats(), T = state.settings.attTarget || 75, subs = [...new Set([...state.classes.map(c => c.name), ...state.attend.map(r => r.subject)])], rec = state.attend.slice().sort((a, b) => b.date.localeCompare(a.date) || b.ts - a.ts).slice(0, 12);
  el.innerHTML = `<div class="page-head rise"><div><h2>Attendance</h2><p class="sub">${st.length ? `Target ${T}% · ${plural(state.attend.length, 'record')}` : 'Track classes so you never fall short of the minimum.'}</p></div></div>
    <div class="card rise"><h3>Mark attendance</h3><div class="at-form"><input type="text" id="attSub" list="attList" maxlength="30" placeholder="Subject" autocomplete="off" aria-label="Subject"><datalist id="attList">${subs.map(s => `<option value="${esc(s)}">`).join('')}</datalist><input type="date" id="attDate" value="${todayStr()}" max="${todayStr()}" aria-label="Date"></div>
      <div class="at-btns">${Object.entries(ATT).map(([k, v]) => `<button class="btn" data-action="att-mark:${k}"><i class="at-dot" style="background:${v[1]}"></i>${v[0]}</button>`).join('')}</div>
      <div class="row" style="margin-top:12px"><span class="lbl">Minimum attendance</span><div class="seg">${[60, 75, 80, 85, 90].map(n => `<button class="${T === n ? 'on' : ''}" data-action="att-target:${n}">${n}%</button>`).join('')}</div></div></div>
    ${st.length ? `<div class="card rise"><h3>By subject</h3>${st.map(s => `<div class="at-sub"><div class="at-top"><b>${esc(s.subject)}</b><span style="color:${s.pct >= T ? '#30d158' : '#ff453a'}">${s.pct.toFixed(0)}%</span></div><div class="progress"><i style="--w:${s.pct}%;${s.pct < T ? 'background:#ff453a' : ''}"></i></div><small>${s.p} present · ${s.l} late · ${s.a} absent · ${s.pct >= T ? (s.can > 0 ? `you can miss ${s.can} more ${s.can === 1 ? 'class' : 'classes'}` : 'on the line, don’t miss the next one') : `attend the next ${s.need === 1 ? 'class' : s.need + ' classes'} to reach ${T}%`}</small></div>`).join('')}</div>
      <div class="card rise"><h3>Recent</h3>${rec.map(r => `<div class="at-rec"><i class="at-dot" style="background:${ATT[r.s][1]}"></i><span><b>${esc(r.subject)}</b> · ${ATT[r.s][0]}</span><small>${esc(fmtDate(parseYmd(r.date), { day: 'numeric', month: 'short' }))}</small><button class="icon-btn" data-action="att-del:${r.id}" aria-label="Delete">${ic('x')}</button></div>`).join('')}</div>` : `<div class="card rise"><div class="empty">${ic('check')}<h4>No records yet</h4><p>Pick a subject above and tap Present, Late or Absent.</p></div></div>`}`;
}

/* ---- Target grade ---- */
const tg = { cur: '', w: '', want: '' };
function tgHtml() {
  const c = parseFloat(tg.cur), w = parseFloat(tg.w), t = parseFloat(tg.want);
  if (![c, w, t].every(Number.isFinite) || w <= 0 || w > 100) return '<p class="sub" style="margin:0">Fill in all three boxes to see what you need.</p>';
  const need = (t - c * (1 - w / 100)) / (w / 100);
  const msg = need > 100 ? 'Out of reach with this exam alone. Aim a little lower or look for extra credit.' : need <= 0 ? 'You already have it. Even a zero keeps you above your target.' : need >= 90 ? 'A tough one. Start early and practise past papers.' : need >= 70 ? 'Doable with steady revision.' : 'Comfortable. Keep going and you’ll get there.';
  return `<p class="wg-big">You need <b style="color:${need > 100 ? '#ff453a' : 'var(--accent)'}">${Math.max(0, need).toFixed(1)}%</b> on the final</p><p class="sub" style="margin:6px 0 0">${msg}</p>`;
}
function renderTarget(el) {
  el.innerHTML = `<div class="page-head rise"><div><h2>Target Grade</h2><p class="sub">What score do you need on the final exam?</p></div></div>
    <div class="card rise"><div class="tg-grid"><label class="field"><span>Current grade %</span><input type="number" id="tgCur" inputmode="decimal" min="0" max="100" value="${esc(tg.cur)}" placeholder="78"></label><label class="field"><span>Final exam weight %</span><input type="number" id="tgW" inputmode="decimal" min="1" max="100" value="${esc(tg.w)}" placeholder="40"></label><label class="field"><span>Grade you want %</span><input type="number" id="tgWant" inputmode="decimal" min="0" max="100" value="${esc(tg.want)}" placeholder="85"></label></div><div class="tg-out" id="tgOut">${tgHtml()}</div></div>
    <div class="card rise"><h3>How it works</h3><p class="sub" style="margin:0">Your current grade covers the rest of the course (100 − weight)%. The final fills the remaining weight. We solve for the score that gives your wanted grade.</p></div>`;
}

/* ---- Weekly scorecard ---- */
function weekRange(offset = 0) {
  const ws = state.settings.weekStart, now = new Date(); now.setHours(0, 0, 0, 0);
  const start = addDays(now, -((now.getDay() - ws + 7) % 7) + offset * 7);
  return [...Array(7)].map((_, i) => ymd(addDays(start, i)));
}
function weekStats(days) {
  const mins = days.map(minutesOn), set = new Set(days), done = state.tasks.filter(t => t.done && t.doneAt && set.has(ymd(new Date(t.doneAt)))).length, focus = mins.reduce((a, b) => a + b, 0), study = mins.filter(m => m > 0).length;
  const score = Math.round(40 * Math.min(1, focus / ((state.settings.goal || 120) * 5)) + 30 * Math.min(1, study / 5) + 30 * Math.min(1, done / 5));
  return { mins, focus, done, study, score };
}
const gradeOf = s => s >= 90 ? 'A+' : s >= 80 ? 'A' : s >= 70 ? 'B' : s >= 55 ? 'C' : s >= 40 ? 'D' : 'E';
function renderScore(el) {
  const days = weekRange(0), a = weekStats(days), b = weekStats(weekRange(-1)), mx = Math.max(30, ...a.mins), dn = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const d = (x, y, f = v => v) => { const k = x - y; return `<em class="sc-d ${k > 0 ? 'up' : k < 0 ? 'dn' : ''}">${k > 0 ? '▲' : k < 0 ? '▼' : '•'} ${f(Math.abs(k))} vs last week</em>`; };
  el.innerHTML = `<div class="page-head rise"><div><h2>Weekly Scorecard</h2><p class="sub">Your week, graded. Resets every ${state.settings.weekStart === 1 ? 'Monday' : 'Sunday'}.</p></div></div>
    <div class="card rise sc-hero"><div class="sc-grade">${gradeOf(a.score)}</div><div><b class="sc-score">${a.score}<small>/100</small></b>${d(a.score, b.score)}<p class="sub" style="margin:6px 0 0">${a.score >= 80 ? 'Brilliant week!' : a.score >= 55 ? 'Solid. A bit more and you’re there.' : 'Fresh start. Do one session today.'}</p></div></div>
    <div class="grid-3 rise sc-stats"><div class="card"><small>Focus</small><b>${fmtMin(a.focus)}</b>${d(a.focus, b.focus, fmtMin)}</div><div class="card"><small>Tasks done</small><b>${a.done}</b>${d(a.done, b.done)}</div><div class="card"><small>Study days</small><b>${a.study}/7</b>${d(a.study, b.study)}</div></div>
    <div class="card rise"><h3>Daily focus</h3><div class="sc-bars">${days.map((dt, i) => { const m = a.mins[i], day = parseYmd(dt).getDay(); return `<div class="sc-bar ${dt === todayStr() ? 'today' : ''}"><i style="--h:${Math.max(m ? 6 : 2, m / mx * 100)}%"></i><small>${dn[day]}</small><span>${m ? fmtMin(m) : '–'}</span></div>`; }).join('')}</div></div>
    <div class="card rise"><h3>How the score works</h3><p class="sub" style="margin:0">40 points for focus time (daily goal × 5 days), 30 for studying on 5 days, and 30 for finishing 5 tasks.</p></div>`;
}
function widgetScore() {
  const a = weekStats(weekRange(0));
  return wcard(4, 'This week', goLink('scorecard', 'Details'), `<p class="wg-big"><b>${gradeOf(a.score)}</b> · ${a.score}/100</p><div class="progress"><i style="--w:${a.score}%"></i></div><p class="sub" style="margin:8px 0 0">${fmtMin(a.focus)} focus · ${plural(a.done, 'task')} done</p>`);
}

/* ---- Periodic table ---- */
const PT_RAW = '1 H Hydrogen 1.008|2 He Helium 4.003|3 Li Lithium 6.94|4 Be Beryllium 9.012|5 B Boron 10.81|6 C Carbon 12.011|7 N Nitrogen 14.007|8 O Oxygen 15.999|9 F Fluorine 18.998|10 Ne Neon 20.180|11 Na Sodium 22.990|12 Mg Magnesium 24.305|13 Al Aluminium 26.982|14 Si Silicon 28.085|15 P Phosphorus 30.974|16 S Sulfur 32.06|17 Cl Chlorine 35.45|18 Ar Argon 39.948|19 K Potassium 39.098|20 Ca Calcium 40.078|21 Sc Scandium 44.956|22 Ti Titanium 47.867|23 V Vanadium 50.942|24 Cr Chromium 51.996|25 Mn Manganese 54.938|26 Fe Iron 55.845|27 Co Cobalt 58.933|28 Ni Nickel 58.693|29 Cu Copper 63.546|30 Zn Zinc 65.38|31 Ga Gallium 69.723|32 Ge Germanium 72.630|33 As Arsenic 74.922|34 Se Selenium 78.971|35 Br Bromine 79.904|36 Kr Krypton 83.798|37 Rb Rubidium 85.468|38 Sr Strontium 87.62|39 Y Yttrium 88.906|40 Zr Zirconium 91.224|41 Nb Niobium 92.906|42 Mo Molybdenum 95.95|43 Tc Technetium 98|44 Ru Ruthenium 101.07|45 Rh Rhodium 102.91|46 Pd Palladium 106.42|47 Ag Silver 107.87|48 Cd Cadmium 112.41|49 In Indium 114.82|50 Sn Tin 118.71|51 Sb Antimony 121.76|52 Te Tellurium 127.60|53 I Iodine 126.90|54 Xe Xenon 131.29|55 Cs Caesium 132.91|56 Ba Barium 137.33|57 La Lanthanum 138.91|58 Ce Cerium 140.12|59 Pr Praseodymium 140.91|60 Nd Neodymium 144.24|61 Pm Promethium 145|62 Sm Samarium 150.36|63 Eu Europium 151.96|64 Gd Gadolinium 157.25|65 Tb Terbium 158.93|66 Dy Dysprosium 162.50|67 Ho Holmium 164.93|68 Er Erbium 167.26|69 Tm Thulium 168.93|70 Yb Ytterbium 173.05|71 Lu Lutetium 174.97|72 Hf Hafnium 178.49|73 Ta Tantalum 180.95|74 W Tungsten 183.84|75 Re Rhenium 186.21|76 Os Osmium 190.23|77 Ir Iridium 192.22|78 Pt Platinum 195.08|79 Au Gold 196.97|80 Hg Mercury 200.59|81 Tl Thallium 204.38|82 Pb Lead 207.2|83 Bi Bismuth 208.98|84 Po Polonium 209|85 At Astatine 210|86 Rn Radon 222|87 Fr Francium 223|88 Ra Radium 226|89 Ac Actinium 227|90 Th Thorium 232.04|91 Pa Protactinium 231.04|92 U Uranium 238.03|93 Np Neptunium 237|94 Pu Plutonium 244|95 Am Americium 243|96 Cm Curium 247|97 Bk Berkelium 247|98 Cf Californium 251|99 Es Einsteinium 252|100 Fm Fermium 257|101 Md Mendelevium 258|102 No Nobelium 259|103 Lr Lawrencium 266|104 Rf Rutherfordium 267|105 Db Dubnium 268|106 Sg Seaborgium 269|107 Bh Bohrium 270|108 Hs Hassium 277|109 Mt Meitnerium 278|110 Ds Darmstadtium 281|111 Rg Roentgenium 282|112 Cn Copernicium 285|113 Nh Nihonium 286|114 Fl Flerovium 289|115 Mc Moscovium 290|116 Lv Livermorium 293|117 Ts Tennessine 294|118 Og Oganesson 294';
const PT = PT_RAW.split('|').map(s => { const [z, sym, name, m] = s.split(' '); return { z: +z, sym, name, m: +m }; });
const PT_CAT = { alk: ['Alkali metal', '#ff6b6b'], ae: ['Alkaline earth metal', '#ffa94d'], tm: ['Transition metal', '#ffd43b'], pt: ['Post-transition metal', '#8ce99a'], mt: ['Metalloid', '#63e6be'], nm: ['Nonmetal', '#4dabf7'], hal: ['Halogen', '#9775fa'], ng: ['Noble gas', '#f783ac'], la: ['Lanthanide', '#74c0fc'], ac: ['Actinide', '#b197fc'] };
function ptCat(z) {
  if ([3, 11, 19, 37, 55, 87].includes(z)) return 'alk'; if ([4, 12, 20, 38, 56, 88].includes(z)) return 'ae';
  if ([2, 10, 18, 36, 54, 86, 118].includes(z)) return 'ng'; if ([9, 17, 35, 53, 85, 117].includes(z)) return 'hal';
  if ([1, 6, 7, 8, 15, 16, 34].includes(z)) return 'nm'; if ([5, 14, 32, 33, 51, 52].includes(z)) return 'mt';
  if (z >= 57 && z <= 71) return 'la'; if (z >= 89 && z <= 103) return 'ac';
  if ([13, 31, 49, 50, 81, 82, 83, 84, 113, 114, 115, 116].includes(z)) return 'pt'; return 'tm';
}
function ptPos(z) {
  if (z === 1) return [1, 1]; if (z === 2) return [1, 18];
  if (z <= 4) return [2, z - 2]; if (z <= 10) return [2, z + 8]; if (z <= 12) return [3, z - 10]; if (z <= 18) return [3, z];
  if (z <= 36) return [4, z - 18]; if (z <= 54) return [5, z - 36];
  if (z <= 56) return [6, z - 54]; if (z <= 71) return [9, z - 54]; if (z <= 86) return [6, z - 68];
  if (z <= 88) return [7, z - 86]; if (z <= 103) return [10, z - 86]; return [7, z - 100];
}
const pt = { sel: 8 };
function ptDetail() {
  const e = PT.find(x => x.z === pt.sel) || PT[0], c = PT_CAT[ptCat(e.z)], n = Math.max(0, Math.round(e.m) - e.z), [row, col] = ptPos(e.z), per = row > 7 ? (row === 9 ? 6 : 7) : row;
  return `<div class="pt-big" style="--pc:${c[1]}"><small>${e.z}</small><b>${esc(e.sym)}</b><span>${esc(e.name)}</span></div><div class="pt-facts"><div><small>Atomic mass</small><b>${e.m}</b></div><div><small>Category</small><b>${c[0]}</b></div><div><small>Protons / electrons</small><b>${e.z}</b></div><div><small>Neutrons (approx.)</small><b>${n}</b></div><div><small>Period</small><b>${per}</b></div>${row <= 7 ? `<div><small>Group</small><b>${col}</b></div>` : ''}</div>`;
}
function renderPeriodic(el) {
  el.innerHTML = `<div class="page-head rise"><div><h2>Periodic Table</h2><p class="sub">Tap an element. Search by name, symbol or number.</p></div></div>
    <div class="card rise"><div class="pt-detail" id="ptDetail">${ptDetail()}</div></div>
    <label class="field rise"><span class="sr">Search</span><input type="search" id="ptSearch" placeholder="Search elements…" autocomplete="off"></label>
    <div class="card rise pt-wrap"><div class="pt-grid">${PT.map(e => { const [r, c] = ptPos(e.z); return `<button class="pt-cell ${e.z === pt.sel ? 'on' : ''}" style="grid-row:${r};grid-column:${c};--pc:${PT_CAT[ptCat(e.z)][1]}" data-action="pt-sel:${e.z}" data-q="${esc((e.sym + ' ' + e.name + ' ' + e.z).toLowerCase())}" aria-label="${esc(e.name)}"><small>${e.z}</small><b>${esc(e.sym)}</b></button>`; }).join('')}</div></div>
    <div class="card rise pt-key">${Object.values(PT_CAT).map(c => `<span><i style="background:${c[1]}"></i>${c[0]}</span>`).join('')}</div>`;
}

Object.assign(actions, {
  'inbox-clear': () => { if (!state.inbox.length || !confirm('Clear everything in your Brain Dump?')) return; state.inbox = []; save(); rerender(); },
  'inbox-del': id => { state.inbox = state.inbox.filter(x => x.id !== id); save(); rerender(); },
  'inbox-task': id => { const x = state.inbox.find(v => v.id === id); if (!x) return; state.tasks.push({ id: uid(), title: x.text, subject: '', priority: 'med', due: '', est: 0, tags: [], notes: '', done: false, doneAt: null, created: Date.now(), focus: 0 }); state.inbox = state.inbox.filter(v => v.id !== id); save(); rerender(); toast({ title: 'Added to Tasks', icon: '✅', ms: 1800 }); },
  'inbox-note': id => { const x = state.inbox.find(v => v.id === id); if (!x) return; state.notes.push({ id: uid(), title: x.text.slice(0, 60), body: x.text.length > 60 ? x.text : '', updated: Date.now() }); state.inbox = state.inbox.filter(v => v.id !== id); save(); rerender(); toast({ title: 'Saved as a note', icon: '📝', ms: 1800 }); },
  'new-term': () => openTermModal(), 'edit-term': id => openTermModal(id),
  'del-term': id => { state.glossary = state.glossary.filter(x => x.id !== id); if (gl.drill === id) gl.drill = null; save(); closeModal(); rerender(); },
  'gl-drill': () => { const l = state.glossary.filter(x => x.id !== gl.drill); if (!state.glossary.length) return; const p = l.length ? l : state.glossary; gl.drill = p[Math.floor(Math.random() * p.length)].id; gl.show = false; rerender(); },
  'gl-reveal': () => { gl.show = !gl.show; rerender(); },
  'att-mark': k => {
    const sub = ($('#attSub').value || '').trim().slice(0, 30), date = $('#attDate').value || todayStr();
    if (!ATT[k]) return; if (!sub) { toast({ title: 'Pick a subject first', icon: '⚠️', ms: 2200 }); $('#attSub').focus(); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > todayStr()) { toast({ title: 'Choose today or an earlier date', icon: '⚠️', ms: 2200 }); return; }
    const dup = state.attend.find(r => r.subject.toLowerCase() === sub.toLowerCase() && r.date === date);
    if (dup) { dup.s = k; dup.subject = sub; } else state.attend.push({ id: uid(), subject: sub, date, s: k, ts: Date.now() });
    save(); rerender(); toast({ title: `${sub}: ${ATT[k][0]}`, icon: k === 'a' ? '🔴' : k === 'l' ? '🟠' : '🟢', ms: 1600 });
  },
  'att-del': id => { state.attend = state.attend.filter(r => r.id !== id); save(); rerender(); },
  'att-target': n => { n = +n; if (n >= 50 && n <= 95) { state.settings.attTarget = n; save(); rerender(); } },
  'pt-sel': z => { pt.sel = +z; const d = $('#ptDetail'); if (d) d.innerHTML = ptDetail(); $$('.pt-cell').forEach(b => b.classList.toggle('on', b.dataset.action === 'pt-sel:' + z)); }
});
document.addEventListener('submit', e => {
  const f = e.target;
  if (f.id === 'inboxForm') { e.preventDefault(); const v = String(new FormData(f).get('text') || '').trim(); if (!v) return; state.inbox.push({ id: uid(), text: v.slice(0, 200), ts: Date.now() }); save(); rerender(); const i = $('#inboxForm input'); if (i) i.focus(); }
  else if (f.id === 'termForm') { e.preventDefault(); saveTermForm(f); }
});
document.addEventListener('input', e => {
  const id = e.target.id;
  if (id === 'glSearch') { const q = e.target.value.trim().toLowerCase(); $$('#glList .gl-row').forEach(r => { r.hidden = !!q && !r.dataset.t.includes(q); }); $$('#glList .gl-letter').forEach(h => { let n = h.nextElementSibling, any = false; while (n && n.classList.contains('gl-row')) { if (!n.hidden) any = true; n = n.nextElementSibling; } h.hidden = !any; }); }
  else if (id === 'ptSearch') { const q = e.target.value.trim().toLowerCase(); $$('.pt-cell').forEach(b => b.classList.toggle('dim', !!q && !b.dataset.q.includes(q))); }
  else if (id === 'tgCur' || id === 'tgW' || id === 'tgWant') { tg[{ tgCur: 'cur', tgW: 'w', tgWant: 'want' }[id]] = e.target.value; const o = $('#tgOut'); if (o) o.innerHTML = tgHtml(); }
});

/* ==========================================================================
   9k. Build 39 — StudyFlow Assistant (private, works offline, uses your own data)
   ========================================================================== */
const AS_SUGG = ['What should I do today?', 'How is my week going?', 'When are my exams?', 'Any flashcards due?', 'Give me a study tip', 'What is the atomic number of gold?', '12 * 7 + 3', 'Add task: revise chapter 4 tomorrow', 'Make a revision plan', 'What should I study now?', 'How much did I study this week?', 'Convert 5 km to miles', 'Solve 2x + 3 = 11', 'Formula for kinetic energy', 'Area of a circle with radius 7', 'Days until Christmas', 'Make flashcards from my glossary'];
const as = { busy: false };
const asFmt = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
const asB = s => `**${s}**`;
const asDays = n => n === 0 ? 'today' : n === 1 ? 'tomorrow' : n < 0 ? `${-n}d ago` : `in ${n} days`;

function asMath(q) {
  let s = q.toLowerCase().replace(/^(what(?:'s| is)|calculate|calc|compute|solve|=)\s*/g, '').replace(/[?=]+$/, '').trim();
  const pc = s.match(/^(-?[\d.]+)\s*%\s*of\s*(-?[\d.]+)$/);
  if (pc) return +pc[1] * +pc[2] / 100;
  s = s.replace(/×|x(?=\s*[\d(])/g, '*').replace(/÷/g, '/').replace(/\^/g, '**').replace(/sqrt\s*\(?\s*([\d.]+)\s*\)?/g, 'Math.sqrt($1)');
  const bare = s.replace(/Math\.sqrt/g, '');
  if (!/\d/.test(bare) || !/[+\-*/%]|sqrt/.test(s) || !/^[\d\s+\-*/().%]+$/.test(bare)) return null;
  try { const r = Function('"use strict";return (' + s + ')')(); return typeof r === 'number' && Number.isFinite(r) ? r : null; } catch (e) { return null; }
}
const asNum = n => String(+n.toFixed(8));

function asElement(term) {
  const t = term.trim().toLowerCase(); if (!t) return null;
  return PT.find(e => e.name.toLowerCase() === t || e.sym.toLowerCase() === t && term.trim().length <= 2) || null;
}
function asElementReply(e) {
  const c = PT_CAT[ptCat(e.z)][0];
  return { t: `${asB(e.name + ' (' + e.sym + ')')}\nAtomic number ${e.z} · atomic mass ${e.m}\n${c}. About ${Math.max(0, Math.round(e.m) - e.z)} neutrons.`, a: [['Periodic table', 'go:periodic']] };
}

function asPlan() {
  const t = todayStr(), open = state.tasks.filter(x => !x.done), over = open.filter(x => x.due && x.due < t), today = open.filter(x => x.due === t);
  const top = sortTasks(open).slice(0, 3), ex = state.exams.filter(x => daysUntil(x.date) >= 0).sort((a, b) => a.date.localeCompare(b.date))[0], due = totalDue(), mins = minutesOn(t), goal = state.settings.goal || 120;
  const L = [], nm = state.settings.name ? `, ${state.settings.name}` : '';
  if (!open.length && !due && !ex) return { t: `You’re all clear${nm}! 🎉 Nothing pending. Add a task, or use the free time to get ahead.`, a: [['Add a task', 'go:tasks'], ['Study tips', 'go:tips']] };
  L.push(`Here’s your day${nm}:`);
  if (over.length) L.push(`⚠️ ${asB(over.length + ' overdue')}: ${over.slice(0, 3).map(x => x.title).join(', ')}`);
  if (today.length) L.push(`📌 ${asB('Due today')}: ${today.slice(0, 3).map(x => x.title).join(', ')}`);
  if (top.length) L.push(`🎯 ${asB('Start with')}: ${top.map((x, i) => `${i + 1}) ${x.title}`).join('  ')}`);
  if (due) L.push(`🃏 ${asB(due + (due === 1 ? ' flashcard' : ' flashcards'))} due for review`);
  if (ex) L.push(`📝 ${asB(ex.title)} ${asDays(daysUntil(ex.date))}`);
  L.push(`⏱ ${fmtMin(mins)} of ${fmtMin(goal)} focus so far.${mins < goal ? ' One 25-minute session gets you moving.' : ' Goal reached, nice!'}`);
  return { t: L.join('\n'), a: [['Start focus', 'go:timer'], ['Open tasks', 'go:tasks'], ...(due ? [['Review cards', 'study-all']] : [])] };
}

function asReplyBase(raw) {
  const q = raw.trim(), l = q.toLowerCase(), nm = state.settings.name || '';
  let m;
  if (/(suicid|kill myself|want to die|end my life|self.?harm|hurt myself|don.?t want to live)/.test(l))
    return { t: 'I’m really sorry you’re feeling this way. You matter, and you deserve support right now.\nPlease talk to someone you trust: a parent, family member, teacher or friend.\nIn India you can call **Tele-MANAS on 14416** (free, 24/7). If you’re in immediate danger, call **112**.\nI’m here to chat too, but a real person can help in ways I can’t.' };
  if ((m = q.match(/^(?:add|create|new)\s+(?:a\s+)?task\s*[:\-]?\s*(.+)/i)) || (m = q.match(/^remind me to\s+(.+)/i))) {
    const p = parseQuick(m[1]); state.tasks.push({ id: uid(), title: p.title || m[1], subject: p.subject || '', priority: p.priority || 'med', due: p.due || '', est: p.est || 0, tags: p.tags || [], notes: '', done: false, doneAt: null, created: Date.now(), focus: 0 }); save();
    return { t: `Added ${asB(p.title || m[1])}${p.due ? ' · due ' + fmtDate(parseYmd(p.due), { day: 'numeric', month: 'short' }) : ''}${p.subject ? ' · ' + p.subject : ''}. ✅`, a: [['Open tasks', 'go:tasks']] };
  }
  if ((m = q.match(/^(?:add|create|new|take)\s+(?:a\s+)?note\b\s*[:\-]?\s*(.+)/i)) || (m = q.match(/^note\s*[:\-]\s*(.+)/i))) { state.notes.push({ id: uid(), title: m[1].slice(0, 60), body: m[1].length > 60 ? m[1] : '', updated: Date.now() }); save(); return { t: `Saved a note: ${asB(m[1].slice(0, 60))} 📝`, a: [['Open notes', 'go:notes']] }; }
  if ((m = q.match(/^(?:idea|dump|brain ?dump|jot)\s*[:\-]?\s*(.+)/i))) { state.inbox.push({ id: uid(), text: m[1].slice(0, 200), ts: Date.now() }); save(); return { t: 'Dropped into your Brain Dump 🧠. Sort it later.', a: [['Brain Dump', 'go:inbox']] }; }
  if ((m = q.match(/^(?:done|finish(?:ed)?|complete(?:d)?|tick)\s+(.+)/i))) {
    const k = m[1].toLowerCase().replace(/^(?:task\s*)/, ''), tk = state.tasks.find(x => !x.done && x.title.toLowerCase().includes(k));
    if (!tk) return { t: `I couldn’t find an open task matching “${m[1]}”.`, a: [['Open tasks', 'go:tasks']] };
    toggleTask(tk.id); return { t: `Marked ${asB(tk.title)} as done. Nice work! 🎉` };
  }
  const mr = asMath(q); if (mr !== null) return { t: `${asB(asNum(mr))}` };
  if (/^(hi|hello|hey|hii+|yo|good (morning|afternoon|evening))\b/.test(l)) return { t: `Hey${nm ? ' ' + nm : ''}! 👋 I can plan your day, check exams, add tasks, do quick maths and look up terms or elements. What do you need?`, a: [['Plan my day', 'as-ask:0']] };
  if (/(what should i do|plan (my )?(day|today)|my day|today\??$|what.?s (next|up)|agenda|what do i (have|need))/.test(l)) return asPlan();
  if (/(overdue|late tasks|pending|my tasks|to.?do|open tasks)/.test(l)) {
    const open = sortTasks(state.tasks.filter(x => !x.done)), over = open.filter(x => x.due && x.due < todayStr());
    return open.length ? { t: `You have ${asB(open.length + ' open ' + (open.length === 1 ? 'task' : 'tasks'))}${over.length ? `, ${over.length} overdue` : ''}.\n${open.slice(0, 5).map(x => `• ${x.title}${x.due ? ' (' + asDays(daysUntil(x.due)) + ')' : ''}`).join('\n')}`, a: [['Open tasks', 'go:tasks']] } : { t: 'No open tasks. Enjoy it! 🎉', a: [['Add a task', 'go:tasks']] };
  }
  if (/(exam|test date|when is my|countdown)/.test(l)) {
    const ex = state.exams.filter(x => daysUntil(x.date) >= 0).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4);
    return ex.length ? { t: `Upcoming exams:\n${ex.map(x => `• ${asB(x.title)} ${asDays(daysUntil(x.date))}${daysUntil(x.date) <= 3 ? ' 🔥 revise now' : ''}`).join('\n')}`, a: [['Open exams', 'go:exams'], ['Target grade', 'go:target']] } : { t: 'No upcoming exams saved. Add one and I’ll keep count.', a: [['Add an exam', 'go:exams']] };
  }
  if (/(flash ?card|cards due|revise cards|review cards|quiz|test me)/.test(l)) {
    const n = totalDue();
    return n ? { t: `${asB(n + (n === 1 ? ' card' : ' cards'))} due. A quick review now helps it stick. 🃏`, a: [['Review now', 'study-all'], ['Quick quiz', 'go:quiz']] } : { t: state.decks.length ? 'All caught up on flashcards. 🙌' : 'You have no decks yet. Make one and I’ll remind you when cards are due.', a: [['Open flashcards', 'go:cards']] };
  }
  if (/(week|progress|how am i doing|streak|score|stats)/.test(l)) {
    const w = weekStats(weekRange(0)), s = streak();
    return { t: `This week: ${asB(gradeOf(w.score) + ' · ' + w.score + '/100')}\n⏱ ${fmtMin(w.focus)} focus · ✅ ${w.done} tasks · 📅 ${w.study} study days\n🔥 Streak: ${s} ${s === 1 ? 'day' : 'days'}`, a: [['Scorecard', 'go:scorecard'], ['Insights', 'go:insights']] };
  }
  if (/(start|begin|open).*(focus|timer|pomodoro|session)|^focus$|^pomodoro/.test(l)) return { t: 'Let’s go. Pick one task, phone away, 25 minutes. ⏱', a: [['Open timer', 'go:timer']] };
  if (/(tired|stress|anxious|nervous|unmotivated|lazy|bored|can.?t focus|cant focus|demotivated|sad|overwhelmed|procrastinat|give up|hate studying)/.test(l))
    return { t: 'That’s normal, and it doesn’t mean you’re failing. Try the **2-minute rule**: promise yourself just two minutes on the smallest task. Starting is the hardest part.\nThen a short walk, some water, and one 25-minute session.\nIf it feels heavy for days, talk to someone you trust.', a: [['Start 25 min', 'go:timer'], ['Study tips', 'go:tips']] };
  if (/(study tip|how (do|to|can) i (study|learn|memori[sz]e|focus|revise|concentrate|remember)|technique|tip\b|advice)/.test(l)) {
    const x = TIPS[Math.floor(Math.random() * TIPS.length)];
    return { t: `${x[0]} ${asB(x[1])}: ${x[2]}\n${x[3].map((s, i) => `${i + 1}. ${s}`).join('\n')}`, a: [['More tips', 'go:tips']] };
  }
  if (/(what.?s the (time|date)|what time|what day|today.?s date|^date$|^time$)/.test(l)) { const d = new Date(); return { t: `${asB(d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}\n${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` }; }
  if (/^(help|what can you do|commands|\?)$/.test(l)) return { t: `I run privately on your device and use your own data. Try:\n• ${asB('What should I do today?')}\n• ${asB('Add task: read chapter 5 tomorrow')}\n• ${asB('Note: osmosis is…')} / ${asB('Idea: …')}\n• ${asB('Done essay')} to tick a task\n• ${asB('When are my exams?')} / ${asB('Flashcards due?')}\n• ${asB('How is my week going?')}\n• ${asB('15% of 240')} or ${asB('(12+8)*3')}\n• ${asB('What is osmosis?')} (from your Glossary)\n• ${asB('Atomic number of iron')}\n• ${asB('Open timer')}` };
  if ((m = l.match(/(?:atomic (?:number|mass|weight)|symbol|mass|protons|neutrons)\s+(?:of|for)\s+([a-z]+)/)) || (m = l.match(/^(?:what is|what.?s|tell me about|about|element)\s+([a-z]+)\??$/))) { const e = asElement(m[1]); if (e && !state.glossary.some(g => g.term.toLowerCase() === m[1])) return asElementReply(e); }
  if ((m = q.match(/^(?:what(?:'s| is| are| does)|define|meaning of|explain|tell me about|who is|what do you mean by)\s+(?:an?\s+|the\s+)?(.+?)[?.!]*$/i)) || (m = q.match(/^(.{2,40}?)\?$/))) {
    const term = m[1].trim(), tl = term.toLowerCase(), g = state.glossary.find(x => x.term.toLowerCase() === tl) || state.glossary.find(x => x.term.toLowerCase().includes(tl) || tl.includes(x.term.toLowerCase()));
    if (g) return { t: `${asB(g.term)}\n${g.def}${g.tag ? '\n(' + g.tag + ')' : ''}`, a: [['Glossary', 'go:glossary']] };
    const e = asElement(term); if (e) return asElementReply(e);
    const nt = state.notes.find(n => (n.title + ' ' + n.body).toLowerCase().includes(tl));
    if (nt) return { t: `I found this in your notes: ${asB(nt.title || 'Untitled')}\n${nt.body.slice(0, 160)}${nt.body.length > 160 ? '…' : ''}`, a: [['Open notes', 'go:notes']] };
    return { t: `I don’t have “${term}” saved, and I can’t look things up online. If you know it, save it so you can revise it later.`, a: [['Add to Glossary', 'new-term-with:' + encodeURIComponent(term)]] };
  }
  if ((m = l.match(/^(?:open|go to|show|take me to)\s+(?:the\s+|my\s+)?(.+)/))) {
    const k = Object.keys(VIEWS).find(v => v === m[1] || VIEWS[v].title.toLowerCase() === m[1]) || Object.keys(VIEWS).find(v => VIEWS[v].title.toLowerCase().includes(m[1]) || m[1].includes(v));
    if (k) { setTimeout(() => go(k), 400); return { t: `Opening ${asB(VIEWS[k].title)}…` }; }
  }
  if (/(thank|thanks|thx|ty\b)/.test(l)) return { t: 'Anytime! 😊 Go get it done.' };
  if (/(who are you|your name|are you (ai|real|chatgpt|claude))/.test(l)) return { t: 'I’m the StudyFlow Assistant, a built-in helper that runs on your device. I’m not a full AI chatbot, but I know your tasks, exams, cards and progress, and I never send your data anywhere.' };
  return { t: 'I’m not sure about that one. I can plan your day, add tasks and notes, check exams and cards, do quick maths and look up your glossary or the periodic table. Type **help** to see everything.', a: [['Plan my day', 'as-ask:0'], ['Help', 'as-ask:99']] };
}

function asLogHtml() {
  const l = state.chat;
  if (!l.length && !as.busy) return `<div class="as-msg bot"><div class="as-b">${asFmt('Hi' + (state.settings.name ? ' ' + state.settings.name : '') + '! 👋 I’m your StudyFlow Assistant. I can plan your day, add tasks, check exams and flashcards, do quick maths and look up terms.\nTap a suggestion or type below.' + (asInsight() ? '\n\n' + asInsight() : ''))}</div></div>`;
  return l.map((x, i) => `<div class="as-msg ${x.r === 'u' ? 'me' : 'bot'}"><div class="as-b">${asFmt(x.t)}</div>${x.a && x.a.length && i === l.length - 1 ? `<div class="as-acts">${x.a.map(([lb, ac]) => `<button class="btn sm" data-action="${esc(ac)}">${esc(lb)}</button>`).join('')}</div>` : ''}</div>`).join('') + (as.busy ? '<div class="as-msg bot"><div class="as-b as-typing"><i></i><i></i><i></i></div></div>' : '');
}
function asRefresh(scroll = true) { const el = $('#asLog'); if (!el) return; el.innerHTML = asLogHtml(); if (scroll) { const h = $('#viewHost'); el.scrollTop = el.scrollHeight; if (h) h.scrollTop = h.scrollHeight; } }
function renderAssistant(el) {
  el.innerHTML = `<div class="page-head rise"><div><h2>Assistant</h2><p class="sub">Private helper. Runs on your device and uses your own data.</p></div>${state.chat.length ? '<div class="head-actions"><button class="btn" data-action="as-clear">Clear chat</button></div>' : ''}</div>
    <div class="card rise as-card"><div class="as-log" id="asLog" aria-live="polite">${asLogHtml()}</div>
      <div class="as-sugg">${AS_SUGG.map((s, i) => `<button class="as-chip" data-action="as-ask:${i}">${esc(s)}</button>`).join('')}</div>
      <form class="as-form" id="asForm" novalidate><input type="text" id="asInput" name="q" maxlength="300" placeholder="Ask anything about your studies…" autocomplete="off" aria-label="Message"><button class="btn primary" type="submit" aria-label="Send">Send</button></form></div>`;
  const log = $('#asLog'); if (log) log.scrollTop = log.scrollHeight;
}
function asSend(text) {
  text = String(text || '').trim().slice(0, 300); if (!text || as.busy) return;
  state.chat.push({ r: 'u', t: text }); as.busy = true; asRefresh();
  setTimeout(() => {
    let r; try { r = asReply(text); } catch (e) { r = { t: 'Sorry, something went wrong on my side. Try rephrasing that.' }; }
    as.busy = false; state.chat.push({ r: 'a', t: r.t, a: r.a || [] }); if (state.chat.length > 40) state.chat = state.chat.slice(-40); save(); asRefresh();
  }, 420);
}
function widgetAssistant() {
  return wcard(4, 'Ask Assistant', goLink('assistant', 'Open'), `<p class="sub" style="margin:0 0 10px">Plan your day, add a task or check an exam.</p><div class="btn-row"><button class="btn primary sm" data-action="as-go:0">What should I do today?</button></div>`);
}
Object.assign(actions, {
  'as-ask': i => { const s = +i === 99 ? 'help' : AS_SUGG[+i]; if (!s) return; if (current !== 'assistant') { go('assistant'); setTimeout(() => asSend(s), 250); } else asSend(s); },
  'as-go': i => { go('assistant'); setTimeout(() => asSend(AS_SUGG[+i] || 'help'), 300); },
  'as-clear': () => { state.chat = []; as.busy = false; save(); rerender(); },
  'new-term-with': enc => { let t = ''; try { t = decodeURIComponent(enc); } catch (e) { t = ''; } go('glossary'); setTimeout(() => { openTermModal(); const f = $('#termForm'); if (f && f.elements.term) { f.elements.term.value = t.slice(0, 60); const d = f.elements.def; if (d) d.focus(); } }, 350); }
});
document.addEventListener('submit', e => { if (e.target.id === 'asForm') { e.preventDefault(); const i = $('#asInput'), v = i ? i.value : ''; if (i) i.value = ''; asSend(v); if (i) i.focus(); } });

/* ==========================================================================
   9l. Build 40 — Smarter Assistant: typo tolerance, memory of the chat, study planner,
       flashcard maker, maths & unit tools, formulas, search, focus stats
   ========================================================================== */
const AS_CRISIS = /(suicid|kill myself|want to die|end my life|self.?harm|hurt myself|don.?t want to live)/;
const AS_VOCAB = ['tasks', 'task', 'exams', 'exam', 'flashcards', 'flashcard', 'timer', 'focus', 'pomodoro', 'overdue', 'schedule', 'revision', 'progress', 'streak', 'homework', 'assignment', 'glossary', 'periodic', 'attendance', 'calendar', 'notes', 'today', 'tomorrow', 'convert', 'average', 'explain', 'define', 'remind', 'study', 'weekly', 'deadline', 'minutes', 'hours', 'formula', 'solve', 'revise', 'subject', 'chemistry', 'physics', 'biology', 'maths', 'science', 'history', 'geography', 'english', 'quiz', 'cards', 'percent', 'percentage', 'circle', 'triangle', 'rectangle', 'radius', 'diameter', 'perimeter', 'area', 'volume', 'search', 'planner', 'timetable'];
function asLev(a, b) {
  const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) { d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); }
  return d[m][n];
}
function asFix(text) {
  return text.replace(/[A-Za-z]{5,}/g, w => {
    const lw = w.toLowerCase(); if (AS_VOCAB.includes(lw)) return w;
    let best = null, bd = 9; const lim = lw.length >= 8 ? 2 : 1;
    for (const v of AS_VOCAB) { if (Math.abs(v.length - lw.length) > lim) continue; const dd = asLev(lw, v); if (dd <= lim && dd < bd) { bd = dd; best = v; } }
    return best || w;
  });
}
const AS_UNITS = {
  len: { mm: .001, cm: .01, m: 1, km: 1000, in: .0254, inch: .0254, ft: .3048, foot: .3048, feet: .3048, yd: .9144, yard: .9144, mi: 1609.344, mile: 1609.344, miles: 1609.344, meter: 1, metre: 1, meters: 1, metres: 1, kilometer: 1000, kilometers: 1000, kilometre: 1000, kilometres: 1000, centimeter: .01, centimeters: .01, centimetre: .01, centimetres: .01, millimeter: .001, millimeters: .001, inches: .0254, yards: .9144, kms: 1000, cms: .01 },
  mass: { mg: 1e-6, g: .001, gram: .001, grams: .001, kg: 1, kgs: 1, kilogram: 1, kilograms: 1, tonne: 1000, tonnes: 1000, lb: .45359237, lbs: .45359237, pound: .45359237, pounds: .45359237, oz: .028349523, ounce: .028349523, ounces: .028349523 },
  vol: { ml: .001, l: 1, litre: 1, litres: 1, liter: 1, liters: 1, gallon: 3.785411784, gallons: 3.785411784, cup: .2365882365, cups: .2365882365 },
  time: { s: 1, sec: 1, secs: 1, second: 1, seconds: 1, min: 60, mins: 60, minute: 60, minutes: 60, h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600, day: 86400, days: 86400, week: 604800, weeks: 604800 },
  speed: { 'm/s': 1, 'km/h': 1 / 3.6, kmh: 1 / 3.6, kph: 1 / 3.6, mph: .44704 }
};
function asUnitKind(u) { for (const k in AS_UNITS) if (u in AS_UNITS[k]) return k; return /^(c|f|k|celsius|fahrenheit|kelvin|°c|°f)$/.test(u) ? 'temp' : null; }
function asConvert(l) {
  const m = l.match(/(-?\d+(?:\.\d+)?)\s*(°?[a-z]+(?:\/[a-z]+)?)\s+(?:to|in|into|as)\s+(°?[a-z]+(?:\/[a-z]+)?)\b/); if (!m) return null;
  let v = +m[1], a = m[2].replace('°', ''), b = m[3].replace('°', ''); const ka = asUnitKind(a), kb = asUnitKind(b);
  if (!ka || ka !== kb) return null;
  if (ka === 'temp') {
    const t = x => ({ c: 'c', celsius: 'c', f: 'f', fahrenheit: 'f', k: 'k', kelvin: 'k' })[x]; a = t(a); b = t(b);
    const c = a === 'c' ? v : a === 'f' ? (v - 32) * 5 / 9 : v - 273.15; const r = b === 'c' ? c : b === 'f' ? c * 9 / 5 + 32 : c + 273.15;
    return `${asB(asNum(v) + '°' + a.toUpperCase() + ' = ' + asNum(r) + '°' + b.toUpperCase())}`;
  }
  const r = v * AS_UNITS[ka][a] / AS_UNITS[ka][b]; return `${asB(asNum(v) + ' ' + m[2] + ' = ' + asNum(r) + ' ' + m[3])}`;
}
function asList(l) {
  const m = l.match(/\b(average|mean|median|sum|total|add up|maximum|minimum|max|min|range|mode)\b\s*(?:of\s+)?(.*)$/); if (!m) return null;
  const nums = (m[2].match(/-?\d+(?:\.\d+)?/g) || []).map(Number); if (nums.length < 2 || /[a-z]{3,}/.test(m[2].replace(/\band\b/g, ''))) return null;
  const s = nums.reduce((a, b) => a + b, 0), sorted = nums.slice().sort((a, b) => a - b), n = nums.length, mid = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  const k = m[1], cnt = {}; nums.forEach(x => cnt[x] = (cnt[x] || 0) + 1); const mx = Math.max(...Object.values(cnt)), modes = Object.keys(cnt).filter(x => cnt[x] === mx);
  const val = { average: s / n, mean: s / n, median: mid, sum: s, total: s, 'add up': s, maximum: sorted[n - 1], max: sorted[n - 1], minimum: sorted[0], min: sorted[0], range: sorted[n - 1] - sorted[0] }[k];
  if (k === 'mode') return `Mode: ${asB(mx > 1 ? modes.join(', ') : 'none (every value is unique)')}`;
  return `${asB(k[0].toUpperCase() + k.slice(1) + ': ' + asNum(val))}\n${n} numbers · sum ${asNum(s)} · mean ${asNum(s / n)} · median ${asNum(mid)}`;
}
function asPercent(l) {
  let m;
  if ((m = l.match(/(?:what\s+)?(?:percent|percentage|%)\s+(?:is|of)\s+(-?\d+(?:\.\d+)?)\s+(?:of|in|out of)\s+(-?\d+(?:\.\d+)?)/)) || (m = l.match(/(-?\d+(?:\.\d+)?)\s+is\s+what\s+(?:percent|percentage|%)\s+of\s+(-?\d+(?:\.\d+)?)/)) || (m = l.match(/(?:i\s+)?(?:got|scored|score|marks?)\D{0,8}(\d+(?:\.\d+)?)\s*(?:out of|\/)\s*(\d+(?:\.\d+)?)/)) || (m = l.match(/(\d+(?:\.\d+)?)\s*out of\s*(\d+(?:\.\d+)?)/))) {
    const a = +m[1], b = +m[2]; if (!b) return null; const p = a / b * 100;
    return `${asB(asNum(p) + '%')} (${asNum(a)} out of ${asNum(b)})${p <= 100 && p >= 0 ? `\nThat’s roughly a grade ${gradeOf(p)}.` : ''}`;
  }
  if ((m = l.match(/(increase|decrease|reduce|raise|discount|cut)\s+(-?\d+(?:\.\d+)?)\s+by\s+(-?\d+(?:\.\d+)?)\s*%/))) { const b = +m[2], p = +m[3], up = /increase|raise/.test(m[1]); return `${asB(asNum(up ? b * (1 + p / 100) : b * (1 - p / 100)))}\n${b} ${up ? '+' : '−'} ${p}% = ${asNum(b * p / 100)} ${up ? 'more' : 'less'}`; }
  if ((m = l.match(/(-?\d+(?:\.\d+)?)\s*%\s*off\s*(?:of\s*)?(-?\d+(?:\.\d+)?)/))) { const p = +m[1], b = +m[2]; return `${asB(asNum(b * (1 - p / 100)))}\nYou save ${asNum(b * p / 100)}.`; }
  return null;
}
function asSolve(q) {
  let s = q.toLowerCase().replace(/^(?:please\s+)?(?:solve|find x in|find x|what is x in|what.?s x in)\s*[:,]?\s*/, '').replace(/\?+$/, '').replace(/×/g, '*').replace(/÷/g, '/').trim();
  if ((s.match(/=/g) || []).length !== 1 || !/x/.test(s) || !/^[\dx\s+\-*/().^=]+$/.test(s)) return null;
  s = s.replace(/\^/g, '**').replace(/(\d|\))\s*(x|\()/g, '$1*$2').replace(/x\s*(\(|\d)/g, 'x*$1').replace(/\)\s*\(/g, ')*(');
  const [L, R] = s.split('='); let f;
  try { f = Function('x', '"use strict";return (' + L + ')-(' + R + ')'); const t = f(1); if (!Number.isFinite(t)) return null; } catch (e) { return null; }
  const c = f(0), p = f(1), mnus = f(-1), a = (p + mnus - 2 * c) / 2, b = (p - mnus) / 2;
  const near = v => Math.abs(v) < 1e-9;
  if (near(a)) { if (near(b)) return near(c) ? 'Every value of x works (both sides are equal).' : 'No solution. The two sides can never be equal.'; return `${asB('x = ' + asNum(-c / b))}`; }
  const D = b * b - 4 * a * c; if (D < 0) return `No real solutions (discriminant ${asNum(D)} is negative).`;
  const r1 = (-b + Math.sqrt(D)) / (2 * a), r2 = (-b - Math.sqrt(D)) / (2 * a);
  return near(D) ? `${asB('x = ' + asNum(r1))} (a repeated root)` : `${asB('x = ' + asNum(r1) + '  or  x = ' + asNum(r2))}\nUsing the quadratic formula on ${[[a, 'x²'], [b, 'x'], [c, '']].filter(([k]) => !near(k)).map(([k, v], i) => { const ab = Math.abs(k), body = (ab === 1 && v ? '' : asNum(ab)) + v; return i === 0 ? (k < 0 ? '−' : '') + body : (k < 0 ? ' − ' : ' + ') + body; }).join('')} = 0.`;
}
function asGeom(l) {
  const nums = (l.match(/-?\d+(?:\.\d+)?/g) || []).map(Number); if (!nums.length || !/(area|perimeter|circumference|volume|surface|hypotenuse|pythagoras)/.test(l)) return null;
  const [a, b, c] = nums, PI = Math.PI, r2 = v => asNum(v);
  if (/circle/.test(l) || /circumference/.test(l)) { const r = /diameter/.test(l) ? a / 2 : a; return /circumference|perimeter/.test(l) ? `${asB('Circumference = ' + r2(2 * PI * r))}\n2πr with r = ${r2(r)}` : `${asB('Area = ' + r2(PI * r * r))}\nπr² with r = ${r2(r)}`; }
  if (/sphere/.test(l)) return /surface/.test(l) ? `${asB('Surface area = ' + r2(4 * PI * a * a))}\n4πr²` : `${asB('Volume = ' + r2(4 / 3 * PI * a ** 3))}\n(4/3)πr³`;
  if (/cylinder/.test(l) && b !== undefined) return `${asB('Volume = ' + r2(PI * a * a * b))}\nπr²h with r = ${r2(a)}, h = ${r2(b)}`;
  if (/cube/.test(l)) return /surface/.test(l) ? `${asB('Surface area = ' + r2(6 * a * a))}\n6a²` : `${asB('Volume = ' + r2(a ** 3))}\na³`;
  if (/triangle/.test(l) && b !== undefined && /area/.test(l)) return `${asB('Area = ' + r2(a * b / 2))}\n½ × base × height`;
  if (/triangle/.test(l) && /perimeter/.test(l) && c !== undefined) return `${asB('Perimeter = ' + r2(a + b + c))}`;
  if (/(hypotenuse|pythagoras)/.test(l) && b !== undefined) return `${asB('Hypotenuse = ' + r2(Math.hypot(a, b)))}\n√(${r2(a)}² + ${r2(b)}²)`;
  if (/square/.test(l)) return /perimeter/.test(l) ? `${asB('Perimeter = ' + r2(4 * a))}` : `${asB('Area = ' + r2(a * a))}`;
  if (/(rectangle|rectangular)/.test(l) && b !== undefined) return /perimeter/.test(l) ? `${asB('Perimeter = ' + r2(2 * (a + b)))}` : `${asB('Area = ' + r2(a * b))}`;
  return null;
}
const AS_FORMULAS = [
  ['speed', 'Speed = distance ÷ time'], ['velocity', 'v = u + at  ·  v² = u² + 2as  ·  s = ut + ½at²'], ['acceleration', 'a = (v − u) ÷ t'], ['force', 'F = m × a'], ['momentum', 'p = m × v'], ['work', 'W = F × d'], ['power', 'P = W ÷ t  ·  P = V × I'],
  ['kinetic energy', 'KE = ½ m v²'], ['potential energy', 'PE = m g h'], ['density', 'ρ = mass ÷ volume'], ['pressure', 'P = F ÷ A'], ['ohm', 'V = I × R'], ['resistance', 'R = V ÷ I  ·  series: R₁ + R₂  ·  parallel: 1/R = 1/R₁ + 1/R₂'], ['quadratic', 'x = [−b ± √(b² − 4ac)] ÷ 2a'],
  ['area of circle', 'A = πr²'], ['circumference', 'C = 2πr'], ['pythagoras', 'a² + b² = c²'], ['simple interest', 'SI = P × R × T ÷ 100'], ['compound interest', 'A = P(1 + r/100)ⁿ'], ['mean', 'Mean = sum of values ÷ number of values'], ['slope', 'm = (y₂ − y₁) ÷ (x₂ − x₁)'],
  ['distance', 'd = √[(x₂ − x₁)² + (y₂ − y₁)²]'], ['profit', 'Profit % = (profit ÷ cost price) × 100'], ['mole', 'moles = mass ÷ molar mass'], ['frequency', 'f = 1 ÷ T  ·  v = f × λ'], ['gravity', 'F = G m₁ m₂ ÷ r²  ·  g ≈ 9.8 m/s²'], ['trigonometry', 'sin = opp/hyp · cos = adj/hyp · tan = opp/adj'], ['volume of cylinder', 'V = πr²h'], ['volume of sphere', 'V = (4/3)πr³'], ['area of triangle', 'A = ½ × base × height']
];
function asFormula(l) {
  const m = l.match(/(?:formula|equation|law)s?\s+(?:for|of)\s+(.+?)[?.!]*$/) || l.match(/^(.+?)\s+formula[?.!]*$/); if (!m) return null;
  const k = m[1].replace(/^(the|a|an)\s+/, '').trim(), hit = AS_FORMULAS.filter(f => f[0].includes(k) || k.includes(f[0]));
  return hit.length ? hit.slice(0, 3).map(f => `${asB(f[0][0].toUpperCase() + f[0].slice(1))}: ${f[1]}`).join('\n') : null;
}
const AS_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
function asUntil(l) {
  if (!/(days?|how long|how many).*(until|till|to|before|left)|countdown/.test(l)) return null;
  const fixed = { christmas: [11, 25], 'new year': [0, 1], 'republic day': [0, 26], 'independence day': [7, 15], diwali: null }; let md = null, label = '';
  for (const k in fixed) if (l.includes(k) && fixed[k]) { md = fixed[k]; label = k.replace(/\b\w/g, c => c.toUpperCase()); }
  if (!md) {
    const abbr = AS_MONTHS.map(x => x.slice(0, 3)).join('|'), full = AS_MONTHS.join('|'); let m;
    if ((m = l.match(new RegExp('(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(' + full + '|' + abbr + ')\\b')))) md = [AS_MONTHS.findIndex(x => x.startsWith(m[2].slice(0, 3))), +m[1]];
    else if ((m = l.match(new RegExp('\\b(' + full + '|' + abbr + ')\\s+(\\d{1,2})\\b')))) md = [AS_MONTHS.findIndex(x => x.startsWith(m[1].slice(0, 3))), +m[2]];
    if (md) label = md[1] + ' ' + AS_MONTHS[md[0]][0].toUpperCase() + AS_MONTHS[md[0]].slice(1, 3);
  }
  if (!md || md[1] < 1 || md[1] > 31) return null;
  const now = new Date(); now.setHours(0, 0, 0, 0); let t = new Date(now.getFullYear(), md[0], md[1]); if (t < now) t = new Date(now.getFullYear() + 1, md[0], md[1]);
  const n = Math.round((t - now) / 864e5); return `${asB(n === 0 ? 'That’s today!' : n + (n === 1 ? ' day' : ' days'))} until ${label} (${t.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}).${n >= 7 ? ' That’s about ' + Math.round(n / 7) + ' weeks.' : ''}`;
}
function asFocusStats(l) {
  if (!/(how (much|long|many)|did i|have i|total|best day|most productive).*(study|studied|focus|work|minutes|hours|time)|(study|focus) (time|stats|hours)|productive/.test(l)) return null;
  const S = state.sessions, today = todayStr(), sum = f => S.filter(f).reduce((a, s) => a + s.minutes, 0), now = new Date();
  const wk = weekRange(0), wset = new Set(wk), mo = today.slice(0, 7);
  if (/best day|most productive|which day/.test(l)) {
    const by = [0, 0, 0, 0, 0, 0, 0], cnt = [0, 0, 0, 0, 0, 0, 0], days = {}; S.forEach(s => { days[s.date] = (days[s.date] || 0) + s.minutes; });
    Object.entries(days).forEach(([d, m]) => { const k = parseYmd(d).getDay(); by[k] += m; cnt[k]++; });
    if (!cnt.some(Boolean)) return 'No focus sessions yet. Do one and I’ll find your best day.';
    const avg = by.map((v, i) => cnt[i] ? v / cnt[i] : 0), bi = avg.indexOf(Math.max(...avg)), names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return `Your most productive day is ${asB(names[bi])}, averaging ${asB(fmtMin(Math.round(avg[bi])))} of focus.`;
  }
  if (/today/.test(l)) return `Today: ${asB(fmtMin(minutesOn(today)))} of focus${minutesOn(today) >= (state.settings.goal || 120) ? ' · goal reached 🎉' : ''}.`;
  if (/yesterday/.test(l)) return `Yesterday: ${asB(fmtMin(minutesOn(f2(-1))))} of focus.`;
  if (/month/.test(l)) return `This month: ${asB(fmtMin(sum(s => s.date.startsWith(mo))))} across ${new Set(S.filter(s => s.date.startsWith(mo)).map(s => s.date)).size} days.`;
  if (/(all time|ever|total|overall)/.test(l)) return `All time: ${asB(fmtMin(totalMinutes()))} across ${new Set(S.map(s => s.date)).size} days. 🔥 Streak: ${streak()}.`;
  const w = sum(s => wset.has(s.date)); return `This week: ${asB(fmtMin(w))} across ${wk.filter(d => minutesOn(d) > 0).length} days. Daily goal is ${fmtMin(state.settings.goal || 120)}.`;
  function f2(n) { return ymd(addDays(now, n)); }
}
function asSearch(q) {
  const m = q.match(/^(?:find|search(?: for)?|look for)\s+(.+)/i); if (!m) return null;
  const k = m[1].trim().toLowerCase().replace(/[?.!]+$/, ''); if (k.length < 2 || /^(my |the )?(tasks?|notes?|exams?|flash ?cards?|timer|calendar|progress|week|day|schedule|plan)\b/.test(k)) return null; const has = (...v) => v.some(x => String(x || '').toLowerCase().includes(k)), out = [];
  state.tasks.filter(x => has(x.title, x.subject, x.notes)).slice(0, 3).forEach(x => out.push(`✅ ${x.title}${x.done ? ' (done)' : ''}`));
  state.notes.filter(x => has(x.title, x.body)).slice(0, 3).forEach(x => out.push(`📝 ${x.title || 'Untitled'}`));
  state.glossary.filter(x => has(x.term, x.def)).slice(0, 3).forEach(x => out.push(`📖 ${x.term}`));
  state.exams.filter(x => has(x.title, x.subject)).slice(0, 2).forEach(x => out.push(`🎯 ${x.title}`));
  state.decks.forEach(d => d.cards.filter(c => has(c.front, c.back)).slice(0, 2).forEach(c => out.push(`🃏 ${c.front} (${d.name})`)));
  return out.length ? { t: `Found ${asB(out.length)} for “${k}”:\n${out.slice(0, 8).map(x => '• ' + x).join('\n')}`, a: [['Open tasks', 'go:tasks'], ['Notes', 'go:notes']] } : { t: `Nothing matches “${k}” in your tasks, notes, glossary, exams or flashcards.` };
}
function asFindExam(q) {
  const ex = state.exams.filter(x => daysUntil(x.date) >= 0).sort((a, b) => a.date.localeCompare(b.date)), l = q.toLowerCase();
  return ex.find(x => (x.title && l.includes(x.title.toLowerCase())) || (x.subject && l.includes(x.subject.toLowerCase()))) || ex.find(x => (x.title + ' ' + (x.subject || '')).toLowerCase().split(/\W+/).some(w => w.length > 3 && l.includes(w))) || ex[0] || null;
}
function asRevPlan(q) {
  const ex = asFindExam(q); if (!ex) return { t: 'I need an exam date to build a plan. Add your exam and ask again.', a: [['Add an exam', 'go:exams']] };
  const dl = daysUntil(ex.date), goal = Math.min(state.settings.goal || 120, 150), days = [];
  if (dl <= 0) return { t: `${asB(ex.title)} is ${dl === 0 ? 'today' : 'over'}. ${dl === 0 ? 'Deep breath. A light look over key formulas, then trust your prep. 💪' : ''}` };
  for (let i = 0; i < dl; i++) {
    const r = dl === 1 ? 1 : i / (dl - 1), last = i === dl - 1 && dl > 1;
    const ph = last ? 'Light recap + early sleep' : dl === 1 ? 'Quick recap of key points' : r < .5 ? 'Learn topics + make notes' : r < .8 ? 'Practice questions' : 'Past papers (timed)';
    days.push({ date: ymd(addDays(new Date(), i)), phase: ph, mins: last ? Math.round(goal / 3) : Math.round(goal * (r < .5 ? .8 : 1) / 5) * 5 });
  }
  as.plan = days.map(d => ({ title: `${ex.title}: ${d.phase}`, due: d.date, est: d.mins, subject: ex.subject || '' }));
  const lab = d => fmtDate(parseYmd(d), { weekday: 'short', day: 'numeric', month: 'short' });
  let body;
  if (days.length <= 8) body = days.map(d => `• ${lab(d.date)}: ${d.phase} (${fmtMin(d.mins)})`).join('\n');
  else { const g = []; days.forEach(d => { const L = g[g.length - 1]; if (L && L.phase === d.phase) L.end = d.date; else g.push({ phase: d.phase, start: d.date, end: d.date, mins: d.mins }); }); body = g.map(x => `• ${x.start === x.end ? lab(x.start) : lab(x.start) + ' → ' + lab(x.end)}: ${x.phase} (~${fmtMin(x.mins)}/day)`).join('\n'); }
  as.pending = { run: asAddPlan };
  return { t: `Revision plan for ${asB(ex.title)} (${asDays(dl)}):\n${body}\nWant me to add these as ${days.length} daily tasks?`, a: [['Yes, add them', 'as-say:yes'], ['No thanks', 'as-say:no']] };
}
function asAddPlan() {
  const p = as.plan || []; if (!p.length) return { t: 'There’s no plan to add yet. Ask me for a revision plan first.' };
  p.forEach(x => state.tasks.push({ id: uid(), title: x.title, subject: x.subject, priority: 'med', due: x.due, est: x.est, tags: [], notes: '', done: false, doneAt: null, created: Date.now(), focus: 0 })); as.plan = null; save();
  return { t: `Added ${asB(p.length + ' tasks')} to your list, one per day. ✅ Tick them off as you go.`, a: [['Open tasks', 'go:tasks'], ['Calendar', 'go:calendar']] };
}
function asStudyNow() {
  const t = todayStr(), ex = state.exams.filter(x => daysUntil(x.date) >= 0 && daysUntil(x.date) <= 10).sort((a, b) => a.date.localeCompare(b.date))[0], open = sortTasks(state.tasks.filter(x => !x.done)), top = open[0], due = totalDue(), h = new Date().getHours();
  const L = [];
  if (ex) L.push(`🎯 ${asB(ex.title)} is ${asDays(daysUntil(ex.date))}. Spend your best focus on it first.`);
  if (top) L.push(`${ex ? 'Then' : 'Start with'} ${asB(top.title)}${top.due ? ' (due ' + asDays(daysUntil(top.due)) + ')' : ''}.`);
  if (due) L.push(`🃏 ${due} flashcards are due. Great for a 5-minute warm-up.`);
  if (!L.length) return { t: 'Nothing urgent. A good use of time: review your notes, or make flashcards from your Glossary.', a: [['Flashcards', 'go:cards']] };
  L.push(h >= 22 || h < 5 ? '😴 It’s late. Short review only, then sleep. Memory sticks better after rest.' : h >= 18 ? '🌙 Evening: lighter work and recall practice suits you now.' : h < 11 ? '☀️ Morning: your brain is fresh. Do the hard thing first.' : '⏱ Do one 25-minute session, then a 5-minute break.');
  return { t: L.join('\n'), a: [['Start focus', 'go:timer'], ['Plan my day', 'as-ask:0']] };
}
function asMakeDeck() {
  let deck = state.decks.find(d => d.name === 'Glossary'); const cards = state.glossary.map(g => [g.term, g.def]);
  state.notes.forEach(n => { if (n.body) parseCardLines(n.body).cards.forEach(c => cards.push(c)); });
  if (!deck) { deck = { id: uid(), name: 'Glossary', color: (state.decks[0] && state.decks[0].color) || '#0a84ff', cards: [] }; state.decks.push(deck); }
  const have = new Set(deck.cards.map(c => c.front.toLowerCase())); let n = 0;
  cards.forEach(([f, b]) => { if (!have.has(f.toLowerCase())) { have.add(f.toLowerCase()); deck.cards.push(newCard(f, b)); n++; } }); save();
  return n ? { t: `Made ${asB(n + (n === 1 ? ' flashcard' : ' flashcards'))} in the “Glossary” deck. Review them now while it’s fresh. 🃏`, a: [['Review now', 'study-all'], ['Open decks', 'go:cards']] } : { t: 'Those are already in your Glossary deck. Nothing new to add.', a: [['Open decks', 'go:cards']] };
}
function asNoteLines() { let n = 0; state.notes.forEach(x => { if (x.body) n += parseCardLines(x.body).cards.length; }); return n; }
function asInsight() {
  const t = todayStr(), over = state.tasks.filter(x => !x.done && x.due && x.due < t).length, ex = state.exams.filter(x => daysUntil(x.date) >= 0).sort((a, b) => a.date.localeCompare(b.date))[0], due = totalDue();
  if (over) return `⚠️ You have ${over} overdue ${over === 1 ? 'task' : 'tasks'}. Ask me to plan your day.`;
  if (ex && daysUntil(ex.date) <= 7) return `📝 ${ex.title} is ${asDays(daysUntil(ex.date))}. Say “revision plan” and I’ll map it out.`;
  if (due) return `🃏 ${due} flashcards are waiting for you.`;
  return '';
}
const AS_EXAMPLES = ['plan my day', 'what should i study now', 'make a revision plan', 'when are my exams', 'flashcards due', 'how is my week going', 'how much did i study this week', 'convert 5 km to miles', 'solve 2x + 3 = 11', 'formula for kinetic energy', 'area of circle radius 7', 'average of 4 8 15', 'days until christmas', 'find photosynthesis', 'make flashcards from my glossary', 'give me a study tip', 'add task read chapter 5 tomorrow', 'what is osmosis', 'atomic number of iron'];
function asDidYouMean(l) {
  const w = new Set((l.match(/[a-z]{3,}/g) || []).filter(x => !['the', 'and', 'for', 'what', 'how', 'can', 'you', 'please', 'with', 'that', 'this', 'are', 'have', 'does', 'any'].includes(x))); if (!w.size) return null;
  let best = null, bs = 0; AS_EXAMPLES.forEach(e => { const ew = e.match(/[a-z]{3,}/g) || [], s = ew.filter(x => w.has(x)).length / Math.sqrt(ew.length); if (s > bs) { bs = s; best = e; } });
  return bs >= 0.45 ? best : null;
}

function asReply(raw) {
  const q = raw.trim(), l0 = q.toLowerCase(), pend = as.pending; as.pending = null;
  if (AS_CRISIS.test(l0)) { as.ctx = null; return asReplyBase(q); }
  const set = (kind, arg, r) => { as.ctx = { kind, arg }; return r; };
  if (pend && /^(yes|yeah|yep|yup|ok(?:ay)?|sure|do it|please|go ahead|y|yes please)\W*$/.test(l0)) return pend.run();
  if (pend && /^(no|nope|nah|cancel|not now|n|no thanks)\W*$/.test(l0)) return { t: 'No problem. 👍' };
  const payload = /^(?:add|create|new|take|idea|dump|brain ?dump|jot|note|remind|done|finish|finished|complete|completed|tick|remember|define|teach|learn)\b/i.test(q);
  const qf = payload ? q : asFix(q), l = qf.toLowerCase().replace(/\s+/g, ' ').trim();
  let m;
  // several tasks in one go
  if ((m = q.match(/^(?:add|create|new)\s+tasks?\s*[:\-]?\s*(.+)/i)) && /[,;\n]|\s+and\s+/.test(m[1])) {
    const parts = m[1].split(/\s*(?:[,;\n]|\band\b)\s*/).map(x => x.trim()).filter(Boolean).slice(0, 12);
    if (parts.length > 1) { parts.forEach(x => { const p = parseQuick(x); state.tasks.push({ id: uid(), title: p.title || x, subject: p.subject || '', priority: p.priority || 'med', due: p.due || '', est: p.est || 0, tags: p.tags || [], notes: '', done: false, doneAt: null, created: Date.now(), focus: 0 }); }); save(); return set('tasks', null, { t: `Added ${asB(parts.length + ' tasks')}:\n${parts.map(x => '• ' + x).join('\n')} ✅`, a: [['Open tasks', 'go:tasks']] }); }
  }
  // teach me something
  if ((m = q.match(/^(?:remember(?: that)?|note that|learn that)\s+(.{2,40}?)\s+(?:is|are|means|=)\s+(.{3,300})$/i)) || (m = q.match(/^define\s+(.{2,40}?)\s+as\s+(.{3,300})$/i))) {
    const term = m[1].trim(), def = m[2].trim().replace(/[.!]+$/, ''), cur = state.glossary.find(g => g.term.toLowerCase() === term.toLowerCase());
    if (cur) cur.def = def; else state.glossary.push({ id: uid(), term: term.replace(/^./, c => c.toUpperCase()), def, tag: '' }); save();
    return set('define', term, { t: `Got it. I’ve saved ${asB(term)} to your Glossary. Ask me “what is ${term}?” anytime. 🧠`, a: [['Glossary', 'go:glossary']] });
  }
  if (!payload && /(revision|study|revise|exam)\s*(plan|schedule|timetable|planner)|plan (my )?(revision|studying|exam)|(prepare|prep|get ready) for (my |the )?\w*\s*exam|help me (revise|study|prepare)/.test(l)) return set('plan', null, asRevPlan(q));
  if (!payload && /(what (should|can|do) i (study|revise|work on)|what to (study|revise)|what.?s (best|good) to study|study now|where (do|should) i start)/.test(l)) return set('study', null, asStudyNow());
  if (!payload && /(make|create|turn|generate|build|convert)\b.*\b(flash ?cards?|deck)\b/.test(l)) {
    const g = state.glossary.length, nl = asNoteLines();
    if (!g && !nl) return { t: 'Add some terms to your Glossary first (or write notes as “term - meaning” lines) and I’ll turn them into flashcards.', a: [['Add a term', 'new-term']] };
    as.pending = { run: asMakeDeck }; return { t: `I can turn ${asB(g + (g === 1 ? ' glossary term' : ' glossary terms'))}${nl ? ' and ' + nl + ' note ' + (nl === 1 ? 'line' : 'lines') : ''} into flashcards. Do it?`, a: [['Yes, make them', 'as-say:yes'], ['No thanks', 'as-say:no']] };
  }
  // follow-ups using the conversation so far
  let r;
  if (!payload) {
  const ctx = as.ctx;
  if (/^(more|another( one)?|one more|next( one)?|again|different one)\W*$/.test(l)) { if (ctx && ctx.kind === 'tip') return set('tip', null, asReplyBase('give me a study tip')); if (ctx && ctx.kind === 'plan') return set('plan', null, asRevPlan('')); return set('tip', null, asReplyBase('give me a study tip')); }
  if (ctx && ctx.kind === 'plan' && /^(why|how come|why that|explain)\??$/.test(l)) return { t: 'I sort by **priority**, then **due date**, so urgent and important work comes first. For exams I split the days into three stages: learn and note, practise questions, then timed past papers. The last day is light so you sleep well.' };
  if ((m = l.match(/^(?:and|what about|how about|also)\s+(.+?)\??$/)) && ctx) {
    if (ctx.kind === 'element' || ctx.kind === 'define') return set(ctx.kind, m[1], asReplyBase('what is ' + m[1]));
    if (ctx.kind === 'exam') { const ex = asFindExam(m[1]); return set('exam', m[1], ex ? { t: `${asB(ex.title)} ${asDays(daysUntil(ex.date))} (${fmtDate(parseYmd(ex.date), { weekday: 'short', day: 'numeric', month: 'short' })}).` } : { t: `I can’t find an exam called “${m[1]}”.` }); }
    if (ctx.kind === 'convert' && ctx.arg) { const u = m[1].replace(/^(?:in|to|into|as)\s+/, ''); if (/^[a-z/°]+$/.test(u)) { const nq = ctx.arg.replace(/\s+(?:to|in|into|as)\s+\S+$/, ' to ' + u), r = asConvert(nq); if (r) return set('convert', nq, { t: r }); } }
  }
  // tools
  if ((r = asSolve(q))) return set('math', null, { t: r });
  if ((r = asConvert(l))) return set('convert', l, { t: r });
  if ((r = asList(l))) return set('math', null, { t: r });
  if ((r = asGeom(l))) return set('math', null, { t: r });
  if ((r = asPercent(l))) return set('math', null, { t: r });
  if ((r = asFormula(l))) return set('formula', null, { t: r });
  if ((r = asUntil(l))) return set('date', null, { t: r });
  if ((r = asFocusStats(l))) return set('stats', null, { t: r });
  if ((r = asSearch(q))) return set('search', null, r);
  }
  // existing skills, using the typo-corrected text
  const rep = asReplyBase(payload ? q : qf);
  const kind = /exam/.test(l) ? 'exam' : /atomic|symbol|neutron|proton/.test(l) || (rep.t && /Atomic number/.test(rep.t)) ? 'element' : /^(what|define|explain|who|tell)/.test(l) ? 'define' : /tip|technique/.test(l) ? 'tip' : /day|plan|task/.test(l) ? 'plan0' : 'misc';
  if (rep.t && rep.t.startsWith('I’m not sure about that one')) {
    const dm = asDidYouMean(l);
    if (dm) { as.pending = { run: () => asReply(dm) }; return { t: `I’m not sure I caught that. Did you mean ${asB('“' + dm + '”')}?`, a: [['Yes', 'as-say:yes'], ['No', 'as-say:no'], ['Help', 'as-ask:99']] }; }
    as.ctx = null; return rep;
  }
  as.ctx = { kind, arg: q };
  return rep;
}
Object.assign(actions, { 'as-say': enc => { let t = ''; try { t = decodeURIComponent(enc); } catch (e) { t = ''; } if (current !== 'assistant') { go('assistant'); setTimeout(() => asSend(t), 250); } else asSend(t); } });

function init() {
  if (MEM_MODE) setTimeout(() => toast({ title: 'Preview mode', msg: 'This view can’t save data, so your changes will be lost when you close it. Open the StudyFlow link in a browser or add it to your home screen to keep your work.', icon: '⚠️', ms: 14000, action: { label: 'Back up', fn: () => openTextBackup() } }), 900);
  if (!state.meta.since) { state.meta.since = Date.now(); save(); }
  if (!state.settings.navV2) { // keep the sidebar tidy: extra pages live under “More” (can be pinned back in Settings → Layout)
    state.settings.navHidden = [...new Set([...(state.settings.navHidden || []), ...EXTRA_PAGES])]; state.settings.navV2 = true; save();
  }
  if (!state.settings.navV3) { state.settings.navHidden = [...new Set([...(state.settings.navHidden || []), 'planner', 'wellbeing', 'sticky'])]; state.settings.navV3 = true; save(); }
  if (!state.settings.navV5) { state.settings.navHidden = [...new Set([...(state.settings.navHidden || []), 'random', 'text', 'maths', 'links', 'mood', 'matrix'])]; state.settings.navV5 = true; save(); }
  if (!state.settings.navV6) { state.settings.navHidden = [...new Set([...(state.settings.navHidden || []), 'level', 'typing', 'tips', 'events', 'routines', 'log'])]; state.settings.navV6 = true; state.settings.widgetHidden = [...new Set([...(state.settings.widgetHidden || []), 'wlevel', 'wevent'])]; save(); }
  if (!state.settings.navV7) { state.settings.navHidden = [...new Set([...(state.settings.navHidden || []), 'reminders', 'sketch', 'subjects', 'review'])]; state.settings.widgetHidden = [...new Set([...(state.settings.widgetHidden || []), 'wremind'])]; state.settings.navV7 = true; save(); }
  startReminders();
  if (!state.settings.navV8) { state.settings.navHidden = [...new Set([...(state.settings.navHidden || []), 'inbox', 'glossary', 'attend', 'target', 'scorecard', 'periodic'])]; state.settings.navV8 = true; save(); }
  if (!state.settings.wgV2) { state.settings.widgetHidden = [...new Set([...(state.settings.widgetHidden || []), 'wscore', 'winbox'])]; state.settings.wgV2 = true; save(); }
  if (!state.settings.lgV2) { state.settings.glass = true; state.settings.lgV2 = true; save(); } // Liquid Glass on by default (can be turned off in Settings → Appearance)
  if (!state.settings.wgV1) { state.settings.widgetHidden = [...new Set([...(state.settings.widgetHidden || []), ...NEW_WIDGETS])]; state.settings.wgV1 = true; save(); }
  if (!state.settings.navV4) { state.settings.navHidden = [...new Set([...(state.settings.navHidden || []), 'projects', 'money', 'convert', 'clock', 'formulas', 'quiz'])]; state.settings.navV4 = true; save(); }
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* ignore */ } // ask the browser not to evict saved data
  rebuildAch(); renderNav(); applyTheme();
  $('#kbdHint').textContent = isMac ? '⌘K' : 'Ctrl K';
  checkAchievements(true);
  timerSetMode('focus');
  updateChrome();
  drawAvatar();
  showFlash();
  const n = location.hash.slice(1);
  mount(VIEWS[n] ? n : (VIEWS[state.settings.startPage] ? state.settings.startPage : 'dashboard'), true);
}
if (KEY) init(); else showAuth(pendingAuthTab());

})();
