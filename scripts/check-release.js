#!/usr/bin/env node
'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const RETIRED = new Set([
  'zaehler-v1', 'zaehler-v2', 'zaehler-v3', 'zaehler-v4', 'zaehler-v5',
  'zaehler-v6', 'zaehler-v7', 'zaehler-v8', 'zaehler-v9', 'zaehler-v10', 'zaehler-v11',
]);

const root = path.resolve(__dirname, '..');

function argRev() {
  const i = process.argv.indexOf('--rev');
  return i === -1 ? null : process.argv[i + 1];
}

function gitShow(rev, file) {
  try {
    return execFileSync('git', ['show', `${rev}:${file}`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
}

function load(rev) {
  if (!rev) {
    const read = name => fs.existsSync(path.join(root, name)) ? fs.readFileSync(path.join(root, name), 'utf8') : null;
    return { html: read('index.html'), sw: read('sw.js'), versionJs: read('version.js') };
  }
  return { html: gitShow(rev, 'index.html'), sw: gitShow(rev, 'sw.js'), versionJs: gitShow(rev, 'version.js') };
}

function parentOf(rev) {
  try {
    return execFileSync('git', ['rev-parse', `${rev || 'HEAD'}^`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

function cacheFor(version) {
  return 'zaehler-v' + String(version).replace(/\./g, '-');
}

function readRelease(versionJs) {
  if (!versionJs || !versionJs.includes('ZAEHLER_RELEASE')) return null;
  const box = {};
  const fn = new Function('globalThis', `${versionJs}\nreturn globalThis.ZAEHLER_RELEASE;`);
  const rel = fn(box);
  if (!rel || typeof rel !== 'object') return null;
  return { build: rel.build, version: rel.version, date: rel.date, cache: rel.cache, from: 'version.js' };
}

function readLegacy(html, sw) {
  const version = html && (html.match(/APP_VERSION\s*=\s*'([^']*)'/) || [])[1];
  const build = html && (html.match(/APP_BUILD\s*=\s*(\d+)/) || [])[1];
  const date = html && (html.match(/APP_DATE\s*=\s*'([^']*)'/) || [])[1];
  const cache = sw && (sw.match(/const CACHE\s*=\s*'([^']*)'/) || [])[1];
  if (!version && !cache) return null;
  return {
    build: build ? Number(build) : null,
    version: version || null,
    date: date || null,
    cache: cache || null,
    from: 'index.html + sw.js',
  };
}

function validDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function checkTree(rev) {
  const errors = [];
  const where = rev ? ` (${rev.slice(0, 7)})` : '';
  const { html, sw, versionJs } = load(rev);
  const modern = !!(versionJs && versionJs.includes('globalThis.ZAEHLER_RELEASE'));
  const rel = modern ? readRelease(versionJs) : readLegacy(html || '', sw || '');

  if (!rel) {
    errors.push(`Die Ausgabe fehlt${where}. Leg sie in version.js als globalThis.ZAEHLER_RELEASE = { build, version, date } ab. index.html und sw.js lesen nur von dort. Der Cache-Name wird 'zaehler-v' plus Version, Punkt als Bindestrich.`);
    return errors;
  }

  if (!modern) {
    errors.push(`Die Ausgabe steht noch an zwei Stellen${where} (${rel.from}): APP_VERSION ${rel.version || '—'}, CACHE ${rel.cache || '—'}. Leg sie nur in version.js ab (globalThis.ZAEHLER_RELEASE). index.html liest ZAEHLER_RELEASE.version, sw.js setzt const CACHE = ZAEHLER_RELEASE.cache.`);
  } else {
    if (!html || !html.includes('<script src="./version.js"></script>')) {
      errors.push('index.html muss <script src="./version.js"></script> vor dem App-Skript laden.');
    }
    if (html && /APP_VERSION\s*=\s*['"]/.test(html)) errors.push("index.html setzt APP_VERSION als Text. Lies ZAEHLER_RELEASE.version aus version.js.");
    if (html && /APP_BUILD\s*=\s*\d/.test(html)) errors.push('index.html setzt APP_BUILD als Zahl. Lies ZAEHLER_RELEASE.build aus version.js.');
    if (html && /APP_DATE\s*=\s*['"]/.test(html)) errors.push("index.html setzt APP_DATE als Text. Lies ZAEHLER_RELEASE.date aus version.js.");
    if (html && !/ZAEHLER_RELEASE\.build/.test(html)) errors.push('index.html liest ZAEHLER_RELEASE.build nicht.');
    if (html && !/ZAEHLER_RELEASE\.version/.test(html)) errors.push('index.html liest ZAEHLER_RELEASE.version nicht.');
    if (html && !/ZAEHLER_RELEASE\.date/.test(html)) errors.push('index.html liest ZAEHLER_RELEASE.date nicht.');
    if (!sw || !/importScripts\('\.\/version\.js'\)/.test(sw)) errors.push("sw.js muss mit importScripts('./version.js') die Ausgabe laden.");
    if (sw && /const CACHE\s*=\s*['"]/.test(sw)) errors.push("sw.js setzt const CACHE als Text. Setze const CACHE = ZAEHLER_RELEASE.cache.");
    if (sw && !/const CACHE\s*=\s*ZAEHLER_RELEASE\.cache/.test(sw)) errors.push('sw.js setzt const CACHE = ZAEHLER_RELEASE.cache nicht.');
    if (sw && !/['"]\.\/version\.js['"]/.test(sw)) errors.push("sw.js muss './version.js' in FILES aufnehmen, sonst liegt die Ausgabe offline nicht im Cache.");
    if (/hieß zaehler-v/.test(versionJs) || (sw && /hieß zaehler-v/.test(sw))) {
      errors.push('Die Liste alter Cache-Namen gehört nicht in einen Kommentar. Sie steht in git. Der Name kommt aus version.js.');
    }
  }

  if (rel.version && !/^\d+(\.\d+)?$/.test(String(rel.version))) {
    errors.push(`version '${rel.version}' hat nicht die Form 3 oder 3.10.`);
  }
  if (!Number.isInteger(rel.build) || rel.build < 1) errors.push(`build muss eine ganze Zahl ab 1 sein, ist ${rel.build}.`);
  if (!validDate(rel.date)) errors.push(`date '${rel.date}' ist kein Kalendertag JJJJ-MM-TT. Setze ihn in version.js auf den Tag der Ausgabe.`);

  if (rel.version) {
    const expect = cacheFor(rel.version);
    if (rel.cache !== expect) {
      errors.push(`Cache-Name${where} ist '${rel.cache || '—'}', zur Version ${rel.version} gehört '${expect}'. Nicht von Hand eintragen: in version.js steht cache = 'zaehler-v' + version.replace(/\\./g, '-').`);
    }
    if (RETIRED.has(expect) || RETIRED.has(rel.cache)) {
      errors.push(`Cache-Name '${rel.cache}' ist schon von einem alten Build belegt (zaehler-v1 … zaehler-v11). Nimm eine Version mit Punkt, z. B. 3.11, damit der Name zaehler-v3-11 wird.`);
    }
  }

  const dirty = !rev && execFileSync('git', ['diff', '--name-only', 'HEAD', '--', 'version.js', 'index.html', 'sw.js'], { cwd: root, encoding: 'utf8' }).trim() !== '';
  const baseRev = rev ? parentOf(rev) : (dirty ? 'HEAD' : parentOf('HEAD'));
  if (baseRev && rel.version && rel.date) {
    const prev = load(baseRev);
    const prevRel = (prev.versionJs && prev.versionJs.includes('globalThis.ZAEHLER_RELEASE'))
      ? readRelease(prev.versionJs)
      : readLegacy(prev.html || '', prev.sw || '');
    if (prevRel && prevRel.version && prevRel.date && prevRel.version !== rel.version && prevRel.date === rel.date) {
      errors.push(`Die Version hat sich geändert (${prevRel.version} → ${rel.version}), das Datum ist ${rel.date} geblieben${where}. Wer die Version in version.js ändert, setzt date auf den Tag der Ausgabe.`);
    }
  }

  return errors;
}

const rev = argRev();
if (process.argv.includes('--rev') && !rev) {
  console.error('check-release: --rev braucht einen Commit.');
  process.exit(2);
}
const errors = checkTree(rev);
if (errors.length) {
  console.error(errors.join('\n\n'));
  process.exit(1);
}
console.log(rev ? `check-release: ${rev.slice(0, 7)} in Ordnung` : 'check-release: in Ordnung');
