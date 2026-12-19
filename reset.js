'use strict';

// Сбрасывает демо-данные: базу SQLite и загруженные видео.
// Запускать при остановленном сервере: npm run reset

const fs = require('node:fs');
const path = require('node:path');

const targets = [
  path.join(__dirname, 'data'),
  path.join(__dirname, 'uploads'),
];

for (const dir of targets) {
  if (!fs.existsSync(dir)) continue;
  for (const entry of fs.readdirSync(dir)) {
    try {
      fs.rmSync(path.join(dir, entry), { force: true, recursive: true });
    } catch (err) {
      console.error(`Не удалось удалить ${entry}: ${err.message}`);
      console.error('Остановите сервер (Ctrl+C) и повторите npm run reset.');
      process.exit(1);
    }
  }
}

console.log('Демо-данные сброшены. Запустите npm start — база и примеры создадутся заново.');
