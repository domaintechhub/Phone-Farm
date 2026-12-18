type CsvRow = Array<string | number | boolean | null | undefined>;

let workerInstance: Worker | null = null;
const pending = new Map<string, { resolve: (val: unknown) => void; reject: (err: Error) => void }>();

function getWorker(): Worker | null {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') return null;
  if (!workerInstance) {
    try {
      workerInstance = new Worker(new URL('../workers/exportWorker.ts', import.meta.url), {
        type: 'module',
      });
      workerInstance.onmessage = (event: MessageEvent<{ id: string; ok: boolean; result: unknown }>) => {
        const msg = event.data;
        const job = pending.get(msg.id);
        if (!job) return;
        pending.delete(msg.id);
        if (msg.ok) job.resolve(msg.result);
        else job.reject(new Error('Export worker failed.'));
      };
      workerInstance.onerror = () => {
        for (const [id, job] of pending.entries()) {
          job.reject(new Error('Export worker crashed.'));
          pending.delete(id);
        }
        workerInstance = null;
      };
    } catch {
      workerInstance = null;
    }
  }
  return workerInstance;
}

function escapeCsvCellFallback(raw: string | number | boolean | null | undefined): string {
  let s = raw === null || raw === undefined ? '' : String(raw);
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

export async function generateCsvInWorker(headers: string[], rows: CsvRow[]): Promise<string> {
  const worker = getWorker();
  if (!worker) {
    return [
      headers.map(escapeCsvCellFallback).join(','),
      ...rows.map((r) => r.map(escapeCsvCellFallback).join(',')),
    ].join('\n');
  }
  const id = `csv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return new Promise<string>((resolve, reject) => {
    pending.set(id, {
      resolve: (val) => resolve(String(val)),
      reject,
    });
    worker.postMessage({ id, type: 'csv', headers, rows });
  });
}

export async function computeScrapeDiffInWorker(
  baseline: unknown,
  target: unknown
): Promise<{ added: string[]; removed: string[]; unchangedCount: number }> {
  const worker = getWorker();
  if (!worker) {
    const norm = (d: unknown): string[] =>
      Array.isArray(d) ? d.map((v) => (typeof v === 'string' ? v : JSON.stringify(v))) : [];
    const base = norm(baseline);
    const targ = norm(target);
    const baseSet = new Set(base);
    const targSet = new Set(targ);
    return {
      added: targ.filter((x) => !baseSet.has(x)),
      removed: base.filter((x) => !targSet.has(x)),
      unchangedCount: targ.filter((x) => baseSet.has(x)).length,
    };
  }
  const id = `diff-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return new Promise((resolve, reject) => {
    pending.set(id, {
      resolve: (val) => resolve(val as { added: string[]; removed: string[]; unchangedCount: number }),
      reject,
    });
    worker.postMessage({ id, type: 'scrape_diff', baseline, target });
  });
}

export function triggerCsvDownload(filename: string, csvText: string): void {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
