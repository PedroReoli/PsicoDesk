export interface ReportBridge {
  discipline: string | null;
  canWrite: boolean;
  consents?: (before?: string) => Promise<unknown>;
  list: (before?: string) => Promise<unknown>;
  save: (input: object) => Promise<unknown>;
  sign?: (id: string, input: object) => Promise<unknown>;
  print: (id: string) => Promise<unknown>;
}
export function reportWorkspace(root: HTMLElement, bridge: ReportBridge): void;
