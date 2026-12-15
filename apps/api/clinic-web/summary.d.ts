type SummaryList = { kind: string; status: string; items: object[] };
export function summaryChanges(
  previous: SummaryList,
  entry: SummaryList,
): { added: number[]; removed: number[]; unchanged: number; statusChanged: boolean };
export function careSummary(
  root: HTMLElement,
  bridge: {
    patientName: string;
    canWrite: boolean;
    compare?: (kind: string, id: string) => Promise<unknown>;
    read: (kind: string, id?: string) => Promise<unknown>;
    save: (input: object) => Promise<unknown>;
  },
): void;
