#!/usr/bin/env node
'use strict';

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const dir = __dirname;
const names = ['check-release.js', 'check-i18n.js', 'check-comments.js'];
let failed = false;
for (const name of names) {
  const file = path.join(dir, name);
  if (!fs.existsSync(file)) continue;
  const run = spawnSync(process.execPath, [file], { stdio: 'inherit' });
  if (run.status !== 0) failed = true;
}
process.exit(failed ? 1 : 0);
