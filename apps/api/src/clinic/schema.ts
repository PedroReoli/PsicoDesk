import { z } from 'zod';

export const id = z.uuid();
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

export const schemas = {
  patients: z.strictObject({
    name: label(160),
    socialName: optionalText(160),
    birthDate: date.optional(),
    phone: optionalText(80),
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
export type RoleInput = z.infer<typeof roleSchema>;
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
export const loginInput = z.strictObject({ clinicId: id, username, password });
export const activateInput = loginInput.extend({ code: z.string().regex(/^[a-f0-9]{48}$/) });
export const teamModules = Object.keys(permissionsSchema.shape) as (keyof Permissions)[];
