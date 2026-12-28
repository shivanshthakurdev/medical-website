import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const ROOT_DIRS = ['src', 'public/service-worker.js', 'scripts', 'vite.config.js'];
const files = [];

function walk(target) {
  if (!fs.existsSync(target)) return;
  const stat = fs.statSync(target);
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(target)) {
      walk(path.join(target, entry));
    }
  } else if (target.endsWith('.js') || target.endsWith('.mjs')) {
    files.push(target);
  }
}

for (const entry of ROOT_DIRS) {
  walk(entry);
}

let failed = false;
for (const file of files) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (err) {
    failed = true;
    console.error(`Syntax error in ${file}:`);
    console.error(err.stderr?.toString() || err.message);
  }
}

if (failed) {
  process.exit(1);
}
console.log(`Checked ${files.length} JavaScript files — no syntax errors.`);
