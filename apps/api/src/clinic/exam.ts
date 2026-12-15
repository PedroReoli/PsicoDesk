import type { z } from 'zod';
import type { followUpInput } from './schema.js';
import { errors } from '../domain/errors.js';
type Change = z.infer<typeof followUpInput>;
export type ExamState = {
  exam?: {
    requestedOn: string;
    result?: Extract<Change, { action: 'receive' | 'correct' }>['result'];
    review?: { reviewedOn: string; reviewer: string; plan: string };
    attempt?: Extract<Change, { action: 'attempt' }>['attempt'];
    attemptCount?: number;
    attemptedBy?: string;
    nextStep?: string;
    communication?: Extract<Change, { action: 'done' }>['communication'];
  };
};

export function examState(
  input: Change,
  previous: ExamState,
  author: string,
  historical = false,
): ExamState {
  const invalid = () =>
    errors.badRequest(
      'Confira a sequência e as datas da solicitação, recebimento, revisão e comunicação.',
    );
  if (input.action === 'create') {
    if (input.kind !== 'exam') {
      if (input.requestedOn) throw invalid();
      return {};
    }
    if (!input.requestedOn) {
      if (historical) return {};
      throw invalid();
    }
    return { exam: { requestedOn: input.requestedOn } };
  }
  const { exam } = previous;
  if (!exam) {
    if (
      input.action === 'receive' ||
      input.action === 'correct' ||
      input.action === 'attempt' ||
      input.action === 'review' ||
      (input.action === 'done' && input.communication)
    )
      throw invalid();
    return {};
  }
  switch (input.action) {
    case 'receive':
      if (exam.result || input.result.receivedOn < exam.requestedOn) throw invalid();
      return { exam: { ...exam, result: input.result } };
    case 'correct':
      if (
        !exam.result ||
        input.result.receivedOn <
          (exam.attempt?.attemptedOn ?? exam.review?.reviewedOn ?? exam.result.receivedOn)
      )
        throw invalid();
      // The original review remains in its immutable version, never in the current plan.
      return { exam: { requestedOn: exam.requestedOn, result: input.result } };
    case 'review':
      if (!exam.result || exam.review || input.reviewedOn < exam.result.receivedOn) throw invalid();
      return {
        exam: {
          ...exam,
          review: { reviewedOn: input.reviewedOn, reviewer: author, plan: input.progress },
        },
      };
    case 'attempt': {
      const a = input.attempt;
      if (
        !exam.review ||
        a.attemptedOn < (exam.attempt?.attemptedOn ?? exam.review.reviewedOn) ||
        a.nextOn < a.attemptedOn
      )
        throw invalid();
      return {
        exam: {
          ...exam,
          attempt: a,
          attemptCount: (exam.attemptCount ?? 0) + 1,
          attemptedBy: author,
          nextStep: input.progress,
        },
      };
    }
    case 'done':
      if (
        !exam.review ||
        !input.communication ||
        input.communication.communicatedOn < (exam.attempt?.attemptedOn ?? exam.review.reviewedOn)
      )
        throw invalid();
      return { exam: { ...exam, communication: input.communication } };
    default:
      return { exam };
  }
}
