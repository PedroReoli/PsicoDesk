import { disciplines } from '../../clinic-web/care.js';
import { z } from 'zod';

// PostgreSQL returns lowercase UUIDs. Use the same value when binding ciphertext to a resource.
export const id = z.uuid().toLowerCase();
export const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_.-]{3,80}$/);
export const password = z.string().min(12).max(128);
const label = (max: number) => z.string().trim().min(2).max(max);
const optionalText = (max: number) => z.string().trim().max(max).optional();
const cents = z.number().int().positive().max(2_000_000_000);
const date = z.iso.date();
const dateTime = z.iso.datetime({ offset: true });

export const attendanceQuery = z
  .strictObject({ from: dateTime, to: dateTime })
  .refine(({ from, to }) => {
    const span = Date.parse(to) - Date.parse(from);
    return span > 0 && span <= 366 * 86400000;
  });

export const schemas = {
  patients: z.strictObject({
    name: label(160),
    socialName: optionalText(160),
    birthDate: date.optional(),
    phone: optionalText(80),
    reminderChannel: z.enum(['none', 'whatsapp']).optional(),
    email: optionalText(254),
    cpf: optionalText(20),
    guardian: optionalText(160),
    guardianPhone: optionalText(80),
    notes: optionalText(10_000),
    status: z.enum(['active', 'inactive', 'archived']).default('active'),
  }),
  schedule: z
    .strictObject({
      patientId: id,
      professionalId: id,
      startsAt: dateTime,
      endsAt: dateTime,
      status: z.enum(['scheduled', 'confirmed', 'completed', 'cancelled', 'no_show']),
      kind: z.enum(['individual', 'couple', 'family', 'group', 'assessment']),
      cancellationReason: optionalText(500),
    })
    .refine(({ startsAt, endsAt }) => Date.parse(endsAt) > Date.parse(startsAt)),
  records: z.strictObject({
    patientId: id,
    body: label(100_000),
    amendmentOf: id.optional(),
    appointmentId: id.optional(),
  }),
  billing: z.strictObject({
    patientId: id,
    description: label(240),
    amount: cents,
    dueDate: date,
    status: z.enum(['pending', 'overdue', 'cancelled']).default('pending'),
  }),
  payments: z.strictObject({
    chargeId: id,
    amount: cents,
    method: z.enum(['cash', 'pix', 'card', 'transfer', 'other']),
    paidAt: dateTime,
  }),
  documents: z.strictObject({
    patientId: id.optional(),
    title: label(200),
    type: z.enum(['declaration', 'receipt', 'report', 'consent', 'other']),
    content: z.string().min(1).max(1_000_000),
  }),
} as const;
export const moduleSchema = z.enum([
  'patients',
  'schedule',
  'records',
  'billing',
  'payments',
  'documents',
]);
export type Module = z.infer<typeof moduleSchema>;
export const access = z.enum(['none', 'read', 'write']);
export const permissionsSchema = z.strictObject({
  patients: access,
  schedule: access,
  records: access,
  careReports: access.default('none'),
  mfaPolicy: z.enum(['optional', 'required']).optional(),
  reception: access.optional(),
  research: access.default('none'),
  billing: access,
  documents: access,
  reports: z.enum(['none', 'read']),
  team: z.enum(['none', 'read']),
});
export type Permissions = z.infer<typeof permissionsSchema>;
export const roleSchema = z.strictObject({
  name: label(80),
  permissions: permissionsSchema,
  linkedPatientsOnly: z.boolean(),
});
export const membershipToken = z.string().regex(/^[a-f0-9]{64}$/);
export const updateRoleSchema = roleSchema.extend({
  version: z.number().int().positive(),
  expectedMembership: membershipToken
    .optional()
    .describe(
      'Copie membership de GET /roles/{id}/impact para detectar mudanças de equipe entre a revisão e a gravação.',
    ),
});
const roleAccess = roleSchema.omit({ name: true });
const accountCount = z.number().int().nonnegative();
export const roleChange = z.strictObject({
  version: z.number().int().positive(),
  previous: roleAccess.nullable(),
  current: roleAccess,
  renamed: z.boolean(),
  accounts: z.strictObject({ active: accountCount, pending: accountCount, inactive: accountCount }),
});
export type RoleInput = z.infer<typeof roleSchema>;
export const profileSchema = z.strictObject({
  discipline: z.enum(disciplines),
  registration: label(120).regex(/^[^\r\n]+$/),
  specialty: optionalText(120),
});
export type CareProfile = z.infer<typeof profileSchema>;
export const personSchema = z.strictObject({ name: label(120), username, roleId: id });
export const roleAssignment = z.strictObject({ roleId: id, active: z.boolean() });
export const createRecordInput = z.strictObject({ data: z.unknown(), requestId: id.optional() });
export const recordInput = z.strictObject({
  data: z.unknown(),
  version: z.number().int().positive().optional(),
});
export const listInput = z.strictObject({
  patientId: id.optional(),
  before: id.optional(),
});
const credentials = z.strictObject({ clinicId: id, username, password });
const factor = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^(?:[0-9]{6}|[0-9a-f]{32})$/);
export const loginInput = credentials.extend({ factor: factor.optional() });
export const mfaStart = z.strictObject({ password, factor: factor.optional() });
export const mfaConfirm = z.strictObject({ code: z.string().regex(/^[0-9]{6}$/) });
export const activateInput = credentials.extend({ code: z.string().regex(/^[a-f0-9]{48}$/) });
export const teamModules = Object.keys(permissionsSchema.shape).filter(
  (k) => k !== 'mfaPolicy',
) as (keyof Permissions)[];

