'use strict';

// Statische Analyse: Die App wird nicht ausgeführt. Nur endliche, aus dem
// Quelltext ableitbare Schlüsselquellen sind zulässig; unbekannte Ausdrücke
// melden einen Fehler, statt stillschweigend übergangen zu werden.
function checkUsage(html, parse, langs) {
  const errors = [];
  const parents = new WeakMap(), nodes = [], locations = new WeakMap();
  function walk(node, parent, line) {
    if (!node || typeof node.type !== 'string') return;
    if (parent) parents.set(node, parent);
    nodes.push(node); locations.set(node, line);
    for (const v of Object.values(node)) {
      if (Array.isArray(v)) for (const child of v) walk(child, node, line);
      else if (v && typeof v === 'object') walk(v, node, line);
    }
  }
  function where(node) {
    return `index.html:${locations.get(node) + node.loc.start.line - 1}`;
  }
  const attrs = new Map(['data-i18n', 'data-i18n-html', 'data-i18n-aria', 'data-i18n-ph'].map(a => [a, new Set()]));
  const uses = [];
  function markup(text, location) {
    for (const m of text.matchAll(/(?:^|\s)(data-i18n(?:-html|-aria|-ph)?)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
      const key = m[2] ?? m[3] ?? m[4];
      if (!/^[\w]+$/.test(key)) { errors.push(`${location}: ungültiger ${m[1]}-Schlüssel ${key}`); continue; }
      attrs.get(m[1]).add(key);
      uses.push({ keys: [key], params: new Set(), location });
    }
  }
  const cleaned = html.replace(/<!--[\s\S]*?-->/g, m => m.replace(/[^\n]/g, ' '));
  const markupOnly = cleaned.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, m => m.replace(/[^\n]/g, ' '));
  markup(markupOnly, 'index.html (HTML)');
  for (const m of cleaned.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    const start = m.index + m[0].indexOf('>') + 1;
    const line = cleaned.slice(0, start).split('\n').length;
    try { walk(parse(m[1], { ecmaVersion: 'latest', locations: true }), null, line); }
    catch (e) { errors.push(`index.html:${line}: JavaScript nicht lesbar: ${e.message}`); }
  }
  if (errors.length) return errors;
  const is = (n, type) => n && n.type === type;
  const id = (n, name) => is(n, 'Identifier') && n.name === name;
  const lit = (n, value) => is(n, 'Literal') && n.value === value;
  const member = (n, name) => is(n, 'MemberExpression') && (!n.computed ? id(n.property, name) : lit(n.property, name));
  const propName = p => !p.computed && is(p.key, 'Identifier') ? p.key.name : is(p.key, 'Literal') ? String(p.key.value) : null;
  const fail = msg => { throw new Error(msg); };
  function props(n) {
    if (!is(n, 'ObjectExpression')) fail('Objektliteral erwartet');
    const result = new Map();
    for (const p of n.properties) {
      const name = propName(p);
      if (!is(p, 'Property') || p.kind !== 'init' || p.method || name === null) fail('statischer Objektschlüssel erwartet');
      if (result.has(name)) fail(`doppelter Schlüssel ${name}`);
      result.set(name, p.value);
    }
    return result;
  }
  function *ancestors(n) {
    for (let p = parents.get(n); p; p = parents.get(p)) yield p;
  }
  function declaration(name, at) {
    for (const scope of ancestors(at)) {
      if (!is(scope, 'BlockStatement') && !is(scope, 'Program')) continue;
      for (const stmt of scope.body) {
        if (!is(stmt, 'VariableDeclaration')) continue;
        const d = stmt.declarations.find(d => id(d.id, name));
        if (d) {
          if (stmt.kind !== 'const' || !d.init) fail(`keine konstante Quelle für ${name}`);
          return { init: d.init, scope };
        }
      }
    }
    fail(`keine statische Quelle für ${name}`);
  }
  function arrayItems(n, depth) {
    if (depth > 20) fail('zu tiefe Schlüsselauflösung');
    if (is(n, 'ArrayExpression')) {
      if (n.elements.some(e => !e || is(e, 'SpreadElement'))) fail('Array mit Lücken/Spread nicht unterstützt');
      return n.elements;
    }
    if (is(n, 'Identifier')) {
      const { init, scope } = declaration(n.name, n);
      const items = [...arrayItems(init, depth + 1)];
      // Bedingte Erweiterungen wie sum.push([...]) ebenfalls berücksichtigen.
      for (const x of nodes) {
        if (!is(x, 'CallExpression') || !member(x.callee, 'push') || !id(x.callee.object, n.name)) continue;
        for (const a of ancestors(x)) {
          if (a === scope) { items.push(...x.arguments); break; }
          if (/Function/.test(a.type)) break;
        }
      }
      return items;
    }
    if (is(n, 'CallExpression') && member(n.callee, 'keys') && id(n.callee.object, 'Object') && n.arguments.length === 1) {
      const source = n.arguments[0];
      const obj = is(source, 'Identifier') ? declaration(source.name, source).init : source;
      return [...props(obj).keys()].map(value => ({ type: 'Literal', value }));
    }
    fail('unbekannte Liste dynamischer Schlüssel');
  }
  function callbackItems(name, at, depth) {
    for (const fn of ancestors(at)) {
      if (!/Function/.test(fn.type)) continue;
      const pattern = fn.params[0];
      const index = is(pattern, 'ArrayPattern') ? pattern.elements.findIndex(p => id(p, name)) : -1;
      if (!id(pattern, name) && index < 0) continue;
      const call = parents.get(fn);
      if (!is(call, 'CallExpression') || !member(call.callee, 'map') || call.arguments[0] !== fn) fail(`unbekannte Callback-Quelle für ${name}`);
      const rows = arrayItems(call.callee.object, depth + 1);
      return index < 0 ? rows : rows.map(row => {
        if (!is(row, 'ArrayExpression') || !row.elements[index]) fail(`unbekannte Tupelquelle für ${name}`);
        return row.elements[index];
      });
    }
    return null;
  }
  function objectItems(n, depth) {
    if (depth > 20) fail('zu tiefe Schlüsselauflösung');
    if (is(n, 'ObjectExpression')) return [n];
    if (is(n, 'Identifier')) {
      const items = callbackItems(n.name, n, depth);
      return items ? items.flatMap(x => objectItems(x, depth + 1)) : objectItems(declaration(n.name, n).init, depth + 1);
    }
    if (is(n, 'LogicalExpression') && n.operator === '||' && lit(n.right, null)) return objectItems(n.left, depth + 1);
    if (is(n, 'CallExpression') && member(n.callee, 'find')) return arrayItems(n.callee.object, depth + 1).flatMap(x => objectItems(x, depth + 1));
    fail('unbekannte Objektquelle für dynamischen Schlüssel');
  }
  function capitalizePattern(n) {
    // Präfix + p[0].toUpperCase() + p.slice(1), mit demselben p.
    if (!is(n.left, 'BinaryExpression') || n.left.operator !== '+') return null;
    const up = n.left.right, tail = n.right;
    if (!is(up, 'CallExpression') || !member(up.callee, 'toUpperCase') || up.arguments.length) return null;
    const first = up.callee.object;
    if (!is(first, 'MemberExpression') || !first.computed || !lit(first.property, 0) || !is(first.object, 'Identifier')) return null;
    if (!is(tail, 'CallExpression') || !member(tail.callee, 'slice') || !id(tail.callee.object, first.object.name) || tail.arguments.length !== 1 || !lit(tail.arguments[0], 1)) return null;
    return { prefix: n.left.left, variable: first.object };
  }
  function combine(prefixes, suffixes) {
    if (prefixes.length * suffixes.length > 10000) fail('zu viele dynamische Schlüssel');
    return prefixes.flatMap(p => suffixes.map(s => p + s));
  }
  function keysOf(n, depth = 0) {
    if (depth > 20) fail('zu tiefe Schlüsselauflösung');
    if (is(n, 'Literal') && typeof n.value === 'string') return [n.value];
    if (is(n, 'TemplateLiteral')) {
      let keys = [n.quasis[0].value.cooked];
      for (let i = 0; i < n.expressions.length; i++) {
        keys = combine(keys, keysOf(n.expressions[i], depth + 1)).map(k => k + n.quasis[i + 1].value.cooked);
      }
      return keys;
    }
    if (is(n, 'ConditionalExpression')) return [...keysOf(n.consequent, depth + 1), ...keysOf(n.alternate, depth + 1)];
    if (is(n, 'Identifier')) {
      const items = callbackItems(n.name, n, depth);
      return (items || [declaration(n.name, n).init]).flatMap(x => keysOf(x, depth + 1));
    }
    if (is(n, 'BinaryExpression') && n.operator === '+') {
      const cap = capitalizePattern(n);
      const prefixes = keysOf(cap ? cap.prefix : n.left, depth + 1);
      const suffixes = cap ? keysOf(cap.variable, depth + 1).map(s => s.charAt(0).toUpperCase() + s.slice(1)) : keysOf(n.right, depth + 1);
      return combine(prefixes, suffixes);
    }
    if (is(n, 'MemberExpression')) {
      const dataset = { i18n: 'data-i18n', i18nHtml: 'data-i18n-html', i18nAria: 'data-i18n-aria', i18nPh: 'data-i18n-ph' };
      if (member(n.object, 'dataset') && !n.computed && Object.hasOwn(dataset, n.property.name)) return [...attrs.get(dataset[n.property.name])];
      const name = !n.computed ? n.property.name : is(n.property, 'Literal') ? String(n.property.value) : null;
      return objectItems(n.object, depth + 1).flatMap(obj => {
        const fields = props(obj);
        if (name !== null && !fields.has(name)) fail(`unbekanntes Feld ${name}`);
        return (name === null ? [...fields.values()] : [fields.get(name)]).flatMap(x => keysOf(x, depth + 1));
      });
    }
    fail(`nicht auflösbarer Übersetzungsschlüssel (${n ? n.type : 'fehlendes Argument'})`);
  }
  const placeholders = s => new Set([...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]));
  const signature = s => [...s].sort().join(', ');
  function forms(n) {
    if (is(n, 'Literal') && typeof n.value === 'string') return { plural: false, branches: new Map([['text', placeholders(n.value)]]) };
    const branches = new Map();
    for (const [name, value] of props(n)) {
      if (!['zero', 'one', 'two', 'few', 'many', 'other'].includes(name) || !is(value, 'Literal') || typeof value.value !== 'string') fail(`ungültige Pluralform ${name}`);
      branches.set(name, placeholders(value.value));
    }
    if (!branches.has('other')) fail('Pluralform other fehlt');
    return { plural: true, branches };
  }
  const dictionaries = new Map();
  try {
    const defs = nodes.filter(n => is(n, 'VariableDeclarator') && id(n.id, 'I18N'));
    if (defs.length !== 1) fail('genau ein I18N-Objekt erwartet');
    const all = props(defs[0].init);
    for (const lang of langs) {
      const entries = new Map(); dictionaries.set(lang, entries);
      for (const [key, value] of props(all.get(lang))) {
        try { entries.set(key, forms(value)); }
        catch (e) { errors.push(`I18N.${lang}.${key}: ${e.message}`); }
      }
    }
  } catch (e) { errors.push(`I18N: ${e.message}`); return errors; }
  const base = dictionaries.get(langs[0]);
  for (const [key, a] of base) {
    for (const lang of langs.slice(1)) {
      const b = dictionaries.get(lang).get(key);
      if (!b) continue; // Schlüsselparität prüft der vorhandene Checker.
      if (a.plural !== b.plural) { errors.push(`I18N.${lang}.${key}: Text/Pluraltyp weicht ab`); continue; }
      for (const branch of new Set([...a.branches.keys(), ...b.branches.keys()])) {
        const expected = signature(a.branches.get(branch) ?? a.branches.get('other'));
        const actual = signature(b.branches.get(branch) ?? b.branches.get('other'));
        if (expected !== actual) errors.push(`I18N.${lang}.${key}.${branch}: Platzhalter erwartet {${expected}}, gefunden {${actual}}`);
      }
    }
  }
  // Literale HTML-Attribute in Templates mitprüfen; unbekannte dynamische Attribute ablehnen.
  for (const n of nodes) {
    if (is(n, 'TemplateLiteral')) {
      for (const q of n.quasis) {
        const raw = q.value.cooked ?? q.value.raw;
        if (/\bdata-i18n(?:-html|-aria|-ph)?\s*=\s*['"]?$/i.test(raw)) errors.push(`${where(n)}: dynamisches data-i18n-Attribut nicht statisch auflösbar`);
        markup(raw, where(n));
      }
    }
    // Auch nach dem Wörterbuch-Skript dürfen keine weiteren Pakete hinzukommen.
    if (is(n, 'VariableDeclarator') && is(n.id, 'Identifier') && /^I18N_/.test(n.id.name)) errors.push(`${where(n)}: zusätzliches Übersetzungsobjekt ${n.id.name}`);
    if (is(n, 'CallExpression') && member(n.callee, 'assign') && id(n.callee.object, 'Object')) {
      let target = n.arguments[0];
      while (is(target, 'MemberExpression')) target = target.object;
      if (id(target, 'I18N')) errors.push(`${where(n)}: kein Object.assign auf I18N`);
    }
  }
  // Auch direkt genutzte Sprachmetadaten sind Pflichtschlüssel.
  for (const key of ['locale', 'langName', 'flag']) uses.push({ keys: [key], params: null, location: 'Sprachmetadaten' });
  for (const n of nodes) {
    if (!is(n, 'CallExpression') || !id(n.callee, 't')) continue;
    try {
      const keys = [...new Set(keysOf(n.arguments[0]))];
      const params = n.arguments[1] ? new Set(props(n.arguments[1]).keys()) : new Set();
      uses.push({ keys, params, location: where(n) });
    } catch (e) { errors.push(`${where(n)}: ${e.message}`); }
  }
  for (const { keys, params, location } of uses) {
    const expected = new Set();
    for (const key of keys) {
      for (const lang of langs) {
        const entry = dictionaries.get(lang).get(key);
        if (!entry) { errors.push(`${location}: fehlender Schlüssel I18N.${lang}.${key}`); continue; }
        if (!params) continue;
        const needed = new Set([...entry.branches.values()].flatMap(s => [...s]));
        if (entry.plural) needed.add('n');
        for (const p of needed) {
          expected.add(p);
          if (!params.has(p)) errors.push(`${location}: ${key} (${lang}) fehlt Platzhalter-Parameter ${p}`);
        }
      }
    }
    if (params && keys.length) for (const p of params) if (!expected.has(p)) errors.push(`${location}: ungenutzter Platzhalter-Parameter ${p} für ${keys.join('/')}`);
  }
  return [...new Set(errors)];
}

module.exports = { checkUsage };
