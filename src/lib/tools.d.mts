export function toolDiagnostics(): {
  enabled: string[];
  disabled: Record<string, string>;
  notes: Record<string, string>;
};
export function registry(query: string, options?: { archiveFiles?: unknown[] }): unknown[];
