'use strict';

// ---------------------------------------------------------------------------
// Иконки (инлайн SVG, stroke-стиль)
// ---------------------------------------------------------------------------

const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/>',
  users: '<circle cx="9" cy="8" r="3.4"/><path d="M2.7 20c.6-3.5 3.2-5.1 6.3-5.1s5.7 1.6 6.3 5.1"/><path d="M16 4.7a3.4 3.4 0 0 1 0 6.6"/><path d="M18.7 20c-.2-2.1-.9-3.8-2-4.9 3 .2 4.9 1.9 5.4 4.9"/>',
  clipboard: '<rect x="5" y="4" width="14" height="17" rx="2.5"/><path d="M9 4V2.8h6V4"/><path d="M9 10.5h6M9 14.5h6M9 18.5h4"/>',
  video: '<rect x="2.5" y="6" width="13" height="12" rx="3"/><path d="m15.5 10.5 6-3.5v10l-6-3.5"/>',
  trophy: '<path d="M8 3.5h8v5a4 4 0 0 1-8 0v-5Z"/><path d="M8 5H4v1.8a4 4 0 0 0 4 4M16 5h4v1.8a4 4 0 0 1-4 4"/><path d="M12 12.5v4.5M8.5 21h7M10 21v-4h4v4"/>',
  history: '<path d="M3.2 12a8.8 8.8 0 1 0 2.9-6.5"/><path d="M3 4v5h5"/><path d="M12 8v4.4l3 1.8"/>',
  check: '<path d="m4 12.5 5 5L20 6.5"/>',
  x: '<path d="M5 5l14 14M19 5 5 19"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  copy: '<rect x="9" y="9" width="11.5" height="11.5" rx="2"/><path d="M5.5 14.5V5.7a2 2 0 0 1 2-2h8.8"/>',
  logout: '<path d="M9 4H5v16h4"/><path d="m16 8 4 4-4 4"/><path d="M20 12H9"/>',
  flame: '<path d="M12 2.8s5.2 5.3 5.2 10a5.2 5.2 0 0 1-10.4 0c0-1.9.9-3.5 2-4.9.2 1.4.9 2.5 1.9 3.1C10.4 8.8 11 5.7 12 2.8Z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.2l3.2 1.9"/>',
  upload: '<path d="M12 16V4"/><path d="m6 10 6-6 6 6"/><path d="M4 20h16"/>',
  play: '<path d="M8 5.2v13.6L20 12 8 5.2Z"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  medal: '<circle cx="12" cy="14.5" r="5.5"/><path d="m8.6 9.5-2.1-6h4l1.5 4 1.5-4h4l-2.1 6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4.2 4-6.2 8-6.2s7.2 2 8 6.2"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13.5" r="3.6"/>',
  alert: '<path d="M12 3 2 21h20L12 3Z"/><path d="M12 9.5v5M12 17.5v.5"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2 6.3"/><path d="M20 4v7h-7"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M8 3v4M16 3v4M3 10.5h18"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>',
  edit: '<path d="M4 20h4L20 8l-4-4L4 16v4Z"/><path d="m13 7 4 4"/>',
  star: '<path d="m12 3 2.7 5.8 6.3.9-4.6 4.4 1.1 6.2L12 17.4l-5.5 2.9 1.1-6.2L3 9.7l6.3-.9L12 3Z"/>',
  activity: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
  pullups: '<path d="M4 4h16"/><path d="M12 20V9"/><path d="m7 13 5-5 5 5"/>',
  squats: '<circle cx="12" cy="4.5" r="2"/><path d="M12 6.5v5"/><path d="m5 21 4.5-6.5 2.5 2.5 2.5-2.5L19 21"/>',
  run: '<circle cx="15.5" cy="4.2" r="2"/><path d="M8 21.5 11.5 15l3.5 2.5 3-6.5-4-2.5-3 3-3-1.5"/>',
  dumbbell: '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 10.5V17M12 7.5v.5"/>',
  gift: '<rect x="3.5" y="8" width="17" height="4" rx="1"/><path d="M5 12v7.5h14V12"/><path d="M12 8v11.5"/><path d="M12 8c-1.8 0-4-.9-4-2.6C8 4 10 4 12 8Zm0 0c1.8 0 4-.9 4-2.6C16 4 14 4 12 8Z"/>',
  trash: '<path d="M4 7h16"/><path d="M9 7V4.5h6V7"/><path d="M6.5 7 7.5 20.5h9L17.5 7"/><path d="M10 11v6M14 11v6"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8.5-8.5"/><path d="m16 7 2.5 2.5M13.5 9.5 16 12"/>',
  wallet: '<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3"/><rect x="4" y="7.5" width="16.5" height="12" rx="2.5"/><circle cx="16.5" cy="13.5" r="1.2" fill="currentColor" stroke="none"/>',
  cart: '<path d="M3 4h2.5l2.2 11h10.6L20 7.5H6.4"/><circle cx="9.5" cy="19.5" r="1.4"/><circle cx="17" cy="19.5" r="1.4"/>',
  sparkles: '<path d="m12 3 1.6 4.6L18 9l-4.4 1.4L12 15l-1.6-4.6L6 9l4.4-1.4L12 3Z"/><path d="m18.5 14 .9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9.9-2.3Z"/><path d="m5.5 15 .7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8Z"/>',
  shield: '<path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.2 7.5 9.5 4.4-1.3 7.5-4.9 7.5-9.5V6L12 3Z"/><path d="m8.5 12 2.4 2.4 4.6-4.8"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5V5M12 19v2.5M2.5 12H5M19 12h2.5M5.2 5.2l1.8 1.8M17 17l1.8 1.8M18.8 5.2 17 7M7 17l-1.8 1.8"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z"/>',
};

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

