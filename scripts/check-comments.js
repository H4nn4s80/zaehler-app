#!/usr/bin/env node
'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const FILES = ['index.html', 'sw.js', 'version.js'];

function scanJs(s) {
  const comments = [];
  let i = 0;
  const n = s.length;
  function skipString(q) {
    i++;
    while (i < n) {
      if (s[i] === '\\') { i += 2; continue; }
      if (s[i] === q) { i++; return; }
      i++;
    }
  }
  function skipTemplate() {
    i++;
    while (i < n) {
      if (s[i] === '\\') { i += 2; continue; }
      if (s[i] === '`') { i++; return; }
      if (s[i] === '$' && s[i + 1] === '{') { i += 2; skipBlock(); continue; }
      i++;
    }
  }
  function skipRegex() {
    i++;
    let inClass = false;
    while (i < n) {
      if (s[i] === '\\') { i += 2; continue; }
      if (s[i] === '[') inClass = true;
      else if (s[i] === ']') inClass = false;
      else if (s[i] === '/' && !inClass) { i++; break; }
      else if (s[i] === '\n') return;
      i++;
    }
    while (i < n && /[dgimsuy]/.test(s[i])) i++;
  }
  function regexOk() {
    let j = i - 1;
    while (j >= 0 && /[ \t\r\n]/.test(s[j])) j--;
    if (j < 0) return true;
    const c = s[j];
    if ('=([{:;,!?&|~^%+-<>*'.includes(c)) return true;
    const slice = s.slice(Math.max(0, j - 12), j + 1);
    return /(?:^|[^A-Za-z0-9_$])(?:return|throw|case|else|do|in|of|typeof|void|delete|await|yield|new)$/.test(slice);
  }
  function takeComment(kind) {
    if (kind === 'line') {
      const start = i;
      i += 2;
      while (i < n && s[i] !== '\n') i++;
      comments.push({ start, end: i, value: s.slice(start + 2, i) });
      return;
    }
    const start = i;
    i += 2;
    const e = s.indexOf('*/', i);
    const end = e < 0 ? n : e + 2;
    comments.push({ start, end, value: s.slice(start + 2, end - 2) });
    i = end;
  }
  function skipBlock() {
    let d = 1;
    while (i < n && d > 0) {
      const c = s[i];
      if (c === "'" || c === '"') { skipString(c); continue; }
      if (c === '`') { skipTemplate(); continue; }
      if (c === '/' && s[i + 1] === '/') { takeComment('line'); continue; }
      if (c === '/' && s[i + 1] === '*') { takeComment('block'); continue; }
      if (c === '/' && regexOk()) { skipRegex(); continue; }
      if (c === '{') d++;
      else if (c === '}') d--;
      i++;
    }
  }
  while (i < n) {
    const c = s[i];
    if (c === "'" || c === '"') { skipString(c); continue; }
    if (c === '`') { skipTemplate(); continue; }
    if (c === '/' && s[i + 1] === '/') { takeComment('line'); continue; }
    if (c === '/' && s[i + 1] === '*') { takeComment('block'); continue; }
    if (c === '/' && regexOk()) { skipRegex(); continue; }
    i++;
  }
  return comments;
}

function scanCss(s) {
  const comments = [];
  let i = 0;
  while (i < s.length) {
    if (s[i] === "'" || s[i] === '"') {
      const q = s[i++];
      while (i < s.length && s[i] !== q) { if (s[i] === '\\') i += 2; else i++; }
      i++; continue;
    }
    if (s[i] === '/' && s[i + 1] === '*') {
      const start = i;
      const e = s.indexOf('*/', i + 2);
      const end = e < 0 ? s.length : e + 2;
      comments.push({ start, end, value: s.slice(start + 2, end - 2) });
      i = end; continue;
    }
    i++;
  }
  return comments;
}

function regions(file, src) {
  if (file.endsWith('.js')) return [{ offset: 0, comments: scanJs(src) }];
  const found = [];
  const style = src.match(/<style>([\s\S]*?)<\/style>/);
  if (style) found.push({ offset: style.index + '<style>'.length, comments: scanCss(style[1]) });
  const scriptRe = /<script(\s[^>]*)?>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = scriptRe.exec(src))) {
    if (/src\s*=/.test(m[1] || '')) continue;
    const offset = m.index + m[0].indexOf('>') + 1;
    found.push({ offset, comments: scanJs(m[2]) });
  }
  const htmlRe = /<!--([\s\S]*?)-->/g;
  const htmlComments = [];
  while ((m = htmlRe.exec(src))) htmlComments.push({ start: m.index, end: m.index + m[0].length, value: m[1] });
  if (htmlComments.length) found.push({ offset: 0, comments: htmlComments });
  return found;
}

