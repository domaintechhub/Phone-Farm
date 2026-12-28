import assert from 'node:assert/strict';
import {
  formatGa4Date,
  getGoogleConfigStatus,
  mapGa4RealtimeResponse,
  mapGa4ReportResponse,
  mapGscPerformanceResponse,
  parseServiceAccountJson,
  validateGa4PropertyId,
  validateGscSiteUrl,
  GoogleIntegrationError,
} from '../serverGoogle.ts';
import { parseAllowedOrigins } from '../serverSecurity.ts';

function runTest(name: string, fn: () => void) {
  try {
    fn();
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    throw err;
  }
}

runTest('formatGa4Date formats YYYYMMDD and preserves fallbacks', () => {
  assert.equal(formatGa4Date('20261217'), '2026-12-17');
  assert.equal(formatGa4Date('2026-12-17'), '2026-12-17');
  assert.equal(formatGa4Date(''), 'unknown');
});

runTest('validateGa4PropertyId accepts numeric IDs and properties/ prefix, rejects G- measurement IDs', () => {
  assert.equal(validateGa4PropertyId('123456789'), '123456789');
  assert.equal(validateGa4PropertyId('properties/987654321'), '987654321');

  assert.throws(
    () => validateGa4PropertyId('G-MDJCEGSXER'),
    (err: unknown) => err instanceof GoogleIntegrationError && err.statusCode === 503 && /Measurement ID/i.test(err.message)
  );
  assert.throws(
    () => validateGa4PropertyId(''),
    (err: unknown) => err instanceof GoogleIntegrationError && err.statusCode === 503 && /not configured/i.test(err.message)
  );
  assert.throws(
    () => validateGa4PropertyId('abc'),
    (err: unknown) => err instanceof GoogleIntegrationError && err.statusCode === 503
  );
});

runTest('validateGscSiteUrl accepts URL-prefix and sc-domain properties, rejects invalid values', () => {
  assert.equal(
    validateGscSiteUrl('https://www.thirdplacecoffee.online'),
    'https://www.thirdplacecoffee.online/'
  );
  assert.equal(
    validateGscSiteUrl('https://www.thirdplacecoffee.online/'),
    'https://www.thirdplacecoffee.online/'
  );
  assert.equal(
    validateGscSiteUrl('sc-domain:ThirdPlaceCoffee.Online'),
    'sc-domain:thirdplacecoffee.online'
  );
  assert.throws(
    () => validateGscSiteUrl(''),
    (err: unknown) => err instanceof GoogleIntegrationError && err.statusCode === 503
  );
  assert.throws(
    () => validateGscSiteUrl('ftp://example.com'),
    (err: unknown) => err instanceof GoogleIntegrationError && err.statusCode === 503
  );
  assert.throws(
    () => validateGscSiteUrl('sc-domain:bad'),
    (err: unknown) => err instanceof GoogleIntegrationError && err.statusCode === 503
  );
});

runTest('parseServiceAccountJson parses raw JSON and base64-encoded JSON, rejects invalid payloads', () => {
  const sample = {
    type: 'service_account',
    client_email: 'reader@demo-project.iam.gserviceaccount.com',
    private_key: '-----BEGIN PRIVATE KEY-----\\nTEST\\n-----END PRIVATE KEY-----\\n',
    token_uri: 'https://oauth2.googleapis.com/token',
  };
  const raw = JSON.stringify(sample);
  const parsedRaw = parseServiceAccountJson(raw);
  assert.equal(parsedRaw.client_email, sample.client_email);
  assert.equal(parsedRaw.private_key.includes('\nTEST\n'), true);

  const b64 = Buffer.from(raw, 'utf8').toString('base64');
  const parsedB64 = parseServiceAccountJson(b64);
  assert.equal(parsedB64.client_email, sample.client_email);

  assert.throws(
    () => parseServiceAccountJson('not-json'),
    (err: unknown) => err instanceof GoogleIntegrationError && err.statusCode === 503
  );
  assert.throws(
    () => parseServiceAccountJson(JSON.stringify({ type: 'authorized_user', client_email: 'a@b.com' })),
    (err: unknown) => err instanceof GoogleIntegrationError && err.statusCode === 503
  );
});