const EXERCISES = {
  pullups: { label: 'Подтягивания', unit: 'раз', icon: 'pullups' },
  squats: { label: 'Приседания', unit: 'раз', icon: 'squats' },
  run: { label: 'Бег', unit: 'м', icon: 'run' },
};

const NAV_ITEMS = {
  teacher: [
    { key: 'dashboard', label: 'Обзор', icon: 'home' },
    { key: 'team', label: 'Команды', icon: 'users' },
    { key: 'task', label: 'Задание', icon: 'clipboard' },
    { key: 'review', label: 'Проверка', icon: 'video', badge: 'pendingCount' },
    { key: 'shop', label: 'Магазин', icon: 'gift', badge: 'shopPending' },
  ],
  student: [
    { key: 'today', label: 'Сегодня', icon: 'home' },
    { key: 'ranking', label: 'Рейтинг', icon: 'trophy' },
    { key: 'shop', label: 'Магазин', icon: 'gift' },
    { key: 'history', label: 'История', icon: 'history' },
  ],
};

let uploadPreviewUrl = null;
let confirmResolver = null;

// ---------------------------------------------------------------------------
// Светлая и тёмная темы (палитра: Ivory, Deep Crimson, Fern, Toffee, Olive)
// ---------------------------------------------------------------------------

const THEME_KEY = 'dzido-theme';
const THEME_META = { light: '#f2f1e2', dark: '#17120e' };

const Theme = {
  stored() {
    try {
      const value = localStorage.getItem(THEME_KEY);
      return value === 'light' || value === 'dark' ? value : null;
    } catch (err) {
      return null;
    }
  },
  system() {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  },
  current() {
    const attr = document.documentElement.dataset.theme;
    if (attr === 'light' || attr === 'dark') return attr;
    return this.stored() || this.system();
  },
  apply(theme) {
    const next = theme === 'dark' ? 'dark' : 'light';
    const dark = next === 'dark';
    document.documentElement.dataset.theme = next;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_META[next]);
    const label = dark ? 'Светлая тема' : 'Тёмная тема';
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      btn.innerHTML = `${icon(dark ? 'sun' : 'moon')}<span class="theme-toggle__label">${label}</span>`;
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
    });
  },
  sync() {
    this.apply(this.current());
  },
  toggle() {
    const next = this.current() === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(THEME_KEY, next); } catch (err) { /* приватный режим */ }
    this.apply(next);
  },
};

// ---------------------------------------------------------------------------
// Утилиты
// ---------------------------------------------------------------------------

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

function icon(name) {
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

function localISODate(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function shiftISODate(iso, delta) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + delta);
  return localISODate(dt);
}

function fmtDate(iso, opts = {}) {
  if (!iso) return '—';
  const date = String(iso).slice(0, 10);
  const [y, m, d] = date.split('-').map(Number);
  if (!opts.force) {
    const today = localISODate();
    if (date === today) return 'Сегодня';
    if (date === shiftISODate(today, -1)) return 'Вчера';
  }
  const dt = new Date(y, m - 1, d);
  let out = `${d} ${MONTHS[m - 1]}`;
  if (opts.year) out += ` ${y}`;
  if (opts.weekday) out += `, ${WEEKDAYS[dt.getDay()]}`;
  return out;
}

