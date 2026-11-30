export function looksLikeUrlOrDomain(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (/\s/.test(trimmed)) return false;

  // Match hostnames like example.com, bbc.co.uk/news, docs.python.org:8080/path
  // Require a non-numeric leading label and a 2-24 letter TLD.
  const withoutPath = trimmed.split(/[/?#]/)[0];
  if (!withoutPath.includes('.')) return false;
  if (/^\d+(\.\d+)*$/.test(withoutPath)) return false;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,24}(:\d{1,5})?$/i.test(withoutPath);
}

export function normalizeDirectUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^[a-z]+:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}
