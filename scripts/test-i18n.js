'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parse } = require('acorn');
const { check, LANGS } = require('./check-i18n');

function actualHtml() {
  return fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
}

// Nur In-Memory-Kopien der echten App verändern. Acorn liefert exakte
// Eigenschaftsgrenzen, auch bei mehrzeiligen Pluralobjekten.
function editKey(html, key, langs, change = null) {
  const start = html.indexOf('const I18N = ');
  const end = html.indexOf('</script>', start);
  assert.ok(start >= 0 && end > start);
  const ast = parse(html.slice(start, end), { ecmaVersion: 'latest' });
  const dict = ast.body[0].declarations[0].init;
  const edits = [];
  for (const lang of dict.properties) {
    if (!langs.includes(lang.key.name ?? lang.key.value)) continue;
    const p = lang.value.properties.find(p => (p.key.name ?? p.key.value) === key);
    assert.ok(p, `${lang.key.name}.${key} muss im Test-Ausgangsstand existieren`);
    let a = start + p.start, b = start + p.end;
    const before = html.slice(a, b);
    if (change === null) {
      const comma = /^\s*,/.exec(html.slice(b));
      if (comma) b += comma[0].length;
      else {
        const previous = /,\s*$/.exec(html.slice(0, a));
        if (previous) a = previous.index;
      }
    }
    const after = change === null ? '' : change(before);
    assert.notEqual(after, before, `Mutation von ${key} muss etwas ändern`);
    edits.push([a, b, after]);
  }
  assert.equal(edits.length, langs.length);
  for (const [a, b, value] of edits.sort((a, b) => b[0] - a[0])) {
    html = html.slice(0, a) + value + html.slice(b);
  }
  return html;
}

function replaceOnce(html, before, after) {
  assert.ok(html.includes(before), `Teststelle fehlt: ${before}`);
  return html.replace(before, after);
}

function rejects(html, expected) {
  const errors = check(html);
  assert.ok(errors.some(e => e.includes(expected)), `Erwartet: ${expected}\n${errors.join('\n')}`);
  return errors;
}

function rejectsAllLanguages(html, key) {
  const errors = check(html);
  for (const lang of LANGS) {
    assert.ok(errors.some(e => e.includes(`fehlender Schlüssel I18N.${lang}.${key}`)), `${lang}.${key}:\n${errors.join('\n')}`);
  }
}

function fixture(code, { omit = [], change = {}, markup = '' } = {}) {
  const entries = {
    locale: 'de-DE', langName: 'Deutsch', flag: 'DE',
    appearance: 'Darstellung', plain: 'Text', other: 'Anderer Text',
    tpl_water: 'Wasser', tpl_beer: 'Bier', perDay: 'Tag', perWeek: 'Woche',
    greet: 'Hallo {name}', count: { one: '{n} Eintrag', other: '{n} Einträge' }
  };
  const dict = LANGS.map(lang => {
    const values = { ...entries, ...change[lang] };
    for (const k of omit) delete values[k];
    return `${lang}: ${JSON.stringify(values)}`;
  }).join(',\n');
  return `${markup}\n<script>const I18N = {${dict}};</script>\n<script>${code}</script>`;
}

// Positive Kontrolle und Regressionsfälle am unveränderten App-Quelltext.
test('app: aktueller Stand besteht die Prüfung', () => {
  assert.deepEqual(check(actualHtml()), []);
});
test('app: appearance fehlt in allen fünf Sprachen', () => {
  rejectsAllLanguages(editKey(actualHtml(), 'appearance', LANGS), 'appearance');
});
test('app: appearance fehlt in nur einer Sprache', () => {
  rejects(editKey(actualHtml(), 'appearance', ['fr']), 'fr hat in I18N nicht: appearance');
});
for (const key of [
  'appTitle', 'tpl_beer', 'tplh_beer', 'streakCurWeek', 'themeDark',
  'ivMonthly', 'perTotal', 'reviewCosts', 'hideBlur', 'sizeL', 'goalTotal', 'prevWeek'
]) {
  test(`app: verwendeter Schlüssel ${key} fehlt überall`, () => {
    rejectsAllLanguages(editKey(actualHtml(), key, LANGS), key);
  });
}
test('app: neue Vorlage muss neue Übersetzungen bekommen', () => {
  const html = replaceOnce(actualHtml(), "{ k: 'beer', emoji:", "{ k: 'newkind', emoji:");
  rejectsAllLanguages(html, 'tpl_newkind');
  rejectsAllLanguages(html, 'tplh_newkind');
});
test('app: umbenannter Platzhalter in einer Sprache', () => {
  rejects(editKey(actualHtml(), 'toastNr', ['fr'], v => v.replace('{name}', '{wrong}')), 'I18N.fr.toastNr.text: Platzhalter');
});
test('app: falscher Platzhalter in einer Pluralform', () => {
  rejects(editKey(actualHtml(), 'entriesCount', ['fr'], v => v.replace('{n}', '{wrong}')), 'I18N.fr.entriesCount.one: Platzhalter');
});
test('app: Platzhalter in allen Sprachen entfernt', () => {
  rejects(editKey(actualHtml(), 'toastNr', LANGS, v => v.replace('{name}', '')), 'ungenutzter Platzhalter-Parameter name');
});
test('app: fehlendes Argument am Aufruf', () => {
  rejects(replaceOnce(actualHtml(), "t('reviewTitle', { y })", "t('reviewTitle')"), 'Platzhalter-Parameter y');
});
test('app: nicht auflösbarer dynamischer Ausdruck', () => {
  rejects(replaceOnce(actualHtml(), "t('appearance')", 't(userInput)'), 'keine statische Quelle für userInput');
});

