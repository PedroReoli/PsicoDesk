import assert from 'node:assert/strict';
import {
  catalog,
  disciplines,
  modalities,
  encounterIssue,
  reportModels,
} from '../apps/api/clinic-web/care.js';

const templates = new Map();
let scenarios = 0;
function check({ title, fields, rules = {} }) {
  assert.equal(new Set(fields).size, fields.length, title + ' tem campos repetidos');
  const choices = {};
  const cases = modalities.map((modality) => ({ modality }));
  for (const [field, rule] of Object.entries(rules)) {
    assert.ok(fields.includes(field), title + ' · ' + field);
    if (rule.options) {
      assert.ok(
        rule.options.length && new Set(rule.options).size === rule.options.length,
        title + ' · ' + field,
      );
      choices[field] = rule.options[0];
      for (const value of rule.options.slice(1))
        cases.push({ modality: 'Presencial', override: { [field]: value } });
    }
    if (rule.when) {
      const options = rule.when.field === 'modality' ? modalities : rules[rule.when.field]?.options;
      assert.ok(
        rule.when.values.length && rule.when.values.every((value) => options?.includes(value)),
        title + ' · condição inválida em ' + field,
      );
    }
  }
  if (!Object.keys(rules).length) return;
  for (const { modality, override } of cases) {
    const values = { ...choices, ...override };
    const visible = (rule) =>
      !rule.when ||
      rule.when.values.includes(
        rule.when.field === 'modality' ? modality : values[rule.when.field],
      );
    for (const [field, rule] of Object.entries(rules)) {
      if (!visible(rule)) delete values[field];
      else values[field] ??= rule.widget === 'odontogram' ? '16 | Oclusal | Exemplo' : 'Exemplo';
    }
    const issue = encounterIssue(title, modality, values);
    assert.equal(issue, undefined, title + ' · ' + modality + ' · ' + issue);
    for (const [field, rule] of Object.entries(rules)) {
      if (visible(rule) && !rule.required) continue;
      const invalid = { ...values, [field]: visible(rule) ? '' : 'Conteúdo oculto' };
      assert.ok(
        encounterIssue(title, modality, invalid),
        title + ' · ' + field + ' aceitou valor incompatível',
      );
    }
    scenarios++;
  }
}
for (const area of [null, ...disciplines]) {
  const items = catalog(area);
  assert.equal(
    new Set(items.map((m) => m.title)).size,
    items.length,
    'Modelo duplicado em ' + area,
  );
  for (const item of items) {
    if (templates.has(item.title)) assert.deepEqual(item, templates.get(item.title));
    else {
      check(item);
      templates.set(item.title, item);
    }
  }
  console.log(
    area ?? 'Geral',
    '·',
    items.length,
    'modelos ·',
    reportModels(area).length,
    'documentos',
  );
}
console.log(
  templates.size,
  'modelos distintos ·',
  scenarios,
  'cenários de formulários guiados verificados',
);
