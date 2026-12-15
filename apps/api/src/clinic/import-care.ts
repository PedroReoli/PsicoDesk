import { goalState, type GoalState } from './care-goals.js';
import { examState, type ExamState } from './exam.js';
import { referralState, type ReferralState } from './referral.js';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { errors } from '../domain/errors.js';
import { ClinicCipher, digest } from './crypto.js';
import {
  id,
  username,
  summaryInput,
  consentInput,
  observationInput,
  followUpInput,
} from './schema.js';

const event = { patientId: id, author: username, createdAt: z.iso.datetime({ offset: true }) };
const version = z.number().int().positive().max(30000);
export const clinicalHistory = z.strictObject({
  summaries: z.array(z.strictObject({ ...event, version, input: summaryInput })).max(30000),
  observations: z.array(z.strictObject({ ...event, input: observationInput })).max(30000),
  followUps: z
    .array(
      z.strictObject({ ...event, version, taskId: id, input: z.record(z.string(), z.unknown()) }),
    )
    .max(30000),
});
export const consentHistory = z.array(z.strictObject({ ...event, input: consentInput })).max(30000);
type Person = { id: string; name: string };
type History = z.infer<typeof clinicalHistory> & { consents?: z.infer<typeof consentHistory> };
type Task = GoalState &
  ExamState &
  ReferralState & {
    id: string;
    patient: string;
    assignee: Person;
    due: string;
    version: number;
    closed: boolean;
    description: string;
    kind: string;
  };
const inconsistent = () =>
  errors.badRequest(
    'Histórico clínico inconsistente. Confira pacientes, autores e revisões na origem.',
  );