function shortWeekday(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return WEEKDAYS[new Date(y, m - 1, d).getDay()];
}

function fmtTime(datetime) {
  return datetime ? String(datetime).slice(11, 16) : '';
}

function fmtDateTime(datetime) {
  if (!datetime) return '—';
  return `${fmtDate(datetime)} · ${fmtTime(datetime)}`;
}

function fmtNum(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('ru-RU', { maximumFractionDigits: 1 });
}

function plural(n, forms) {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return forms[2];
  if (last > 1 && last < 5) return forms[1];
  if (last === 1) return forms[0];
  return forms[2];
}

function avatar(name, extra = '') {
  const words = String(name || '?').trim().split(/\s+/);
  const initials = ((words[0] || '')[0] || '') + ((words[1] || '')[0] || '');
  const palette = ['#906851', '#526e35', '#9d1b1d', '#855e3e', '#3e5527', '#6f4a3a'];
  let hash = 0;
  for (const ch of String(name || '?')) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
  return `<span class="avatar ${extra}" style="--avatar-bg:${palette[hash % palette.length]}">${esc(initials.toUpperCase() || '?')}</span>`;
}

function exerciseMeta(exercise, fallback = {}) {
  if (EXERCISES[exercise]) return EXERCISES[exercise];
  return {
    label: fallback.label || 'Упражнение',
    unit: fallback.unit || 'раз',
    icon: fallback.icon || 'dumbbell',
  };
}

function taskExercises(task, opts = {}) {
  if (!task) return [];
  let list;
  if (Array.isArray(task.exercises) && task.exercises.length) {
    list = task.exercises;
  } else {
    list = [
      { key: 'pullups', label: 'Подтягивания', unit: 'раз', icon: 'pullups', norm: task.pullups || 0, builtin: true },
      { key: 'squats', label: 'Приседания', unit: 'раз', icon: 'squats', norm: task.squats || 0, builtin: true },
      { key: 'run', label: 'Бег', unit: 'м', icon: 'run', norm: task.run_m || 0, builtin: true },
    ];
  }
  return opts.onlyPositive ? list.filter((ex) => Number(ex.norm) > 0) : list;
}

function normFor(task, exercise) {
  if (!task) return 0;
  if (exercise === 'pullups') return task.pullups || 0;
  if (exercise === 'squats') return task.squats || 0;
  if (exercise === 'run') return task.run_m || 0;
  const found = (task.exercises || []).find((ex) => ex.key === exercise);
  return found ? Number(found.norm) || 0 : 0;
}

function normText(value, exerciseOrUnit) {
  let unit = EXERCISES[exerciseOrUnit] ? EXERCISES[exerciseOrUnit].unit : String(exerciseOrUnit || '');
  let n = Number(value);
  if (unit === 'м' && Number.isFinite(n) && n >= 1000) {
    unit = 'км';
    n /= 1000;
  }
  return `${fmtNum(n)} ${unit}`.trim();
}

function scoreError(value) {
  const raw = String(value ?? '').trim();
  if (raw === '') return 'Поставьте оценку от 1 до 10';
  const n = Number(raw);
  if (!Number.isFinite(n)) return 'Поставьте оценку от 1 до 10';
  if (n < 1) return 'Меньше 1 нельзя';
  if (n > 10) return 'Больше 10 нельзя';
  if (!Number.isInteger(n)) return 'Оценка должна быть целым числом от 1 до 10';
  return '';
}

function statusChip(status, score) {
  if (status === 'approved') {
    return `<span class="chip chip--green">${icon('check')} Зачтено${score ? ` · ${score}/10` : ''}</span>`;
  }
  if (status === 'rejected') {
    return `<span class="chip chip--red">${icon('x')} Отклонено</span>`;
  }
  return `<span class="chip chip--amber">${icon('clock')} На проверке</span>`;
}

