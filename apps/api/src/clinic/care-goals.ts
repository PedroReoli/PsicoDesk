import type { z } from 'zod';
import { errors } from '../domain/errors.js';
import type { followUpInput } from './schema.js';

type Change = z.infer<typeof followUpInput>;
export type GoalState = {
  goal?: Extract<Change, { action: 'create' }>['goal'];
  assessment?: Extract<Change, { action: 'assess' }>['assessment'];
  reviewer?: string;
  nextSteps?: string;
  reviewCount?: number;
};

export function goalState(input: Change, previous: GoalState, author: string): GoalState {
  const invalid = () =>
    errors.badRequest('Confira a meta, o resultado da avaliação e as datas do acompanhamento.');
  if (input.action === 'create') {
    if ((input.kind === 'goal') !== Boolean(input.goal)) throw invalid();
    if (!input.goal) return {};
    if (input.dueDate < input.goal.agreedOn) throw invalid();
    return { goal: input.goal, reviewCount: 0 };
  }
  const { goal, assessment, reviewer, nextSteps, reviewCount } = previous;
  if (!goal) {
    if (input.action === 'assess' || (input.action === 'done' && input.assessment)) throw invalid();
    return {};
  }
  const earliest = assessment?.assessedOn ?? goal.agreedOn;
  if (input.action === 'update' && input.dueDate < earliest) throw invalid();
  if (input.action === 'assess' || input.action === 'done') {
    const current = input.assessment;
    if (!current || current.assessedOn < earliest) throw invalid();
    const final = ['achieved', 'partial', 'unmet'].includes(current.outcome);
    if (
      final !== (input.action === 'done') ||
      (input.action === 'assess' && input.dueDate < current.assessedOn)
    )
      throw invalid();
    return {
      goal,
      assessment: current,
      reviewer: author,
      nextSteps: input.progress,
      reviewCount: (reviewCount ?? 0) + 1,
    };
  }
  return {
    goal,
    reviewCount: reviewCount ?? 0,
    ...(assessment && reviewer && nextSteps ? { assessment, reviewer, nextSteps } : {}),
  };
}