runTest('mapGa4RealtimeResponse maps totals, country, and unifiedScreenName rows', () => {
  const mapped = mapGa4RealtimeResponse({
    propertyId: '123456789',
    updatedAt: 1700000000000,
    cached: false,
    totalsRaw: {
      rows: [{ metricValues: [{ value: '1' }, { value: '3' }, { value: '7' }] }],
    },
    countryRaw: {
      rows: [
        { dimensionValues: [{ value: 'Kenya' }], metricValues: [{ value: '1' }, { value: '3' }] },
        { dimensionValues: [{ value: 'Germany' }], metricValues: [{ value: '0' }, { value: '0' }] },
      ],
    },
    pageRaw: {
      rows: [
        {
          dimensionValues: [{ value: 'Third Place Coffee | Specialty Coffee' }],
          metricValues: [{ value: '1' }, { value: '3' }],
        },
      ],
    },
  });

  assert.equal(mapped.ok, true);
  assert.equal(mapped.source, 'google_analytics_4_realtime');
  assert.equal(mapped.propertyId, '123456789');
  assert.equal(mapped.windowLabel, 'Last 30 minutes');
  assert.deepEqual(mapped.totals, { activeUsers: 1, screenPageViews: 3, eventCount: 7 });
  assert.deepEqual(mapped.byCountry, [{ label: 'Kenya', activeUsers: 1, screenPageViews: 3 }]);
  assert.equal(mapped.byPage[0]?.label, 'Third Place Coffee | Specialty Coffee');
});

runTest('mapGa4RealtimeResponse handles empty payloads cleanly', () => {
  const mapped = mapGa4RealtimeResponse({ propertyId: '123456789' });
  assert.deepEqual(mapped.totals, { activeUsers: 0, screenPageViews: 0, eventCount: 0 });
  assert.deepEqual(mapped.byCountry, []);
  assert.deepEqual(mapped.byPage, []);
});

runTest('mapGa4ReportResponse maps 28-day totals, sorts daily dates, and includes country/page breakdowns', () => {
  const mapped = mapGa4ReportResponse({
    propertyId: '123456789',
    startDate: '2026-12-01',
    endDate: '2026-12-28',
    totalsRaw: {
      rows: [
        { metricValues: [{ value: '1100' }, { value: '1300' }, { value: '4300' }, { value: '14000' }] },
      ],
    },
    dailyRaw: {
      rows: [
        {
          dimensionValues: [{ value: '20261217' }],
          metricValues: [{ value: '400' }, { value: '460' }, { value: '1500' }, { value: '5000' }],
        },
        {
          dimensionValues: [{ value: '20261215' }],
          metricValues: [{ value: '120' }, { value: '140' }, { value: '380' }, { value: '1100' }],
        },
      ],
    },
    countryRaw: {
      rows: [
        {
          dimensionValues: [{ value: 'Kenya' }],
          metricValues: [{ value: '950' }, { value: '1120' }, { value: '3800' }],
        },
      ],
    },
    pageRaw: {
      rows: [
        {
          dimensionValues: [{ value: '/' }],
          metricValues: [{ value: '900' }, { value: '1100' }, { value: '3200' }, { value: '9800' }],
        },
      ],
    },
  });

  assert.deepEqual(mapped.totals, {
    activeUsers: 1100,
    sessions: 1300,
    screenPageViews: 4300,
    eventCount: 14000,
  });
  assert.equal(mapped.daily[0]?.date, '2026-12-15');
  assert.equal(mapped.daily[1]?.date, '2026-12-17');
  assert.equal(mapped.byCountry[0]?.label, 'Kenya');
  assert.equal(mapped.byCountry[0]?.sessions, 1120);
  assert.equal(mapped.byPage[0]?.label, '/');
  assert.equal(mapped.byPage[0]?.eventCount, 9800);
});

runTest('mapGscPerformanceResponse maps exact totals and real thirdplace/third place queries', () => {
  const mapped = mapGscPerformanceResponse({
    siteUrl: 'https://www.thirdplacecoffee.online/',
    startDate: '2026-09-29',
    endDate: '2026-12-28',
    totalsRaw: {
      rows: [{ clicks: 11, impressions: 23, ctr: 0.47826, position: 12.04 }],
    },
    queriesRaw: {
      rows: [
        { keys: ['thirdplace'], clicks: 11, impressions: 12, ctr: 0.91667, position: 1.5 },
        { keys: ['third place'], clicks: 0, impressions: 3, ctr: 0, position: 24.33 },
      ],
    },
    pagesRaw: {
      rows: [
        { keys: ['https://www.thirdplacecoffee.online/'], clicks: 11, impressions: 23, ctr: 0.47826, position: 12.0 },
      ],
    },
    countriesRaw: {
      rows: [{ keys: ['ken'], clicks: 10, impressions: 19, ctr: 0.5263, position: 9.2 }],
    },
    devicesRaw: {
      rows: [{ keys: ['MOBILE'], clicks: 8, impressions: 16, ctr: 0.5, position: 10.5 }],
    },
  });

  assert.equal(mapped.ok, true);
  assert.equal(mapped.source, 'google_search_console');
  assert.equal(mapped.delayNote.includes('1–3 days'), true);
  assert.deepEqual(mapped.totals, {
    clicks: 11,
    impressions: 23,
    ctr: 47.8,
    position: 12,
  });
  assert.equal(mapped.queries[0]?.key, 'thirdplace');
  assert.equal(mapped.queries[0]?.clicks, 11);
  assert.equal(mapped.queries[0]?.impressions, 12);
  assert.equal(mapped.queries[0]?.ctr, 91.7);
  assert.equal(mapped.queries[1]?.key, 'third place');
  assert.equal(mapped.queries[1]?.impressions, 3);
  assert.equal(mapped.countries[0]?.key, 'ken');
  assert.equal(mapped.devices[0]?.key, 'MOBILE');
});