// Компактный бейдж ИИ-проверки: используется в карточках ученика и учителя.
function aiBadge(ai, opts = {}) {
  if (!ai || !ai.status) return '';
  let text;
  if (ai.status === 'ok') {
    const conf = ai.confidence != null ? ` · уверенность ${Math.round(ai.confidence * 100)}%` : '';
    text = `ИИ насчитал <strong>${ai.count}</strong>${opts.showConfidence ? conf : ''}`;
  } else if (ai.status === 'failed') {
    text = `ИИ не распознал: ${esc(ai.reason || 'нет полных повторов')}`;
  } else {
    text = `ИИ не считал: ${esc(ai.reason || 'не поддерживается')}`;
  }
  const state = opts.reviewed && ai.reviewed
    ? `<span class="ai-pill__state">${ai.learned ? 'ответ ученика принят · ИИ запомнил' : (ai.corrected ? 'исправлено учителем' : 'подтверждено')}</span>`
    : '';
  return `<span class="ai-pill ai-pill--${esc(ai.status)}">${icon('sparkles')} <span>${text}</span>${state ? ` ${state}` : ''}</span>`;
}

function orderChip(status) {
  if (status === 'fulfilled') return `<span class="chip chip--green">${icon('check')} Выдан</span>`;
  if (status === 'rejected') return `<span class="chip chip--red">${icon('x')} Возврат баллов</span>`;
  return `<span class="chip chip--amber">${icon('clock')} Ждёт выдачи</span>`;
}

// ---------------------------------------------------------------------------
// Тосты, модалки, подтверждения
// ---------------------------------------------------------------------------

function toast(message, type = 'info') {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;
  const el = document.createElement('div');
  const iconName = type === 'error' ? 'alert' : type === 'success' ? 'check' : 'info';
  el.className = `toast toast--${type}`;
  el.innerHTML = `${icon(iconName)}<span class="toast__text">${esc(message)}</span><span class="toast__bar"></span>`;
  stack.appendChild(el);
  setTimeout(() => {
    el.classList.add('is-out');
    setTimeout(() => el.remove(), 320);
  }, 3600);
}

