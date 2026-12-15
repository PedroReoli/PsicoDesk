export function groupBoard(
  root: HTMLElement,
  bridge: {
    patients: [string, string][];
    canWrite: boolean;
    list: (before?: string) => Promise<unknown>;
    amendments: (sessionId: string, before?: number) => Promise<unknown>;
    amend: (sessionId: string, input: object) => Promise<unknown>;
    save: (input: object) => Promise<unknown>;
  },
): void;