export const auditQuery = z.strictObject({
  before: z
    .string()
    .regex(/^[1-9]\d{0,18}$/)
    .refine((v) => BigInt(v) <= 9223372036854775807n)
    .optional(),
  result: z.enum(['success', 'denied', 'failure']).optional(),
  staffId: id.optional(),
  patientId: id.optional(),
  resourceId: z.union([id, z.string().regex(/^import-[a-f0-9]{32}$/)]).optional(),
});
export const restrictedInput = z.strictObject({
  requestId: id,
  body: z.string().trim().min(10).max(20000),
  amendmentOf: id.optional(),
});
export const encounterInput = z.strictObject({
  requestId: id,
  template: label(120),
  occurredAt: dateTime,
  modality: z.enum([
    'Presencial',
    'Remoto',
    'Domiciliar',
    'Grupo',
    'Contato com a rede',
    'Registro documental',
  ]),
  fields: z.record(z.string().min(1).max(160), z.string().trim().max(10000)),
  notes: optionalText(20000),
  appointmentId: id.optional(),
});

const line = (size: number) => label(size).regex(/^[^\r\n]+$/);
const nutritionPlan = z.strictObject({
  date: date.refine(
    (value) =>
      value >= '0001-01-01' &&
      value <= new Date(Date.now() + 14 * 3600000).toISOString().slice(0, 10),
  ),
  time: z.iso.time({ precision: -1 }),
  energy: line(120),
  consistency: line(180),
  macros: label(1000),
  micros: label(1000),
  distribution: label(500),
  meals: z
    .array(
      z.strictObject({
        name: line(100),
        schedule: line(100),
        portions: label(1500),
        alternatives: optionalText(1000),
      }),
    )
    .min(1)
    .max(16),
});
export const reportInput = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('draft'),
    requestId: id,
    previousId: id.optional(),
    draft: z
      .strictObject({
        title: line(100),
        requester: line(180),
        recipient: line(180),
        purpose: line(500),
        place: line(160),
        body: z.string().trim().min(20).max(30000),
        nutrition: nutritionPlan.optional(),
        validity: line(500).optional(),
        medical: z
          .strictObject({
            identityChecked: z.literal(true),
            cpf: z
              .string()
              .regex(/^\d{11}$/)
              .nullable(),
            rqe: line(80).nullable(),
            contact: line(180),
            address: line(300),
            startedOn: date.refine(
              (day) =>
                day >= '0001-01-01' &&
                day <= new Date(Date.now() + 14 * 3600000).toISOString().slice(0, 10),
            ),
            therapy: label(4000),
            prognosis: label(2000),
            diagnosis: z
              .strictObject({ consentId: id, text: line(500), confirmed: z.literal(true) })
              .nullable(),
          })
          .optional(),
      })
      .refine((draft) => (draft.title === 'Plano alimentar') === (draft.nutrition !== undefined)),
  }),
  z.strictObject({
    action: z.literal('review'),
    requestId: id,
    previousId: id,
    confirmed: z.literal(true),
  }),
  z.strictObject({
    action: z.literal('deliver'),
    requestId: id,
    previousId: id,
    confirmed: z.literal(true),
    delivery: z.strictObject({
      receivedBy: line(180),
      authority: line(500),
      channel: z.enum(['Presencial', 'Canal eletrônico seguro', 'Outro meio autorizado']),
      deliveredAt: dateTime.refine((value) => Date.parse(value) <= Date.now()),
      reference: line(500),
      feedback: label(2000),
      interview: z
        .discriminatedUnion('status', [
          z.strictObject({
            status: z.literal('held'),
            occurredAt: dateTime,
            participants: line(300),
          }),
          z.strictObject({
            status: z.literal('prevented'),
            reason: z.string().trim().min(10).max(2000),
          }),
        ])
        .optional(),
    }),
  }),
]);
export type ReportInput = z.infer<typeof reportInput>;