function openModal(html, opts = {}) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" data-action="modal-backdrop">
      <div class="modal ${opts.wide ? 'modal--wide' : ''}" role="dialog" aria-modal="true">${html}</div>
    </div>`;
  document.body.classList.add('no-scroll');
}

function closeModal() {
  if (typeof Student !== 'undefined' && Student && typeof Student.cancelAnalysis === 'function') {
    Student.cancelAnalysis({ silent: true });
  }
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
  document.body.classList.remove('no-scroll');
  if (uploadPreviewUrl) {
    URL.revokeObjectURL(uploadPreviewUrl);
    uploadPreviewUrl = null;
  }
}

function confirmDialog({ title, text, ok = 'Подтвердить', cancel = 'Отмена', danger = false, emoji = '⚠️' }) {
  return new Promise((resolve) => {
    confirmResolver = resolve;
    openModal(`
      <div class="confirm">
        <div class="confirm__emoji">${emoji}</div>
        <h2>${esc(title)}</h2>
        <p class="muted">${esc(text)}</p>
        <div class="confirm__actions">
          <button class="btn btn--soft" data-confirm-cancel>${esc(cancel)}</button>
          <button class="btn ${danger ? 'btn--danger' : 'btn--accent'}" data-confirm-ok>${esc(ok)}</button>
        </div>
      </div>
    `);
    const root = document.getElementById('modal-root');
    root.querySelector('[data-confirm-ok]').addEventListener('click', () => finishConfirm(true));
    root.querySelector('[data-confirm-cancel]').addEventListener('click', () => finishConfirm(false));
  });
}

function finishConfirm(value) {
  const resolve = confirmResolver;
  confirmResolver = null;
  closeModal();
  if (resolve) resolve(value);
}

function cancelConfirm() {
  if (confirmResolver) finishConfirm(false);
  else closeModal();
}

// ---------------------------------------------------------------------------
// Визуальные помощники: прогресс-кольцо, столбики, конфетти, счётчики
// ---------------------------------------------------------------------------

function ring(percent, opts = {}) {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  const r = 52;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - p / 100);
  const size = opts.size || 156;
  return `<div class="ring" style="width:${size}px;height:${size}px">
    <svg viewBox="0 0 120 120" aria-hidden="true">
      <circle class="ring__bg" cx="60" cy="60" r="${r}"></circle>
      <circle class="ring__fg" cx="60" cy="60" r="${r}" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${c.toFixed(1)}" data-target-offset="${offset.toFixed(1)}"></circle>
    </svg>
    <div class="ring__center">
      <strong data-count="${p}" data-suffix="%">${p}%</strong>
      <span>${esc(opts.label || 'нормы')}</span>
    </div>
  </div>`;
}

function bars(items) {
  const max = Math.max(1, ...items.map((i) => Number(i.value) || 0));
  return `<div class="bars">${items.map((i) => {
    const h = Math.max(4, Math.round(((Number(i.value) || 0) / max) * 100));
    return `<div class="bars__item ${i.highlight ? 'is-today' : ''}" title="${esc(i.title || `${i.label}: ${i.value}`)}">
      <span class="bars__count">${i.value ? i.value : ''}</span>
      <div class="bars__track"><span class="bars__fill" style="--h:${h}%"></span></div>
      <span class="bars__label">${esc(i.label)}</span>
    </div>`;
  }).join('')}</div>`;
}

function celebrate(opts = {}) {
  if (typeof window === 'undefined' || !window.requestAnimationFrame) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'confetti-canvas';
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = w;
  canvas.height = h;
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  const colors = ['#9d1b1d', '#526e35', '#906851', '#855e3e', '#cfe0a8', '#fafaeB'];
  const parts = [];
  const n = opts.count || 90;
  const originX = opts.x !== undefined ? opts.x : w / 2;
  const originY = opts.y !== undefined ? opts.y : h * 0.42;
  for (let i = 0; i < n; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 3 + Math.random() * 9;
    parts.push({
      x: originX + (Math.random() - 0.5) * 60,
      y: originY + (Math.random() - 0.5) * 30,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 5,
      size: 5 + Math.random() * 6,
      color: colors[(Math.random() * colors.length) | 0],
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.35,
    });
  }
  const start = performance.now();
  const duration = 1400;
  function tick(now) {
    const t = Math.min(1, (now - start) / duration);
    ctx.clearRect(0, 0, w, h);
    for (const p of parts) {
      p.vy += 0.22;
      p.vx *= 0.99;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
      ctx.restore();
    }
    if (t < 1) requestAnimationFrame(tick);
    else canvas.remove();
  }
  requestAnimationFrame(tick);
}

function animateCounts(root = document) {
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  root.querySelectorAll('[data-count]').forEach((el) => {
    const target = Number(el.dataset.count);
    const decimals = Number(el.dataset.decimals || 0);
    const suffix = el.dataset.suffix || '';
    const format = (v) => `${v.toLocaleString('ru-RU', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${suffix}`;
    if (!Number.isFinite(target) || reduce) {
      el.textContent = format(target);
      return;
    }
    const start = performance.now();
    const duration = 850;
    function tick(now) {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = format(target * eased);
      if (t < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
  root.querySelectorAll('.ring__fg[data-target-offset]').forEach((el) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => { el.style.strokeDashoffset = el.dataset.targetOffset; });
    });
  });
}

function setUploadPreviewUrl(url) {
  if (uploadPreviewUrl) URL.revokeObjectURL(uploadPreviewUrl);
  uploadPreviewUrl = url;
}

function getUploadPreviewUrl() {
  return uploadPreviewUrl;
}

function setBusy(button, busy, label = 'Подождите…') {
  if (!button) return;
  if (busy) {
    button.dataset.label = button.innerHTML;
    button.disabled = true;
    button.innerHTML = `<span class="spinner"></span><span>${esc(label)}</span>`;
  } else {
    button.disabled = false;
    if (button.dataset.label) {
      button.innerHTML = button.dataset.label;
      delete button.dataset.label;
    }
  }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Скопировано', 'success');
  } catch (err) {
    const area = document.createElement('textarea');
    area.value = text;
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
    toast('Скопировано', 'success');
  }
}

function emptyState(title, text, iconName = 'info') {
  return `<div class="empty"><div class="empty__icon">${icon(iconName)}</div><h3>${esc(title)}</h3><p>${esc(text)}</p></div>`;
}

function skeleton(kind = 'page') {
  if (kind === 'auth') {
    return '<div class="boot-screen"><span class="spinner spinner--lg"></span></div>';
  }
  return `<div class="skeleton-page">
    <div class="skel skel--line" style="width:110px"></div>
    <div class="skel skel--line skel--title" style="width:46%"></div>
    <div class="skel skel--hero"></div>
    <div class="skel-grid">
      <div class="skel skel--card"></div>
      <div class="skel skel--card"></div>
      <div class="skel skel--card"></div>
      <div class="skel skel--card"></div>
    </div>
    <div class="skel-grid skel-grid--2">
      <div class="skel skel--tall"></div>
      <div class="skel skel--tall"></div>
    </div>
  </div>`;
}

function statCard({ label, value, count, decimals = 0, suffix = '', hint, icon: iconName = 'activity', tone = '' }) {
  const shown = count !== undefined
    ? `<span data-count="${esc(count)}" data-decimals="${decimals}" data-suffix="${esc(suffix)}">${fmtNum(count)}${esc(suffix)}</span>`
    : value;
  return `<div class="stat ${tone ? `stat--${tone}` : ''}">
    <div class="stat__top"><span class="stat__icon">${icon(iconName)}</span><span class="stat__label">${esc(label)}</span></div>
    <div class="stat__value">${shown}</div>
    ${hint ? `<div class="stat__hint">${esc(hint)}</div>` : ''}
  </div>`;
}

function pageHead({ eyebrow, title, sub, actions = '' }) {
  return `<div class="page-head">
    <div class="page-head__text">
      <div class="eyebrow">${esc(eyebrow)}</div>
      <h1>${esc(title)}</h1>
      ${sub ? `<p class="page-sub">${sub}</p>` : ''}
    </div>
    ${actions ? `<div class="page-head__actions">${actions}</div>` : ''}
  </div>`;
}

// ---------------------------------------------------------------------------
// Оболочка кабинета
// ---------------------------------------------------------------------------

function navItem(item, active, variant) {
  const badgeValue = item.badge ? Number(state[item.badge]) || 0 : 0;
  const badge = badgeValue > 0 ? `<span class="nav-badge">${badgeValue}</span>` : '';
  return `<button class="nav-item nav-item--${variant} ${active === item.key ? 'is-active' : ''}" data-nav="${item.key}">
    <span class="nav-item__icon">${icon(item.icon)}</span>
    <span class="nav-label">${item.label}</span>
    ${badge}
  </button>`;
}

function shell({ content, role, active }) {
  const isTeacher = role === 'teacher';
  const items = NAV_ITEMS[role] || [];
  const user = state.user || { name: 'Гость' };
  const roleLine = isTeacher ? 'Учитель' : 'Ученик';

  return `
    <div class="app-shell">
      <aside class="sidebar">
        <div class="sidebar__glow" aria-hidden="true"></div>
        <div class="brand brand--light">
          <span class="brand-mark">Д</span>
          <span class="brand-word">ДЗЮДО<span class="brand-sub">школа единоборств</span></span>
        </div>
        <nav class="side-nav" aria-label="Разделы">${items.map((item) => navItem(item, active, 'side')).join('')}</nav>
        <button class="theme-toggle theme-toggle--side" type="button" data-action="theme-toggle" data-theme-toggle></button>
        <div class="sidebar-user">
          ${avatar(user.name)}
          <div class="grow">
            <div class="sidebar-user__name">${esc(user.name)}</div>
            <div class="sidebar-user__role">${roleLine}${!isTeacher && user.teamName ? ` · ${esc(user.teamName)}` : ''}</div>
          </div>
          <button class="icon-btn icon-btn--dark" data-action="logout" title="Выйти" aria-label="Выйти">${icon('logout')}</button>
        </div>
      </aside>
      <div class="main-wrap">
        <header class="topbar">
          <div class="brand">
            <span class="brand-mark brand-mark--sm">Д</span>
            <span class="brand-word">ДЗЮДО</span>
          </div>
          <div class="row topbar__right">
            <span class="topbar-user">${esc(String(user.name).split(' ')[0])}</span>
            <button class="icon-btn theme-toggle theme-toggle--icon" type="button" data-action="theme-toggle" data-theme-toggle></button>
            <button class="icon-btn" data-action="logout" title="Выйти" aria-label="Выйти">${icon('logout')}</button>
          </div>
        </header>
        <main class="page page--enter" id="page">${content}</main>
        <nav class="bottom-nav" aria-label="Разделы">${items.map((item) => navItem(item, active, 'bottom')).join('')}</nav>
      </div>
    </div>`;
}

const UI = {
  esc,
  icon,
  localISODate,
  shiftISODate,
  fmtDate,
  shortWeekday,
  fmtTime,
  fmtDateTime,
  fmtNum,
  plural,
  avatar,
  exerciseMeta,
  taskExercises,
  normFor,
  normText,
  scoreError,
  statusChip,
  aiBadge,
  orderChip,
  toast,
  openModal,
  closeModal,
  confirmDialog,
  cancelConfirm,
  finishConfirm,
  ring,
  bars,
  celebrate,
  animateCounts,
  setUploadPreviewUrl,
  getUploadPreviewUrl,
  setBusy,
  copyText,
  emptyState,
  skeleton,
  statCard,
  pageHead,
  shell,
  Theme,
};

const { esc: escHtml } = UI;
