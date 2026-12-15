import type { z } from 'zod';
import type { followUpInput } from './schema.js';
import { errors } from '../domain/errors.js';

type Change = z.infer<typeof followUpInput>;
export type ReferralState = {
  destination?: string;
  accepted?: boolean;
  reply?: Extract<Change, { action: 'done' }>['reply'];
};

// Acceptance belongs to the current internal assignee, never to the external service.
export function referralState(
  input: Change,
  previous: ReferralState,
  reassigned: boolean,
  historical = false,
): ReferralState {
  const invalid = () =>
    errors.badRequest('Confira o destino, o aceite do responsável e a contrarreferência.');
  if (input.action === 'create') {
    if (input.kind !== 'referral') {
      if (input.destination) throw invalid();
      return {};
    }
    if (!input.destination) {
      if (historical) return {}; // Legacy free-text referral.
      throw invalid();
    }
    return { destination: input.destination, accepted: false };
  }
  const { destination, accepted } = previous;
  if (!destination) {
    if (input.action === 'accept' || (input.action === 'done' && input.reply)) throw invalid();
    return {};
  }
  if (input.action === 'accept') {
    if (accepted) throw invalid();
    return { destination, accepted: true };
  }
  if (input.action === 'done') {
    if (!accepted || !input.reply) throw invalid();
    return { destination, accepted, reply: input.reply };
  }
  return { destination, accepted: !reassigned && accepted === true };
}