export const summaryQuery = z.strictObject({
  kind: z.enum(['allergies', 'medications']),
  id: id.optional(),
});
const summaryFields = {
  requestId: id,
  previousId: id.nullable(),
  status: z.enum(['unknown', 'none', 'reported']),
  source: label(240),
  review: label(1500),
};
const detail = z.string().trim().min(1).max(240);
export const summaryInput = z
  .discriminatedUnion('kind', [
    z.strictObject({
      ...summaryFields,
      kind: z.literal('allergies'),
      items: z
        .array(
          z.strictObject({
            substance: detail,
            reaction: detail,
            when: detail,
            certainty: z.enum(['suspected', 'confirmed']),
            severity: z.enum(['unknown', 'mild', 'moderate', 'severe']),
          }),
        )
        .max(60),
    }),
    z.strictObject({
      ...summaryFields,
      kind: z.literal('medications'),
      items: z
        .array(
          z.strictObject({
            name: detail,
            regimen: z.string().trim().min(1).max(500),
            use: z.enum(['current', 'uncertain']),
          }),
        )
        .max(60),
    }),
  ])
  .refine((data) => data.items.length > 0 === (data.status === 'reported'));

const summaryMeta = {
  id,
  version: z.number().int().positive(),
  author: z.string(),
  createdAt: z.iso.datetime({ offset: true }),
};
export const summaryEntry = z.discriminatedUnion('kind', [
  summaryInput.options[0].omit({ requestId: true }).extend(summaryMeta),
  summaryInput.options[1].omit({ requestId: true }).extend(summaryMeta),
]);

const consentDecision = {
  requestId: id,
  decidedOn: date.refine(
    (d) => d >= '0001-01-01' && d <= new Date(Date.now() + 14 * 3600000).toISOString().slice(0, 10),
  ),
  evidence: label(500),
  representative: z.strictObject({ name: label(160), authority: label(200) }).nullable(),
};
export const consentInput = z.discriminatedUnion('action', [
  z
    .strictObject({
      ...consentDecision,
      action: z.enum(['grant', 'decline']),
      purpose: z.enum([
        'care',
        'telehealth',
        'sharing',
        'diagnosis',
        'recording',
        'research',
        'other',
      ]),
      scope: label(1000),
      recipient: z.string().trim().max(200),
      expiresOn: date.nullable(),
    })
    .refine(
      (d) =>
        (d.purpose !== 'sharing' || d.recipient.length >= 2) &&
        (d.purpose !== 'diagnosis' ||
          (d.recipient.length >= 2 &&
            d.recipient.length <= 180 &&
            d.scope.length <= 500 &&
            !/[\r\n]/.test(d.recipient + d.scope))) &&
        (!d.expiresOn || (d.action === 'grant' && d.expiresOn >= d.decidedOn)),
    ),
  z.strictObject({ ...consentDecision, action: z.literal('revoke'), revokes: id }),
]);

export const observationPair = z
  .strictObject({
    first: id.describe('UUID da medida de data anterior.'),
    last: id.describe('UUID de outra medida, em data posterior.'),
  })
  .refine((q) => q.first !== q.last);
export const observationInput = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('measure'),
    requestId: id,
    indicator: label(120),
    method: label(160),
    unit: z.string().trim().min(1).max(40),
    value: z.string().regex(/^-?(0|[1-9][0-9]{0,8})([.][0-9]{1,6})?$/),
    observedOn: date.refine(
      (d) =>
        d >= '0001-01-01' && d <= new Date(Date.now() + 14 * 3600000).toISOString().slice(0, 10),
    ),
    context: z.string().trim().max(1000),
  }),
  z.strictObject({ action: z.literal('void'), requestId: id, voids: id, reason: label(1000) }),
]);

export const followUpQuery = z
  .strictObject({
    patientId: id.optional(),
    taskId: id.optional(),
    after: id.optional(),
    dueFrom: date
      .refine((value) => !value.startsWith('0000'))
      .optional()
      .describe('Primeiro vencimento incluído (AAAA-MM-DD).'),
    dueTo: date
      .refine((value) => !value.startsWith('0000'))
      .optional()
      .describe('Último vencimento incluído (AAAA-MM-DD).'),
    unavailable: z
      .literal('true')
      .optional()
      .describe('Somente pendências abertas cujo responsável não pode mais atualizar o caso.'),
    state: z.enum(['open', 'closed']).default('open'),
    mine: z.enum(['true', 'false']).default('false'),
  })
  .refine((q) => !q.taskId || Boolean(q.patientId))
  .refine((q) => !q.dueFrom || !q.dueTo || q.dueFrom <= q.dueTo)
  .refine((q) => !q.taskId || (!q.dueFrom && !q.dueTo && !q.unavailable))
  .refine((q) => !q.unavailable || q.state === 'open');
