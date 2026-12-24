'use strict';

const express = require('express');
const multer = require('multer');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const {
  db, TEACHER_INVITE_CODE, hashPassword, verifyPassword,
  localDateISO, localDateTime, addDays, randomCode,
} = require('./db');
const RepCounter = require('./public/js/rep-counter.js');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------------------------------------------------------------------------
// Вспомогательные функции
// ---------------------------------------------------------------------------

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > -1) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function setSessionCookie(res, token) {
  res.setHeader('Set-Cookie',
    `dzido_session=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`);
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', 'dzido_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
}

function currentUser(req) {
  const token = parseCookies(req).dzido_session;
  if (!token) return null;
  return db.prepare(`
    SELECT u.id, u.role, u.name, u.email, u.team_name, u.team_code, u.teacher_id, u.team_id,
           u.height_cm, u.weight_kg
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ?
  `).get(token) || null;
}

function requireAuth(req, res, next) {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Нужно войти в аккаунт' });
  req.user = user;
  return next();
}

function requireTeacher(req, res, next) {
  if (req.user.role !== 'teacher') return res.status(403).json({ error: 'Доступно только учителю' });
  return next();
}

function requireStudent(req, res, next) {
  if (req.user.role !== 'student') return res.status(403).json({ error: 'Доступно только ученику' });
  if (!req.user.teacher_id || !req.user.team_id) return res.status(409).json({ error: 'Вы не в команде. Вступите по коду команды.' });
  return next();
}

function createSession(userId, res) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)')
    .run(token, userId, localDateTime());
  setSessionCookie(res, token);
}

function publicUser(user) {
  const out = {
    id: user.id,
    role: user.role,
    name: user.name,
    email: user.email,
    teacherId: user.teacher_id,
    heightCm: user.height_cm != null ? user.height_cm : null,
    weightKg: user.weight_kg != null ? user.weight_kg : null,
  };
  if (user.role === 'teacher') {
    const teams = getTeams(user.id);
    out.teams = teams.map(({ id, name, code, studentCount }) => ({ id, name, code, studentCount }));
    out.teamName = teams[0] ? teams[0].name : null;
    out.teamCode = teams[0] ? teams[0].code : null;
  } else {
    out.teamId = user.team_id || null;
    const info = user.team_id
      ? db.prepare(`
          SELECT t.name AS team_name, u.name AS teacher_name
          FROM teams t JOIN users u ON u.id = t.teacher_id
          WHERE t.id = ?
        `).get(user.team_id)
      : null;
    out.teacherName = info ? info.teacher_name : null;
    out.teamName = info ? info.team_name : null;
  }
  return out;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanText(value, max = 500) {
  return String(value ?? '').trim().slice(0, max);
}

function toNumber(value, fallback = 0) {
  const n = Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : fallback;
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function calcStreak(approvedDates) {
  const today = localDateISO();
  let cursor = approvedDates.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (approvedDates.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

function getTeams(teacherId) {
  return db.prepare(`
    SELECT t.id, t.name, t.code, t.created_at,
      (SELECT COUNT(*) FROM users u WHERE u.role = 'student' AND u.team_id = t.id) AS student_count
    FROM teams t WHERE t.teacher_id = ?
    ORDER BY t.id
  `).all(teacherId).map((row) => ({
    id: row.id,
    name: row.name,
    code: row.code,
    createdAt: row.created_at,
    studentCount: row.student_count,
  }));
}

function normalizeTeamCode(value) {
  return cleanText(value, 20).toUpperCase().replace(/\s+/g, '-');
}

function teamCodeTaken(code, exceptTeamId = null) {
  const row = exceptTeamId
    ? db.prepare('SELECT id FROM teams WHERE UPPER(code) = UPPER(?) AND id != ?').get(code, exceptTeamId)
    : db.prepare('SELECT id FROM teams WHERE UPPER(code) = UPPER(?)').get(code);
  return Boolean(row);
}

function generateTeamCode() {
  let code;
  do { code = randomCode(); } while (teamCodeTaken(code));
  return code;
}

function getTeamStudents(teacherId, teamId = null) {
  if (teamId) {
    return db.prepare(`
      SELECT id, name, email, created_at, team_id, height_cm, weight_kg
      FROM users WHERE role = 'student' AND teacher_id = ? AND team_id = ?
      ORDER BY name
    `).all(teacherId, teamId);
  }
  return db.prepare(`
    SELECT id, name, email, created_at, team_id, height_cm, weight_kg
    FROM users WHERE role = 'student' AND teacher_id = ?
    ORDER BY name
  `).all(teacherId);
}

function getSpentByStudent(teacherId, teamId = null) {
  const rows = teamId
    ? db.prepare(`
        SELECT p.student_id, p.price
        FROM purchases p JOIN users u ON u.id = p.student_id
        WHERE u.teacher_id = ? AND u.team_id = ? AND p.status != 'rejected'
      `).all(teacherId, teamId)
    : db.prepare(`
        SELECT p.student_id, p.price
        FROM purchases p JOIN users u ON u.id = p.student_id
        WHERE u.teacher_id = ? AND p.status != 'rejected'
      `).all(teacherId);
  const spent = new Map();
  for (const row of rows) spent.set(row.student_id, (spent.get(row.student_id) || 0) + row.price);
  return spent;
}

function getStudentBalance(studentId) {
  const student = db.prepare("SELECT id, teacher_id, team_id FROM users WHERE id = ? AND role = 'student'").get(studentId);
  if (!student || !student.teacher_id) return { earned: 0, spent: 0, balance: 0 };
  const stats = getTeamStats(student.teacher_id, student.team_id).find((s) => s.id === studentId);
  if (!stats) return { earned: 0, spent: 0, balance: 0 };
  return { earned: stats.points, spent: stats.spent, balance: stats.balance };
}

function getTeamStats(teacherId, teamId = null) {
  const students = getTeamStudents(teacherId, teamId);
  const subs = teamId
    ? db.prepare(`
        SELECT s.student_id, s.status, s.score, s.created_at
        FROM submissions s JOIN users u ON u.id = s.student_id
        WHERE u.teacher_id = ? AND u.team_id = ?
      `).all(teacherId, teamId)
    : db.prepare(`
        SELECT s.student_id, s.status, s.score, s.created_at
        FROM submissions s JOIN users u ON u.id = s.student_id
        WHERE u.teacher_id = ?
      `).all(teacherId);
  const spentByStudent = getSpentByStudent(teacherId, teamId);

  const byStudent = new Map();
  for (const sub of subs) {
    if (!byStudent.has(sub.student_id)) byStudent.set(sub.student_id, []);
    byStudent.get(sub.student_id).push(sub);
  }

  const cutoff = addDays(localDateISO(), -29);

  return students.map((student) => {
    const list = byStudent.get(student.id) || [];
    const approved = list.filter((s) => s.status === 'approved');
    const approvedDates = new Set(approved.map((s) => s.created_at.slice(0, 10)));
    const streak = calcStreak(approvedDates);
    const points = approved.reduce((sum, s) => sum + (s.score || 0), 0) + streak * 10;
    const recent = list.filter((s) => s.created_at.slice(0, 10) >= cutoff);
    const activeDates = new Set(recent.map((s) => s.created_at.slice(0, 10)));
    const avgScore = approved.length
      ? approved.reduce((sum, s) => sum + (s.score || 0), 0) / approved.length
      : 0;
    const lastActivity = list.reduce((max, s) => (s.created_at > max ? s.created_at : max), '');
    const spent = spentByStudent.get(student.id) || 0;

    return {
      id: student.id,
      name: student.name,
      email: student.email,
      createdAt: student.created_at,
      teamId: student.team_id,
      heightCm: student.height_cm != null ? student.height_cm : null,
      weightKg: student.weight_kg != null ? student.weight_kg : null,
      points,
      spent,
      balance: Math.max(0, points - spent),
      streak,
      avgScore: round1(avgScore),
      submissions30: recent.length,
      activeDays30: activeDates.size,
      approvedCount: approved.length,
      pendingCount: list.filter((s) => s.status === 'pending').length,
      lastActivity: lastActivity || null,
    };
  }).sort((a, b) => b.points - a.points || b.avgScore - a.avgScore || a.name.localeCompare(b.name))
    .map((s, i) => ({ ...s, rank: i + 1 }));
}

const BUILTIN_EXERCISES = {
  pullups: { label: 'Подтягивания', unit: 'раз', icon: 'pullups' },
  squats: { label: 'Приседания', unit: 'раз', icon: 'squats' },
  run: { label: 'Бег', unit: 'м', icon: 'run' },
};

const MAX_CUSTOM_EXERCISES = 12;

// Профиль ИИ для своего упражнения: самое выраженное движение из видео-эталона
// учителя и усреднённая форма одного повтора. Проверяем форму на сервере,
// чтобы в базу и ученикам не попал мусор.
const REF_PROFILE_CHANNELS = new Set([
  'knee', 'elbow', 'hip', 'shoulder', 'hipHeight', 'torsoRaise', 'spread', 'armRaise', 'bounce',
]);
const REF_PROFILE_TEMPLATE_LEN = 32;
const REF_SERIES_MAX_POINTS = 360;
const REF_SCAN_DEFAULTS = {
  lowFrac: 0.32, highFrac: 0.68, minPhaseMs: 70, minIntervalMs: 220, endPartial: 0.6,
};

function roundTo(n, digits = 2) {
  const k = 10 ** digits;
  return Math.round(n * k) / k;
}

function clampNum(value, min, max, def) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def;
}

// Чувствительность детектора: доли диапазона для нижнего/верхнего порогов и
// минимальные длительности фаз. Подбирается под видео-эталон и число учителя.
function parseRefScan(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  let lowFrac = clampNum(value.lowFrac, 0.02, 0.48, REF_SCAN_DEFAULTS.lowFrac);
  let highFrac = clampNum(value.highFrac, 0.52, 0.98, REF_SCAN_DEFAULTS.highFrac);
  if (!(highFrac > lowFrac + 0.04)) {
    lowFrac = REF_SCAN_DEFAULTS.lowFrac;
    highFrac = REF_SCAN_DEFAULTS.highFrac;
  }
  return {
    lowFrac: roundTo(lowFrac, 3),
    highFrac: roundTo(highFrac, 3),
    minPhaseMs: Math.round(clampNum(value.minPhaseMs, 20, 500, REF_SCAN_DEFAULTS.minPhaseMs)),
    minIntervalMs: Math.round(clampNum(value.minIntervalMs, 100, 2000, REF_SCAN_DEFAULTS.minIntervalMs)),
    endPartial: roundTo(clampNum(value.endPartial, 0.3, 0.95, REF_SCAN_DEFAULTS.endPartial), 2),
  };
}

// Компактный сигнал эталона (сглаженные каналы движения), по которому сервер
// пересобирает детектор, если учитель исправил число повторов.
function parseRefSeries(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (!Array.isArray(value.timesMs) || value.timesMs.length < 2) return null;
  const n = value.timesMs.length;
  if (n > REF_SERIES_MAX_POINTS) return null;
  const times = value.timesMs.map(Number);
  if (!times.every(Number.isFinite)) return null;
  for (let i = 1; i < n; i += 1) {
    if (!(times[i] > times[i - 1])) return null;
  }
  if (!value.channels || typeof value.channels !== 'object' || Array.isArray(value.channels)) return null;
  const channels = {};
  for (const key of Object.keys(value.channels)) {
    if (!REF_PROFILE_CHANNELS.has(key)) continue;
    const raw = value.channels[key];
    const arr = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.values) ? raw.values : null);
    if (!arr || arr.length !== n) continue;
    const values = [];
    let valid = 0;
    let ok = true;
    for (const v of arr) {
      if (v === null || v === undefined || v === '') {
        values.push(null);
        continue;
      }
      const num = Number(v);
      if (!Number.isFinite(num)) { ok = false; break; }
      values.push(roundTo(num, 3));
      valid += 1;
    }
    if (!ok || valid < 2) continue;
    const rawCov = !Array.isArray(raw) && raw ? Number(raw.coverage) : NaN;
    const coverage = Number.isFinite(rawCov)
      ? roundTo(clampNum(rawCov, 0, 1, 0), 2)
      : roundTo(valid / n, 2);
    channels[key] = { values, coverage };
  }
  if (!Object.keys(channels).length) return null;
  return { v: 1, timesMs: times.map((t) => roundTo(t, 2)), channels };
}

function parseRefCalibrated(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return {
    target: Math.round(clampNum(value.target, 0, 9999, 0)),
    achieved: Math.round(clampNum(value.achieved, 0, 9999, 0)),
    exact: Boolean(value.exact),
    credible: Boolean(value.credible),
  };
}

function parseRefProfile(value) {
  if (!value) return null;
  let obj = value;
  if (typeof value === 'string') {
    try { obj = JSON.parse(value); } catch (err) { return null; }
  }
  if (!obj || typeof obj !== 'object') return null;
  const channel = cleanText(obj.channel, 24);
  if (!REF_PROFILE_CHANNELS.has(channel)) return null;
  if (!Array.isArray(obj.template) || obj.template.length !== REF_PROFILE_TEMPLATE_LEN) return null;
  const template = obj.template.map(Number);
  if (!template.every((v) => Number.isFinite(v) && v >= -1 && v <= 2)) return null;
  if (!Array.isArray(obj.range) || obj.range.length !== 2) return null;
  const range = obj.range.map(Number);
  if (!range.every(Number.isFinite) || !(range[1] > range[0])) return null;
  const num = (v, min, max, def) => clampNum(v, min, max, def);
  const reps = Math.round(num(obj.reps, 0, 9999, 0));
  // aiReps — сколько повторов насчитал ИИ в видео-эталоне; reps — итоговое
  // число, которое указал учитель (по умолчанию совпадает с aiReps).
  const aiReps = Math.round(num(obj.aiReps, 0, 9999, reps));
  const hasDir = obj.dir === 'high' || obj.dir === 'low';
  if (obj.dir != null && !hasDir) return null;
  let scan = null;
  if (obj.scan != null) {
    scan = parseRefScan(obj.scan);
    if (!scan) return null;
  }
  // Старый профиль (без dir/scan) остаётся рабочим: новые поля просто
  // добавляем, если они есть. refSeries — необязательный, при поломке
  // отбрасываем его, чтобы профиль не потерялся целиком.
  const refSeries = obj.refSeries != null ? parseRefSeries(obj.refSeries) : null;
  const calibrated = obj.calibrated != null ? parseRefCalibrated(obj.calibrated) : null;
  // Принятые учителем выполнения учеников: компактный сигнал позы + число,
  // которое учитель зачёл. Битые примеры пропускаем поштучно, чтобы профиль
  // не терялся целиком; старые профили без learned остаются рабочими.
  let learned = null;
  if (Array.isArray(obj.learned) && obj.learned.length) {
    const list = [];
    for (const item of obj.learned.slice(-16)) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const lreps = Number(item.reps);
      if (!Number.isInteger(lreps) || lreps < 0 || lreps > 9999) continue;
      const lseries = parseRefSeries(item.series);
      if (!lseries) continue;
      list.push({ reps: lreps, series: lseries });
    }
    if (list.length) learned = list;
  }
  const channelLabel = cleanText(obj.channelLabel, 60);
  const thresholdNum = Number(obj.threshold);
  const profile = {
    v: 1,
    channel,
    range: [roundTo(range[0], 2), roundTo(range[1], 2)],
    template: template.map((v) => roundTo(v, 3)),
    reps,
    aiReps,
    confidence: roundTo(num(obj.confidence, 0, 1, 0.5), 2),
    samples: Math.round(num(obj.samples, 0, 100000, 0)),
    durationMs: Math.round(num(obj.durationMs, 0, 3600000, 0)),
    coverage: roundTo(num(obj.coverage, 0, 1, 0), 2),
  };
  if (channelLabel) profile.channelLabel = channelLabel;
  if (Number.isFinite(thresholdNum) && thresholdNum > 0) profile.threshold = roundTo(thresholdNum, 2);
  if (hasDir) profile.dir = obj.dir;
  if (scan) profile.scan = scan;
  if (refSeries) profile.refSeries = refSeries;
  if (calibrated) profile.calibrated = calibrated;
  if (learned) profile.learned = learned;
  if (!RepCounter.isValidReferenceProfile(profile)) return null;
  return profile;
}

