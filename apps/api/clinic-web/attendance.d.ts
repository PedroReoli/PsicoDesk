export function attendanceReport(
  root: HTMLElement,
  load: (range: { from: string; to: string }) => Promise<unknown>,
): void;
