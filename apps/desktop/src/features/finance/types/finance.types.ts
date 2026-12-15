export type ChargeStatus = 'pending' | 'overdue' | 'paid' | 'cancelled';
export interface Charge {
  id: string;
  patientId: string;
  patientName: string;
  description: string;
  amountMinor: number;
  paidMinor: number;
  dueDate: string;
  status: ChargeStatus;
  createdAt: string;
}
export type PaymentMethod = 'cash' | 'pix' | 'card' | 'transfer' | 'other';
export interface PaymentInput {
  amountMinor: number;
  method: PaymentMethod;
  paidAt: string;
}
export interface ChargeInput {
  patientId: string;
  description: string;
  amountMinor: number;
  dueDate: string;
}
export function parseCurrencyToMinor(value: string) {
  const raw = value.trim().replace(/^R\$\s*/, '');
  const match =
    /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(raw) ?? /^(\d+)\.(\d{1,2})$/.exec(raw);
  if (!match?.[1]) return 0;
  const cents = Number(match[1].replaceAll('.', '') + (match[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : 0;
}
export function summarizeCharges(charges: Pick<Charge, 'amountMinor' | 'paidMinor' | 'status'>[]) {
  let received = 0;
  let remaining = 0;
  let overdue = 0;
  for (const charge of charges) {
    if (charge.status === 'cancelled') continue;
    received += charge.paidMinor;
    const balance = charge.amountMinor - charge.paidMinor;
    remaining += balance;
    if (charge.status === 'overdue') overdue += balance;
  }
  return { received, remaining, overdue };
}
export function formatCurrency(amountMinor: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
    amountMinor / 100,
  );
}
