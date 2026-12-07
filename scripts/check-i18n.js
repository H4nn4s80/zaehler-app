#!/usr/bin/env node
'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const LANGS = ['de', 'en', 'it', 'es', 'fr'];

function argRev() {
  const i = process.argv.indexOf('--rev');
  return i === -1 ? null : process.argv[i + 1];
}

function htmlOf(rev) {
  if (!rev) return fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  return execFileSync('git', ['show', `${rev}:${'index.html'}`], { cwd: root, encoding: 'utf8' });
}

function skipSpace(s, i) {
  while (i < s.length) {
    if (/\s/.test(s[i])) { i++; continue; }
    if (s[i] === '/' && s[i + 1] === '/') { i = s.indexOf('\n', i); if (i < 0) return s.length; continue; }
    if (s[i] === '/' && s[i + 1] === '*') {
      i = s.indexOf('*/', i + 2);
      if (i < 0) throw new Error('Kommentar nicht geschlossen');
      i += 2; continue;
    }
    break;
  }
  return i;
}

function readString(s, i) {
  const q = s[i];
  i++;
  let out = '';
  while (i < s.length) {
    if (s[i] === '\\') { out += s[i + 1]; i += 2; continue; }
    if (s[i] === q) return { value: out, i: i + 1 };
    out += s[i];
    i++;
  }
  throw new Error('Text nicht geschlossen');
}

function readKey(s, i) {
  i = skipSpace(s, i);
  if (s[i] === "'" || s[i] === '"') return readString(s, i);
  const m = /^[A-Za-z0-9_]+/.exec(s.slice(i));
  if (!m) throw new Error(`Schlüssel erwartet bei ${i}: ${s.slice(i, i + 40)}`);
  return { value: m[0], i: i + m[0].length };
}

function skipValue(s, i) {
  i = skipSpace(s, i);
  if (s[i] === "'" || s[i] === '"') return readString(s, i).i;
  if (s[i] === '{') return readObject(s, i).i;
  if (s[i] === '[') {
    i++;
    while (s[i] !== ']') {
      i = skipValue(s, i);
      i = skipSpace(s, i);
      if (s[i] === ',') i++;
    }
    return i + 1;
  }
  while (i < s.length && s[i] !== ',' && s[i] !== '}') i++;
  return i;
}

function readObject(s, i) {
  if (s[i] !== '{') throw new Error(`Objekt erwartet bei ${i}`);
  i++;
  const keys = [];
  const dups = [];
  while (true) {
    i = skipSpace(s, i);
    if (s[i] === '}') return { keys, dups, i: i + 1 };
    const key = readKey(s, i);
    i = skipSpace(s, key.i);
    if (s[i] !== ':') throw new Error(`':' erwartet nach ${key.value}`);
    i++;
    if (keys.includes(key.value)) dups.push(key.value);
    keys.push(key.value);
    i = skipValue(s, i);
    i = skipSpace(s, i);
    if (s[i] === ',') i++;
  }
}

function chunkOf(html) {
  const start = html.indexOf('const I18N = ');
  if (start < 0) return null;
  const end = html.indexOf('</script>', start);
  return html.slice(start, end);
}

function overridesIn(chunk) {
  const found = [];
  const watchAssign = (target, src) => {
    if (target && src && typeof src === 'object') {
      for (const k of Object.keys(src)) {
        if (Object.prototype.hasOwnProperty.call(target, k) && target[k] !== src[k]) {
          found.push({ key: k, prev: target[k], next: src[k] });
        }
      }
    }
    return Object.assign(target, src);
  };
  const wrapped = chunk.replace(/Object\.assign/g, 'watchAssign');
  new Function('watchAssign', `${wrapped}\nreturn I18N;`)(watchAssign);
  return found;
}

