export const nursingCategories: readonly string[];
export const modalities: readonly string[];
export const disciplines: readonly string[];
export function careEditor(
  container: HTMLElement,
  discipline: string,
  author: string,
): {
  (body: string, structured?: false): string;
  (
    body: string,
    structured: true,
  ): {
    template: string;
    occurredAt: string;
    modality: string;
    fields: Record<string, string>;
    notes: string;
  };
};

type EncounterRule = {
  required: boolean;
  widget?: 'odontogram';
  options?: string[];
  when?: { field: string; values: string[] };
};
type Model = { title: string; fields: string[] };
export function catalog(
  discipline: string | null,
): (Model & { rules?: Record<string, EncounterRule> })[];
export function reportModels(discipline: string | null): Model[];
export function sharedPreview(host: HTMLElement, readText: () => string): () => void;
export function encounterText(
  title: string,
  occurredAt: string,
  modality: string,
  labels: string[],
  fields: Record<string, string>,
  notes?: string,
  author?: string,
): string;
export function encounterIssue(
  title: string,
  modality: string,
  fields: Record<string, string>,
): string | undefined;
export function psychologicalReport(title: string): boolean;
export const medicalReportTitle: string;
export function diagnosisGrant(
  history: { id: string }[],
  recipient: string,
  purpose: string,
): { id: string } | undefined;
