'use strict';

const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'dzido.db'));
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    role TEXT NOT NULL CHECK (role IN ('teacher', 'student')),
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    team_name TEXT,
    team_code TEXT UNIQUE,
    teacher_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL,
    height_cm INTEGER,
    weight_kg REAL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS teams (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    code TEXT NOT NULL UNIQUE COLLATE NOCASE,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    pullups INTEGER NOT NULL DEFAULT 0,
    squats INTEGER NOT NULL DEFAULT 0,
    run_m REAL NOT NULL DEFAULT 0,
    note TEXT,
    created_at TEXT NOT NULL,
    UNIQUE (teacher_id, date)
  );

  CREATE TABLE IF NOT EXISTS task_exercises (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    unit TEXT NOT NULL DEFAULT 'раз',
    norm REAL NOT NULL DEFAULT 0,
    icon TEXT NOT NULL DEFAULT 'dumbbell',
    sort INTEGER NOT NULL DEFAULT 0,
    ai_enabled INTEGER NOT NULL DEFAULT 1,
    ref_video TEXT,
    ai_profile TEXT,
    ai_profile_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS submissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    exercise TEXT NOT NULL,
    exercise_name TEXT,
    exercise_unit TEXT,
    exercise_icon TEXT,
    exercise_norm REAL,
    video_path TEXT,
    result_value REAL,
    student_comment TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    score INTEGER,
    teacher_comment TEXT,
    ai_status TEXT,
    ai_exercise TEXT,
    ai_count INTEGER,
    ai_confidence REAL,
    ai_reason TEXT,
    ai_warnings TEXT,
    ai_model TEXT,
    ai_duration_ms INTEGER,
    ai_analyzed_at TEXT,
    ai_reviewed INTEGER NOT NULL DEFAULT 0,
    ai_corrected INTEGER NOT NULL DEFAULT 0,
    ai_series TEXT,
    ai_learned INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    reviewed_at TEXT
  );

  CREATE TABLE IF NOT EXISTS shop_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT,
    emoji TEXT NOT NULL DEFAULT '🎁',
    price INTEGER NOT NULL,
    stock INTEGER,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS purchases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item_id INTEGER REFERENCES shop_items(id) ON DELETE SET NULL,
    item_title TEXT NOT NULL,
    item_emoji TEXT NOT NULL DEFAULT '🎁',
    price INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'fulfilled', 'rejected')),
    created_at TEXT NOT NULL,
    resolved_at TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_submissions_student ON submissions(student_id);
  CREATE INDEX IF NOT EXISTS idx_submissions_task ON submissions(task_id);
  CREATE INDEX IF NOT EXISTS idx_task_exercises_task ON task_exercises(task_id);
  CREATE INDEX IF NOT EXISTS idx_users_teacher ON users(teacher_id);
  CREATE INDEX IF NOT EXISTS idx_teams_teacher ON teams(teacher_id);
  CREATE INDEX IF NOT EXISTS idx_shop_items_teacher ON shop_items(teacher_id);
  CREATE INDEX IF NOT EXISTS idx_purchases_student ON purchases(student_id);
