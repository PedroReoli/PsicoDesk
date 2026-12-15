import { expect, it } from 'vitest';
import { historyFilter, historyEntry } from '../../clinic-web/history-filter.js';

it('combina texto, nome, data local inclusiva e tipo sem confundir o autor com uma menção', () => {
  const create = (createdAt: string) =>
    historyEntry({
      id: 'one',
      authorName: 'Cláudia',
      body: 'Reavaliação com Luís',
      createdAt,
      amendmentOf: 'parent',
    });
  const filter = historyFilter({
    from: '2026-01-31',
    to: '2026-01-31',
    author: 'claudia',
    query: 'reavaliacao',
    kind: 'amendment',
  });
  const start = create(new Date(2026, 0, 31, 0, 0).toISOString());
  expect(filter.matches(start)).toBe(true);
  expect(filter.matches(create(new Date(2026, 0, 31, 23, 59, 59).toISOString()))).toBe(true);
  expect(filter.matches(create(new Date(2026, 1, 1).toISOString()))).toBe(false);
  expect(filter.matches(create(new Date(2026, 0, 30, 23, 59).toISOString()))).toBe(false);
  expect(historyFilter({ author: 'luis' }).matches(start)).toBe(false);
  expect(historyFilter({ query: 'luis' }).matches(start)).toBe(true);
  expect(historyFilter({ query: '31/01/2026' }).matches(start)).toBe(true);
  expect(historyFilter({ kind: 'original' }).matches(start)).toBe(false);
  expect(historyFilter({ to: '2026-01-31' }).matches(create(''))).toBe(false);
  expect(historyFilter({ from: '2026-02-01', to: '2026-01-31' }).invalid).toBe(true);
});