// Безопасная пересборка профиля: ошибки алгоритма не должны ломать
// сохранение задания — в худшем случае число учителя просто обновится.
function tryRecalibrateRefProfile(profile, reps) {
  if (!profile || typeof RepCounter.recalibrateReferenceProfile !== 'function') return null;
  try {
    const calibrated = RepCounter.recalibrateReferenceProfile(profile, reps);
    if (!calibrated) return null;
    return parseRefProfile(calibrated) || null;
  } catch (err) {
    return null;
  }
}

// Учитель сам пишет, сколько повторов/подходов было в видео-эталоне:
// подменяем reps в профиле, сохраняя исходное число ИИ в aiReps. Если ИИ
// ошибся, детектор пересобирается под число учителя (чувствительность и,
// при необходимости, канал), чтобы ученики считались так же правильно.
function withTeacherRefReps(value, reps) {
  const profile = parseRefProfile(value);
  if (!profile || !Number.isInteger(reps) || reps < 0 || reps > 9999) return null;
  if (profile.reps === reps) return profile;
  const recalibrated = tryRecalibrateRefProfile(profile, reps);
  if (recalibrated) return { ...recalibrated, reps, aiReps: profile.aiReps };
  return { ...profile, reps };
}

function refFileExists(filename) {
  return Boolean(filename && fs.existsSync(path.join(UPLOAD_DIR, path.basename(filename))));
}

function removeUploadFile(filename) {
  if (!filename) return;
  fs.unlink(path.join(UPLOAD_DIR, path.basename(filename)), () => {});
}

function getTaskExercises(task) {
  if (!task) return [];
  const list = [
    { key: 'pullups', label: 'Подтягивания', unit: 'раз', icon: 'pullups', norm: task.pullups || 0, builtin: true, aiEnabled: true },
    { key: 'squats', label: 'Приседания', unit: 'раз', icon: 'squats', norm: task.squats || 0, builtin: true, aiEnabled: true },
    { key: 'run', label: 'Бег', unit: 'м', icon: 'run', norm: task.run_m || 0, builtin: true, aiEnabled: true },
  ];
  if (!task.id) return list;
  const custom = db.prepare('SELECT * FROM task_exercises WHERE task_id = ? ORDER BY sort, id').all(task.id);
  for (const row of custom) {
    const aiEnabled = row.ai_enabled === undefined || row.ai_enabled === null ? true : Boolean(row.ai_enabled);
    const hasRefVideo = refFileExists(row.ref_video);
    const aiProfile = hasRefVideo ? parseRefProfile(row.ai_profile) : null;
    // Компактные сигналы эталона и принятых работ учеников нужны только
    // серверу для пересборки/дообучения детектора — ученикам и в списки
    // заданий их не шлём.
    if (aiProfile && aiProfile.refSeries) delete aiProfile.refSeries;
    if (aiProfile && aiProfile.learned) delete aiProfile.learned;
    list.push({
      key: `custom:${row.id}`,
      id: row.id,
      label: row.name,
      unit: row.unit || 'раз',
      icon: row.icon || 'dumbbell',
      norm: row.norm,
      builtin: false,
      aiEnabled,
      hasRefVideo,
      aiProfile,
      aiReady: Boolean(aiEnabled && hasRefVideo && aiProfile),
      refVideoUrl: hasRefVideo ? `/api/task-exercises/${row.id}/reference-video` : null,
    });
  }
  return list;
}