`);

// Старые базы хранили упражнение в submissions.exercise с жёстким CHECK
// только на три базовых упражнения. Пересобираем таблицу, чтобы принимать
// собственные упражнения учителя (ключи вида custom:<id>), и добавляем
// снимок названия/единицы/нормы упражнения на момент сдачи.
(function migrateSubmissionsSchema() {
  const cols = db.prepare('PRAGMA table_info(submissions)').all().map((c) => c.name);
  const tableRow = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'submissions'").get();
  const hasExerciseCheck = /CHECK\s*\(\s*exercise\s+IN/i.test(tableRow ? tableRow.sql : '');
  if (cols.includes('exercise_name') && !hasExerciseCheck) return;

  db.exec('PRAGMA foreign_keys = OFF');
  try {
    db.exec('BEGIN IMMEDIATE');
    db.exec(`
      CREATE TABLE submissions_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        exercise TEXT NOT NULL,
        exercise_name TEXT,
        exercise_unit TEXT,
        exercise_icon TEXT,
        exercise_norm REAL,
        video_path TEXT,
        result_value REAL,
        student_comment TEXT,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
        score INTEGER,
        teacher_comment TEXT,
        ai_status TEXT,
        ai_exercise TEXT,
        ai_count INTEGER,
        ai_confidence REAL,
        ai_reason TEXT,
        ai_warnings TEXT,
        ai_model TEXT,
        ai_duration_ms INTEGER,
        ai_analyzed_at TEXT,
        ai_reviewed INTEGER NOT NULL DEFAULT 0,
        ai_corrected INTEGER NOT NULL DEFAULT 0,
        ai_series TEXT,
        ai_learned INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        reviewed_at TEXT
      );
    `);
    const targetCols = [
      'id', 'student_id', 'task_id', 'exercise',
      'exercise_name', 'exercise_unit', 'exercise_icon', 'exercise_norm',
      'video_path', 'result_value', 'student_comment', 'status', 'score',
      'teacher_comment', 'created_at', 'reviewed_at',
      'ai_status', 'ai_exercise', 'ai_count', 'ai_confidence', 'ai_reason', 'ai_warnings',
      'ai_model', 'ai_duration_ms', 'ai_analyzed_at', 'ai_reviewed', 'ai_corrected',
      'ai_series', 'ai_learned',
    ];
    const shared = targetCols.filter((c) => cols.includes(c));
    const columnList = shared.map((c) => `"${c}"`).join(', ');
    db.exec(`INSERT INTO submissions_new (${columnList}) SELECT ${columnList} FROM submissions`);
    db.exec('DROP TABLE submissions');
    db.exec('ALTER TABLE submissions_new RENAME TO submissions');
    db.exec('CREATE INDEX IF NOT EXISTS idx_submissions_student ON submissions(student_id)');
    db.exec('CREATE INDEX IF NOT EXISTS idx_submissions_task ON submissions(task_id)');
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (rollbackErr) { /* ignore */ }
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
})();

// ИИ-проверка видео: результат браузерного подсчёта повторов и его проверка
// учителем. Старые базы получают новые колонки без потери данных.
(function migrateSubmissionAi() {
  const cols = db.prepare('PRAGMA table_info(submissions)').all().map((c) => c.name);
  const additions = [
    ['ai_status', 'TEXT'],
    ['ai_exercise', 'TEXT'],
    ['ai_count', 'INTEGER'],
    ['ai_confidence', 'REAL'],
    ['ai_reason', 'TEXT'],
    ['ai_warnings', 'TEXT'],
    ['ai_model', 'TEXT'],
    ['ai_duration_ms', 'INTEGER'],
    ['ai_analyzed_at', 'TEXT'],
    ['ai_reviewed', 'INTEGER NOT NULL DEFAULT 0'],
    ['ai_corrected', 'INTEGER NOT NULL DEFAULT 0'],
    ['ai_series', 'TEXT'],
    ['ai_learned', 'INTEGER NOT NULL DEFAULT 0'],
  ];
  for (const [name, type] of additions) {
    if (!cols.includes(name)) db.exec(`ALTER TABLE submissions ADD COLUMN ${name} ${type}`);
  }
})();

// Свои упражнения учителя: ИИ-подсчёт по видео-эталону или ручная проверка.
// Старые базы получают колонки без потери данных; уже созданные упражнения
// без видео-эталона переводятся в ручной режим, пока учитель не загрузит видео.
(function migrateCustomExerciseAi() {
  const cols = db.prepare('PRAGMA table_info(task_exercises)').all().map((c) => c.name);
  const hadAiEnabled = cols.includes('ai_enabled');
  const additions = [
    ['ai_enabled', 'INTEGER NOT NULL DEFAULT 1'],
    ['ref_video', 'TEXT'],
    ['ai_profile', 'TEXT'],
    ['ai_profile_at', 'TEXT'],
  ];
  for (const [name, type] of additions) {
    if (!cols.includes(name)) db.exec(`ALTER TABLE task_exercises ADD COLUMN ${name} ${type}`);
  }
  if (!hadAiEnabled) {
    db.exec('UPDATE task_exercises SET ai_enabled = 0 WHERE ref_video IS NULL');
  }
})();

// Рост и вес ученика указываются при регистрации. В старых базах этих
// колонок нет — добавляем их без потери данных.
(function migrateStudentBodyMetrics() {
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!cols.includes('height_cm')) db.exec('ALTER TABLE users ADD COLUMN height_cm INTEGER');
  if (!cols.includes('weight_kg')) db.exec('ALTER TABLE users ADD COLUMN weight_kg REAL');
})();

// Бег раньше хранился в километрах (tasks.run_km). Теперь основная единица —
// метры (tasks.run_m), а километры показываются в интерфейсе только для
// значений от 1000 м. Конвертируем существующую базу один раз.
(function migrateRunDistanceToMeters() {
  const cols = db.prepare('PRAGMA table_info(tasks)').all().map((c) => c.name);
  if (cols.includes('run_m') || !cols.includes('run_km')) return;

  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec('ALTER TABLE tasks RENAME COLUMN run_km TO run_m');
    db.exec('UPDATE tasks SET run_m = ROUND(run_m * 1000)');
    db.exec(`
      UPDATE submissions
      SET exercise_norm = CASE WHEN exercise_norm IS NULL THEN NULL ELSE ROUND(exercise_norm * 1000) END,
          result_value = CASE WHEN result_value IS NULL THEN NULL ELSE ROUND(result_value * 1000) END,
          exercise_unit = 'м'
      WHERE exercise = 'run'
    `);
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (rollbackErr) { /* ignore */ }
    throw err;
  }
})();

const TEACHER_INVITE_CODE = process.env.TEACHER_INVITE_CODE || 'DZIDO-2026';

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(String(password), salt, 64);
  const known = Buffer.from(hash, 'hex');
  return known.length === test.length && crypto.timingSafeEqual(known, test);
}

function localDateISO(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function localDateTime(date = new Date()) {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${localDateISO(date)}T${hh}:${mm}:${ss}`;
}

