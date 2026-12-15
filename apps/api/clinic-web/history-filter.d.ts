interface IndexedEntry {
  day: string;
  author: string;
  kind: 'amendment' | 'original';
  text: string;
}
export function historyEntry(record: {
  createdAt: string;
  authorName?: string | null;
  body: string;
  amendmentOf?: string | null;
  id: string;
}): IndexedEntry;
export function historyFilter(filters: {
  query?: string;
  author?: string;
  from?: string;
  to?: string;
  kind?: string;
}): { active: boolean; invalid: boolean; matches: (entry: IndexedEntry) => boolean };
