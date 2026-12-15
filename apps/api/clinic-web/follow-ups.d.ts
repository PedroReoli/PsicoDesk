interface FollowUpBridge {
  patientId?: string;
  patientName?: string;
  userId: string;
  canWrite: boolean;
  list: (query: Record<string, string | undefined>) => Promise<unknown>;
  team: (patientId: string) => Promise<unknown>;
  save: (patientId: string, input: object) => Promise<unknown>;
  openPatient: (patientId: string) => void;
}
export function followUpBoard(root: HTMLElement, bridge: FollowUpBridge): void;