function addDays(isoDate, delta) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + delta);
  return localDateISO(dt);
}

function randomCode(prefix = 'DZIDO') {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 4; i += 1) out += alphabet[crypto.randomInt(alphabet.length)];
  return `${prefix}-${out}`;
}

// ---------------------------------------------------------------------------
// Подарки, которые реально доступны обычному учителю физкультуры:
// без затрат денег, только внутришкольные бонусы.
// ---------------------------------------------------------------------------

const DEFAULT_GIFTS = [
  { emoji: '🧢', title: 'Стикер-пак ДЗЮДО', description: 'Набор клубных стикеров на бутылку и тетрадь.', price: 10 },
  { emoji: '📸', title: 'Фото с командой', description: 'Общее фото и распечатка для личного дела.', price: 20 },
  { emoji: '🎵', title: 'Своя музыка на тренировке', description: 'Выбери плейлист на одно занятие команды.', price: 25 },
  { emoji: '🎟️', title: 'Освобождение от разминки', description: 'Можно один день пропустить занятие без потери серии.', price: 30 },
  { emoji: '🎯', title: 'Выбрать упражнение', description: 'Предложи одно упражнение на следующую тренировку.', price: 35 },
  { emoji: '🏅', title: 'Пропуск одного подхода', description: 'Можно пропустить один подход без потери баллов.', price: 50 },
  { emoji: '🥇', title: 'Сертификат «Ученик недели»', description: 'Именной сертификат и место в зале почёта.', price: 60 },
];

// ---------------------------------------------------------------------------
// Демо-данные: создаются один раз на пустой базе.
// ---------------------------------------------------------------------------

