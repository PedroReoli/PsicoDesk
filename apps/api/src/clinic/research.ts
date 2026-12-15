import { z } from 'zod';
import { errors } from '../domain/errors.js';
import { id } from './schema.js';

const text = (max: number) => z.string().trim().min(2).max(max);
const day = z.iso
  .date()
  .refine(
    (d) => d >= '0001-01-01' && d <= new Date(Date.now() + 14 * 3600000).toISOString().slice(0, 10),
  );
export const researchPlan = z.strictObject({
  title: text(200),
  revision: text(80),
  investigator: text(160),
  institution: text(200),
  purpose: text(2000),
  dataPlan: text(2000),
  consentPlan: text(1500),
});
const plan = researchPlan;
const base = { requestId: id, occurredOn: day };
const change = { ...base, previousId: id };
const opinion = { ...change, committee: text(200), reference: text(200) };
export const researchInput = z.discriminatedUnion('action', [
  z.strictObject({ ...base, action: z.literal('register'), plan }),
  z.strictObject({ ...change, action: z.literal('amend'), plan, reason: text(1500) }),
  z.strictObject({ ...opinion, action: z.literal('approval'), reviewOn: z.iso.date() }),
  z.strictObject({ ...opinion, action: z.literal('rejection'), reason: text(1500) }),
  z.strictObject({
    ...change,
    action: z.literal('check'),
    reason: text(1500),
    reviewOn: z.iso.date(),
  }),
  z.strictObject({ ...change, action: z.literal('suspend'), reason: text(1500) }),
  z.strictObject({
    ...change,
    action: z.literal('close'),
    reference: text(200),
    reason: text(1500),
  }),
]);
export const researchQuery = z.strictObject({ protocolId: id.optional(), before: id.optional() });
const calendarDay = z.iso.date().refine((d) => d >= '0001-01-01');
export const reviewQuery = z
  .strictObject({
    asOf: calendarDay.describe('Data local de referência em AAAA-MM-DD.'),
    through: calendarDay.describe('Dia final inclusivo, de zero a 90 dias após asOf.'),
    after: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}_[a-f0-9-]{36}$/)
      .refine(
        (value) =>
          calendarDay.safeParse(value.slice(0, 10)).success &&
          id.safeParse(value.slice(11)).success,
      )
      .optional()
      .describe('Copie next da página anterior sem alterar as datas.'),
  })
  .refine(
    (q) => q.through >= q.asOf && Date.parse(q.through) - Date.parse(q.asOf) <= 90 * 86400000,
  );
export const reviewItem = z.object({
  id,
  protocolId: id,
  title: researchPlan.shape.title,
  revision: researchPlan.shape.revision,
  investigator: researchPlan.shape.investigator,
  reviewOn: calendarDay,
  timing: z.enum(['overdue', 'today', 'upcoming']),
});
const count = z.number().int().nonnegative();
export const reviewPage = z.object({
  totals: z.object({ overdue: count, today: count, upcoming: count }),
  items: z.array(reviewItem).max(50),
  next: z.string().nullable(),
});

export type ResearchEvent = z.infer<typeof researchInput>;
export type ResearchSnapshot = {
  plan: z.infer<typeof plan>;
  status: 'pending' | 'approved' | 'rejected' | 'suspended' | 'closed';
  version: number;
  author: string;
  event: ResearchEvent;
  opinion?: { committee: string; reference: string; decidedOn: string; reviewOn?: string };
};
export function nextResearch(
  input: ResearchEvent,
  author: string,
  prev?: ResearchSnapshot,
): ResearchSnapshot {
  if (input.action === 'register')
    return { plan: input.plan, status: 'pending', version: 1, author, event: input };
  if (!prev || prev.status === 'closed')
    throw errors.conflict('Protocolo encerrado ou indisponível.');
  if (input.occurredOn < prev.event.occurredOn)
    throw errors.badRequest('A data antecede o último evento.');
  const current = { ...prev, version: prev.version + 1, author, event: input };
  switch (input.action) {
    case 'amend':
      if (input.plan.revision === prev.plan.revision)
        throw errors.badRequest('Identifique a nova versão do protocolo.');
      return {
        plan: input.plan,
        status: 'pending',
        version: current.version,
        author,
        event: input,
      };
    case 'approval':
    case 'rejection': {
      if (!['pending', 'suspended'].includes(prev.status))
        throw errors.conflict('Esta versão não aguarda parecer.');
      if (input.action === 'approval' && input.reviewOn < input.occurredOn)
        throw errors.badRequest('A conferência não pode anteceder o parecer.');
      const opinion = {
        committee: input.committee,
        reference: input.reference,
        decidedOn: input.occurredOn,
      };
      return input.action === 'approval'
        ? { ...current, status: 'approved', opinion: { ...opinion, reviewOn: input.reviewOn } }
        : { ...current, status: 'rejected', opinion };
    }
    case 'check':
      if (prev.status !== 'approved' || !prev.opinion)
        throw errors.conflict('Confira a versão com aprovação registrada.');
      if (input.reviewOn <= input.occurredOn)
        throw errors.badRequest('Indique a próxima conferência após o evento.');
      return { ...current, opinion: { ...prev.opinion, reviewOn: input.reviewOn } };
    case 'suspend':
      if (prev.status !== 'approved')
        throw errors.conflict('Só é possível suspender uma versão com aprovação registrada.');
      return { ...current, status: 'suspended' };
    case 'close':
      return { ...current, status: 'closed' };
  }
}