function referenceVideoUrlForExercise(exercise) {
  const match = /^custom:(\d+)$/.exec(String(exercise || ''));
  if (!match) return null;
  const row = db.prepare('SELECT ref_video FROM task_exercises WHERE id = ?').get(Number(match[1]));
  if (!row || !refFileExists(row.ref_video)) return null;
  return `/api/task-exercises/${Number(match[1])}/reference-video`;
}

function withExercises(task) {
  if (!task) return null;
  return { ...task, exercises: getTaskExercises(task) };
}

function exerciseNorm(task, exercise) {
  if (!task) return 0;
  if (exercise === 'pullups') return task.pullups || 0;
  if (exercise === 'squats') return task.squats || 0;
  if (exercise === 'run') return task.run_m || 0;
  const match = /^custom:(\d+)$/.exec(String(exercise || ''));
  if (!match || !task.id) return 0;
  const row = db.prepare('SELECT norm FROM task_exercises WHERE id = ? AND task_id = ?').get(Number(match[1]), task.id);
  return row ? row.norm : 0;
}

function guessExerciseIcon(name, unit) {
  const text = `${name} ${unit}`.toLowerCase();
  if (/бег|кросс|пробеж|км|метр/.test(text)) return 'run';
  if (/подтяг|турник/.test(text)) return 'pullups';
  if (/присед/.test(text)) return 'squats';
  if (/планк|секунд|удерж|сек\b|минут|мин\b/.test(text)) return 'clock';
  if (/растяж|шпагат|наклон|йог/.test(text)) return 'activity';
  return 'dumbbell';
}

function readCustomExercises(input) {
  if (input === undefined) return { list: null };
  if (!Array.isArray(input)) return { error: 'Некорректный список упражнений' };
  if (input.length > MAX_CUSTOM_EXERCISES) {
    return { error: `Своих упражнений может быть не больше ${MAX_CUSTOM_EXERCISES}` };
  }
  const list = [];
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const name = cleanText(raw.name, 60);
    const unit = cleanText(raw.unit, 20) || 'раз';
    const rawNorm = toNumber(raw.norm);
    const norm = Math.max(0, Math.min(999999, Math.round(rawNorm)));
    if (name.length < 2) return { error: 'Название упражнения — минимум 2 символа' };
    if (!Number.isFinite(rawNorm) || norm <= 0) return { error: `Укажите норму для упражнения «${name}»` };
    const rawId = Number(raw.id);
    const id = Number.isInteger(rawId) && rawId > 0 ? rawId : null;
    const icon = cleanText(raw.icon, 20) || guessExerciseIcon(name, unit);
    // ИИ-подсчёт: по видео-эталону (true) или ручная проверка (false).
    const aiEnabled = !(raw.aiEnabled === false || raw.aiEnabled === 'false' || raw.aiEnabled === 0 || raw.aiEnabled === '0');
    const rawCopy = Number(raw.copyFromId);
    const copyFromId = Number.isInteger(rawCopy) && rawCopy > 0 ? rawCopy : null;
    // Сколько повторов/подходов было в видео-эталоне (вводит учитель).
    let refReps = null;
    if (raw.refReps !== undefined && raw.refReps !== null && raw.refReps !== '') {
      const n = Number(raw.refReps);
      if (!Number.isInteger(n) || n < 0 || n > 9999) {
        return { error: `Укажите целое число повторов/подходов в видео-эталоне для «${name}» (от 0 до 9999)` };
      }
      refReps = n;
    }
    list.push({ id, name, unit, norm, icon, aiEnabled, copyFromId, refReps });
  }
  return { list };
}

function submissionExerciseMeta(row, task = null) {
  const builtin = BUILTIN_EXERCISES[row.exercise];
  if (builtin) {
    const norm = row.exercise_norm != null ? row.exercise_norm : exerciseNorm(task, row.exercise);
    return {
      exercise_label: builtin.label,
      exercise_unit: builtin.unit,
      exercise_icon: builtin.icon,
      exercise_norm: norm,
    };
  }
  return {
    exercise_label: row.exercise_name || 'Упражнение',
    exercise_unit: row.exercise_unit || 'раз',
    exercise_icon: row.exercise_icon || 'dumbbell',
    exercise_norm: row.exercise_norm != null ? row.exercise_norm : exerciseNorm(task, row.exercise),
  };
}

// ---------------------------------------------------------------------------
// ИИ-проверка видео: браузер считает повторы, сервер хранит результат как
// непроверенные метаданные. Итоговое число и оценку всегда подтверждает учитель.
// ---------------------------------------------------------------------------

const AI_STATUSES = new Set(['ok', 'failed', 'skipped']);
// 'reference' — подсчёт по видео-эталону учителя для своего упражнения.
const AI_EXERCISES = new Set(['squats', 'pushups', 'pullups', 'jumps', 'jumping_jacks', 'situps', 'reference']);

function parseAiWarnings(value) {
  let list = value;
  if (typeof value === 'string') {
    try { list = JSON.parse(value); } catch (err) { list = []; }
  }
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => cleanText(item, 200))
    .filter(Boolean)
    .slice(0, 8);
}

function submissionAiFromRow(row) {
  if (!row || !row.ai_status) return null;
  return {
    status: row.ai_status,
    exercise: row.ai_exercise || null,
    count: row.ai_count != null ? Number(row.ai_count) : null,
    confidence: row.ai_confidence != null ? Number(row.ai_confidence) : null,
    reason: row.ai_reason || null,
    warnings: parseAiWarnings(row.ai_warnings),
    model: row.ai_model || null,
    durationMs: row.ai_duration_ms != null ? Number(row.ai_duration_ms) : null,
    analyzedAt: row.ai_analyzed_at || null,
    reviewed: Boolean(row.ai_reviewed),
    corrected: Boolean(row.ai_corrected),
    learned: Boolean(row.ai_learned),
  };
}

function withoutAiColumns(row) {
  const {
    ai_status, ai_exercise, ai_count, ai_confidence, ai_reason, ai_warnings,
    ai_model, ai_duration_ms, ai_analyzed_at, ai_reviewed, ai_corrected,
    ai_learned, ai_series,
    ...rest
  } = row;
  return rest;
}

const AI_COLUMNS_SQL = 'ai_status, ai_exercise, ai_count, ai_confidence, ai_reason, ai_warnings, ai_model, ai_duration_ms, ai_analyzed_at, ai_reviewed, ai_corrected, ai_learned';

function readAiMeta(body) {
  const status = cleanText(body.aiStatus, 16).toLowerCase();
  if (!status) return { meta: null };
  if (!AI_STATUSES.has(status)) return { error: 'Некорректный статус ИИ-проверки' };

  const rawExercise = cleanText(body.aiExercise, 32).toLowerCase();
  if (rawExercise && !AI_EXERCISES.has(rawExercise)) return { error: 'Неизвестный тип упражнения для ИИ-проверки' };
  const exercise = rawExercise || null;

  let count = null;
  const rawCount = body.aiCount;
  if (rawCount !== undefined && rawCount !== null && String(rawCount).trim() !== '') {
    const num = Number(rawCount);
    if (!Number.isFinite(num) || num < 0 || num > 100000 || Math.round(num) !== num) {
      return { error: 'ИИ передал некорректное число повторов' };
    }
    count = num;
  }
  if (status === 'ok') {
    if (!exercise) return { error: 'ИИ не указал упражнение' };
    if (count == null) return { error: 'ИИ не передал число повторов' };
  }

  let confidence = null;
  if (body.aiConfidence !== undefined && body.aiConfidence !== null && String(body.aiConfidence).trim() !== '') {
    const num = Number(body.aiConfidence);
    if (Number.isFinite(num)) confidence = Math.round(Math.max(0, Math.min(1, num)) * 100) / 100;
  }

  let durationMs = null;
  if (body.aiDurationMs !== undefined && body.aiDurationMs !== null && String(body.aiDurationMs).trim() !== '') {
    const num = Number(body.aiDurationMs);
    if (Number.isFinite(num)) durationMs = Math.max(0, Math.min(3600000, Math.round(num)));
  }

  const rawModel = cleanText(body.aiModel, 64);
  const model = /^[a-z0-9._-]+$/i.test(rawModel) ? rawModel : 'pose_landmarker_lite';
  const reason = cleanText(body.aiReason, 200) || (status === 'skipped' ? 'ИИ-анализ не выполнялся' : null);
  const warnings = parseAiWarnings(body.aiWarnings);

  return {
    meta: {
      status,
      exercise,
      count: status === 'skipped' ? null : (count != null ? count : 0),
      confidence,
      reason,
      warnings,
      model,
      durationMs,
    },
  };
}

// Компактный сигнал позы видео ученика (для дообучения по решению учителя).
// Приходит необязательным полем multipart-формы; битый или слишком большой
// сигнал отклоняем, чтобы не тащить мусор в базу.
function readAiSeries(body) {
  const raw = body && body.aiSeries;
  if (raw === undefined || raw === null || String(raw).trim() === '') return { series: null };
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch (err) {
      return { error: 'ИИ передал некорректный сигнал позы' };
    }
  }
  const series = parseRefSeries(obj);
  if (!series) return { error: 'ИИ передал некорректный сигнал позы' };
  return { series };
}

// ---------------------------------------------------------------------------
// Загрузка видео
// ---------------------------------------------------------------------------

const ALLOWED_EXT = new Set(['.mp4', '.webm', '.mov', '.m4v', '.avi', '.mkv', '.3gp', '.ogv']);

