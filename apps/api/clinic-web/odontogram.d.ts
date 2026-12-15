interface HistoryEntry {
  id: string;
  patientId: string;
  authorName: string;
  body: string;
  createdAt: string;
  amendmentOf?: string | null;
  encounter?: { template: string; occurredAt: string; fields: Record<string, string> };
}
export function dentalHistory(
  container: HTMLElement,
  patientId: string,
): (records: HistoryEntry[], hasMore?: boolean) => void;
export function chartIssue(text: string): string | undefined;
export function odontogram(container: HTMLElement, label: string): HTMLInputElement;