export async function importCare(
  db: PoolClient,
  cipher: ClinicCipher,
  clinic: string,
  data: History,
  patients: Set<string>,
  staff: (login: string) => Person,
  importReference: string,
) {
  const seen = new Set<string>();
  function authorFor(event: { patientId: string; author: string }, id: string) {
    if (!patients.has(event.patientId) || seen.has(id.toLowerCase())) throw inconsistent();
    seen.add(id.toLowerCase());
    return staff(event.author);
  }
  const summaries = new Map<string, { id: string; version: number }>();
  for (const entry of data.summaries) {
    const { patientId, version, createdAt, input } = entry;
    const { requestId, previousId, ...body } = input;
    const author = authorFor(entry, requestId);
    const key = patientId + '/' + body.kind;
    const previous = summaries.get(key);
    if ((previous?.id ?? null) !== previousId || (previous?.version ?? 0) + 1 !== version)
      throw inconsistent();
    const encrypted = cipher.seal([clinic, 'summary', patientId, body.kind, requestId].join('/'), {
      ...body,
      author: author.name,
      requestHash: digest(JSON.stringify(input)),
    });
    await db.query(
      `INSERT INTO clinic_care_summary(clinic_id,patient_id,author_id,id,kind,previous_id,version,ciphertext,created_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        clinic,
        patientId,
        author.id,
        requestId,
        body.kind,
        previousId,
        version,
        encrypted,
        createdAt,
      ],
    );
    summaries.set(key, { id: requestId, version });
  }
  const measurements = new Map<string, { patient: string; author: string }>();
  for (const entry of data.observations) {
    const { patientId, createdAt, input } = entry;
    const { requestId, ...body } = input;
    const author = authorFor(entry, requestId);
    if (body.action === 'void') {
      const prior = measurements.get(body.voids);
      if (prior?.patient !== patientId || prior.author !== author.id) throw inconsistent();
      measurements.delete(body.voids);
    } else measurements.set(requestId, { patient: patientId, author: author.id });
    const encrypted = cipher.seal([clinic, 'observation', patientId, requestId].join('/'), {
      ...body,
      author: author.name,
      requestHash: digest(JSON.stringify(input)),
    });
    await db.query(
      `INSERT INTO clinic_observations(clinic_id,id,patient_id,author_id,voids,ciphertext,created_at)
    VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [
        clinic,
        requestId,
        patientId,
        author.id,
        body.action === 'void' ? body.voids : null,
        encrypted,
        createdAt,
      ],
    );
  }
  const grants = new Map<string, { patient: string; decidedOn: string }>();
  const decisions = { grant: 0, decline: 0, revoke: 0 };
  for (const entry of data.consents ?? []) {
    const { patientId, createdAt, input } = entry;
    const { requestId, ...body } = input;
    const author = authorFor(entry, requestId);
    if (body.action === 'revoke') {
      const grant = grants.get(body.revokes);
      if (grant?.patient !== patientId || body.decidedOn < grant.decidedOn) throw inconsistent();
      grants.delete(body.revokes);
    } else if (body.action === 'grant') {
      grants.set(requestId, { patient: patientId, decidedOn: body.decidedOn });
    }
    const encrypted = cipher.seal([clinic, 'consent', patientId, requestId].join('/'), {
      ...body,
      importReference,
      author: author.name,
      requestHash: digest(JSON.stringify(input)),
    });
    await db.query(
      `INSERT INTO clinic_consents(clinic_id,id,patient_id,author_id,revokes,ciphertext,created_at)
       VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [
        clinic,
        requestId,
        patientId,
        author.id,
        body.action === 'revoke' ? body.revokes : null,
        encrypted,
        createdAt,
      ],
    );
    decisions[body.action]++;
  }
  const tasks = new Map<string, Task>();
  for (const entry of data.followUps) {
    const { patientId, taskId, createdAt, version } = entry;
    const candidate = { ...entry.input };
    const assignee = 'assigneeId' in candidate ? staff(username.parse(candidate.assigneeId)) : null;
    if (assignee) candidate.assigneeId = assignee.id;
    const input = followUpInput.parse(candidate);
    const { action, requestId } = input;
    const author = authorFor(entry, requestId);
    const previous = tasks.get(taskId);
    let task: Task;
    if (input.action === 'create') {
      if (previous || taskId !== requestId || version !== 1 || !assignee) throw inconsistent();
      task = {
        id: requestId,
        patient: patientId,
        assignee,
        due: input.dueDate,
        version,
        closed: false,
        description: input.description,
        kind: input.kind,
      };
    } else {
      if (
        !previous ||
        previous.closed ||
        previous.id !== input.previousId ||
        previous.patient !== patientId ||
        previous.version + 1 !== version
      )
        throw inconsistent();
      if (
        (action === 'done' ||
          action === 'accept' ||
          action === 'attempt' ||
          action === 'review' ||
          action === 'receive' ||
          action === 'correct' ||
          action === 'assess') &&
        previous.assignee.id !== author.id
      )
        throw inconsistent();
      task = {
        ...previous,
        version,
        id: requestId,
        closed: action === 'done' || action === 'cancelled',
      };
      if (input.action === 'assess') task.due = input.dueDate;
      if (input.action === 'update') {
        if (!assignee) throw inconsistent();
        task.assignee = assignee;
        task.due = input.dueDate;
      }
    }
    const referral = referralState(
      input,
      previous ?? {},
      previous?.assignee.id !== task.assignee.id,
      true,
    );
    const exam = examState(input, previous ?? {}, author.name, true);
    const goal = goalState(input, previous ?? {}, author.name);
    Object.assign(task, referral, exam, goal);
    const encrypted = cipher.seal([clinic, 'follow-up', patientId, requestId].join('/'), {
      ...referral,
      ...exam,
      ...goal,
      action,
      version,
      author: author.name,
      assignee: task.assignee.name,
      description: task.description,
      kind: task.kind,
      ...(input.action === 'create' ? {} : { progress: input.progress }),
      requestHash: digest(JSON.stringify(input)),
    });
    await db.query(
      `INSERT INTO clinic_follow_ups(clinic_id,id,patient_id,task_id,previous_id,assignee_id,author_id,due_date,state,ciphertext,created_at)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        clinic,
        requestId,
        patientId,
        taskId,
        previous?.id ?? null,
        task.assignee.id,
        author.id,
        task.due,
        task.closed ? action : 'open',
        encrypted,
        createdAt,
      ],
    );
    tasks.set(taskId, task);
  }
  return {
    ...(data.consents ? { consents: decisions } : {}),
    summaries: data.summaries.length,
    observations: data.observations.length,
    followUps: data.followUps.length,
    openTasks: [...tasks.values()].filter((t) => !t.closed).length,
  };
}