const storage = multer.diskStorage({
  destination: UPLOAD_DIR,
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || '.mp4';
    cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 300 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (file.mimetype.startsWith('video/') || ALLOWED_EXT.has(ext)) return cb(null, true);
    return cb(new Error('Можно загружать только видеофайлы'));
  },
});

function handleUpload(req, res, next) {
  upload.single('video')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    return next();
  });
}

function removeUploaded(file) {
  if (!file) return;
  fs.unlink(file.path, () => {});
}

// ---------------------------------------------------------------------------
// Авторизация
// ---------------------------------------------------------------------------

app.get('/api/meta', (req, res) => {
  res.json({ teacherInviteCode: TEACHER_INVITE_CODE, prototype: true });
});

app.get('/api/me', (req, res) => {
  const user = currentUser(req);
  res.json({ user: user ? publicUser(user) : null });
});

app.post('/api/login', (req, res) => {
  const email = cleanText(req.body.email, 120).toLowerCase();
  const password = String(req.body.password ?? '');
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Неверный email или пароль' });
  }
  createSession(user.id, res);
  return res.json({ user: publicUser(user) });
});

app.post('/api/logout', (req, res) => {
  const token = parseCookies(req).dzido_session;
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.post('/api/register/teacher', (req, res) => {
  const name = cleanText(req.body.name, 80);
  const email = cleanText(req.body.email, 120).toLowerCase();
  const password = String(req.body.password ?? '');
  const teamName = cleanText(req.body.teamName, 80);
  const inviteCode = cleanText(req.body.inviteCode, 40).toUpperCase();

  if (name.length < 2) return res.status(400).json({ error: 'Укажите имя' });
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Некорректный email' });
  if (password.length < 6) return res.status(400).json({ error: 'Пароль должен быть не короче 6 символов' });
  if (teamName.length < 2) return res.status(400).json({ error: 'Укажите название команды' });
  if (inviteCode !== TEACHER_INVITE_CODE.toUpperCase()) {
    return res.status(403).json({ error: 'Неверный код приглашения школы' });
  }
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
    return res.status(409).json({ error: 'Аккаунт с таким email уже существует' });
  }

  const now = localDateTime();
  const result = db.prepare(`
    INSERT INTO users (role, name, email, password_hash, team_name, team_code, teacher_id, created_at)
    VALUES ('teacher', ?, ?, ?, NULL, NULL, NULL, ?)
  `).run(name, email, hashPassword(password), now);
  const teacherId = Number(result.lastInsertRowid);
  db.prepare('INSERT INTO teams (teacher_id, name, code, created_at) VALUES (?, ?, ?, ?)')
    .run(teacherId, teamName, generateTeamCode(), now);

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(teacherId);
  createSession(user.id, res);
  return res.status(201).json({ user: publicUser(user) });
});

app.post('/api/register/student', (req, res) => {
  const name = cleanText(req.body.name, 80);
  const email = cleanText(req.body.email, 120).toLowerCase();
  const password = String(req.body.password ?? '');
  const teamCode = cleanText(req.body.teamCode, 40).toUpperCase();

  if (name.length < 2) return res.status(400).json({ error: 'Укажите имя' });
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Некорректный email' });
  if (password.length < 6) return res.status(400).json({ error: 'Пароль должен быть не короче 6 символов' });

  const rawHeight = String(req.body.heightCm ?? '').trim() === '' ? NaN : toNumber(req.body.heightCm, NaN);
  const rawWeight = String(req.body.weightKg ?? '').trim() === '' ? NaN : toNumber(req.body.weightKg, NaN);
  if (!Number.isFinite(rawHeight)) return res.status(400).json({ error: 'Укажите рост в сантиметрах' });
  if (rawHeight < 50 || rawHeight > 250) return res.status(400).json({ error: 'Рост должен быть от 50 до 250 см' });
  if (!Number.isFinite(rawWeight)) return res.status(400).json({ error: 'Укажите вес в килограммах' });
  if (rawWeight < 20 || rawWeight > 300) return res.status(400).json({ error: 'Вес должен быть от 20 до 300 кг' });
  const heightCm = Math.round(rawHeight);
  const weightKg = Math.round(rawWeight * 10) / 10;

  const team = db.prepare('SELECT * FROM teams WHERE UPPER(code) = ?').get(teamCode);
  if (!team) return res.status(404).json({ error: 'Команда с таким кодом не найдена' });
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
    return res.status(409).json({ error: 'Аккаунт с таким email уже существует' });
  }

  const result = db.prepare(`
    INSERT INTO users (role, name, email, password_hash, team_name, team_code, teacher_id, team_id,
      height_cm, weight_kg, created_at)
    VALUES ('student', ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?)
  `).run(
    name, email, hashPassword(password), team.teacher_id, team.id, heightCm, weightKg, localDateTime(),
  );

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(result.lastInsertRowid));
  createSession(user.id, res);
  return res.status(201).json({ user: publicUser(user) });
});

// ---------------------------------------------------------------------------
// Кабинет учителя
// ---------------------------------------------------------------------------

app.get('/api/teacher/overview', requireAuth, requireTeacher, (req, res) => {
  const teacherId = req.user.id;
  const today = localDateISO();
  const stats = getTeamStats(teacherId);
  const task = db.prepare('SELECT * FROM tasks WHERE teacher_id = ? AND date = ?').get(teacherId, today);
  const pendingCount = db.prepare(`
    SELECT COUNT(*) AS n FROM submissions s JOIN users u ON u.id = s.student_id
    WHERE u.teacher_id = ? AND s.status = 'pending'
  `).get(teacherId).n;
  const activeToday = db.prepare(`
    SELECT COUNT(DISTINCT s.student_id) AS n FROM submissions s JOIN users u ON u.id = s.student_id
    WHERE u.teacher_id = ? AND s.created_at LIKE ?
  `).get(teacherId, `${today}%`).n;
  const avgRow = db.prepare(`
    SELECT AVG(s.score) AS avg FROM submissions s JOIN users u ON u.id = s.student_id
    WHERE u.teacher_id = ? AND s.status = 'approved' AND s.score IS NOT NULL
  `).get(teacherId);
  const shopPending = db.prepare(`
    SELECT COUNT(*) AS n FROM purchases p JOIN users u ON u.id = p.student_id
    WHERE u.teacher_id = ? AND p.status = 'pending'
  `).get(teacherId).n;

  const activityRows = db.prepare(`
    SELECT substr(s.created_at, 1, 10) AS day, COUNT(*) AS n
    FROM submissions s JOIN users u ON u.id = s.student_id
    WHERE u.teacher_id = ? AND substr(s.created_at, 1, 10) >= ?
    GROUP BY day
  `).all(teacherId, addDays(today, -6));
  const activityMap = new Map(activityRows.map((r) => [r.day, r.n]));
  const activity = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const day = addDays(today, -offset);
    activity.push({ date: day, count: activityMap.get(day) || 0 });
  }
  const teams = getTeams(teacherId);

  res.json({
    teamName: teams[0] ? teams[0].name : null,
    teamCode: teams[0] ? teams[0].code : null,
    teams,
    teamsCount: teams.length,
    studentsCount: stats.length,
    pendingCount,
    shopPending,
    activeToday,
    avgScore: avgRow.avg ? round1(avgRow.avg) : 0,
    todayTask: task ? withExercises(task) : null,
    top: stats.slice(0, 3),
    activity,
    recentPurchases: db.prepare(`
      SELECT p.id, p.item_title, p.item_emoji, p.price, p.status, p.created_at,
             u.name AS student_name, t.name AS team_name
      FROM purchases p
      JOIN users u ON u.id = p.student_id
      LEFT JOIN teams t ON t.id = u.team_id
      WHERE u.teacher_id = ?
      ORDER BY p.created_at DESC LIMIT 4
    `).all(teacherId),
  });
});

app.get('/api/teacher/badges', requireAuth, requireTeacher, (req, res) => {
  const pendingCount = db.prepare(`
    SELECT COUNT(*) AS n FROM submissions s JOIN users u ON u.id = s.student_id
    WHERE u.teacher_id = ? AND s.status = 'pending'
  `).get(req.user.id).n;
  const shopPending = db.prepare(`
    SELECT COUNT(*) AS n FROM purchases p JOIN users u ON u.id = p.student_id
    WHERE u.teacher_id = ? AND p.status = 'pending'
  `).get(req.user.id).n;
  res.json({ pendingCount, shopPending });
});

app.get('/api/teacher/students', requireAuth, requireTeacher, (req, res) => {
  let teamId = null;
  if (req.query.teamId !== undefined && req.query.teamId !== '') {
    teamId = Number(req.query.teamId);
    if (!Number.isInteger(teamId) || teamId <= 0) {
      return res.status(400).json({ error: 'Некорректная команда' });
    }
    const team = db.prepare('SELECT id FROM teams WHERE id = ? AND teacher_id = ?').get(teamId, req.user.id);
    if (!team) return res.status(404).json({ error: 'Команда не найдена' });
  }
  return res.json({ students: getTeamStats(req.user.id, teamId) });
});