runTest('mapGscPerformanceResponse falls back to query aggregates when totalsRaw is empty', () => {
  const mapped = mapGscPerformanceResponse({
    siteUrl: 'sc-domain:thirdplacecoffee.online',
    startDate: '2026-09-29',
    endDate: '2026-12-28',
    queriesRaw: {
      rows: [
        { keys: ['thirdplace'], clicks: 4, impressions: 10, position: 2 },
        { keys: ['third place'], clicks: 1, impressions: 10, position: 10 },
      ],
    },
  });

  assert.deepEqual(mapped.totals, {
    clicks: 5,
    impressions: 20,
    ctr: 25,
    position: 6,
  });
});

runTest('getGoogleConfigStatus reports missing env vars cleanly when unset', () => {
  const prev = {
    j: process.env.GOOGLE_SERVICE_ACCOUNT_JSON,
    c: process.env.GOOGLE_APPLICATION_CREDENTIALS,
    g: process.env.GA4_PROPERTY_ID,
    s: process.env.GSC_SITE_URL,
  };
  try {
    delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
    delete process.env.GA4_PROPERTY_ID;
    delete process.env.GSC_SITE_URL;
    const st = getGoogleConfigStatus();
    assert.equal(st.ok, true);
    assert.equal(st.configured, false);
    assert.equal(st.ga4Configured, false);
    assert.equal(st.gscConfigured, false);
    assert.equal(st.serviceAccountEmail, null);
    assert.deepEqual(st.missingEnvVars, ['GOOGLE_SERVICE_ACCOUNT_JSON', 'GA4_PROPERTY_ID', 'GSC_SITE_URL']);
  } finally {
    if (prev.j !== undefined) process.env.GOOGLE_SERVICE_ACCOUNT_JSON = prev.j;
    if (prev.c !== undefined) process.env.GOOGLE_APPLICATION_CREDENTIALS = prev.c;
    if (prev.g !== undefined) process.env.GA4_PROPERTY_ID = prev.g;
    if (prev.s !== undefined) process.env.GSC_SITE_URL = prev.s;
  }
});

runTest('getGoogleConfigStatus rejects G- measurement ID and never leaks private_key', () => {
  const prev = {
    j: process.env.GOOGLE_SERVICE_ACCOUNT_JSON,
    g: process.env.GA4_PROPERTY_ID,
    s: process.env.GSC_SITE_URL,
  };
  try {
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({
      type: 'service_account',
      client_email: 'reader@demo-project.iam.gserviceaccount.com',
      private_key: '-----BEGIN PRIVATE KEY-----\\nSUPERSECRET\\n-----END PRIVATE KEY-----\\n',
    });
    process.env.GA4_PROPERTY_ID = 'G-MDJCEGSXER';
    process.env.GSC_SITE_URL = 'https://www.thirdplacecoffee.online/';
    const st = getGoogleConfigStatus();
    assert.equal(st.configured, false);
    assert.equal(st.ga4Configured, false);
    assert.equal(st.gscConfigured, true);
    assert.equal(st.serviceAccountEmail, 'reader@demo-project.iam.gserviceaccount.com');
    assert.equal(st.validationErrors.some((e) => /Measurement ID/i.test(e)), true);
    assert.equal(JSON.stringify(st).includes('SUPERSECRET'), false);

    process.env.GA4_PROPERTY_ID = '123456789';
    const okSt = getGoogleConfigStatus();
    assert.equal(okSt.configured, true);
    assert.equal(okSt.ga4Configured, true);
    assert.equal(okSt.gscConfigured, true);
    assert.equal(okSt.ga4PropertyId, '123456789');
  } finally {
    if (prev.j !== undefined) process.env.GOOGLE_SERVICE_ACCOUNT_JSON = prev.j;
    else delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
    if (prev.g !== undefined) process.env.GA4_PROPERTY_ID = prev.g;
    else delete process.env.GA4_PROPERTY_ID;
    if (prev.s !== undefined) process.env.GSC_SITE_URL = prev.s;
    else delete process.env.GSC_SITE_URL;
  }
});

runTest('parseAllowedOrigins parses comma-separated allowlist and ignores invalid entries', () => {
  assert.deepEqual(
    parseAllowedOrigins('https://domaintechhub.github.io, http://localhost:5173/, invalid-url'),
    ['https://domaintechhub.github.io', 'http://localhost:5173']
  );
  assert.deepEqual(parseAllowedOrigins(''), []);
});

console.log('All Google API mapper & validator tests passed.');
