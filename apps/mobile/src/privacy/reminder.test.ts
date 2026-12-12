import assert from 'node:assert/strict';
import { it } from 'node:test';
import { parseReminderTime } from './reminder.ts';

it('valida o horário local do lembrete diário', () => {
  assert.deepEqual(parseReminderTime('07:05'), { hour: 7, minute: 5 });
  assert.deepEqual(parseReminderTime('23:59'), { hour: 23, minute: 59 });
  for (const invalid of ['24:00', '12:60', '7:5', '12:30Z', ''])
    assert.equal(parseReminderTime(invalid), null);
});
