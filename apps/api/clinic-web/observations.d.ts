export function measurementDelta(first: string, last: string): string;
export function observationBoard(
  root: HTMLElement,
  bridge: {
    patientName: string;
    canWrite: boolean;
    compare?: (
      first: string,
      last: string,
    ) => Promise<{ first: string; last: string; delta: string; unit: string }>;
    list: (before?: string) => Promise<unknown>;
    save: (input: object) => Promise<unknown>;
  },
): void;