app.get('/api/teacher/students/:id', requireAuth, requireTeacher, (req, res) => {
  const id = Number(req.params.id);
  const student = db.prepare(`
    SELECT u.id, u.name, u.email, u.created_at, u.team_id, u.height_cm, u.weight_kg, t.name AS team_name
    FROM users u LEFT JOIN teams t ON t.id = u.team_id
    WHERE u.id = ? AND u.role = 'student' AND u.teacher_id = ?
  `).get(id, req.user.id);
  if (!student) return res.status(404).json({ error: 'Ученик не найден в вашей команде' });

  const stats = getTeamStats(req.user.id).find((s) => s.id === id) || null;
  const submissions = db.prepare(`
    SELECT s.id, s.exercise, s.exercise_name, s.exercise_unit, s.exercise_icon, s.exercise_norm,
           s.status, s.score, s.teacher_comment, s.student_comment,
           s.result_value, s.created_at, s.video_path, s.${AI_COLUMNS_SQL.split(', ').join(', s.')},
           t.date AS task_date, t.pullups, t.squats, t.run_m
    FROM submissions s JOIN tasks t ON t.id = s.task_id
    WHERE s.student_id = ?
    ORDER BY s.created_at DESC LIMIT 40
  `).all(id).map((row) => {
    const { video_path: videoPath, ...rest } = row;
    return {
      ...withoutAiColumns(rest),
      ...submissionExerciseMeta(row, { pullups: row.pullups, squats: row.squats, run_m: row.run_m }),
      ai: submissionAiFromRow(row),
      hasVideo: Boolean(videoPath && fs.existsSync(path.join(UPLOAD_DIR, videoPath))),
    };
  });

  return res.json({ student, stats, submissions });
});

app.get('/api/teacher/task', requireAuth, requireTeacher, (req, res) => {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : localDateISO();
  const task = db.prepare('SELECT * FROM tasks WHERE teacher_id = ? AND date = ?').get(req.user.id, date);
  res.json({ task: withExercises(task), date });
});