function isStamp(value) {
  if (/\(v\d{1,2}[a-z]?(?:-Regel)?\)/i.test(value)) return true;
  if (/Version\s+\d/.test(value)) return true;
  if (/^[\s*–—-]*(?:v\d{1,2}[a-z]?|\d+\.\d+[a-z]?)\s*[:：]/i.test(value)) return true;
  if (/^[\s*–—-]*v\d{1,2}[a-z]?\s*$/i.test(value)) return true;
  return false;
}

function clean(value) {
  let s = value.replace(/\s*\(v\d{1,2}[a-z]?(?:-Regel)?\)/gi, '');
  s = s.replace(/\(Version\s+\d+(?:\.\d+)?[a-z]?(?:\s*\/\s*\d+(?:\.\d+)?[a-z]?)?\s*:\s*/gi, '(');
  s = s.replace(/Version\s+\d+(?:\.\d+)?[a-z]?(?:\s*\/\s*\d+(?:\.\d+)?[a-z]?)?\s*[:：]?\s*/gi, '');
  let prev;
  const lead = /^[\s*–—-]*(?:v\d{1,2}[a-z]?|\d+\.\d+[a-z]?)\s*[:：]?\s*/i;
  do { prev = s; s = s.replace(lead, ''); } while (s !== prev);
  s = s.replace(/(?:^|\n)[ \t]*[-—–*]{2,}[ \t]*(?=\n|$)/g, '\n');
  s = s.replace(/[ \t]*[-—–]{2,}[ \t]*$/g, '');
  return s.replace(/^\s+|\s+$/g, '');
}

function lineOf(src, index) {
  return src.slice(0, index).split('\n').length;
}

function hits(file, src) {
  const out = [];
  for (const region of regions(file, src)) {
    for (const c of region.comments) {
      if (!isStamp(c.value)) continue;
      const start = region.offset + c.start;
      out.push({ file, start, end: region.offset + c.end, value: c.value, line: lineOf(src, start) });
    }
  }
  return out;
}

function replacement(src, hit) {
  const raw = src.slice(hit.start, hit.end);
  const body = clean(hit.value);
  if (!body) {
    const lineStart = src.lastIndexOf('\n', hit.start - 1) + 1;
    const lineEnd = src.indexOf('\n', hit.end);
    const to = lineEnd === -1 ? src.length : lineEnd;
    const prefix = src.slice(lineStart, hit.start);
    const suffix = src.slice(hit.end, to);
    if (/^\s*$/.test(prefix) && /^\s*$/.test(suffix)) {
      return { start: lineStart, end: to === src.length ? to : to + 1, text: '' };
    }
    const pad = prefix.endsWith(' ') || prefix.endsWith('\t') ? 1 : 0;
    return { start: hit.start - pad, end: hit.end, text: '' };
  }
  if (raw.startsWith('//')) return { start: hit.start, end: hit.end, text: `// ${body}` };
  if (raw.startsWith('/*')) return { start: hit.start, end: hit.end, text: `/* ${body} */` };
  if (raw.startsWith('<!--')) return { start: hit.start, end: hit.end, text: `<!-- ${body} -->` };
  return { start: hit.start, end: hit.end, text: raw };
}

function applyFixes(file, src) {
  const list = hits(file, src).map(h => replacement(src, h)).sort((a, b) => b.start - a.start);
  let out = src;
  for (const r of list) out = out.slice(0, r.start) + r.text + out.slice(r.end);
  return out;
}

function read(rev, file) {
  if (!rev) {
    const p = path.join(root, file);
    return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
  }
  try {
    return execFileSync('git', ['show', `${rev}:${file}`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
}

function main() {
  const revI = process.argv.indexOf('--rev');
  const rev = revI === -1 ? null : process.argv[revI + 1];
  if (process.argv.includes('--rev') && !rev) {
    console.error('check-comments: --rev braucht einen Commit.');
    process.exit(2);
  }
  const fix = process.argv.includes('--fix') && !rev;
  let failed = false;
  for (const file of FILES) {
    const src = read(rev, file);
    if (src == null) continue;
    if (fix) {
      const next = applyFixes(file, src);
      if (next !== src) fs.writeFileSync(path.join(root, file), next);
      continue;
    }
    const list = hits(file, src);
    for (const h of list) {
      failed = true;
      const sample = h.value.replace(/\s+/g, ' ').trim().slice(0, 90);
      console.error(`${file}:${h.line}: Kommentar trägt eine Versionsmarke („${sample}“). Die Marke gehört in die Commit-Nachricht. Steht im Kommentar noch ein Grund, bleibt nur der Grund, ohne „Version …“ und ohne „v7:“.`);
    }
  }
  if (fix) return;
  if (failed) process.exit(1);
  console.log(rev ? `check-comments: ${rev.slice(0, 7)} in Ordnung` : 'check-comments: in Ordnung');
}

if (require.main === module) main();

module.exports = { scanJs, isStamp, clean, hits };
