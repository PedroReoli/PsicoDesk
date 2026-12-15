export function measurementDelta(first: string, last: string): string;
export function observationBoard(
  root: HTMLElement,
  bridge: {
    patientName: string;
    canWrite: boolean;
    list: (before?: string) => Promise<unknown>;
    save: (input: object) => Promise<unknown>;
  },
): void;