app.put('/api/teacher/task', requireAuth, requireTeacher, (req, res) => {
  const date = cleanText(req.body.date, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: 'Некорректная дата' });
  }
  const pullups = Math.max(0, Math.min(999, Math.round(toNumber(req.body.pullups))));
  const squats = Math.max(0, Math.min(999, Math.round(toNumber(req.body.squats))));
  const rawRun = req.body.runM !== undefined
    ? toNumber(req.body.runM)
    : toNumber(req.body.runKm) * 1000;
  const runM = Math.max(0, Math.min(999999, Math.round(rawRun)));
  const note = cleanText(req.body.note, 300);
  const parsedCustom = readCustomExercises(req.body.customExercises);
  if (parsedCustom.error) return res.status(400).json({ error: parsedCustom.error });

  const removedRefFiles = [];
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`
      INSERT INTO tasks (teacher_id, date, pullups, squats, run_m, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(teacher_id, date) DO UPDATE SET
        pullups = excluded.pullups,
        squats = excluded.squats,
        run_m = excluded.run_m,
        note = excluded.note
    `).run(req.user.id, date, pullups, squats, runM, note || null, localDateTime());

    const task = db.prepare('SELECT * FROM tasks WHERE teacher_id = ? AND date = ?').get(req.user.id, date);

    if (parsedCustom.list) {
      const existingRows = db.prepare('SELECT id, ref_video, ai_profile FROM task_exercises WHERE task_id = ?').all(task.id);
      const existingById = new Map(existingRows.map((row) => [row.id, row]));
      const keepIds = new Set();
      const updateRow = db.prepare(`
        UPDATE task_exercises SET name = ?, unit = ?, norm = ?, icon = ?, sort = ?, ai_enabled = ?
        WHERE id = ? AND task_id = ?
      `);
      const updateRowProfile = db.prepare(`
        UPDATE task_exercises SET ai_profile = ?, ai_profile_at = ?
        WHERE id = ? AND task_id = ?
      `);
      const insertRow = db.prepare(`
        INSERT INTO task_exercises (task_id, name, unit, norm, icon, sort, ai_enabled, ref_video, ai_profile, ai_profile_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const findCopySource = db.prepare(`
        SELECT te.ref_video, te.ai_enabled, te.ai_profile, te.ai_profile_at
        FROM task_exercises te JOIN tasks t ON t.id = te.task_id
        WHERE te.id = ? AND t.teacher_id = ?
      `);
      parsedCustom.list.forEach((ex, index) => {
        const aiEnabled = ex.aiEnabled ? 1 : 0;
        if (ex.id && existingById.has(ex.id)) {
          updateRow.run(ex.name, ex.unit, ex.norm, ex.icon, index, aiEnabled, ex.id, task.id);
          // Учитель мог исправить число повторов/подходов в видео-эталоне.
          if (ex.refReps != null) {
            const updated = withTeacherRefReps(existingById.get(ex.id).ai_profile, ex.refReps);
            if (updated) {
              updateRowProfile.run(JSON.stringify(updated), localDateTime(), ex.id, task.id);
            }
          }
          keepIds.add(ex.id);
          return;
        }
        // «Скопировать вчерашнее»: переносим видео-эталон и профиль ИИ
        // отдельной копией файла, чтобы упражнения не зависели друг от друга.
        let refVideo = null;
        let aiProfile = null;
        let aiProfileAt = null;
        if (ex.copyFromId) {
          const src = findCopySource.get(ex.copyFromId, req.user.id);
          if (src && src.ref_video) {
            const srcFile = path.join(UPLOAD_DIR, path.basename(src.ref_video));
            if (fs.existsSync(srcFile)) {
              const ext = path.extname(src.ref_video).toLowerCase() || '.mp4';
              const copiedName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
              try {
                fs.copyFileSync(srcFile, path.join(UPLOAD_DIR, copiedName));
                refVideo = copiedName;
                aiProfile = src.ai_profile || null;
                aiProfileAt = src.ai_profile_at || null;
                if (ex.refReps != null && aiProfile) {
                  const updated = withTeacherRefReps(aiProfile, ex.refReps);
                  if (updated) aiProfile = JSON.stringify(updated);
                }
              } catch (copyErr) {
                refVideo = null;
                aiProfile = null;
                aiProfileAt = null;
              }
            }
          }
        }
        const result = insertRow.run(
          task.id, ex.name, ex.unit, ex.norm, ex.icon, index, aiEnabled,
          refVideo, aiProfile, aiProfileAt, localDateTime(),
        );
        keepIds.add(Number(result.lastInsertRowid));
      });
      const deleteRow = db.prepare('DELETE FROM task_exercises WHERE id = ? AND task_id = ?');
      for (const [existingId, row] of existingById) {
        if (!keepIds.has(existingId)) {
          deleteRow.run(existingId, task.id);
          if (row.ref_video) removedRefFiles.push(row.ref_video);
        }
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (rollbackErr) { /* ignore */ }
    throw err;
  }
  for (const file of removedRefFiles) removeUploadFile(file);

  const task = db.prepare('SELECT * FROM tasks WHERE teacher_id = ? AND date = ?').get(req.user.id, date);
  res.json({ task: withExercises(task) });
});

function findTeacherExercise(id, teacherId) {
  return db.prepare(`
    SELECT te.*, t.teacher_id
    FROM task_exercises te JOIN tasks t ON t.id = te.task_id
    WHERE te.id = ? AND t.teacher_id = ?
  `).get(id, teacherId) || null;
}

function exercisePayloadById(row) {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(row.task_id);
  return getTaskExercises(task).find((ex) => ex.id === row.id) || null;
}

// Видео-эталон своего упражнения: учитель загружает короткое видео, как
// выполнять упражнение. Старый профиль ИИ сбрасывается — новый построит
// браузер учителя сразу после загрузки.
app.post('/api/teacher/task-exercises/:id/reference', requireAuth, requireTeacher, handleUpload, (req, res) => {
  const cleanup = (status, message) => {
    removeUploaded(req.file);
    return res.status(status).json({ error: message });
  };
  const id = Number(req.params.id);
  const row = findTeacherExercise(id, req.user.id);
  if (!row) return cleanup(404, 'Упражнение не найдено');
  if (!req.file) return cleanup(400, 'Прикрепите видео-эталон');

  const oldFile = row.ref_video;
  db.prepare('UPDATE task_exercises SET ref_video = ?, ai_profile = NULL, ai_profile_at = NULL WHERE id = ?')
    .run(req.file.filename, id);
  if (oldFile && oldFile !== req.file.filename) removeUploadFile(oldFile);
  return res.status(201).json({ ok: true, exercise: exercisePayloadById(row) });
});

// Профиль ИИ по видео-эталону (движение + шаблон повтора), который построил
// браузер учителя. Сервер проверяет формат и хранит его для учеников.
app.post('/api/teacher/task-exercises/:id/reference-profile', requireAuth, requireTeacher, (req, res) => {
  const id = Number(req.params.id);
  const row = findTeacherExercise(id, req.user.id);
  if (!row) return res.status(404).json({ error: 'Упражнение не найдено' });
  if (!refFileExists(row.ref_video)) return res.status(409).json({ error: 'Сначала загрузите видео-эталон' });
  let profile = parseRefProfile(req.body && req.body.profile);
  if (!profile) {
    return res.status(400).json({ error: 'ИИ не смог разобрать видео-эталон. Загрузите другое видео или отключите ИИ-подсчёт.' });
  }
  // Если учитель сразу указал число, отличное от числа ИИ, пересобираем
  // детектор под него ещё до сохранения — ученики получат уже настроенный
  // профиль, а не только другое число на экране.
  const alreadyCalibrated = profile.calibrated && profile.calibrated.target === profile.reps;
  if (!alreadyCalibrated && profile.reps !== profile.aiReps) {
    const recalibrated = tryRecalibrateRefProfile(profile, profile.reps);
    if (recalibrated) profile = { ...recalibrated, reps: profile.reps, aiReps: profile.aiReps };
  }
  db.prepare('UPDATE task_exercises SET ai_profile = ?, ai_profile_at = ? WHERE id = ?')
    .run(JSON.stringify(profile), localDateTime(), id);
  return res.json({ ok: true, exercise: exercisePayloadById(row) });
});

app.get('/api/teacher/tasks', requireAuth, requireTeacher, (req, res) => {
  const tasks = db.prepare(`
    SELECT t.*, (SELECT COUNT(*) FROM submissions s WHERE s.task_id = t.id) AS submissions_count
    FROM tasks t WHERE t.teacher_id = ?
    ORDER BY t.date DESC LIMIT 30
  `).all(req.user.id).map((task) => ({
    ...task,
    exercises: getTaskExercises(task),
  }));
  res.json({ tasks });
});

app.get('/api/teacher/review', requireAuth, requireTeacher, (req, res) => {
  const items = db.prepare(`
    SELECT s.id, s.exercise, s.exercise_name, s.exercise_unit, s.exercise_icon, s.exercise_norm,
           s.result_value, s.student_comment, s.created_at, s.video_path, s.${AI_COLUMNS_SQL.split(', ').join(', s.')},
           u.id AS student_id, u.name AS student_name, tm.name AS team_name,
           t.date AS task_date, t.pullups, t.squats, t.run_m
    FROM submissions s
    JOIN users u ON u.id = s.student_id
    LEFT JOIN teams tm ON tm.id = u.team_id
    JOIN tasks t ON t.id = s.task_id
    WHERE u.teacher_id = ? AND s.status = 'pending'
    ORDER BY s.created_at ASC
  `).all(req.user.id).map((row) => {
    const { video_path: videoPath, ...rest } = row;
    return {
      ...withoutAiColumns(rest),
      ...submissionExerciseMeta(row, { pullups: row.pullups, squats: row.squats, run_m: row.run_m }),
      ai: submissionAiFromRow(row),
      hasVideo: Boolean(videoPath && fs.existsSync(path.join(UPLOAD_DIR, videoPath))),
      referenceVideoUrl: referenceVideoUrlForExercise(row.exercise),
    };
  });
  res.json({ items });
});

app.post('/api/teacher/review/:id', requireAuth, requireTeacher, (req, res) => {
  const id = Number(req.params.id);
  const submission = db.prepare(`
    SELECT s.* FROM submissions s JOIN users u ON u.id = s.student_id
    WHERE s.id = ? AND u.teacher_id = ?
  `).get(id, req.user.id);
  if (!submission) return res.status(404).json({ error: 'Сдача не найдена' });
  if (submission.status !== 'pending') return res.status(409).json({ error: 'Эта сдача уже проверена' });

  const status = req.body.status === 'approved' ? 'approved' : req.body.status === 'rejected' ? 'rejected' : null;
  if (!status) return res.status(400).json({ error: 'Укажите решение: зачесть или отклонить' });

  let score = null;
  if (status === 'approved') {
    const rawScore = toNumber(req.body.score, NaN);
    if (!Number.isFinite(rawScore) || rawScore < 1 || rawScore > 10) {
      return res.status(400).json({ error: 'Поставьте оценку от 1 до 10' });
    }
    score = Math.round(rawScore);
  }
  const comment = cleanText(req.body.comment, 500);

  const rawResult = req.body.resultValue;
  const hasResult = rawResult !== undefined && rawResult !== null && String(rawResult).trim() !== '';
  let resultValue = submission.result_value;
  if (hasResult) {
    const num = Number(String(rawResult).replace(',', '.'));
    if (!Number.isFinite(num) || num < 0 || num > 10000000) {
      return res.status(400).json({ error: 'Итоговый результат должен быть числом от 0' });
    }
    resultValue = Math.round(num);
  } else if (status === 'approved' && resultValue == null) {
    return res.status(400).json({ error: 'Укажите итоговый результат' });
  }

  // Учитель увидел ИИ-результат и подтвердил или исправил итоговое число.
  const hasAi = Boolean(submission.ai_status);
  const aiReviewed = hasAi ? 1 : 0;
  let aiCorrected = 0;
  if (hasAi) {
    const aiCount = submission.ai_count == null ? null : Number(submission.ai_count);
    if (submission.ai_status === 'ok' && aiCount != null && resultValue != null) {
      aiCorrected = Number(resultValue) !== aiCount ? 1 : 0;
    } else {
      aiCorrected = resultValue != null ? 1 : 0;
    }
  }

  // Учитель зачёл ответ ученика — ИИ считает это число правильным и учится
  // на выполненном видео: компактный сигнал позы сохраняется в профиле
  // упражнения, а детектор пересобирается под эталон учителя и этот пример.
  // Сдача без сигнала (старый клиент) или не-эталонное упражнение профиль не
  // меняют; ошибки дообучения не должны мешать проверке сдачи.
  let aiLearned = 0;
  let aiLearnedSatisfied = false;
  if (status === 'approved' && resultValue != null && Number(resultValue) > 0
    && submission.ai_series && submission.ai_exercise === 'reference') {
    const match = /^custom:(\d+)$/.exec(String(submission.exercise || ''));
    if (match) {
      const exRow = db.prepare(`
        SELECT te.* FROM task_exercises te JOIN tasks t ON t.id = te.task_id
        WHERE te.id = ? AND t.teacher_id = ?
      `).get(Number(match[1]), req.user.id);
      if (exRow && exRow.ai_enabled !== 0 && refFileExists(exRow.ref_video)) {
        const profile = parseRefProfile(exRow.ai_profile);
        if (profile && profile.refSeries && typeof RepCounter.learnReferenceProfile === 'function') {
          try {
            const outcome = RepCounter.learnReferenceProfile(profile, submission.ai_series, resultValue);
            if (outcome && outcome.profile) {
              const nextProfile = parseRefProfile(outcome.profile);
              if (nextProfile) {
                db.prepare('UPDATE task_exercises SET ai_profile = ?, ai_profile_at = ? WHERE id = ?')
                  .run(JSON.stringify(nextProfile), localDateTime(), exRow.id);
                aiLearned = 1;
                aiLearnedSatisfied = Boolean(outcome.satisfied);
              }
            }
          } catch (err) { /* дообучение не должно мешать проверке сдачи */ }
        }
      }
    }
  }

  db.prepare(`
    UPDATE submissions
    SET status = ?, score = ?, teacher_comment = ?, result_value = ?,
        ai_reviewed = ?, ai_corrected = ?, ai_learned = ?, reviewed_at = ?
    WHERE id = ?
  `).run(status, score, comment || null, resultValue, aiReviewed, aiCorrected, aiLearned, localDateTime(), id);

  return res.json({
    ok: true,
    resultValue,
    aiReviewed: Boolean(aiReviewed),
    aiCorrected: Boolean(aiCorrected),
    aiLearned: Boolean(aiLearned),
    aiLearnedSatisfied: Boolean(aiLearnedSatisfied),
  });
});

// ---------------------------------------------------------------------------
// Команды учителя: несколько команд, переименование, свой код у каждой
// ---------------------------------------------------------------------------

app.get('/api/teacher/teams', requireAuth, requireTeacher, (req, res) => {
  res.json({ teams: getTeams(req.user.id) });
});

app.post('/api/teacher/teams', requireAuth, requireTeacher, (req, res) => {
  const name = cleanText(req.body.name, 80);
  if (name.length < 2) return res.status(400).json({ error: 'Название команды — минимум 2 символа' });
  const sameName = db.prepare(`
    SELECT id FROM teams WHERE teacher_id = ? AND LOWER(name) = LOWER(?)
  `).get(req.user.id, name);
  if (sameName) return res.status(409).json({ error: 'Команда с таким названием уже есть' });

  let code = normalizeTeamCode(req.body.code);
  if (code) {
    if (!/^[A-Z0-9-]{4,20}$/.test(code)) {
      return res.status(400).json({ error: 'Код: 4–20 символов, латиница, цифры и дефис' });
    }
    if (teamCodeTaken(code)) return res.status(409).json({ error: 'Этот код уже занят другой командой' });
  } else {
    code = generateTeamCode();
  }

  const result = db.prepare(`
    INSERT INTO teams (teacher_id, name, code, created_at) VALUES (?, ?, ?, ?)
  `).run(req.user.id, name, code, localDateTime());
  const team = getTeams(req.user.id).find((t) => t.id === Number(result.lastInsertRowid));
  return res.status(201).json({ team });
});

app.patch('/api/teacher/teams/:id', requireAuth, requireTeacher, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM teams WHERE id = ? AND teacher_id = ?').get(id, req.user.id);
  if (!existing) return res.status(404).json({ error: 'Команда не найдена' });

  let name = existing.name;
  let code = existing.code;

  if (req.body.name !== undefined) {
    name = cleanText(req.body.name, 80);
    if (name.length < 2) return res.status(400).json({ error: 'Название команды — минимум 2 символа' });
    const sameName = db.prepare(`
      SELECT id FROM teams WHERE teacher_id = ? AND LOWER(name) = LOWER(?) AND id != ?
    `).get(req.user.id, name, id);
    if (sameName) return res.status(409).json({ error: 'Команда с таким названием уже есть' });
  }

  if (req.body.code !== undefined) {
    code = normalizeTeamCode(req.body.code);
    if (code) {
      if (!/^[A-Z0-9-]{4,20}$/.test(code)) {
        return res.status(400).json({ error: 'Код: 4–20 символов, латиница, цифры и дефис' });
      }
      if (teamCodeTaken(code, id)) return res.status(409).json({ error: 'Этот код уже занят другой командой' });
    } else {
      code = generateTeamCode();
    }
  }

  db.prepare('UPDATE teams SET name = ?, code = ? WHERE id = ?').run(name, code, id);
  const team = getTeams(req.user.id).find((t) => t.id === id);
  return res.json({ team });
});

app.delete('/api/teacher/teams/:id', requireAuth, requireTeacher, (req, res) => {
  const id = Number(req.params.id);
  const team = db.prepare('SELECT id FROM teams WHERE id = ? AND teacher_id = ?').get(id, req.user.id);
  if (!team) return res.status(404).json({ error: 'Команда не найдена' });
  const total = db.prepare('SELECT COUNT(*) AS n FROM teams WHERE teacher_id = ?').get(req.user.id).n;
  if (total <= 1) return res.status(409).json({ error: 'У учителя должна остаться хотя бы одна команда' });
  const students = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'student' AND team_id = ?").get(id).n;
  if (students > 0) return res.status(409).json({ error: 'В команде есть ученики — удалить её нельзя' });
  db.prepare('DELETE FROM teams WHERE id = ?').run(id);
  return res.json({ ok: true });
});

app.delete('/api/teacher/students/:id', requireAuth, requireTeacher, (req, res) => {
  const id = Number(req.params.id);
  const student = db.prepare(`
    SELECT id FROM users WHERE id = ? AND role = 'student' AND teacher_id = ?
  `).get(id, req.user.id);
  if (!student) return res.status(404).json({ error: 'Ученик не найден в вашей команде' });
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  return res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Магазин подарков (учитель)
// ---------------------------------------------------------------------------

function shopItemPublic(row, pendingCount = 0) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    emoji: row.emoji,
    price: row.price,
    stock: row.stock,
    isActive: Boolean(row.is_active),
    pendingCount,
  };
}

app.get('/api/teacher/shop', requireAuth, requireTeacher, (req, res) => {
  const items = db.prepare(`
    SELECT si.*,
      (SELECT COUNT(*) FROM purchases p WHERE p.item_id = si.id AND p.status = 'pending') AS pending_count
    FROM shop_items si WHERE si.teacher_id = ?
    ORDER BY si.is_active DESC, si.price ASC, si.id ASC
  `).all(req.user.id).map((row) => shopItemPublic(row, row.pending_count));

  const purchases = db.prepare(`
    SELECT p.*, u.name AS student_name, t.name AS team_name
    FROM purchases p
    JOIN users u ON u.id = p.student_id
    LEFT JOIN teams t ON t.id = u.team_id
    WHERE u.teacher_id = ?
    ORDER BY p.created_at DESC LIMIT 40
  `).all(req.user.id);

  res.json({ items, purchases });
});

function readShopItem(body) {
  const title = cleanText(body.title, 80);
  const description = cleanText(body.description, 240);
  const emoji = cleanText(body.emoji, 8) || '🎁';
  const price = Math.round(toNumber(body.price));
  const stockRaw = String(body.stock ?? '').trim();
  const stock = stockRaw === '' ? null : Math.max(0, Math.round(toNumber(stockRaw)));
  const isActive = body.isActive === undefined ? true : Boolean(body.isActive);

  if (title.length < 2) return { error: 'Название подарка слишком короткое' };
  if (!Number.isFinite(price) || price < 1 || price > 9999) return { error: 'Цена должна быть от 1 до 9999 баллов' };
  if (stock !== null && stock < 1) return { error: 'Остаток должен быть больше нуля или пустым' };
  return { title, description, emoji, price, stock, isActive };
}

app.post('/api/teacher/shop', requireAuth, requireTeacher, (req, res) => {
  const data = readShopItem(req.body);
  if (data.error) return res.status(400).json({ error: data.error });
  const result = db.prepare(`
    INSERT INTO shop_items (teacher_id, title, description, emoji, price, stock, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(req.user.id, data.title, data.description || null, data.emoji, data.price, data.stock, data.isActive ? 1 : 0, localDateTime());
  const row = db.prepare('SELECT * FROM shop_items WHERE id = ?').get(Number(result.lastInsertRowid));
  return res.status(201).json({ item: shopItemPublic(row) });
});

app.patch('/api/teacher/shop/:id', requireAuth, requireTeacher, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM shop_items WHERE id = ? AND teacher_id = ?').get(id, req.user.id);
  if (!existing) return res.status(404).json({ error: 'Подарок не найден' });

  if (Object.keys(req.body).length === 1 && req.body.isActive !== undefined) {
    db.prepare('UPDATE shop_items SET is_active = ? WHERE id = ?').run(req.body.isActive ? 1 : 0, id);
    const row = db.prepare('SELECT * FROM shop_items WHERE id = ?').get(id);
    return res.json({ item: shopItemPublic(row) });
  }

  const data = readShopItem({ ...shopItemPublic(existing), ...req.body });
  if (data.error) return res.status(400).json({ error: data.error });
  db.prepare(`
    UPDATE shop_items SET title = ?, description = ?, emoji = ?, price = ?, stock = ?, is_active = ?
    WHERE id = ?
  `).run(data.title, data.description || null, data.emoji, data.price, data.stock, data.isActive ? 1 : 0, id);
  const row = db.prepare('SELECT * FROM shop_items WHERE id = ?').get(id);
  return res.json({ item: shopItemPublic(row) });
});