// Kleine unabhängige Fixtures sichern die Analyse-Mechanismen ab.
test('fixture: gültige statische, dynamische und HTML-Aufrufe', () => {
  const html = fixture(`
    const T = [{ k: 'water' }, { k: 'beer' }];
    T.map(x => t('tpl_' + x.k));
    T.map(x => t(\`tpl_\${x.k}\`));
    ['day', 'week'].map(p => t('per' + p[0].toUpperCase() + p.slice(1)));
    t(flag ? 'plain' : 'other');
    t('greet', { name }); t('count', { n: 2 });
    t(el.dataset.i18n);
  `, { markup: '<button data-i18n="appearance"></button>' });
  assert.deepEqual(check(html), []);
});
test('fixture: Kommentare, Strings und fremde Methoden sind keine t-Aufrufe', () => {
  assert.deepEqual(check(fixture(`
    // t('missing')
    /* t('missing') */
    const s = "t('missing')";
    widget.t('missing');
    t('plain');
  `)), []);
});
test('fixture: alle vier statischen HTML-Attribute werden geprüft', () => {
  for (const attr of ['data-i18n', 'data-i18n-html', 'data-i18n-aria', 'data-i18n-ph']) {
    rejectsAllLanguages(fixture('', { markup: `<input ${attr}="appearance">`, omit: ['appearance'] }), 'appearance');
  }
});
test('fixture: fehlende Metadaten werden erkannt', () => {
  rejectsAllLanguages(fixture('', { omit: ['locale'] }), 'locale');
});
test('fixture: Literal in verschachteltem Template wird geprüft', () => {
  rejectsAllLanguages(fixture("const html = `<b>${t('appearance')}</b>`;", { omit: ['appearance'] }), 'appearance');
});
test('fixture: dynamische Template-Literale lösen neue Listenelemente auf', () => {
  rejectsAllLanguages(fixture("['water', 'new'].map(k => t(`tpl_${k}`));"), 'tpl_new');
});
test('fixture: eine zusätzliche Tabellenzeile wird mitgeprüft', () => {
  rejectsAllLanguages(fixture("const rows = [[1,'plain']]; if (flag) rows.push([2,'missing']); rows.map(([v,k]) => t(k));"), 'missing');
});
test('fixture: Objektlookup kontrolliert alle Alternativen', () => {
  rejectsAllLanguages(fixture("const keys = { a: 'plain', b: 'missing' }; t(keys[k]);"), 'missing');
});
test('fixture: unbekannte Schlüsselquellen scheitern geschlossen', () => {
  rejects(fixture('t(getKey());'), 'nicht auflösbarer Übersetzungsschlüssel');
  rejects(fixture('const key = prompt(); t(key);'), 'nicht auflösbarer Übersetzungsschlüssel');
});
test('fixture: Platzhalter-Reihenfolge ist frei, Namen müssen gleich sein', () => {
  const change = Object.fromEntries(LANGS.map(l => [l, { greet: l === 'fr' ? '{b} {a}' : '{a} {b}' }]));
  assert.deepEqual(check(fixture("t('greet', { a: 1, b: 2 });", { change })), []);
});
test('fixture: fehlender und zusätzlicher Platzhalter in einer Sprache', () => {
  rejects(fixture("t('greet', { name });", { change: { fr: { greet: 'Salut' } } }), 'I18N.fr.greet.text: Platzhalter');
  rejects(fixture("t('greet', { name });", { change: { it: { greet: 'Ciao {name} {extra}' } } }), 'I18N.it.greet.text: Platzhalter');
});
test('fixture: Plural benötigt n und other, verschachtelte Duplikate scheitern', () => {
  rejects(fixture("t('count');"), 'Platzhalter-Parameter n');
  rejects(fixture("t('count', {n: 2});", { change: { es: { count: { one: '{n} uno' } } } }), 'Pluralform other fehlt');
  const duplicate = fixture("t('count', {n: 2});").replace('"one":"{n} Eintrag"', '"one":"{n} Eintrag","one":"{n} doppelt"');
  rejects(duplicate, 'doppelter Schlüssel one');
});
test('fixture: zusätzlicher Parameter bei Verzweigungen ist zulässig, wenn eine Alternative ihn braucht', () => {
  assert.deepEqual(check(fixture("t(flag ? 'plain' : 'greet', { name });")), []);
});
test('fixture: doppelte Schlüssel und alte Übersetzungspakete bleiben verboten', () => {
  const html = fixture("t('appearance');");
  rejects(html.replace('"appearance":"Darstellung"', '"appearance":"Darstellung","appearance":"Doppelt"'), 'Doppelter Schlüssel');
  rejects(html.replace(';</script>', "; const I18N_V99 = {de:{appearance:'Neu'}}; Object.assign(I18N.de,I18N_V99.de);</script>"), 'appearance wurde still überschrieben');
  rejects(html.replace('</script>\n<script>', '</script>\n<script>const I18N_V99 = {}; '), 'zusätzliches Übersetzungsobjekt');
  rejects(html.replace('</script>\n<script>', '</script>\n<script>Object.assign(I18N.de, {appearance:"Neu"}); '), 'kein Object.assign auf I18N');
});
