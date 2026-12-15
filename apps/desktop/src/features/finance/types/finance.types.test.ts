import { describe, expect, it } from 'vitest';
import { summarizeCharges, formatCurrency, parseCurrencyToMinor } from './finance.types';
describe('currency', () => {
  it('converte valor brasileiro em centavos', () => {
    expect(parseCurrencyToMinor('R$ 1.234,56')).toBe(123456);
  });
  it('formata centavos sem perder precisão', () => {
    expect(formatCurrency(896000)).toContain('8.960,00');
  });
});

it.each([
  ['10.50', 1050],
  ['10.5', 1050],
  ['10,5', 1050],
  ['1.234', 123400],
  ['0,01', 1],
  ['123', 12300],
] as const)('converte %s para centavos', (value, cents) => {
  expect(parseCurrencyToMinor(value)).toBe(cents);
});
it.each([
  '1e3',
  '1,000',
  '-1',
  '10.5000',
  '1 2',
  '12.34,50',
  '1.222.22',
  '1,2,3',
  '9007199254740992',
])('recusa %s', (value) => {
  expect(parseCurrencyToMinor(value)).toBe(0);
});
it('separa parcelas recebidas do saldo e exclui cancelamentos', () => {
  expect(
    summarizeCharges([
      { amountMinor: 1000, paidMinor: 300, status: 'overdue' },
      { amountMinor: 800, paidMinor: 0, status: 'pending' },
      { amountMinor: 500, paidMinor: 500, status: 'paid' },
      { amountMinor: 900, paidMinor: 0, status: 'cancelled' },
    ]),
  ).toEqual({ received: 800, remaining: 1500, overdue: 700 });
});