app.delete('/api/teacher/shop/:id', requireAuth, requireTeacher, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id FROM shop_items WHERE id = ? AND teacher_id = ?').get(id, req.user.id);
  if (!existing) return res.status(404).json({ error: 'Подарок не найден' });
  db.prepare('DELETE FROM shop_items WHERE id = ?').run(id);
  return res.json({ ok: true });
});

app.get('/api/teacher/purchases', requireAuth, requireTeacher, (req, res) => {
  const status = ['pending', 'fulfilled', 'rejected'].includes(req.query.status) ? req.query.status : null;
  const rows = status
    ? db.prepare(`
        SELECT p.*, u.name AS student_name, t.name AS team_name
        FROM purchases p
        JOIN users u ON u.id = p.student_id
        LEFT JOIN teams t ON t.id = u.team_id
        WHERE u.teacher_id = ? AND p.status = ? ORDER BY p.created_at DESC LIMIT 100
      `).all(req.user.id, status)
    : db.prepare(`
        SELECT p.*, u.name AS student_name, t.name AS team_name
        FROM purchases p
        JOIN users u ON u.id = p.student_id
        LEFT JOIN teams t ON t.id = u.team_id
        WHERE u.teacher_id = ? ORDER BY p.created_at DESC LIMIT 100
      `).all(req.user.id);
  res.json({ purchases: rows });
});