function seed() {
  const existing = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (existing > 0) return;

  const now = localDateTime();
  const today = localDateISO();

  const insertUser = db.prepare(`
    INSERT INTO users (role, name, email, password_hash, team_name, team_code, teacher_id, height_cm, weight_kg, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertTask = db.prepare(`
    INSERT INTO tasks (teacher_id, date, pullups, squats, run_m, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertSubmission = db.prepare(`
    INSERT INTO submissions (student_id, task_id, exercise, exercise_name, exercise_unit, exercise_icon, exercise_norm,
      video_path, result_value, student_comment, status, score, teacher_comment, created_at, reviewed_at,
      ai_status, ai_exercise, ai_count, ai_confidence, ai_reason, ai_warnings, ai_model, ai_duration_ms, ai_analyzed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertTaskExercise = db.prepare(`
    INSERT INTO task_exercises (task_id, name, unit, norm, icon, sort, ai_enabled, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN');
  try {
    const coachId = Number(insertUser.run(
      'teacher', 'Александр Носов', 'coach@dzido.ru', hashPassword('demo1234'),
      'ДЗЮДО · команда Носова', 'DZIDO-N7K2', null, null, null, now,
    ).lastInsertRowid);

    const students = [
      ['Марк Волков', 'mark@dzido.ru', 176, 68.5],
      ['Алиса Соколова', 'alisa@dzido.ru', 165, 52.3],
      ['Тимур Белов', 'timur@dzido.ru', 182, 74.8],
      ['Соня Лебедева', 'sonya@dzido.ru', 160, 49.6],
    ].map(([name, email, heightCm, weightKg]) => Number(insertUser.run(
      'student', name, email, hashPassword('demo1234'), null, null, coachId, heightCm, weightKg, now,
    ).lastInsertRowid));

    const taskByDate = new Map();
    for (let offset = 6; offset >= 0; offset -= 1) {
      const date = addDays(today, -offset);
      const step = 6 - offset;
      const pullups = 12 + (step % 3) * 2;
      const squats = 40 + (step % 4) * 10;
      const runM = 1500 + (step % 3) * 500;
      const note = offset === 0
        ? 'Снимайте полностью корпус в кадре. Бег — с видимым маршрутом или трекером.'
        : 'Плановая тренировка команды';
      const taskId = Number(insertTask.run(coachId, date, pullups, squats, runM, note, `${date}T08:00:00`).lastInsertRowid);
      taskByDate.set(date, { id: taskId, pullups, squats, runM });
    }

    const todayTask = taskByDate.get(today);
    // Демо-упражнение без видео-эталона: ИИ-подсчёт выключен, проверка ручная,
    // пока учитель не загрузит своё видео-эталон в редакторе задания.
    const todayCustomId = Number(insertTaskExercise.run(
      todayTask.id, 'Отжимания', 'раз', 30, 'dumbbell', 0, 0, `${today}T08:00:00`,
    ).lastInsertRowid);

    const metaFor = (task, exercise) => {
      if (exercise === 'pullups') return { label: 'Подтягивания', unit: 'раз', icon: 'pullups', norm: task.pullups };
      if (exercise === 'squats') return { label: 'Приседания', unit: 'раз', icon: 'squats', norm: task.squats };
      if (exercise === 'run') return { label: 'Бег', unit: 'м', icon: 'run', norm: task.runM };
      return { label: 'Отжимания', unit: 'раз', icon: 'dumbbell', norm: 30 };
    };

    const exercises = ['pullups', 'squats', 'run'];
    students.forEach((studentId, si) => {
      for (let offset = 6; offset >= 1; offset -= 1) {
        const date = addDays(today, -offset);
        const task = taskByDate.get(date);
        if (!task) continue;
        const pattern = (si + offset) % 3;
        const count = pattern === 0 ? 0 : pattern === 1 ? 1 : 2;
        for (let k = 0; k < count; k += 1) {
          const exercise = exercises[(si + offset + k) % 3];
          const meta = metaFor(task, exercise);
          const approved = (si + offset + k) % 9 !== 0;
          const score = approved ? 5 + ((si * 3 + offset + k * 2) % 6) : null;
          const resultValue = exercise === 'run'
            ? task.runM + (k === 0 ? 0 : 500)
            : exercise === 'pullups' ? 10 + ((si + offset) % 6) : 35 + ((si + offset) % 25);
          insertSubmission.run(
            studentId, task.id, exercise, meta.label, meta.unit, meta.icon, meta.norm,
            null, resultValue, null,
            approved ? 'approved' : 'rejected', score,
            approved
              ? (score >= 9 ? 'Отличная техника, зачтено!' : 'Зачтено, следи за амплитудой.')
              : 'Не видно полной амплитуды на видео, повтори подход.',
            `${date}T${17 + k}:20:00`, `${date}T19:00:00`,
            null, null, null, null, null, null, null, null, null,
          );
        }
      }
    });

    // Демо-сдачи «на проверке» на сегодня: без видеофайла, зато с разными
    // состояниями ИИ-проверки (распознано, не распознано, бег без ИИ).
    insertSubmission.run(
      students[0], todayTask.id, 'pullups', 'Подтягивания', 'раз', 'pullups', todayTask.pullups,
      null, 14, 'Сделал 14 из 15, последний не дотянул.',
      'pending', null, null, `${today}T09:10:00`, null,
      'ok', 'pullups', 13, 0.84, null, '[]', 'pose_landmarker_lite', 8400, `${today}T09:11:00`,
    );
    insertSubmission.run(
      students[1], todayTask.id, 'squats', 'Приседания', 'раз', 'squats', todayTask.squats,
      null, 50, null,
      'pending', null, null, `${today}T10:05:00`, null,
      'ok', 'squats', 48, 0.91, null, '[]', 'pose_landmarker_lite', 9200, `${today}T10:06:00`,
    );
    insertSubmission.run(
      students[2], todayTask.id, `custom:${todayCustomId}`, 'Отжимания', 'раз', 'dumbbell', 30,
      null, 28, 'Сделал 28 из 30, последние два дались тяжело.',
      'pending', null, null, `${today}T10:40:00`, null,
      'failed', 'pushups', 0, 0.3, 'Человек не распознан в кадре',
      JSON.stringify(['Человек плохо распознаётся в кадре.']), 'pose_landmarker_lite', 6000, `${today}T10:41:00`,
    );
    insertSubmission.run(
      students[3], todayTask.id, 'run', 'Бег', 'м', 'run', todayTask.runM,
      null, 1200, 'Пробежала 1200 м, дальше не смогла.',
      'rejected', null, `Нужна дистанция не меньше ${todayTask.runM} м. Попробуй ещё раз.`, `${today}T08:30:00`, `${today}T09:00:00`,
      null, null, null, null, null, null, null, null, null,
    );

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

seed();

// ---------------------------------------------------------------------------
// Команды учителя: несколько команд, у каждой свой код и состав учеников.
// Старые базы (где команда была одна и хранилась в users.team_name/team_code)
// автоматически переводятся на таблицу teams.
// ---------------------------------------------------------------------------

(function migrateTeamsSchema() {
  const columns = db.prepare('PRAGMA table_info(users)').all();
  if (!columns.some((c) => c.name === 'team_id')) {
    db.exec('ALTER TABLE users ADD COLUMN team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_users_team ON users(team_id)');
})();

function migrateLegacyTeams() {
  const teachers = db.prepare(`
    SELECT id, name, team_name, team_code, created_at
    FROM users WHERE role = 'teacher' ORDER BY id
  `).all();
  const codeTaken = (code) => Boolean(
    db.prepare('SELECT id FROM teams WHERE UPPER(code) = UPPER(?)').get(code),
  );

  for (const teacher of teachers) {
    let team = db.prepare('SELECT id FROM teams WHERE teacher_id = ? ORDER BY id LIMIT 1').get(teacher.id);
    if (!team) {
      const name = String(teacher.team_name || '').trim() || `Команда ${teacher.name}`;
      let code = String(teacher.team_code || '').trim().toUpperCase();
      if (!code || codeTaken(code)) {
        do { code = randomCode(); } while (codeTaken(code));
      }
      const result = db.prepare(`
        INSERT INTO teams (teacher_id, name, code, created_at) VALUES (?, ?, ?, ?)
      `).run(teacher.id, name, code, teacher.created_at || localDateTime());
      team = { id: Number(result.lastInsertRowid) };
    }
    db.prepare(`
      UPDATE users SET team_id = ?
      WHERE role = 'student' AND teacher_id = ? AND team_id IS NULL
    `).run(team.id, teacher.id);
  }
}

migrateLegacyTeams();

// Демо-режим: если демо-тренер существует, но на сегодня задание не выдано,
// продлеваем демо-данные, чтобы прототип оставался «живым» при любом запуске.
function ensureDemoToday() {
  const demo = db.prepare("SELECT id FROM users WHERE email = 'coach@dzido.ru'").get();
  if (!demo) return;
  const today = localDateISO();
  const exists = db.prepare('SELECT id FROM tasks WHERE teacher_id = ? AND date = ?').get(demo.id, today);
  if (exists) return;
  db.prepare(`
    INSERT INTO tasks (teacher_id, date, pullups, squats, run_m, note, created_at)
    VALUES (?, ?, 15, 50, 2000, 'Плановая тренировка команды', ?)
  `).run(demo.id, today, `${today}T08:00:00`);
}

ensureDemoToday();

// Каждому учителю — стартовый набор подарков, если магазин ещё пуст.
function ensureShopItems() {
  const teachers = db.prepare("SELECT id FROM users WHERE role = 'teacher'").all();
  const insert = db.prepare(`
    INSERT INTO shop_items (teacher_id, title, description, emoji, price, stock, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, NULL, 1, ?)
  `);
  for (const teacher of teachers) {
    const count = db.prepare('SELECT COUNT(*) AS n FROM shop_items WHERE teacher_id = ?').get(teacher.id).n;
    if (count > 0) continue;
    for (const gift of DEFAULT_GIFTS) {
      insert.run(teacher.id, gift.title, gift.description, gift.emoji, gift.price, localDateTime());
    }
  }
}

ensureShopItems();

module.exports = {
  db,
  TEACHER_INVITE_CODE,
  DEFAULT_GIFTS,
  hashPassword,
  verifyPassword,
  localDateISO,
  localDateTime,
  addDays,
  randomCode,
};
