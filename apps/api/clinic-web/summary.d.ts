export function careSummary(
  root: HTMLElement,
  bridge: {
    patientName: string;
    canWrite: boolean;
    read: (kind: string, id?: string) => Promise<unknown>;
    save: (input: object) => Promise<unknown>;
  },
): void;