app.post('/api/teacher/purchases/:id', requireAuth, requireTeacher, (req, res) => {
  const id = Number(req.params.id);
  const purchase = db.prepare(`
    SELECT p.* FROM purchases p JOIN users u ON u.id = p.student_id
    WHERE p.id = ? AND u.teacher_id = ?
  `).get(id, req.user.id);
  if (!purchase) return res.status(404).json({ error: 'Заказ не найден' });
  if (purchase.status !== 'pending') return res.status(409).json({ error: 'Этот заказ уже обработан' });

  const status = req.body.status === 'fulfilled' ? 'fulfilled'
    : req.body.status === 'rejected' ? 'rejected' : null;
  if (!status) return res.status(400).json({ error: 'Укажите решение: выдать или отклонить' });

  db.prepare('UPDATE purchases SET status = ?, resolved_at = ? WHERE id = ?')
    .run(status, localDateTime(), id);

  // При отклонении возвращаем остаток на складе.
  if (status === 'rejected' && purchase.item_id) {
    db.prepare('UPDATE shop_items SET stock = stock + 1 WHERE id = ? AND stock IS NOT NULL')
      .run(purchase.item_id);
  }

  return res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Кабинет ученика
// ---------------------------------------------------------------------------

app.get('/api/student/today', requireAuth, requireStudent, (req, res) => {
  const today = localDateISO();
  const task = db.prepare('SELECT * FROM tasks WHERE teacher_id = ? AND date = ?').get(req.user.teacher_id, today);
  const submissions = task
    ? db.prepare(`
        SELECT id, exercise, exercise_name, exercise_unit, exercise_icon, exercise_norm,
               result_value, student_comment, status, score, teacher_comment, created_at, video_path,
               ${AI_COLUMNS_SQL}
        FROM submissions WHERE student_id = ? AND task_id = ?
        ORDER BY created_at DESC
      `).all(req.user.id, task.id)
    : [];
  const me = getTeamStats(req.user.teacher_id, req.user.team_id).find((s) => s.id === req.user.id) || null;

  res.json({
    date: today,
    task: task ? withExercises(task) : null,
    submissions: submissions.map((row) => {
      const { video_path: videoPath, ...rest } = row;
      return {
        ...withoutAiColumns(rest),
        ...submissionExerciseMeta(row, task),
        ai: submissionAiFromRow(row),
        hasVideo: Boolean(videoPath),
      };
    }),
    stats: me
      ? { points: me.points, spent: me.spent, balance: me.balance, streak: me.streak, rank: me.rank }
      : { points: 0, spent: 0, balance: 0, streak: 0, rank: null },
  });
});

// Сдача видео учеником. Сама сдача не меняет эталон: профиль
// (task_exercises.ai_profile) только читается, ученик не может его
// перекалибровать. Компактный сигнал позы сохраняется вместе со сдачей и
// используется для дообучения только после того, как учитель зачтёт ответ.
app.post('/api/student/submissions', requireAuth, requireStudent, handleUpload, (req, res) => {
  const cleanup = (status, message) => {
    removeUploaded(req.file);
    return res.status(status).json({ error: message });
  };

  const today = localDateISO();
  const task = db.prepare('SELECT * FROM tasks WHERE teacher_id = ? AND date = ?').get(req.user.teacher_id, today);
  if (!task) return cleanup(400, 'На сегодня задание ещё не выдано');

  const exercise = String(req.body.exercise || '');
  const exerciseMeta = getTaskExercises(task).find((ex) => ex.key === exercise);
  if (!exerciseMeta) return cleanup(400, 'Неизвестное упражнение');
  if (!(exerciseMeta.norm > 0)) return cleanup(400, 'Это упражнение не входит в задание на сегодня');
  if (!req.file) return cleanup(400, 'Прикрепите видео с выполнением');

  const existing = db.prepare(`
    SELECT status FROM submissions WHERE student_id = ? AND task_id = ? AND exercise = ?
    ORDER BY created_at DESC LIMIT 1
  `).get(req.user.id, task.id, exercise);
  if (existing && existing.status === 'pending') return cleanup(409, 'Видео уже на проверке');
  if (existing && existing.status === 'approved') return cleanup(409, 'Это упражнение уже зачтено');

  const resultValue = req.body.resultValue === '' || req.body.resultValue == null
    ? null : Math.max(0, Math.round(toNumber(req.body.resultValue)));
  const comment = cleanText(req.body.comment, 500);

  const aiResult = readAiMeta(req.body);
  if (aiResult.error) return cleanup(400, aiResult.error);
  let ai = aiResult.meta;
  const aiSeriesResult = readAiSeries(req.body);
  if (aiSeriesResult.error) return cleanup(400, aiSeriesResult.error);
  // Свои упражнения: ИИ работает только по эталону учителя. Если учитель
  // отключил ИИ или ещё не загрузил видео-эталон — фиксируем ручную проверку,
  // что бы ни прислал клиент (например, старая закэшированная страница).
  if (!exerciseMeta.builtin) {
    if (exerciseMeta.aiEnabled === false) {
      ai = {
        status: 'skipped', exercise: null, count: null, confidence: null,
        reason: 'ИИ-подсчёт отключён учителем для этого упражнения',
        warnings: [], model: 'pose_landmarker_lite', durationMs: null,
      };
    } else if (!exerciseMeta.aiReady) {
      ai = {
        status: 'skipped', exercise: null, count: null, confidence: null,
        reason: 'Учитель ещё не настроил ИИ для этого упражнения',
        warnings: [], model: 'pose_landmarker_lite', durationMs: null,
      };
    } else if (ai && ai.status === 'ok' && ai.exercise !== 'reference') {
      ai = {
        status: 'skipped', exercise: null, count: null, confidence: null,
        reason: 'ИИ не пересчитал видео по эталону учителя',
        warnings: [], model: 'pose_landmarker_lite', durationMs: null,
      };
    }
  }

  // Сигнал позы имеет смысл только для подсчёта по эталону своего упражнения.
  const aiSeries = ai && ai.status === 'ok' && ai.exercise === 'reference' && !exerciseMeta.builtin
    ? aiSeriesResult.series : null;

  const result = db.prepare(`
    INSERT INTO submissions (student_id, task_id, exercise, exercise_name, exercise_unit, exercise_icon, exercise_norm,
      video_path, result_value, student_comment, status, created_at,
      ai_status, ai_exercise, ai_count, ai_confidence, ai_reason, ai_warnings, ai_model, ai_duration_ms, ai_analyzed_at, ai_series)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    req.user.id, task.id, exercise, exerciseMeta.label, exerciseMeta.unit, exerciseMeta.icon, exerciseMeta.norm,
    req.file.filename, resultValue, comment || null, localDateTime(),
    ai ? ai.status : null,
    ai ? ai.exercise : null,
    ai ? ai.count : null,
    ai ? ai.confidence : null,
    ai ? ai.reason : null,
    ai ? JSON.stringify(ai.warnings) : null,
    ai ? ai.model : null,
    ai ? ai.durationMs : null,
    ai ? localDateTime() : null,
    aiSeries ? JSON.stringify(aiSeries) : null,
  );

  return res.status(201).json({ id: Number(result.lastInsertRowid), ok: true });
});

app.get('/api/student/ranking', requireAuth, requireStudent, (req, res) => {
  const leaderboard = getTeamStats(req.user.teacher_id, req.user.team_id);
  const team = db.prepare('SELECT name FROM teams WHERE id = ?').get(req.user.team_id);
  const teacher = db.prepare('SELECT name FROM users WHERE id = ?').get(req.user.teacher_id);
  res.json({
    leaderboard,
    me: leaderboard.find((s) => s.id === req.user.id) || null,
    teamName: team ? team.name : null,
    teacherName: teacher ? teacher.name : null,
  });
});

app.get('/api/student/history', requireAuth, requireStudent, (req, res) => {
  const items = db.prepare(`
    SELECT s.id, s.exercise, s.exercise_name, s.exercise_unit, s.exercise_icon, s.exercise_norm,
           s.status, s.score, s.teacher_comment, s.student_comment,
           s.result_value, s.created_at, s.video_path, s.${AI_COLUMNS_SQL.split(', ').join(', s.')},
           t.date AS task_date, t.pullups, t.squats, t.run_m
    FROM submissions s JOIN tasks t ON t.id = s.task_id
    WHERE s.student_id = ?
    ORDER BY s.created_at DESC LIMIT 100
  `).all(req.user.id).map((row) => {
    const { video_path: videoPath, ...rest } = row;
    return {
      ...withoutAiColumns(rest),
      ...submissionExerciseMeta(row, { pullups: row.pullups, squats: row.squats, run_m: row.run_m }),
      ai: submissionAiFromRow(row),
      hasVideo: Boolean(videoPath && fs.existsSync(path.join(UPLOAD_DIR, videoPath))),
    };
  });
  res.json({ items });
});

// ---------------------------------------------------------------------------
// Магазин подарков (ученик)
// ---------------------------------------------------------------------------

app.get('/api/student/shop', requireAuth, requireStudent, (req, res) => {
  const balance = getStudentBalance(req.user.id);
  const items = db.prepare(`
    SELECT * FROM shop_items WHERE teacher_id = ? AND is_active = 1
    ORDER BY price ASC, id ASC
  `).all(req.user.teacher_id).map((row) => shopItemPublic(row));

  const purchases = db.prepare(`
    SELECT id, item_title, item_emoji, price, status, created_at, resolved_at
    FROM purchases WHERE student_id = ?
    ORDER BY created_at DESC LIMIT 30
  `).all(req.user.id);

  res.json({ ...balance, items, purchases });
});

app.post('/api/student/shop/:id/buy', requireAuth, requireStudent, (req, res) => {
  const itemId = Number(req.params.id);
  const item = db.prepare('SELECT * FROM shop_items WHERE id = ? AND teacher_id = ?').get(itemId, req.user.teacher_id);
  if (!item || !item.is_active) return res.status(404).json({ error: 'Подарок недоступен' });
  if (item.stock !== null && item.stock <= 0) return res.status(409).json({ error: 'Подарки закончились' });

  const { balance } = getStudentBalance(req.user.id);
  if (balance < item.price) {
    return res.status(409).json({ error: `Не хватает ${item.price - balance} баллов. Сдайте ещё видео!` });
  }

  const result = db.prepare(`
    INSERT INTO purchases (student_id, item_id, item_title, item_emoji, price, status, created_at)
    VALUES (?, ?, ?, ?, ?, 'pending', ?)
  `).run(req.user.id, item.id, item.title, item.emoji, item.price, localDateTime());

  if (item.stock !== null) {
    db.prepare('UPDATE shop_items SET stock = stock - 1 WHERE id = ?').run(item.id);
  }

  const updated = getStudentBalance(req.user.id);
  return res.status(201).json({ id: Number(result.lastInsertRowid), ...updated });
});

app.get('/api/student/purchases', requireAuth, requireStudent, (req, res) => {
  const purchases = db.prepare(`
    SELECT id, item_title, item_emoji, price, status, created_at, resolved_at
    FROM purchases WHERE student_id = ?
    ORDER BY created_at DESC LIMIT 50
  `).all(req.user.id);
  res.json({ purchases, ...getStudentBalance(req.user.id) });
});

// ---------------------------------------------------------------------------
// Видео с проверкой доступа
// ---------------------------------------------------------------------------

app.get('/api/submissions/:id/video', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const submission = db.prepare(`
    SELECT s.video_path, s.student_id, u.teacher_id
    FROM submissions s JOIN users u ON u.id = s.student_id
    WHERE s.id = ?
  `).get(id);
  if (!submission) return res.status(404).json({ error: 'Видео не найдено' });

  const isOwner = req.user.role === 'student' && req.user.id === submission.student_id;
  const isTeacher = req.user.role === 'teacher' && req.user.id === submission.teacher_id;
  if (!isOwner && !isTeacher) return res.status(403).json({ error: 'Нет доступа к этому видео' });
  if (!submission.video_path) return res.status(404).json({ error: 'К этой сдаче видео не приложено' });

  const file = path.join(UPLOAD_DIR, path.basename(submission.video_path));
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'Файл не найден' });
  return res.sendFile(file);
});

// Видео-эталон своего упражнения: доступно учителю-владельцу и ученикам его
// команд (ученик может посмотреть, как правильно выполнять упражнение).
app.get('/api/task-exercises/:id/reference-video', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare(`
    SELECT te.ref_video, t.teacher_id
    FROM task_exercises te JOIN tasks t ON t.id = te.task_id
    WHERE te.id = ?
  `).get(id);
  if (!row) return res.status(404).json({ error: 'Видео-эталон не найдено' });
  const isTeacher = req.user.role === 'teacher' && req.user.id === row.teacher_id;
  const isStudent = req.user.role === 'student' && req.user.teacher_id === row.teacher_id;
  if (!isTeacher && !isStudent) return res.status(403).json({ error: 'Нет доступа к этому видео' });
  if (!row.ref_video) return res.status(404).json({ error: 'Видео-эталон не загружено' });
  const file = path.join(UPLOAD_DIR, path.basename(row.ref_video));
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'Файл не найден' });
  return res.sendFile(file);
});

// ---------------------------------------------------------------------------
// Ошибки
// ---------------------------------------------------------------------------

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Метод не найден' });
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.statusCode || err.status || 500;
  if (status >= 500) console.error(err);
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Некорректный JSON в запросе' });
  }
  return res.status(status).json({
    error: status >= 500 ? 'Внутренняя ошибка сервера' : (err.expose ? err.message : 'Ошибка запроса'),
  });
});

app.listen(PORT, () => {
  console.log(`\n  ДЗЮДО · школа единоборств`);
  console.log(`  Прототип запущен: http://localhost:${PORT}\n`);
});