const eventDate = date.refine(
  (d) => d >= '0001-01-01' && d <= new Date(Date.now() + 14 * 3600000).toISOString().slice(0, 10),
);
const assessment = z.strictObject({
  assessedOn: eventDate,
  observed: label(1000),
  outcome: z.enum(['progressing', 'stable', 'regressed', 'achieved', 'partial', 'unmet']),
});
export const groupAmendInput = z.strictObject({
  requestId: id,
  expectedVersion: z.number().int().min(0).max(2147483646),
  reason: label(500),
  body: z.string().trim().min(10).max(6000),
});

export const groupSessionInput = z
  .strictObject({
    requestId: id,
    series: line(100),
    heldOn: eventDate,
    duration: z.number().int().min(1).max(720),
    objective: label(1000),
    intervention: label(4000),
    plan: label(2000),
    participants: z
      .array(z.strictObject({ patientId: id, note: z.string().trim().min(10).max(5000) }))
      .min(2)
      .max(30),
  })
  .refine(
    (input) =>
      new Set(input.participants.map((p) => p.patientId)).size === input.participants.length,
  );
export const followUpInput = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('create'),
    requestId: id,
    kind: z.enum(['referral', 'exam', 'return', 'review', 'feedback', 'other', 'goal']),
    goal: z
      .strictObject({
        agreedOn: eventDate,
        priority: label(500),
        indicator: label(500),
        baseline: label(500),
        target: label(500),
        actions: label(2000),
      })
      .optional(),
    destination: label(200).optional(),
    requestedOn: eventDate.optional(),
    description: label(2000),
    assigneeId: id,
    dueDate: date,
  }),
  z.strictObject({
    action: z.literal('update'),
    requestId: id,
    previousId: id,
    assigneeId: id,
    dueDate: date,
    progress: label(2000),
  }),
  z.strictObject({
    action: z.literal('assess'),
    requestId: id,
    previousId: id,
    assessment,
    progress: label(2000),
    dueDate: date,
  }),
  z.strictObject({
    action: z.literal('accept'),
    requestId: id,
    previousId: id,
    progress: label(2000),
  }),
  z.strictObject({
    action: z.enum(['receive', 'correct']),
    requestId: id,
    previousId: id,
    progress: label(2000),
    result: z.strictObject({ source: label(200), reference: label(300), receivedOn: eventDate }),
  }),
  z.strictObject({
    action: z.literal('attempt'),
    requestId: id,
    previousId: id,
    progress: label(2000),
    attempt: z.strictObject({
      attemptedOn: eventDate,
      channel: label(120),
      reason: z.enum(['unanswered', 'invalid', 'unconfirmed', 'other']),
      escalatedTo: label(200).optional(),
      nextOn: date,
    }),
  }),
  z.strictObject({
    action: z.literal('review'),
    requestId: id,
    previousId: id,
    progress: label(2000),
    reviewedOn: eventDate,
  }),
  z.strictObject({
    action: z.literal('done'),
    assessment: assessment.optional(),
    requestId: id,
    previousId: id,
    progress: label(2000),
    communication: z
      .strictObject({ recipient: label(200), channel: label(120), communicatedOn: eventDate })
      .optional(),
    reply: z
      .strictObject({
        source: label(200),
        receivedOn: date.refine(
          (d) =>
            d >= '0001-01-01' &&
            d <= new Date(Date.now() + 14 * 3600000).toISOString().slice(0, 10),
        ),
        continuity: label(2000),
      })
      .optional(),
  }),
  z.strictObject({
    action: z.literal('cancelled'),
    requestId: id,
    previousId: id,
    progress: label(2000),
  }),
]);

export const reminderInput = z.strictObject({ version: z.number().int().positive() });
export const reservationInvite = z.strictObject({
  version: z.number().int().positive(),
  action: z.enum(['issue', 'revoke', 'video']),
  room: z.url().max(400).optional(),
  alternatives: z.array(dateTime).max(3).optional(),
});
export const reservationResponse = z.strictObject({
  invitation: z.string().regex(/^[A-Za-z0-9_-]{80,2048}$/),
  action: z.enum(['view', 'confirm']),
  choice: dateTime.optional(),
});