function check(html) {
  const errors = [];
  const chunk = chunkOf(html);
  if (!chunk) {
    errors.push('index.html hat kein Objekt I18N. Die Texte stehen in const I18N, je Sprache de, en, it, es, fr.');
    return errors;
  }
  const extras = [...chunk.matchAll(/const (I18N_[A-Za-z0-9]+)\s*=/g)].map(m => m[1]);
  const uniqueExtras = [...new Set(extras)];
  if (uniqueExtras.length || /Object\.assign\(\s*I18N\b/.test(chunk)) {
    let over = '';
    try {
      const found = overridesIn(chunk);
      const byKey = new Map();
      for (const o of found) if (!byKey.has(o.key)) byKey.set(o.key, o);
      if (byKey.size) {
        over = ' ' + [...byKey.values()].map(o => `${o.key} wurde still überschrieben („${o.prev}“ → „${o.next}“).`).join(' ');
      }
    } catch (e) {
      over = ` (Auswertung fehlgeschlagen: ${e.message})`;
    }
    errors.push(`Neue Texte gehören in das eine Objekt I18N, dieselben Schlüssel in de, en, it, es und fr. Kein weiteres Objekt ${uniqueExtras[0] || 'I18N_V…'} und kein Object.assign darauf.${over} So hat ein späteres Paket sizesField aus dem früheren ersetzt.`);
  }
  const brace = chunk.indexOf('{');
  let obj;
  try { obj = readObject(chunk, brace); }
  catch (e) {
    errors.push(`I18N lässt sich nicht lesen: ${e.message}`);
    return errors;
  }
  if (obj.dups.length) errors.push(`Doppelter Sprachschlüssel in I18N: ${[...new Set(obj.dups)].join(', ')}.`);
  const perLang = {};
  const startBody = chunk.indexOf('{');
  let cursor = startBody;
  const outer = readObject(chunk, cursor);
  void outer;
  cursor = startBody + 1;
  for (const lang of LANGS) {
    const re = new RegExp(`\\b${lang}\\s*:`);
    const at = chunk.slice(startBody).search(re);
    if (at < 0) { errors.push(`I18N hat keine Sprache ${lang}.`); continue; }
    let i = startBody + at + chunk.slice(startBody + at).indexOf('{');
    const block = readObject(chunk, i);
    perLang[lang] = block;
    if (block.dups.length) errors.push(`Doppelter Schlüssel in I18N.${lang}: ${[...new Set(block.dups)].join(', ')}. Jeder Schlüssel steht nur einmal in I18N.`);
  }
  const base = perLang.de;
  if (base) {
    const have = new Set(base.keys);
    for (const lang of LANGS) {
      if (!perLang[lang]) continue;
      const keys = new Set(perLang[lang].keys);
      const missing = [...have].filter(k => !keys.has(k));
      const extra = [...keys].filter(k => !have.has(k));
      if (missing.length) errors.push(`${lang} hat in I18N nicht: ${missing.slice(0, 8).join(', ')}. Trag den Schlüssel in jeder Sprache ein.`);
      if (extra.length) errors.push(`${lang} hat in I18N zusätzlich: ${extra.slice(0, 8).join(', ')}. Dieselben Schlüssel in jeder Sprache.`);
    }
  }
  // Legacy-Diagnose und Schlüsselparität bleiben unverändert. Erst das
  // konsolidierte Wörterbuch wird gegen den App-Quelltext geprüft.
  if (!errors.length) {
    const { checkUsage } = require('./check-i18n-usage');
    let parse;
    try { ({ parse } = require('acorn')); }
    catch (e) {
      if (e.code !== 'MODULE_NOT_FOUND') throw e;
      return ['check-i18n: Acorn fehlt. Zuerst npm ci ausführen.'];
    }
    errors.push(...checkUsage(html, parse, LANGS));
  }
  return errors;
}

function langBlocks(chunk) {
  const startBody = chunk.indexOf('{');
  const blocks = {};
  for (const lang of LANGS) {
    const re = new RegExp(`\\b${lang}\\s*:`);
    const at = chunk.slice(startBody).search(re);
    if (at < 0) continue;
    const abs = startBody + at;
    const brace = abs + chunk.slice(abs).indexOf('{');
    const block = readObject(chunk, brace);
    blocks[lang] = { keys: block.keys, dups: block.dups, end: block.i - 1 };
  }
  return blocks;
}

if (require.main === module) {
  const rev = argRev();
  if (process.argv.includes('--rev') && !rev) {
    console.error('check-i18n: --rev braucht einen Commit.');
    process.exit(2);
  }
  const errors = check(htmlOf(rev));
  if (errors.length) {
    console.error(errors.join('\n\n'));
    process.exit(1);
  }
  console.log(rev ? `check-i18n: ${rev.slice(0, 7)} in Ordnung` : 'check-i18n: in Ordnung');
}

module.exports = { readObject, langBlocks, LANGS, chunkOf, check };
