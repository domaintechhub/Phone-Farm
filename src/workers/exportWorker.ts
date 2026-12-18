interface CsvRequest {
  id: string;
  type: 'csv';
  headers: string[];
  rows: Array<Array<string | number | boolean | null | undefined>>;
}

interface ScrapeDiffRequest {
  id: string;
  type: 'scrape_diff';
  baseline: unknown;
  target: unknown;
}

type WorkerRequest = CsvRequest | ScrapeDiffRequest;

function escapeCsvCell(raw: string | number | boolean | null | undefined): string {
  let s = raw === null || raw === undefined ? '' : String(raw);
  // Neutralize CSV formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

function normalizeItems(data: unknown): string[] {
  if (Array.isArray(data)) {
    return data.map((v) => (typeof v === 'string' ? v : JSON.stringify(v)));
  }
  if (data && typeof data === 'object') {
    return Object.entries(data as Record<string, unknown>).map(([k, v]) => `${k}: ${String(v)}`);
  }
  if (data === null || data === undefined) return [];
  return [String(data)];
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  if (!req || typeof req !== 'object') return;

  if (req.type === 'csv') {
    const lines = [
      req.headers.map(escapeCsvCell).join(','),
      ...req.rows.map((row) => row.map(escapeCsvCell).join(',')),
    ];
    self.postMessage({ id: req.id, ok: true, result: lines.join('\n') });
    return;
  }

  if (req.type === 'scrape_diff') {
    const baseItems = normalizeItems(req.baseline);
    const targetItems = normalizeItems(req.target);
    const baseSet = new Set(baseItems);
    const targetSet = new Set(targetItems);
    const added = targetItems.filter((x) => !baseSet.has(x));
    const removed = baseItems.filter((x) => !targetSet.has(x));
    const unchanged = targetItems.filter((x) => baseSet.has(x));
    self.postMessage({
      id: req.id,
      ok: true,
      result: { added, removed, unchangedCount: unchanged.length },
    });
  }
};
