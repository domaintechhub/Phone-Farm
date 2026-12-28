import express from 'express';
import { createServer as createViteServer } from 'vite';
import * as cheerio from 'cheerio';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import type {
  ActiveBrowserSummary,
  AiBrowseAction,
  AiBrowsePlanResponse,
  AnalyticsHitEvent,
  AuthRole,
  BrowserStatus,
  DetectedTracker,
  DeviceModel,
  DevicePlatform,
  DeviceSession,
  HeartbeatLeadEventInput,
  LeadEventType,
  LinkPresenceSummary,
  LoadMode,
  MemoryMitigationType,
  PageCtaOption,
  PageFormOption,
  PageLinkOption,
  RealtimeSnapshot,
  ScrapeDeviceResult,
  ScrapeSpec,
  SearchEngineOption,
  SearchPagePerformanceRow,
  SearchPerformanceSnapshot,
  SearchQueryPerformanceRow,
  SearchRankCheckItem,
  SearchSeoAuditItem,
  TrafficAttributionInput,
  WebsiteResolveResponse,
} from './src/types.ts';
import { auditPageSeo, resolveWebsiteInput } from './serverSearch.ts';
import {
  GoogleIntegrationError,
  fetchGa4Realtime,
  fetchGa4Report,
  fetchGscPerformance,
  getGoogleConfigStatus,
} from './serverGoogle.ts';
import {
  appendAttributionToUrl,
  applyLeadEventToSession,
  autoQualifyEngagedLeads,
  computeLeadAnalytics,
  maybeAutoQualifySession,
  resolveTrafficAttribution,
} from './src/lib/leadAnalytics.ts';
import {
  classifyMemoryPressure,
  evaluateDeviceMemory,
  trimNonEssentialDeviceState,
} from './src/lib/memoryMonitor.ts';
import {
  appendResourceSample,
  extractResourceSample,
  pruneResourceHistory,
} from './src/lib/resourceMetrics.ts';
import {
  buildSearchPeriods,
  pushSearchMetricEvent,
  type SearchMetricEvent,
} from './src/lib/searchMetrics.ts';
import {
  appendDeviceActivity,
  buildDeterministicIdentity,
  deriveConnectionState,
  tickDeviceBatteryAndNetwork,
} from './src/lib/deviceIdentity.ts';
import {
  assertSafePublicUrl,
  createRateLimiter,
  createRequestId,
  csrfProtectionMiddleware,
  isSafeExternalHttpUrl,
  logStructured,
  parseAllowedOrigins,
  redactProxyUrl,
  requireRole,
  resolveAuthRole,
} from './serverSecurity.ts';
import {
  appendAuditLogToDb,
  clearPersistedSessions,
  deleteAnalyticsViewFromDb,
  deletePersistedSession,
  deletePresetFromDb,
  deleteScheduledReportFromDb,
  initDatabase,
  listAuditLogsFromDb,
  listPresetsFromDb,
  listSavedViewsFromDb,
  listScheduledReportsFromDb,
  loadPersistedSessions,
  persistSessionsSnapshot,
  saveAnalyticsViewToDb,
  savePresetToDb,
  saveScheduledReportToDb,
} from './serverDb.ts';
import {
  buildScrapePreview,
  checkRobotsTxt,
  extractScrapeData,
  findNextPaginationUrl,
  validateScrapeOutput,
} from './serverScrape.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

const DEVICE_MODELS: DeviceModel[] = [
  // Android (Android 8 through Android 16)
  {
    platform: 'android',
    model: 'Pixel 10 Pro',
    osVersion: 'Android 16',
    screen: { width: 1280, height: 2856, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 16; Pixel 10 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Pixel 9 Pro',
    osVersion: 'Android 16',
    screen: { width: 1280, height: 2856, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 16; Pixel 9 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Galaxy S25',
    osVersion: 'Android 16',
    screen: { width: 1080, height: 2340, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 16; SM-S931B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Galaxy S25 Ultra',
    osVersion: 'Android 15',
    screen: { width: 1440, height: 3120, scale: 3.5 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; SM-S938B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Pixel 9',
    osVersion: 'Android 15',
    screen: { width: 1080, height: 2424, scale: 2.625 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Pixel 9a',
    osVersion: 'Android 15',
    screen: { width: 1080, height: 2424, scale: 2.625 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; Pixel 9a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'OnePlus 13',
    osVersion: 'Android 15',
    screen: { width: 1440, height: 3168, scale: 3.5 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; CPH2653) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Xiaomi 15',
    osVersion: 'Android 15',
    screen: { width: 1200, height: 2670, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; 24129PN74G) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Nothing Phone (3a)',
    osVersion: 'Android 15',
    screen: { width: 1080, height: 2392, scale: 2.75 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; A059) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Pixel 8',
    osVersion: 'Android 14',
    screen: { width: 1080, height: 2400, scale: 2.625 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Pixel Fold',
    osVersion: 'Android 14',
    screen: { width: 1080, height: 2092, scale: 2.625 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel Fold) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Galaxy S24',
    osVersion: 'Android 14',
    screen: { width: 1080, height: 2340, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Galaxy A55',
    osVersion: 'Android 14',
    screen: { width: 1080, height: 2340, scale: 2.8125 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; SM-A556B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Galaxy Z Flip 6',
    osVersion: 'Android 14',
    screen: { width: 1080, height: 2640, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; SM-F741B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Xiaomi 14',
    osVersion: 'Android 14',
    screen: { width: 1200, height: 2670, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; 23127PN0CG) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Pixel 7a',
    osVersion: 'Android 13',
    screen: { width: 1080, height: 2400, scale: 2.625 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 13; Pixel 7a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Galaxy A54',
    osVersion: 'Android 13',
    screen: { width: 1080, height: 2340, scale: 2.8125 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 13; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'OnePlus 11',
    osVersion: 'Android 13',
    screen: { width: 1440, height: 3216, scale: 3.5 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 13; CPH2449) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/118.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Sony Xperia 1 V',
    osVersion: 'Android 13',
    screen: { width: 1644, height: 3840, scale: 4.0 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 13; XQ-DQ72) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/118.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Pixel 6',
    osVersion: 'Android 12',
    screen: { width: 1080, height: 2400, scale: 2.625 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Redmi Note 11',
    osVersion: 'Android 12',
    screen: { width: 1080, height: 2400, scale: 2.75 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 12; 2201117TG) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Galaxy A33',
    osVersion: 'Android 12',
    screen: { width: 1080, height: 2400, scale: 2.625 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 12; SM-A336B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/112.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Pixel 5',
    osVersion: 'Android 11',
    screen: { width: 1080, height: 2340, scale: 2.75 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 11; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Moto G Power',
    osVersion: 'Android 11',
    screen: { width: 720, height: 1600, scale: 2.0 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 11; moto g power (2021)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Galaxy S10',
    osVersion: 'Android 10',
    screen: { width: 1440, height: 3040, scale: 4.0 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 10; SM-G973F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/102.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Huawei P30 Pro',
    osVersion: 'Android 10',
    screen: { width: 1080, height: 2340, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 10; VOG-L29) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/100.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Pixel 3',
    osVersion: 'Android 9',
    screen: { width: 1080, height: 2160, scale: 2.75 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 9; Pixel 3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/94.0.4606.85 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Galaxy S9',
    osVersion: 'Android 9',
    screen: { width: 1440, height: 2960, scale: 4.0 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 9; SM-G960F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/92.0.4515.159 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Pixel 2',
    osVersion: 'Android 8.1',
    screen: { width: 1080, height: 1920, scale: 2.625 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 8.1.0; Pixel 2) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/86.0.4240.198 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Galaxy S8',
    osVersion: 'Android 8.0',
    screen: { width: 1440, height: 2960, scale: 4.0 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 8.0.0; SM-G950F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/84.0.4147.125 Mobile Safari/537.36',
  },

  // iOS (iOS 12 through iOS 19)
  {
    platform: 'ios',
    model: 'iPhone 17 Pro Max',
    osVersion: 'iOS 19.0',
    screen: { width: 1320, height: 2868, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 17',
    osVersion: 'iOS 19.0',
    screen: { width: 1206, height: 2622, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 16e',
    osVersion: 'iOS 18.3',
    screen: { width: 1170, height: 2532, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 16 Pro Max',
    osVersion: 'iOS 18.2',
    screen: { width: 1320, height: 2868, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 16 Pro',
    osVersion: 'iOS 18.1',
    screen: { width: 1206, height: 2622, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 16 Plus',
    osVersion: 'iOS 18.1',
    screen: { width: 1290, height: 2796, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 16',
    osVersion: 'iOS 18.0',
    screen: { width: 1179, height: 2556, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 15 Pro Max',
    osVersion: 'iOS 17.6',
    screen: { width: 1290, height: 2796, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 15 Pro',
    osVersion: 'iOS 17.5',
    screen: { width: 1179, height: 2556, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 15 Plus',
    osVersion: 'iOS 17.4',
    screen: { width: 1290, height: 2796, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 15',
    osVersion: 'iOS 17.5',
    screen: { width: 1179, height: 2556, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 14 Pro',
    osVersion: 'iOS 17.2',
    screen: { width: 1179, height: 2556, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone SE (3rd gen)',
    osVersion: 'iOS 17.5',
    screen: { width: 750, height: 1334, scale: 2.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 14 Plus',
    osVersion: 'iOS 16.6',
    screen: { width: 1284, height: 2778, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 14',
    osVersion: 'iOS 16.6',
    screen: { width: 1170, height: 2532, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 13 Pro Max',
    osVersion: 'iOS 16.5',
    screen: { width: 1284, height: 2778, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 16_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.5 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 13',
    osVersion: 'iOS 16.5',
    screen: { width: 1170, height: 2532, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 16_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.5 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 13 mini',
    osVersion: 'iOS 16.3',
    screen: { width: 1080, height: 2340, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 16_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.3 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 12 Pro',
    osVersion: 'iOS 15.8',
    screen: { width: 1170, height: 2532, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 15_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 12 mini',
    osVersion: 'iOS 15.8',
    screen: { width: 1080, height: 2340, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 15_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 11',
    osVersion: 'iOS 15.7',
    screen: { width: 828, height: 1792, scale: 2.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 15_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone SE (2nd gen)',
    osVersion: 'iOS 15.6',
    screen: { width: 750, height: 1334, scale: 2.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 15_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 12',
    osVersion: 'iOS 14.8',
    screen: { width: 1170, height: 2532, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 14_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.1.2 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone XR',
    osVersion: 'iOS 14.8',
    screen: { width: 828, height: 1792, scale: 2.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 14_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.1.2 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone X',
    osVersion: 'iOS 14.6',
    screen: { width: 1125, height: 2436, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 14_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.1.1 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 11 Pro',
    osVersion: 'iOS 13.7',
    screen: { width: 1125, height: 2436, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 13_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1.2 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 8',
    osVersion: 'iOS 13.6',
    screen: { width: 750, height: 1334, scale: 2.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 13_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1.2 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 7',
    osVersion: 'iOS 12.5',
    screen: { width: 750, height: 1334, scale: 2.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 12_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1.2 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone SE (1st gen)',
    osVersion: 'iOS 12.4',
    screen: { width: 640, height: 1136, scale: 2.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 12_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1.2 Mobile/15E148 Safari/604.1',
  },
];

const BROWSER_TIMEOUT_MS = 12_000;
const PROXY_CACHE_TTL_MS = 60_000;
const PROXY_CACHE_MAX = 240;
const MAX_OUTBOUND_GLOBAL = 10;
const MAX_OUTBOUND_PER_HOST = 2;

interface CachedFetchEntry {
  html: string;
  finalUrl: string;
  status: number;
  trackers: DetectedTracker[];
  title: string;
  fetchedAt: number;
}

const proxyHtmlCache = new Map<string, CachedFetchEntry>();
const inFlightFetches = new Map<string, Promise<CachedFetchEntry>>();

// Strictly real, unseeded server state
const sessions = new Map<string, DeviceSession>();

interface SessionProxyCookieEntry {
  val: string;
  exp: number;
}

interface SessionProxySiteState {
  cookies: Record<string, SessionProxyCookieEntry>;
  ls: Record<string, string>;
  ss: Record<string, string>;
  updatedAt: number;
}

const PROXY_STATE_MAX_SITES_PER_SESSION = 12;
const PROXY_STATE_MAX_COOKIES = 80;
const PROXY_STATE_MAX_LS_KEYS = 120;
const PROXY_STATE_MAX_SS_KEYS = 80;
const PROXY_STATE_MAX_VAL_LEN = 4096;

const MULTI_LABEL_PUBLIC_SUFFIXES = new Set([
  'co.uk',
  'org.uk',
  'ac.uk',
  'gov.uk',
  'me.uk',
  'net.uk',
  'com.au',
  'net.au',
  'org.au',
  'edu.au',
  'co.ke',
  'or.ke',
  'ne.ke',
  'go.ke',
  'ac.ke',
  'sc.ke',
  'co.za',
  'org.za',
  'net.za',
  'gov.za',
  'co.jp',
  'ne.jp',
  'or.jp',
  'ac.jp',
  'com.br',
  'net.br',
  'org.br',
  'com.ng',
  'org.ng',
  'gov.ng',
  'co.in',
  'org.in',
  'net.in',
  'firm.in',
  'co.nz',
  'org.nz',
  'net.nz',
  'com.sg',
  'com.mx',
  'co.id',
  'com.tr',
  'com.cn',
  'com.hk',
  'com.tw',
  'co.kr',
  'run.app',
  'web.app',
  'firebaseapp.com',
  'onrender.com',
  'herokuapp.com',
  'github.io',
  'vercel.app',
  'netlify.app',
]);

function getSiteScopeKey(rawHostOrUrl: string): string {
  let host = (rawHostOrUrl || '').trim().toLowerCase();
  if (!host) return 'site';
  if (host.includes('://')) {
    try {
      host = new URL(host).hostname.toLowerCase();
    } catch {
      // keep cleaned string
    }
  }
  host = host.replace(/\.+$/, '').replace(/^www\./, '');
  if (!host) return 'site';
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) {
    return host;
  }
  const parts = host.split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const lastTwo = parts.slice(-2).join('.');
  if (MULTI_LABEL_PUBLIC_SUFFIXES.has(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join('.');
  }
  return lastTwo;
}

const sessionProxyState = new Map<string, Map<string, SessionProxySiteState>>();

function sanitizeCookieRecord(
  raw: unknown,
  now: number
): Record<string, SessionProxyCookieEntry> {
  const out: Record<string, SessionProxyCookieEntry> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  let count = 0;
  for (const [k, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= PROXY_STATE_MAX_COOKIES) break;
    if (!k || k.length > 160 || k.startsWith('__pf_')) continue;
    if (!entry || typeof entry !== 'object') continue;
    const rawVal = (entry as { val?: unknown }).val;
    const rawExp = (entry as { exp?: unknown }).exp;
    if (typeof rawVal !== 'string') continue;
    const exp =
      typeof rawExp === 'number' && Number.isFinite(rawExp) && rawExp >= 0 ? rawExp : 0;
    if (exp > 0 && exp <= now) continue;
    out[k] = {
      val: rawVal.slice(0, PROXY_STATE_MAX_VAL_LEN),
      exp,
    };
    count += 1;
  }
  return out;
}

function sanitizeStringMap(raw: unknown, maxKeys: number): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= maxKeys) break;
    if (!k || k.length > 200 || k.includes('__pf_jar_') || k.startsWith('__pf_')) continue;
    if (typeof v !== 'string') continue;
    out[k] = v.slice(0, PROXY_STATE_MAX_VAL_LEN);
    count += 1;
  }
  return out;
}

function getSessionProxySiteState(
  sessionId: string,
  hostOrUrl: string,
  now = Date.now()
): { cookies: Record<string, SessionProxyCookieEntry>; ls: Record<string, string>; ss: Record<string, string> } {
  const siteKey = getSiteScopeKey(hostOrUrl);
  const site = sessionProxyState.get(sessionId)?.get(siteKey);
  if (!site) {
    return { cookies: {}, ls: {}, ss: {} };
  }
  const freshCookies: Record<string, SessionProxyCookieEntry> = {};
  let pruned = false;
  for (const [k, entry] of Object.entries(site.cookies)) {
    if (entry.exp > 0 && entry.exp <= now) {
      pruned = true;
      continue;
    }
    freshCookies[k] = { val: entry.val, exp: entry.exp };
  }
  if (pruned) {
    site.cookies = freshCookies;
  }
  return {
    cookies: freshCookies,
    ls: { ...site.ls },
    ss: { ...site.ss },
  };
}

function mergeSessionProxyState(
  sessionId: string,
  rawPayload: unknown,
  fallbackUrl = ''
): void {
  if (!sessionId || !rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
    return;
  }
  const payload = rawPayload as {
    site?: unknown;
    host?: unknown;
    cookies?: unknown;
    ls?: unknown;
    ss?: unknown;
  };
  const scopeSource =
    (typeof payload.site === 'string' && payload.site.trim()) ||
    (typeof payload.host === 'string' && payload.host.trim()) ||
    fallbackUrl;
  if (!scopeSource) return;
  const siteKey = getSiteScopeKey(scopeSource);
  const now = Date.now();

  let siteMap = sessionProxyState.get(sessionId);
  if (!siteMap) {
    siteMap = new Map();
    sessionProxyState.set(sessionId, siteMap);
  }
  const existing = siteMap.get(siteKey);
  const nextState: SessionProxySiteState = {
    cookies:
      payload.cookies !== undefined
        ? sanitizeCookieRecord(payload.cookies, now)
        : existing?.cookies || {},
    ls:
      payload.ls !== undefined
        ? sanitizeStringMap(payload.ls, PROXY_STATE_MAX_LS_KEYS)
        : existing?.ls || {},
    ss:
      payload.ss !== undefined
        ? sanitizeStringMap(payload.ss, PROXY_STATE_MAX_SS_KEYS)
        : existing?.ss || {},
    updatedAt: now,
  };
  siteMap.set(siteKey, nextState);

  if (siteMap.size > PROXY_STATE_MAX_SITES_PER_SESSION) {
    let oldestKey: string | null = null;
    let oldestAt = Infinity;
    for (const [k, v] of siteMap.entries()) {
      if (v.updatedAt < oldestAt) {
        oldestAt = v.updatedAt;
        oldestKey = k;
      }
    }
    if (oldestKey) siteMap.delete(oldestKey);
  }
}

const linkHits = new Map<
  string,
  { totalHits: number; totalBrowseMs: number; lastActiveAt: number; trackers: DetectedTracker[] }
>();
const recentHits: AnalyticsHitEvent[] = [];
const sseClients = new Map<string, express.Response>();

interface InternalQueryStat {
  query: string;
  engine: string;
  impressions: number;
  clicks: number;
  positionSum: number;
  topUrl: string;
  lastSearchedAt: number;
}

interface InternalPageStat {
  url: string;
  domain: string;
  impressions: number;
  clicks: number;
  positionSum: number;
}

const searchQueryStats = new Map<string, InternalQueryStat>();
const searchPageStats = new Map<string, InternalPageStat>();
const seoAuditsMap = new Map<string, SearchSeoAuditItem>();
const searchTimelineEvents: SearchMetricEvent[] = [];

function recordSearchImpressions(resolved: WebsiteResolveResponse, impressionWeight = 1) {
  if (resolved.isDirectUrl || resolved.results.length === 0) return;
  const now = Date.now();
  const key = resolved.query.trim().toLowerCase();
  const prevQ = searchQueryStats.get(key);
  const topPos = resolved.results[0]?.position || 1;
  const addedImp = Math.max(1, impressionWeight);

  if (prevQ) {
    prevQ.impressions += addedImp;
    prevQ.positionSum += topPos * addedImp;
    prevQ.engine = resolved.matchedEngine || prevQ.engine;
    prevQ.topUrl = resolved.resolvedUrl;
    prevQ.lastSearchedAt = now;
  } else {
    searchQueryStats.set(key, {
      query: resolved.query,
      engine: resolved.matchedEngine || 'All',
      impressions: addedImp,
      clicks: 0,
      positionSum: topPos * addedImp,
      topUrl: resolved.resolvedUrl,
      lastSearchedAt: now,
    });
  }

  let batchPosSum = 0;
  for (const item of resolved.results) {
    const pos = item.position || 1;
    batchPosSum += pos * addedImp;
    const prevP = searchPageStats.get(item.url);
    if (prevP) {
      prevP.impressions += addedImp;
      prevP.positionSum += pos * addedImp;
    } else {
      searchPageStats.set(item.url, {
        url: item.url,
        domain: item.domain,
        impressions: addedImp,
        clicks: 0,
        positionSum: pos * addedImp,
      });
    }
  }

  pushSearchMetricEvent(searchTimelineEvents, {
    timestamp: now,
    type: 'impression',
    count: resolved.results.length * addedImp,
    positionSum: batchPosSum,
  });
}

function recordSearchClickEvent(opts: {
  query?: string;
  url: string;
  position?: number;
  deviceCount?: number;
}) {
  const now = Date.now();
  const clicksToAdd = Math.max(1, Math.min(1500, Math.round(opts.deviceCount || 1)));
  const pos = Math.max(1, Math.round(opts.position || 1));
  const cleanQuery = (opts.query || '').trim();
  const qKey = cleanQuery.toLowerCase();

  if (qKey) {
    const prevQ = searchQueryStats.get(qKey);
    if (prevQ) {
      prevQ.clicks += clicksToAdd;
      if (prevQ.impressions < prevQ.clicks) {
        const delta = prevQ.clicks - prevQ.impressions;
        prevQ.impressions += delta;
        prevQ.positionSum += pos * delta;
      }
      prevQ.topUrl = opts.url;
      prevQ.lastSearchedAt = now;
    } else {
      searchQueryStats.set(qKey, {
        query: cleanQuery,
        engine: 'Search',
        impressions: clicksToAdd,
        clicks: clicksToAdd,
        positionSum: pos * clicksToAdd,
        topUrl: opts.url,
        lastSearchedAt: now,
      });
    }
  }

  let domain = '';
  try {
    domain = new URL(opts.url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    domain = opts.url;
  }

  let backfilledImpressions = 0;
  const prevP = searchPageStats.get(opts.url);
  if (prevP) {
    prevP.clicks += clicksToAdd;
    if (prevP.impressions < prevP.clicks) {
      const delta = prevP.clicks - prevP.impressions;
      prevP.impressions += delta;
      prevP.positionSum += pos * delta;
      backfilledImpressions = delta;
    }
  } else {
    searchPageStats.set(opts.url, {
      url: opts.url,
      domain,
      impressions: clicksToAdd,
      clicks: clicksToAdd,
      positionSum: pos * clicksToAdd,
    });
    backfilledImpressions = clicksToAdd;
  }

  if (backfilledImpressions > 0) {
    pushSearchMetricEvent(searchTimelineEvents, {
      timestamp: now,
      type: 'impression',
      count: backfilledImpressions,
      positionSum: pos * backfilledImpressions,
    });
  }
  pushSearchMetricEvent(searchTimelineEvents, {
    timestamp: now,
    type: 'click',
    count: clicksToAdd,
    positionSum: pos * clicksToAdd,
  });
}

function recordSeoAudit(html: string, url: string): SearchSeoAuditItem {
  const item = auditPageSeo(html, url);
  if (seoAuditsMap.size >= 120 && !seoAuditsMap.has(url)) {
    const oldest = seoAuditsMap.keys().next().value;
    if (oldest) seoAuditsMap.delete(oldest);
  }
  seoAuditsMap.set(url, item);
  return item;
}

function buildSearchPerformanceSnapshot(
  activeSessions: ActiveBrowserSummary[],
  now = Date.now(),
  urlMap?: Map<string, LinkPresenceSummary>
): SearchPerformanceSnapshot {
  let totalClicks = 0;
  let totalImpressions = 0;
  let totalPositionWeighted = 0;

  const queries: SearchQueryPerformanceRow[] = Array.from(searchQueryStats.values())
    .map((q) => {
      const avgPosition = q.impressions > 0 ? Number((q.positionSum / q.impressions).toFixed(1)) : 0;
      const ctr = q.impressions > 0 ? Number(((q.clicks / q.impressions) * 100).toFixed(1)) : 0;
      return {
        query: q.query,
        engine: q.engine,
        impressions: q.impressions,
        clicks: q.clicks,
        ctr,
        avgPosition,
        topUrl: q.topUrl,
        lastSearchedAt: q.lastSearchedAt,
      };
    })
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions || b.lastSearchedAt - a.lastSearchedAt);

  const pages: SearchPagePerformanceRow[] = Array.from(searchPageStats.values())
    .map((p) => {
      totalClicks += p.clicks;
      totalImpressions += p.impressions;
      totalPositionWeighted += p.positionSum;

      const summary = urlMap?.get(p.url);
      let activeBrowsers = 0;
      let avgBrowseMs = 0;
      if (summary) {
        activeBrowsers = summary.activeBrowsers;
        avgBrowseMs =
          summary.activeDevices > 0 ? Math.round(summary.totalBrowseMs / summary.activeDevices) : 0;
      } else {
        const matching = activeSessions.filter((s) => s.url === p.url);
        activeBrowsers = matching.filter((s) => s.status === 'browsing').length;
        avgBrowseMs =
          matching.length > 0
            ? Math.round(matching.reduce((acc, s) => acc + s.activeBrowseMs, 0) / matching.length)
            : 0;
      }

      return {
        url: p.url,
        domain: p.domain,
        impressions: p.impressions,
        clicks: p.clicks,
        ctr: p.impressions > 0 ? Number(((p.clicks / p.impressions) * 100).toFixed(1)) : 0,
        avgPosition: p.impressions > 0 ? Number((p.positionSum / p.impressions).toFixed(1)) : 0,
        activeBrowsers,
        avgBrowseMs,
      };
    })
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);

  const averageCtr =
    totalImpressions > 0 ? Number(((totalClicks / totalImpressions) * 100).toFixed(1)) : 0;
  const averagePosition =
    totalImpressions > 0 ? Number((totalPositionWeighted / totalImpressions).toFixed(1)) : 0;

  const seoAudits = Array.from(seoAuditsMap.values()).sort((a, b) => b.auditedAt - a.auditedAt);
  const periods = buildSearchPeriods(searchTimelineEvents, now);

  return {
    totalClicks,
    totalImpressions,
    averageCtr,
    averagePosition,
    periods,
    queries,
    pages,
    seoAudits,
  };
}

let nextId = 1;

function createSessionId(): string {
  return `dev-${nextId++}-${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return 'https://example.com';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function safeInlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function getModelSpec(platform: DevicePlatform, modelName?: string): DeviceModel {
  const byPlatform = DEVICE_MODELS.filter((m) => m.platform === platform);
  if (modelName) {
    const match = byPlatform.find((m) => m.model.toLowerCase() === modelName.toLowerCase());
    if (match) return match;
  }
  return byPlatform[0];
}

function detectThirdPartyTrackers(html: string): DetectedTracker[] {
  const found: DetectedTracker[] = [];
  const seen = new Set<string>();
  const add = (provider: string, id?: string, scriptUrl?: string) => {
    const key = `${provider}:${id || ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ provider, id, scriptUrl });
  };

  const ga4Matches = html.match(/G-[A-Z0-9]{6,12}/g) || [];
  for (const id of ga4Matches) add('Google Analytics 4', id);
  if (ga4Matches.length === 0 && /googletagmanager\.com\/gtag\/js|google-analytics\.com\/analytics\.js/i.test(html)) {
    add('Google Analytics');
  }

  const gtmMatches = html.match(/GTM-[A-Z0-9]{5,10}/g) || [];
  for (const id of gtmMatches) add('Google Tag Manager', id);

  const uaMatches = html.match(/UA-\d{4,10}-\d{1,4}/g) || [];
  for (const id of uaMatches) add('Google Analytics (UA)', id);

  if (/plausible\.io\/js\//i.test(html)) {
    const domMatch = html.match(/data-domain=["']([^"']+)["']/i);
    add('Plausible', domMatch?.[1]);
  }

  if (/umami/i.test(html) && /data-website-id=["']([^"']+)["']/i.test(html)) {
    const idMatch = html.match(/data-website-id=["']([^"']+)["']/i);
    add('Umami', idMatch?.[1]);
  }

  if (/posthog\.com|phc_[A-Za-z0-9]{10,}/i.test(html)) {
    const phMatch = html.match(/phc_[A-Za-z0-9]{10,}/);
    add('PostHog', phMatch?.[0]);
  }

  if (/cdn\.mxpnl\.com|mixpanel\.init/i.test(html)) add('Mixpanel');
  if (/cdn\.amplitude\.com|amplitude\.init/i.test(html)) add('Amplitude');
  if (/static\.cloudflareinsights\.com\/beacon/i.test(html)) add('Cloudflare Analytics');
  if (/clarity\.ms\/tag\//i.test(html)) add('Microsoft Clarity');
  if (/static\.hotjar\.com/i.test(html)) add('Hotjar');
  if (/matomo\.js|piwik\.js/i.test(html)) add('Matomo');
  if (/cdn\.usefathom\.com/i.test(html)) add('Fathom');

  return found;
}

const ANALYTICS_PROVIDER_RE =
  /google|gtag|gtm|plausible|umami|posthog|mixpanel|amplitude|clarity|matomo|fathom/i;

function hasAnalyticsProvider(trackers?: DetectedTracker[]): boolean {
  if (!trackers || trackers.length === 0) return false;
  for (let i = 0; i < trackers.length; i++) {
    if (ANALYTICS_PROVIDER_RE.test(trackers[i].provider)) return true;
  }
  return false;
}

function getEffectiveStatusAndPendingMs(
  session: DeviceSession,
  now: number
): { status: BrowserStatus; pendingMs: number } {
  if (session.kind === 'emulated') {
    if (session.browserStatus === 'loading' && now - (session.lastLoadedAt || 0) > 2200) {
      session.browserStatus = 'browsing';
      session.inFocus = true;
      session.lastHeartbeatAt = now;
    }
    if (session.browserStatus === 'browsing') {
      const pendingMs =
        session.lastHeartbeatAt > 0
          ? Math.min(Math.max(0, now - session.lastHeartbeatAt), 5000)
          : 0;
      return { status: 'browsing', pendingMs };
    }
    return { status: session.browserStatus, pendingMs: 0 };
  }
  if (session.browserStatus === 'browsing') {
    if (session.lastHeartbeatAt > 0 && now - session.lastHeartbeatAt <= BROWSER_TIMEOUT_MS) {
      const pendingMs = Math.min(Math.max(0, now - session.lastHeartbeatAt), 5000);
      return { status: 'browsing', pendingMs };
    }
    session.browserStatus = 'idle';
    return { status: 'idle', pendingMs: 0 };
  }
  return { status: session.browserStatus, pendingMs: 0 };
}

function buildRealtimeSnapshot(): RealtimeSnapshot {
  const now = Date.now();
  const urlMap = new Map<string, LinkPresenceSummary>();
  const ensureUrl = (url: string): LinkPresenceSummary => {
    let item = urlMap.get(url);
    if (!item) {
      const hitMeta = linkHits.get(url);
      item = {
        url,
        activeDevices: 0,
        activeBrowsers: 0,
        totalHits: hitMeta?.totalHits || 0,
        totalBrowseMs: hitMeta?.totalBrowseMs || 0,
        detectedTrackers: hitMeta?.trackers || [],
        lastActiveAt: hitMeta?.lastActiveAt || now,
      };
      urlMap.set(url, item);
    }
    return item;
  };

  let activeBrowsers = 0;
  let iosCount = 0;
  let androidCount = 0;
  let onlineActiveBrowseMsSum = 0;
  let allSessionsBrowseMsSum = 0;
  let googleTagActiveCount = 0;
  const activeSessions: ActiveBrowserSummary[] = [];
  const MAX_SNAPSHOT_SESSIONS = 240;
  const highFleet = sessions.size >= 200;

  for (const session of sessions.values()) {
    if (session.platform === 'ios') iosCount += 1;
    else androidCount += 1;

    const { status, pendingMs } = getEffectiveStatusAndPendingMs(session, now);
    const sessionBrowseMs = session.totalBrowseMs + pendingMs;
    allSessionsBrowseMsSum += sessionBrowseMs;
    if (!session.hasGoogleTag && hasAnalyticsProvider(session.detectedTrackers)) {
      session.hasGoogleTag = true;
    }
    const hasGoogleTag = Boolean(session.hasGoogleTag);

    if (status === 'browsing') {
      activeBrowsers += 1;
      onlineActiveBrowseMsSum += sessionBrowseMs;
      if (hasGoogleTag) {
        googleTagActiveCount += 1;
      }
    }

    const entry = ensureUrl(session.current_url);
    entry.activeDevices += 1;
    if (status === 'browsing') {
      entry.activeBrowsers += 1;
      entry.totalBrowseMs += pendingMs;
    }
    if (session.detectedTrackers && session.detectedTrackers.length > 0 && entry.detectedTrackers.length === 0) {
      entry.detectedTrackers = session.detectedTrackers;
    }
    const latestTouch = Math.max(session.lastHeartbeatAt || 0, session.lastLoadedAt || 0);
    if (latestTouch > entry.lastActiveAt) {
      entry.lastActiveAt = latestTouch;
    }

    const hasHist = Boolean(session.resourceHistory && session.resourceHistory.length > 0);
    const resourceHistory = hasHist ? pruneResourceHistory(session.resourceHistory, now) : [];
    if (hasHist) {
      if (resourceHistory.length > 0) {
        session.resourceHistory = resourceHistory;
        session.latestResource = resourceHistory[resourceHistory.length - 1];
      } else {
        session.resourceHistory = [];
        session.latestResource = undefined;
      }
    }

    tickDeviceBatteryAndNetwork(session, now);
    const connectionState = deriveConnectionState(session);

    if (activeSessions.length < MAX_SNAPSHOT_SESSIONS) {
      const compactHistory = highFleet && resourceHistory.length > 2 ? resourceHistory.slice(-2) : resourceHistory;
      activeSessions.push({
        id: session.id,
        name: session.name,
        platform: session.platform,
        model: session.model,
        url: session.current_url,
        pageTitle: session.pageTitle,
        loadMode: session.loadMode === 'direct' ? 'direct' : 'proxy',
        status,
        activeBrowseMs: session.activeBrowseMs + pendingMs,
        totalBrowseMs: sessionBrowseMs,
        pageStartedAt: session.pageStartedAt,
        lastHeartbeatAt: session.lastHeartbeatAt,
        scrollPercent: session.scrollPercent,
        interactions: session.interactions,
        ...(resourceHistory.length > 0
          ? {
              resourceHistory: compactHistory,
              latestResource: resourceHistory[resourceHistory.length - 1],
            }
          : {}),
        ...(session.memoryGuard &&
        (session.memoryGuard.level !== 'normal' ||
          session.memoryGuard.cleanupCount > 0 ||
          session.memoryGuard.pendingAction)
          ? { memoryGuard: session.memoryGuard }
          : {}),
        channel: session.sessionAttribution?.channel || session.firstAttribution?.channel || 'Direct',
        leadStage: session.leadStage || 'visitor',
        inFocus: status === 'browsing' ? session.inFocus !== false : false,
        hasGoogleTag,
        connectionState,
        batteryPercent: session.batteryPercent,
        networkType: session.networkType,
        lastAction: session.lastAction,
        isSimulated: Boolean(session.isSimulated),
        group: session.group,
        tags: session.tags,
        pinned: Boolean(session.pinned),
      });
    }
  }

  for (const url of linkHits.keys()) {
    ensureUrl(url);
  }

  activeSessions.sort((a, b) => {
    if (a.status === 'browsing' && b.status !== 'browsing') return -1;
    if (a.status !== 'browsing' && b.status === 'browsing') return 1;
    return b.activeBrowseMs - a.activeBrowseMs || a.pageStartedAt - b.pageStartedAt;
  });

  const byUrl = Array.from(urlMap.values()).sort(
    (a, b) =>
      b.activeBrowsers - a.activeBrowsers ||
      b.activeDevices - a.activeDevices ||
      b.totalBrowseMs - a.totalBrowseMs ||
      b.lastActiveAt - a.lastActiveAt
  );

  let totalOpens = 0;
  let totalBrowseMs = 0;
  for (const item of byUrl) {
    totalOpens += item.totalHits;
    totalBrowseMs += item.totalBrowseMs;
  }

  const avgOnlineEngagementMs =
    activeBrowsers > 0
      ? Math.round(onlineActiveBrowseMsSum / activeBrowsers)
      : sessions.size > 0
        ? Math.round(allSessionsBrowseMsSum / sessions.size)
        : 0;

  let simulatedCount = 0;
  for (const s of sessions.values()) {
    if (s.isSimulated) simulatedCount += 1;
  }

  return {
    serverNow: now,
    connectedClients: sseClients.size,
    activeDevices: sessions.size,
    iosCount,
    androidCount,
    simulatedCount,
    activeBrowsers,
    totalOpens,
    totalBrowseMs,
    avgOnlineEngagementMs,
    googleTagActiveCount,
    byUrl,
    activeSessions,
    recentHits: recentHits.slice(0, 20),
    leadAnalytics: computeLeadAnalytics(sessions.values(), now, getEffectiveStatusAndPendingMs),
    searchPerformance: buildSearchPerformanceSnapshot(activeSessions, now, urlMap),
  };
}

let broadcastTimer: ReturnType<typeof setTimeout> | null = null;
let lastBroadcastAt = 0;
let sseEventSeq = 1;

function flushBroadcastRealtime() {
  if (broadcastTimer) {
    clearTimeout(broadcastTimer);
    broadcastTimer = null;
  }
  lastBroadcastAt = Date.now();
  if (sseClients.size === 0) return;
  const eventId = sseEventSeq++;
  const payload = `id: ${eventId}\nretry: 3000\ndata: ${JSON.stringify(buildRealtimeSnapshot())}\n\n`;
  for (const [clientId, client] of sseClients.entries()) {
    if (client.writableEnded || client.destroyed) {
      sseClients.delete(clientId);
      continue;
    }
    try {
      client.write(payload);
    } catch {
      sseClients.delete(clientId);
    }
  }
}

function broadcastRealtime(immediate = false) {
  if (sseClients.size === 0) return;
  const minIntervalMs =
    sessions.size >= 20_000
      ? 4000
      : sessions.size >= 5_000
        ? 3000
        : sessions.size >= 500
          ? 2200
          : sessions.size >= 200
            ? 1600
            : sessions.size > 15
              ? 650
              : 220;
  const elapsed = Date.now() - lastBroadcastAt;
  if (immediate || elapsed >= minIntervalMs) {
    flushBroadcastRealtime();
    return;
  }
  if (!broadcastTimer) {
    broadcastTimer = setTimeout(() => {
      flushBroadcastRealtime();
    }, minIntervalMs - elapsed);
  }
}

function recordLinkVisit(
  session: DeviceSession,
  targetUrl: string,
  trackers: DetectedTracker[],
  eventType: 'open' | 'loaded' = 'open',
  skipBroadcast = false
) {
  const now = Date.now();
  const prev = linkHits.get(targetUrl);
  linkHits.set(targetUrl, {
    totalHits: (prev?.totalHits || 0) + (eventType === 'open' ? 1 : 0),
    totalBrowseMs: prev?.totalBrowseMs || 0,
    lastActiveAt: now,
    trackers: trackers.length > 0 ? trackers : prev?.trackers || [],
  });

  recentHits.unshift({
    id: `hit-${now}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: now,
    deviceId: session.id,
    deviceName: session.name,
    platform: session.platform,
    url: targetUrl,
    eventType,
    detectedTrackers: trackers.map((t) => (t.id ? `${t.provider} (${t.id})` : t.provider)),
  });
  if (recentHits.length > 30) recentHits.length = 30;

  session.detectedTrackers = trackers;
  if (hasAnalyticsProvider(trackers)) {
    session.hasGoogleTag = true;
  }
  session.lastLoadedAt = now;
  if (!skipBroadcast) {
    broadcastRealtime();
  }
}

function recordBatchLinkVisit(
  targetUrl: string,
  count: number,
  sampleSessions: DeviceSession[],
  eventType: 'open' | 'loaded' = 'open'
) {
  if (count <= 0) return;
  const now = Date.now();
  const prev = linkHits.get(targetUrl);
  linkHits.set(targetUrl, {
    totalHits: (prev?.totalHits || 0) + (eventType === 'open' ? count : 0),
    totalBrowseMs: prev?.totalBrowseMs || 0,
    lastActiveAt: now,
    trackers: prev?.trackers || [],
  });

  const sampleLimit = Math.min(sampleSessions.length, 20);
  for (let i = 0; i < sampleLimit; i++) {
    const s = sampleSessions[i];
    recentHits.unshift({
      id: `hit-${now}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: now,
      deviceId: s.id,
      deviceName: s.name,
      platform: s.platform,
      url: targetUrl,
      eventType,
      detectedTrackers: [],
    });
  }
  if (recentHits.length > 30) recentHits.length = 30;
}

interface QueuedOutboundFetch {
  host: string;
  run: () => Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (err: unknown) => void;
}

let outboundGlobalInFlight = 0;
const outboundPerHostInFlight = new Map<string, number>();
const outboundFetchQueue: QueuedOutboundFetch[] = [];

function pumpOutboundQueue() {
  if (outboundGlobalInFlight >= MAX_OUTBOUND_GLOBAL || outboundFetchQueue.length === 0) {
    return;
  }
  for (let i = 0; i < outboundFetchQueue.length && outboundGlobalInFlight < MAX_OUTBOUND_GLOBAL; ) {
    const task = outboundFetchQueue[i];
    const hostCount = outboundPerHostInFlight.get(task.host) || 0;
    if (hostCount >= MAX_OUTBOUND_PER_HOST) {
      i += 1;
      continue;
    }
    outboundFetchQueue.splice(i, 1);
    outboundGlobalInFlight += 1;
    outboundPerHostInFlight.set(task.host, hostCount + 1);
    task
      .run()
      .then((res) => task.resolve(res))
      .catch((err) => task.reject(err))
      .finally(() => {
        outboundGlobalInFlight = Math.max(0, outboundGlobalInFlight - 1);
        const curHostCount = (outboundPerHostInFlight.get(task.host) || 1) - 1;
        if (curHostCount <= 0) {
          outboundPerHostInFlight.delete(task.host);
        } else {
          outboundPerHostInFlight.set(task.host, curHostCount);
        }
        pumpOutboundQueue();
      });
  }
}

function enqueueOutboundFetch<T>(targetUrl: string, run: () => Promise<T>): Promise<T> {
  let host = 'default';
  try {
    host = new URL(targetUrl).hostname.toLowerCase().replace(/^www\./, '') || 'default';
  } catch {
    host = 'default';
  }
  return new Promise<T>((resolve, reject) => {
    outboundFetchQueue.push({
      host,
      run,
      resolve: resolve as (value: unknown) => void,
      reject,
    });
    pumpOutboundQueue();
  });
}

async function fetchTargetHtmlOnce(
  targetUrl: string,
  userAgent: string,
  timeoutMs = 12_000
): Promise<{ html: string; finalUrl: string; status: number }> {
  const safeTimeout = Math.max(1500, Math.min(25_000, timeoutMs));
  let currentUrl = targetUrl;

  for (let hops = 0; hops <= 5; hops++) {
    await assertSafePublicUrl(currentUrl);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), safeTimeout);
    try {
      const res = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': userAgent,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (loc) {
          currentUrl = new URL(loc, currentUrl).href;
          continue;
        }
      }
      const contentType = res.headers.get('content-type') || '';
      if (
        !contentType.includes('text/html') &&
        !contentType.includes('application/xhtml+xml') &&
        !contentType.includes('application/json')
      ) {
        const text = await res.text();
        return {
          html: `<!doctype html><html><body style="font-family:monospace;padding:16px;white-space:pre-wrap;word-break:break-word;font-size:12px;">${text
            .slice(0, 8000)
            .replace(/</g, '&lt;')}</body></html>`,
          finalUrl: res.url || currentUrl,
          status: res.status,
        };
      }
      const html = await res.text();
      return {
        html,
        finalUrl: res.url || currentUrl,
        status: res.status,
      };
    } finally {
      clearTimeout(timeout);
    }
  }
  throw new Error('Too many HTTP redirects.');
}

async function fetchTargetHtml(
  targetUrl: string,
  platform: DevicePlatform,
  model: string,
  timeoutMs = 12_000
): Promise<{ html: string; finalUrl: string; status: number }> {
  await assertSafePublicUrl(targetUrl);

  const spec = getModelSpec(platform, model);
  return enqueueOutboundFetch(targetUrl, async () => {
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const result = await fetchTargetHtmlOnce(targetUrl, spec.userAgent, timeoutMs);
        if (
          attempt === 0 &&
          (result.status === 429 || (result.status >= 500 && result.status <= 504))
        ) {
          await new Promise((r) => setTimeout(r, 450 + Math.floor(Math.random() * 250)));
          continue;
        }
        return result;
      } catch (err) {
        lastError = err;
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 400 + Math.floor(Math.random() * 250)));
          continue;
        }
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Unable to fetch target URL');
  });
}

async function fetchTargetHtmlCached(
  targetUrl: string,
  platform: DevicePlatform,
  model: string,
  timeoutMs = 12_000
): Promise<CachedFetchEntry> {
  const key = `${platform}:${targetUrl}`;
  const now = Date.now();
  const cached = proxyHtmlCache.get(key);
  if (cached && now - cached.fetchedAt <= PROXY_CACHE_TTL_MS) {
    return cached;
  }

  const existingFlight = inFlightFetches.get(key);
  if (existingFlight) {
    return existingFlight;
  }

  const promise = (async () => {
    try {
      const fetched = await fetchTargetHtml(targetUrl, platform, model, timeoutMs);
      if (cached && (fetched.status === 429 || fetched.status >= 500)) {
        return { ...cached, fetchedAt: Date.now() };
      }
      const trackers = detectThirdPartyTrackers(fetched.html);
      let title = '';
      try {
        title = cheerio.load(fetched.html)('title').first().text().trim();
      } catch {
        title = '';
      }
      const entry: CachedFetchEntry = {
        ...fetched,
        trackers,
        title,
        fetchedAt: Date.now(),
      };
      if (proxyHtmlCache.size >= PROXY_CACHE_MAX) {
        const oldestKey = proxyHtmlCache.keys().next().value;
        if (oldestKey) proxyHtmlCache.delete(oldestKey);
      }
      proxyHtmlCache.set(key, entry);
      return entry;
    } catch (err) {
      if (cached) {
        return { ...cached, fetchedAt: Date.now() };
      }
      throw err;
    }
  })();

  inFlightFetches.set(key, promise);
  try {
    return await promise;
  } finally {
    inFlightFetches.delete(key);
  }
}

function injectBridgeIntoHtml(
  html: string,
  baseUrl: string,
  sessionId: string,
  referrerUrl = '',
  initialState?: {
    cookies: Record<string, SessionProxyCookieEntry>;
    ls: Record<string, string>;
    ss: Record<string, string>;
  }
): string {
  const $ = cheerio.load(html);
  $('meta[http-equiv]').each((_, el) => {
    const eq = ($(el).attr('http-equiv') || '').trim().toLowerCase();
    if (eq === 'content-security-policy' || eq === 'refresh') {
      $(el).remove();
    }
  });

  let targetPathSearchHash = '/';
  let targetHost = 'site';
  try {
    const parsed = new URL(baseUrl);
    targetPathSearchHash = `${parsed.pathname || '/'}${parsed.search || ''}${parsed.hash || ''}`;
    targetHost = parsed.hostname || 'site';
  } catch {
    // keep defaults
  }
  const siteScope = getSiteScopeKey(targetHost);
  const initial = initialState || { cookies: {}, ls: {}, ss: {} };

  const headIsolationScript = `
<script data-phonefarm="isolation">
(function() {
  var SID = ${safeInlineJson(sessionId)};
  var HOST = ${safeInlineJson(targetHost)};
  var SITE = ${safeInlineJson(siteScope)};
  var TARGET_PATH = ${safeInlineJson(targetPathSearchHash)};
  var REFERRER = ${safeInlineJson(referrerUrl)};
  var INITIAL_STATE = ${safeInlineJson(initial)};

  var API_ROOT = '/api';
  try {
    var locPath = (window.location && window.location.pathname) || '';
    var proxyIdx = locPath.indexOf('/api/proxy');
    var prefix = proxyIdx >= 0 ? locPath.slice(0, proxyIdx) + '/api' : '/api';
    API_ROOT = (window.location && window.location.origin ? window.location.origin : '') + prefix;
  } catch (e) {}

  if (REFERRER) {
    try {
      Object.defineProperty(document, 'referrer', {
        configurable: true,
        get: function() { return REFERRER; }
      });
    } catch (e) {}
  }

  // Ensure Google Tag (gtag.js) and analytics SDKs recognize visible phone viewports as in-focus
  // while still returning false whenever the host browser tab is backgrounded.
  try {
    Object.defineProperty(document, 'hasFocus', {
      configurable: true,
      value: function() {
        return document.visibilityState === 'visible';
      }
    });
  } catch (e) {}

  // Align SPA pathname without reloading so client routers render the target route
  try {
    if (window.location && window.location.pathname && window.location.pathname.indexOf('/api/proxy') === 0) {
      window.history.replaceState(window.history.state, '', TARGET_PATH);
    }
  } catch (e) {}

  var lsMem = Object.create(null);
  var ssMem = Object.create(null);
  var jar = Object.create(null);

  try {
    if (INITIAL_STATE && INITIAL_STATE.ls && typeof INITIAL_STATE.ls === 'object') {
      var initLsKeys = Object.keys(INITIAL_STATE.ls);
      for (var i = 0; i < initLsKeys.length; i++) {
        var lk = initLsKeys[i];
        if (lk && lk.indexOf('__pf_') !== 0 && lk.indexOf('__pf_jar_') === -1) {
          lsMem[lk] = String(INITIAL_STATE.ls[lk]);
        }
      }
    }
    if (INITIAL_STATE && INITIAL_STATE.ss && typeof INITIAL_STATE.ss === 'object') {
      var initSsKeys = Object.keys(INITIAL_STATE.ss);
      for (var j = 0; j < initSsKeys.length; j++) {
        var sk = initSsKeys[j];
        if (sk && sk.indexOf('__pf_') !== 0 && sk.indexOf('__pf_jar_') === -1) {
          ssMem[sk] = String(INITIAL_STATE.ss[sk]);
        }
      }
    }
    if (INITIAL_STATE && INITIAL_STATE.cookies && typeof INITIAL_STATE.cookies === 'object') {
      var nowInit = Date.now();
      var initCookieKeys = Object.keys(INITIAL_STATE.cookies);
      for (var c = 0; c < initCookieKeys.length; c++) {
        var ck = initCookieKeys[c];
        var entry = INITIAL_STATE.cookies[ck];
        if (entry && typeof entry.val === 'string') {
          var expNum = typeof entry.exp === 'number' ? entry.exp : 0;
          if (!(expNum > 0 && expNum <= nowInit)) {
            jar[ck] = { val: entry.val, exp: expNum };
          }
        }
      }
    }
  } catch (e) {}

  function copyStringRecord(src) {
    var out = {};
    var keys = Object.keys(src);
    for (var i = 0; i < keys.length && i < 120; i++) {
      out[keys[i]] = String(src[keys[i]]);
    }
    return out;
  }

  function buildStorageSnapshot() {
    var cookiesOut = {};
    var now = Date.now();
    var cKeys = Object.keys(jar);
    for (var i = 0; i < cKeys.length && i < 80; i++) {
      var name = cKeys[i];
      var item = jar[name];
      if (!item || (item.exp > 0 && item.exp <= now)) continue;
      cookiesOut[name] = { val: String(item.val), exp: Number(item.exp) || 0 };
    }
    return {
      site: SITE,
      host: HOST,
      cookies: cookiesOut,
      ls: copyStringRecord(lsMem),
      ss: copyStringRecord(ssMem)
    };
  }

  var syncParentTimer = 0;
  var syncServerTimer = 0;
  var dirtyForServer = false;

  function postStorageToParent(snap) {
    try {
      window.parent.postMessage(
        { source: 'phonefarm-frame', sessionId: SID, type: 'storage_sync', payload: snap },
        '*'
      );
    } catch (e) {}
  }

  function pushStorageToServer(snap, useBeacon) {
    if (!SID) return;
    dirtyForServer = false;
    var endpoint = API_ROOT + '/sessions/' + encodeURIComponent(SID) + '/storage-sync';
    var jsonStr = JSON.stringify(snap);
    if (useBeacon && navigator && typeof navigator.sendBeacon === 'function') {
      try {
        var blob = new Blob([jsonStr], { type: 'application/json' });
        if (navigator.sendBeacon(endpoint, blob)) return;
      } catch (e) {}
    }
    try {
      fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: jsonStr,
        keepalive: true
      }).catch(function() {});
    } catch (e) {}
  }

  function flushStorageSync(useBeacon) {
    if (syncParentTimer) {
      clearTimeout(syncParentTimer);
      syncParentTimer = 0;
    }
    if (syncServerTimer) {
      clearTimeout(syncServerTimer);
      syncServerTimer = 0;
    }
    var snap = buildStorageSnapshot();
    postStorageToParent(snap);
    pushStorageToServer(snap, Boolean(useBeacon));
    return snap;
  }

  function scheduleStorageSync() {
    dirtyForServer = true;
    if (!syncParentTimer) {
      syncParentTimer = setTimeout(function() {
        syncParentTimer = 0;
        postStorageToParent(buildStorageSnapshot());
      }, 15);
    }
    if (!syncServerTimer) {
      syncServerTimer = setTimeout(function() {
        syncServerTimer = 0;
        if (dirtyForServer) {
          pushStorageToServer(buildStorageSnapshot(), false);
        }
      }, 45);
    }
  }

  try {
    Object.defineProperty(window, '__pfFlushStorage', {
      configurable: true,
      enumerable: false,
      value: flushStorageSync
    });
  } catch (e) {}

  try {
    window.addEventListener('pagehide', function() {
      if (dirtyForServer) flushStorageSync(true);
    });
    window.addEventListener('beforeunload', function() {
      if (dirtyForServer) flushStorageSync(true);
    });
    document.addEventListener('visibilitychange', function() {
      if (document.visibilityState === 'hidden' && dirtyForServer) {
        flushStorageSync(true);
      }
    });
  } catch (e) {}

  // Per-phone isolated Storage adapter backed by server-synced in-memory maps
  function createIsolatedStorage(mem) {
    function memKeys() {
      return Object.keys(mem);
    }
    return {
      get length() { return memKeys().length; },
      key: function(idx) { var list = memKeys(); return idx >= 0 && idx < list.length ? list[idx] : null; },
      getItem: function(k) {
        var key = String(k);
        return Object.prototype.hasOwnProperty.call(mem, key) ? mem[key] : null;
      },
      setItem: function(k, v) {
        var key = String(k);
        var val = String(v);
        if (mem[key] === val) return;
        mem[key] = val;
        scheduleStorageSync();
      },
      removeItem: function(k) {
        var key = String(k);
        if (!Object.prototype.hasOwnProperty.call(mem, key)) return;
        delete mem[key];
        scheduleStorageSync();
      },
      clear: function() {
        if (memKeys().length === 0) return;
        var keys = memKeys();
        for (var i = 0; i < keys.length; i++) delete mem[keys[i]];
        scheduleStorageSync();
      }
    };
  }

  try {
    var lsIso = createIsolatedStorage(lsMem);
    var ssIso = createIsolatedStorage(ssMem);
    Object.defineProperty(window, 'localStorage', { configurable: true, get: function() { return lsIso; } });
    Object.defineProperty(window, 'sessionStorage', { configurable: true, get: function() { return ssIso; } });
  } catch (e) {}

  // Per-phone isolated cookie jar so analytics SDKs assign distinct, persistent client IDs per device
  try {
    var PUBLIC_SUFFIXES = {
      'co.uk':1,'org.uk':1,'ac.uk':1,'gov.uk':1,'me.uk':1,'net.uk':1,
      'com.au':1,'net.au':1,'org.au':1,'edu.au':1,
      'co.ke':1,'or.ke':1,'ne.ke':1,'go.ke':1,'ac.ke':1,'sc.ke':1,
      'co.za':1,'org.za':1,'net.za':1,'gov.za':1,
      'co.jp':1,'ne.jp':1,'or.jp':1,'ac.jp':1,
      'com.br':1,'net.br':1,'org.br':1,
      'com.ng':1,'org.ng':1,'gov.ng':1,
      'co.in':1,'org.in':1,'net.in':1,'firm.in':1,
      'co.nz':1,'org.nz':1,'net.nz':1,
      'com.sg':1,'com.mx':1,'co.id':1,'com.tr':1,'com.cn':1,'com.hk':1,'com.tw':1,'co.kr':1,
      'run.app':1,'web.app':1,'firebaseapp.com':1,'onrender.com':1,'herokuapp.com':1,'github.io':1,'vercel.app':1,'netlify.app':1
    };

    function isHostSuffix(host, dom) {
      if (!host || !dom) return false;
      if (host === dom) return true;
      return host.length > dom.length && host.slice(-(dom.length + 1)) === '.' + dom;
    }

    function isAllowedCookieDomain(rawDomain) {
      var dom = String(rawDomain || '').trim().toLowerCase().replace(/^\\.+/, '').replace(/\\.+$/, '');
      if (!dom) return true;
      var pageHost = '';
      try {
        pageHost = ((window.location && window.location.hostname) || '').toLowerCase();
      } catch (e) {}
      var targetHostLower = String(HOST || '').toLowerCase();
      if (!isHostSuffix(pageHost, dom) && !isHostSuffix(targetHostLower, dom)) {
        return false;
      }
      if (dom.indexOf('.') === -1) {
        return dom === pageHost || dom === targetHostLower;
      }
      if (Object.prototype.hasOwnProperty.call(PUBLIC_SUFFIXES, dom)) {
        return false;
      }
      return true;
    }

    function pruneExpired() {
      var now = Date.now();
      var changed = false;
      for (var k in jar) {
        if (Object.prototype.hasOwnProperty.call(jar, k) && jar[k].exp > 0 && jar[k].exp <= now) {
          delete jar[k];
          changed = true;
        }
      }
      if (changed) scheduleStorageSync();
    }

    Object.defineProperty(document, 'cookie', {
      configurable: true,
      get: function() {
        pruneExpired();
        var pairs = [];
        for (var k in jar) {
          if (Object.prototype.hasOwnProperty.call(jar, k)) {
            pairs.push(k + '=' + jar[k].val);
          }
        }
        return pairs.join('; ');
      },
      set: function(cookieStr) {
        if (typeof cookieStr !== 'string') return;
        var parts = cookieStr.split(';');
        var nv = parts[0] || '';
        var eq = nv.indexOf('=');
        if (eq <= 0) return;
        var name = nv.slice(0, eq).trim();
        var val = nv.slice(eq + 1).trim();
        if (!name) return;
        var hasExp = false;
        var exp = 0;
        var domainRejected = false;
        for (var i = 1; i < parts.length; i++) {
          var attr = parts[i].trim();
          var low = attr.toLowerCase();
          if (low.indexOf('max-age=') === 0) {
            var secs = parseInt(attr.slice(8), 10);
            if (!isNaN(secs)) {
              hasExp = true;
              exp = secs <= 0 ? 1 : Date.now() + secs * 1000;
            }
          } else if (low.indexOf('expires=') === 0) {
            var ts = Date.parse(attr.slice(8));
            if (!isNaN(ts)) {
              hasExp = true;
              exp = ts;
            }
          } else if (low.indexOf('domain=') === 0) {
            if (!isAllowedCookieDomain(attr.slice(7))) {
              domainRejected = true;
            }
          }
        }
        if (domainRejected) return;
        if (hasExp && exp <= Date.now()) {
          if (Object.prototype.hasOwnProperty.call(jar, name)) {
            delete jar[name];
            scheduleStorageSync();
          }
        } else {
          jar[name] = { val: val, exp: hasExp ? exp : 0 };
          scheduleStorageSync();
        }
      }
    });
  } catch (e) {}
})();
</script>`;

  if ($('head').length > 0) {
    if ($('base').length === 0) {
      $('head').prepend(`<base href="${baseUrl.replace(/"/g, '&quot;')}" />`);
    }
    $('head').prepend(headIsolationScript);
  } else {
    $.root().prepend(`<head>${headIsolationScript}<base href="${baseUrl.replace(/"/g, '&quot;')}" /></head>`);
  }

  const bridgeScript = `
<script data-phonefarm="bridge">
(function() {
  var SESSION_ID = ${safeInlineJson(sessionId)};
  var BASE_URL = ${safeInlineJson(baseUrl)};
  var pendingInteractions = 0;
  var lastScrollMark = 0;
  var suppressScrollEventsUntil = 0;
  var sentLoaded = false;

  function findScrollableContainer() {
    var docEl = document.documentElement;
    var body = document.body;
    var root = document.scrollingElement || docEl || body;
    try {
      var docOv = docEl ? window.getComputedStyle(docEl).overflowY : '';
      var bodyOv = body ? window.getComputedStyle(body).overflowY : '';
      var rootAllowsScroll = docOv !== 'hidden' && (root !== body || bodyOv !== 'hidden');
      if (root && rootAllowsScroll && root.scrollHeight - (window.innerHeight || root.clientHeight || 0) > 16) {
        return null;
      }
      var candidates = document.querySelectorAll('body, main, [role="main"], #__next, #root, #app, section, article, div');
      var best = null;
      var bestRoom = 16;
      for (var i = 0; i < candidates.length && i < 250; i++) {
        var el = candidates[i];
        var room = el.scrollHeight - el.clientHeight;
        if (room > bestRoom && el.clientHeight >= 80) {
          var style = window.getComputedStyle(el);
          if (style.overflowY === 'auto' || style.overflowY === 'scroll' || style.overflowY === 'overlay') {
            bestRoom = room;
            best = el;
          }
        }
      }
      return best;
    } catch (e) {
      return null;
    }
  }

  function getScrollPercent() {
    try {
      var container = findScrollableContainer();
      if (container) {
        var cMax = container.scrollHeight - container.clientHeight;
        if (cMax <= 0) return 0;
        return Math.max(0, Math.min(100, Math.round((container.scrollTop / cMax) * 100)));
      }
      var doc = document.scrollingElement || document.documentElement;
      var body = document.body;
      var scrollTop = window.pageYOffset || (doc && doc.scrollTop) || (body && body.scrollTop) || 0;
      var scrollHeight = Math.max(
        doc ? doc.scrollHeight : 0,
        body ? body.scrollHeight : 0
      );
      var clientHeight = window.innerHeight || (doc ? doc.clientHeight : 0) || 1;
      var maxScroll = scrollHeight - clientHeight;
      if (maxScroll <= 0) return 0;
      return Math.max(0, Math.min(100, Math.round((scrollTop / maxScroll) * 100)));
    } catch (e) {
      return 0;
    }
  }

  var LEAD_CTA_RE = /contact|quote|demo|book|schedule|sign\\s*up|signup|get\\s*started|inquir|enquir|request|consult|apply|trial|callback|lead|whatsapp|wa\\.me|call|phone|hire|talk|chat|message|pricing|estimate|appointment|register|subscribe|join|reserve|free|proposal|audit|order|get\\s*in\\s*touch|reach\\s*out/i;

  function isSearchField(el) {
    if (!el) return false;
    var fType = (el.getAttribute && (el.getAttribute('type') || '').toLowerCase()) || '';
    if (fType === 'search') return true;
    var role = (el.getAttribute && (el.getAttribute('role') || '').toLowerCase()) || '';
    if (role === 'searchbox') return true;
    var hint = ((el.getAttribute && el.getAttribute('name')) || '') + ' ' + ((el.getAttribute && el.getAttribute('id')) || '') + ' ' + ((el.getAttribute && el.getAttribute('placeholder')) || '');
    return /^(s|q|search|query)$/i.test(hint.trim()) || /\\bsearch\\b/i.test(hint);
  }

  function isSearchForm(form) {
    if (!form) return false;
    var role = (form.getAttribute && (form.getAttribute('role') || '').toLowerCase()) || '';
    if (role === 'search') return true;
    var action = (form.getAttribute && (form.getAttribute('action') || '').toLowerCase()) || '';
    if (/\\bsearch\\b|\\?s=/.test(action)) return true;
    try {
      var inputs = form.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]), textarea, select');
      if (inputs.length === 1 && isSearchField(inputs[0])) return true;
    } catch (e) {}
    return false;
  }

  function extractPageContext() {
    var textSnippet = '';
    var links = [];
    var ctas = [];
    var forms = [];
    var seenHref = Object.create(null);
    var seenCta = Object.create(null);
    try {
      var rawText = (document.body && document.body.innerText) ? document.body.innerText : '';
      textSnippet = rawText.replace(/\\s+/g, ' ').trim().slice(0, 1000);
    } catch (e) {}
    try {
      var anchors = document.querySelectorAll('a[href]');
      for (var i = 0; i < anchors.length && links.length < 15; i++) {
        var a = anchors[i];
        var rawHref = a.getAttribute('href');
        if (!rawHref || rawHref.charAt(0) === '#' || rawHref.indexOf('javascript:') === 0 || rawHref.indexOf('mailto:') === 0 || rawHref.indexOf('tel:') === 0) {
          continue;
        }
        var label = (a.innerText || a.textContent || a.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
        if (!label) continue;
        try {
          var abs = new URL(rawHref, BASE_URL).href;
          if ((abs.indexOf('http://') === 0 || abs.indexOf('https://') === 0) && !seenHref[abs]) {
            seenHref[abs] = true;
            links.push({ text: label.slice(0, 80), href: abs });
          }
        } catch (err) {}
      }
    } catch (e) {}
    try {
      var ctaNodes = document.querySelectorAll('a[href], button, [role="button"]');
      for (var ci = 0; ci < ctaNodes.length && ctas.length < 12; ci++) {
        var cEl = ctaNodes[ci];
        var cHref = cEl.getAttribute ? (cEl.getAttribute('href') || '') : '';
        var cText = (cEl.innerText || cEl.textContent || cEl.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
        if (!cText && !cHref) continue;
        var isDirectContact = cHref.indexOf('tel:') === 0 || cHref.indexOf('mailto:') === 0 || cHref.indexOf('wa.me') !== -1;
        if (!isDirectContact && !LEAD_CTA_RE.test(cText + ' ' + cHref)) continue;
        var absCtaHref = undefined;
        if (cHref && cHref.charAt(0) !== '#' && cHref.indexOf('javascript:') !== 0) {
          try {
            absCtaHref = isDirectContact ? cHref : new URL(cHref, BASE_URL).href;
          } catch (err) {}
        }
        var cKey = (cText || absCtaHref || '').slice(0, 80);
        if (cKey && !seenCta[cKey]) {
          seenCta[cKey] = true;
          ctas.push({ text: (cText || 'Contact CTA').slice(0, 80), ...(absCtaHref ? { href: absCtaHref } : {}) });
        }
      }
    } catch (e) {}
    try {
      var formNodes = document.querySelectorAll('form');
      for (var fi = 0; fi < formNodes.length && forms.length < 6; fi++) {
        var fEl = formNodes[fi];
        if (isSearchForm(fEl)) continue;
        var fFields = fEl.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]), textarea, select');
        if (!fFields || fFields.length === 0) continue;
        var fLabel = (fEl.getAttribute('aria-label') || fEl.getAttribute('name') || fEl.getAttribute('id') || 'Lead form').replace(/\\s+/g, ' ').trim().slice(0, 80);
        var hasEmail = Boolean(fEl.querySelector('input[type="email"], input[name*="email" i]'));
        var hasPhone = Boolean(fEl.querySelector('input[type="tel"], input[name*="phone" i], input[name*="tel" i]'));
        forms.push({ label: fLabel, hasEmail: hasEmail, hasPhone: hasPhone });
      }
    } catch (e) {}
    return {
      url: BASE_URL,
      title: document.title || '',
      scrollPercent: getScrollPercent(),
      textSnippet: textSnippet,
      links: links,
      ctas: ctas,
      forms: forms
    };
  }

  function notifyParent(type, payload) {
    try {
      window.parent.postMessage({ source: 'phonefarm-frame', sessionId: SESSION_ID, type: type, payload: payload }, '*');
    } catch (e) {}
  }

  function isForegroundFocused() {
    return document.visibilityState === 'visible';
  }

  function detectGoogleTagOrSdk() {
    try {
      if (typeof window.gtag === 'function' || window.google_tag_manager) return true;
      if (Array.isArray(window.dataLayer) && window.dataLayer.length > 0) return true;
      return Boolean(
        document.querySelector(
          'script[src*="googletagmanager.com/gtag"], script[src*="googletagmanager.com/gtm"], script[src*="google-analytics.com"], script[src*="plausible.io"], script[src*="posthog"], script[src*="clarity.ms"]'
        )
      );
    } catch (e) {
      return false;
    }
  }

  var lastGaEngagementFlushAt = Date.now();
  var accumulatedFocusMs = 0;
  var lastFocusTickAt = Date.now();

  function tickFocusTimer() {
    var now = Date.now();
    if (isForegroundFocused()) {
      accumulatedFocusMs += Math.max(0, Math.min(now - lastFocusTickAt, 5000));
    }
    lastFocusTickAt = now;
  }

  function flushGoogleTagEngagement(force) {
    tickFocusTimer();
    var now = Date.now();
    if (typeof window.gtag !== 'function') return;
    if (accumulatedFocusMs < 1000) return;
    if (!force && now - lastGaEngagementFlushAt < 12000) return;
    lastGaEngagementFlushAt = now;
    accumulatedFocusMs = 0;
    try {
      window.gtag('event', 'user_engagement');
    } catch (e) {}
  }

  function sendLoaded() {
    if (sentLoaded) return;
    sentLoaded = true;
    lastFocusTickAt = Date.now();
    lastGaEngagementFlushAt = Date.now();
    if (isForegroundFocused()) {
      try {
        window.dispatchEvent(new Event('focus'));
      } catch (e) {}
    }
    notifyParent('loaded', {
      url: BASE_URL,
      title: document.title || '',
      visible: document.visibilityState === 'visible',
      inFocus: isForegroundFocused(),
      hasGoogleTag: detectGoogleTagOrSdk(),
      scrollPercent: getScrollPercent()
    });
    notifyParent('context', extractPageContext());
    setTimeout(function() {
      notifyParent('context', extractPageContext());
    }, 500);
  }

  function sendHeartbeat() {
    tickFocusTimer();
    flushGoogleTagEngagement(false);
    var visible = document.visibilityState === 'visible';
    var inFocus = isForegroundFocused();
    var delta = pendingInteractions;
    pendingInteractions = 0;
    notifyParent('heartbeat', {
      url: BASE_URL,
      title: document.title || '',
      visible: visible,
      inFocus: inFocus,
      hasGoogleTag: detectGoogleTagOrSdk(),
      scrollPercent: getScrollPercent(),
      interactionsDelta: delta
    });
  }

  function dispatchHumanSignal() {
    try {
      if (isForegroundFocused()) {
        window.dispatchEvent(new Event('focus'));
      }
      window.dispatchEvent(new Event('pointerdown'));
      window.dispatchEvent(new Event('touchstart'));
    } catch (e) {}
  }

  var formStartedSent = false;
  var lastLeadSubmitAt = 0;

  function emitLeadEvent(type, label, reason, contact) {
    notifyParent('lead_event', {
      type: type,
      label: label ? String(label).slice(0, 120) : '',
      url: BASE_URL,
      reason: reason ? String(reason).slice(0, 140) : undefined,
      contact: contact || undefined,
      timestamp: Date.now()
    });
  }

  function extractFormContact(form, formLabel) {
    var out = {};
    if (formLabel) out.formName = String(formLabel).slice(0, 80);
    try {
      if (!form || !form.querySelectorAll) return out;
      var fields = form.querySelectorAll('input, textarea, select');
      for (var i = 0; i < fields.length && i < 30; i++) {
        var f = fields[i];
        var fType = (f.getAttribute('type') || '').toLowerCase();
        if (fType === 'password' || fType === 'hidden' || fType === 'submit' || fType === 'button') continue;
        var val = (f.value || '').trim();
        if (!val) continue;
        var hint = ((f.getAttribute('name') || '') + ' ' + (f.getAttribute('id') || '') + ' ' + (f.getAttribute('placeholder') || '') + ' ' + (f.getAttribute('autocomplete') || '')).toLowerCase();
        if ((fType === 'email' || hint.indexOf('email') !== -1) && !out.email) {
          out.email = val.slice(0, 120);
        } else if ((fType === 'tel' || /phone|mobile|tel/.test(hint)) && !out.phone) {
          out.phone = val.slice(0, 40);
        } else if (/company|org|business/.test(hint) && !out.company) {
          out.company = val.slice(0, 80);
        } else if (/name|full_name|first/.test(hint) && !out.name) {
          out.name = val.slice(0, 80);
        }
      }
    } catch (e) {}
    return Object.keys(out).length > 0 ? out : undefined;
  }

  function getFormLabel(form, fallback) {
    return (form && (form.getAttribute('aria-label') || form.getAttribute('name') || form.getAttribute('id'))) || fallback || 'Lead form';
  }

  function emitFormStartOnce(form, fallbackLabel) {
    if (formStartedSent) return;
    if (form && isSearchForm(form)) return;
    formStartedSent = true;
    emitLeadEvent('form_start', getFormLabel(form, fallbackLabel || 'Lead form'));
  }

  function emitLeadSubmit(form, fallbackLabel) {
    if (form && isSearchForm(form)) return;
    var now = Date.now();
    if (now - lastLeadSubmitAt < 1500) return;
    lastLeadSubmitAt = now;
    var formLabel = getFormLabel(form, fallbackLabel || 'Form submitted');
    emitFormStartOnce(form, formLabel);
    emitLeadEvent('generate_lead', formLabel, undefined, extractFormContact(form, formLabel));
  }

  function mapGa4EventName(name) {
    if (!name || typeof name !== 'string') return null;
    var low = name.toLowerCase();
    if (low === 'generate_lead' || low === 'form_submit' || low === 'sign_up' || low === 'contact' || low === 'lead' || low === 'submit_form' || low === 'conversion' || low === 'book_appointment' || low === 'request_quote') return 'generate_lead';
    if (low === 'qualify_lead' || low === 'working_lead' || low === 'qualified_lead') return 'qualify_lead';
    if (low === 'close_convert_lead' || low === 'purchase') return 'close_convert_lead';
    if (low === 'disqualify_lead') return 'disqualify_lead';
    if (low === 'close_unconvert_lead') return 'close_unconvert_lead';
    if (low === 'form_start') return 'form_start';
    return null;
  }

  // Observe GA4 / GTM dataLayer events cleanly without interfering with target scripts
  try {
    window.dataLayer = window.dataLayer || [];
    var origPush = window.dataLayer.push;
    window.dataLayer.push = function() {
      for (var i = 0; i < arguments.length; i++) {
        var entry = arguments[i];
        if (entry && typeof entry === 'object') {
          var evName = entry.event || (Array.isArray(entry) && entry[0] === 'event' ? entry[1] : null);
          var mapped = mapGa4EventName(evName);
          if (mapped) {
            emitLeadEvent(mapped, String(evName), entry.disqualification_reason || entry.reason);
          }
        }
      }
      return origPush.apply(this, arguments);
    };
  } catch (e) {}

  function onFieldInteract(e) {
    var el = e.target;
    if (!el || formStartedSent) return;
    var tag = (el.tagName || '').toLowerCase();
    if ((tag === 'input' || tag === 'textarea' || tag === 'select') && !isSearchField(el)) {
      var fType = (el.getAttribute && (el.getAttribute('type') || '').toLowerCase()) || '';
      if (fType === 'hidden' || fType === 'submit' || fType === 'button') return;
      var form = el.closest ? el.closest('form') : null;
      if (form && isSearchForm(form)) return;
      emitFormStartOnce(form, 'Lead form');
    }
  }

  document.addEventListener('focusin', onFieldInteract, true);
  document.addEventListener('input', onFieldInteract, true);

  document.addEventListener('submit', function(e) {
    pendingInteractions += 1;
    var form = e.target;
    emitLeadSubmit(form, 'Form submitted');
    try {
      if (form && form.tagName === 'FORM') {
        var method = String(form.getAttribute('method') || 'get').toLowerCase();
        var rawAction = form.getAttribute('action') || '';
        if (method === 'get' && !rawAction.startsWith('javascript:')) {
          var target = new URL(rawAction || BASE_URL, BASE_URL);
          var fd = new FormData(form);
          target.search = '';
          fd.forEach(function(val, key) {
            if (typeof val === 'string') target.searchParams.append(key, val);
          });
          e.preventDefault();
          navigateParent(target.href);
        }
      }
    } catch (err) {}
  }, true);

  function navigateParent(targetUrl) {
    flushGoogleTagEngagement(true);
    var snap = null;
    try {
      if (typeof window.__pfFlushStorage === 'function') {
        snap = window.__pfFlushStorage(true);
      }
    } catch (e) {}
    notifyParent('navigate', snap ? { url: targetUrl, storageState: snap } : { url: targetUrl });
  }

  document.addEventListener('click', function(e) {
    pendingInteractions += 1;
    var cta = e.target && e.target.closest ? e.target.closest('a, button, [role="button"], input[type="submit"], input[type="button"]') : null;
    if (cta) {
      var ctaHref = cta.getAttribute ? (cta.getAttribute('href') || '') : '';
      var ctaText = ((cta.innerText || cta.textContent || cta.value || cta.getAttribute('aria-label') || '') + ' ' + ctaHref).trim();
      if (ctaHref.indexOf('tel:') === 0 || ctaHref.indexOf('mailto:') === 0 || ctaHref.indexOf('wa.me') !== -1 || LEAD_CTA_RE.test(ctaText)) {
        emitLeadEvent('cta_click', (cta.innerText || cta.textContent || cta.value || ctaHref || 'Lead CTA').replace(/\\s+/g, ' ').trim());
      }
      var parentForm = cta.closest ? cta.closest('form') : null;
      if (parentForm && !isSearchForm(parentForm)) {
        var btnType = (cta.getAttribute && (cta.getAttribute('type') || '').toLowerCase()) || '';
        var btnLabel = (cta.innerText || cta.textContent || cta.value || '').trim();
        if (btnType === 'submit' || /submit|send|book|request|quote|subscribe|register|apply|confirm|finish|contact|start/i.test(btnLabel)) {
          var filled = false;
          try {
            var inputs = parentForm.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]), textarea, select');
            for (var fi = 0; fi < inputs.length; fi++) {
              if ((inputs[fi].value || '').trim()) { filled = true; break; }
            }
          } catch (err) {}
          if (filled) {
            emitLeadSubmit(parentForm, btnLabel || 'Form submitted');
          }
        }
      }
    }
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (a) {
      var href = a.getAttribute('href');
      if (href && !href.startsWith('#') && !href.startsWith('javascript:')) {
        e.preventDefault();
        try {
          var resolved = new URL(href, BASE_URL).href;
          navigateParent(resolved);
        } catch (err) {}
      }
    }
  }, true);

  window.addEventListener('scroll', function() {
    var now = Date.now();
    if (now < suppressScrollEventsUntil) return;
    if (now - lastScrollMark > 600) {
      lastScrollMark = now;
      pendingInteractions += 1;
    }
  }, { passive: true });

  window.addEventListener('keydown', function() {
    pendingInteractions += 1;
  }, { passive: true });

  window.addEventListener('touchstart', function() {
    pendingInteractions += 1;
  }, { passive: true });

  function emitVisibilityState() {
    tickFocusTimer();
    var visible = document.visibilityState === 'visible';
    if (!visible) {
      flushGoogleTagEngagement(true);
    }
    notifyParent('visibility', {
      visible: visible,
      inFocus: isForegroundFocused(),
      hasGoogleTag: detectGoogleTagOrSdk(),
      scrollPercent: getScrollPercent(),
      interactionsDelta: pendingInteractions,
      title: document.title || ''
    });
    pendingInteractions = 0;
  }

  document.addEventListener('visibilitychange', function() {
    try {
      window.dispatchEvent(new Event(document.visibilityState === 'visible' ? 'focus' : 'blur'));
    } catch (e) {}
    emitVisibilityState();
  });

  window.addEventListener('focus', emitVisibilityState);
  window.addEventListener('blur', emitVisibilityState);

  var activeScrollRaf = 0;

  function smoothHumanScroll(dx, dy, durationMs, onDone) {
    if (activeScrollRaf) {
      cancelAnimationFrame(activeScrollRaf);
      activeScrollRaf = 0;
    }
    var container = findScrollableContainer();
    var docEl = document.scrollingElement || document.documentElement;
    var bodyEl = document.body;
    var startX = container ? container.scrollLeft : (window.pageXOffset || (docEl && docEl.scrollLeft) || (bodyEl && bodyEl.scrollLeft) || 0);
    var startY = container ? container.scrollTop : (window.pageYOffset || (docEl && docEl.scrollTop) || (bodyEl && bodyEl.scrollTop) || 0);
    var maxScrollY = container
      ? Math.max(0, container.scrollHeight - container.clientHeight)
      : Math.max(
          0,
          Math.max(docEl ? docEl.scrollHeight : 0, bodyEl ? bodyEl.scrollHeight : 0) -
            (window.innerHeight || (docEl && docEl.clientHeight) || 0)
        );
    var maxScrollX = container
      ? Math.max(0, container.scrollWidth - container.clientWidth)
      : Math.max(
          0,
          Math.max(docEl ? docEl.scrollWidth : 0, bodyEl ? bodyEl.scrollWidth : 0) -
            (window.innerWidth || (docEl && docEl.clientWidth) || 0)
        );
    var goalX = Math.max(0, Math.min(maxScrollX, startX + (dx || 0)));
    var goalY = Math.max(0, Math.min(maxScrollY, startY + (dy || 0)));
    var startTime = null;

    function step(ts) {
      if (startTime === null) startTime = ts;
      var elapsed = ts - startTime;
      var t = durationMs > 0 ? Math.min(1, elapsed / durationMs) : 1;
      var eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      var targetX = startX + (goalX - startX) * eased;
      var targetY = startY + (goalY - startY) * eased;
      if (container) {
        container.scrollTop = targetY;
        container.scrollLeft = targetX;
      } else {
        try {
          window.scrollTo({ left: targetX, top: targetY, behavior: 'instant' });
        } catch (err) {
          window.scrollTo(targetX, targetY);
        }
        if (Math.abs(targetY - startY) > 2) {
          var currentY = window.pageYOffset || (docEl && docEl.scrollTop) || (bodyEl && bodyEl.scrollTop) || 0;
          if (Math.abs(currentY - startY) < 1) {
            if (docEl) docEl.scrollTop = targetY;
            if (bodyEl) bodyEl.scrollTop = targetY;
            try {
              window.dispatchEvent(new Event('scroll'));
            } catch (e) {}
          }
        }
      }
      if (t < 1) {
        activeScrollRaf = requestAnimationFrame(step);
      } else {
        activeScrollRaf = 0;
        if (onDone) onDone();
      }
    }

    activeScrollRaf = requestAnimationFrame(step);
  }

  window.addEventListener('message', function(ev) {
    var d = ev.data;
    if (!d || d.target !== 'phonefarm-frame') return;
    if (d.type === 'scroll' || d.type === 'ai_scroll') {
      dispatchHumanSignal();
      pendingInteractions += 1;
      var glideMs = d.type === 'ai_scroll' ? 1550 : 480;
      suppressScrollEventsUntil = Date.now() + glideMs + 250;
      smoothHumanScroll(d.dx || 0, d.dy || 0, glideMs, function() {
        sendHeartbeat();
        notifyParent('context', extractPageContext());
      });
    } else if (d.type === 'request_context') {
      notifyParent('context', extractPageContext());
    } else if (d.type === 'clear_non_essential_cache') {
      if (activeScrollRaf) {
        cancelAnimationFrame(activeScrollRaf);
        activeScrollRaf = 0;
      }
      try {
        var IDENTITY_KEY_RE = /^(_ga|_gid|_gcl|ph_|mp_|amp_|_cl|_hj|_pk_|ajs_|amplitude|mixpanel|posthog|visitor|device_?id|client_?id|anon)/i;
        if (window.localStorage) {
          var lsDrop = [];
          for (var li = 0; li < window.localStorage.length; li++) {
            var lk = window.localStorage.key(li);
            if (lk && !IDENTITY_KEY_RE.test(lk)) {
              lsDrop.push(lk);
            }
          }
          for (var lj = 0; lj < lsDrop.length; lj++) {
            window.localStorage.removeItem(lsDrop[lj]);
          }
        }
        if (window.sessionStorage) {
          var ssDrop = [];
          for (var si = 0; si < window.sessionStorage.length; si++) {
            var sk = window.sessionStorage.key(si);
            if (sk && !IDENTITY_KEY_RE.test(sk)) {
              ssDrop.push(sk);
            }
          }
          for (var sj = 0; sj < ssDrop.length; sj++) {
            window.sessionStorage.removeItem(ssDrop[sj]);
          }
        }
        if (typeof window.__pfFlushStorage === 'function') {
          window.__pfFlushStorage(false);
        }
      } catch (e) {}
      notifyParent('cache_cleared', { clearedAt: Date.now() });
    } else if (d.type === 'ai_click_url' && d.url) {
      dispatchHumanSignal();
      var matched = null;
      try {
        var anchors = document.querySelectorAll('a[href]');
        for (var i = 0; i < anchors.length; i++) {
          var raw = anchors[i].getAttribute('href');
          if (!raw) continue;
          try {
            if (new URL(raw, BASE_URL).href === d.url) {
              matched = anchors[i];
              break;
            }
          } catch (err) {}
        }
      } catch (e) {}
      if (matched) {
        matched.scrollIntoView && matched.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(function() {
          matched.click();
        }, 250);
      } else {
        if (LEAD_CTA_RE.test(d.url)) {
          emitLeadEvent('cta_click', d.label || d.url);
        }
        navigateParent(d.url);
      }
    } else if (d.type === 'ai_click_cta') {
      dispatchHumanSignal();
      pendingInteractions += 1;
      var ctaMatch = null;
      try {
        var cCandidates = document.querySelectorAll('a[href], button, [role="button"]');
        var wantLabel = (d.label || '').toLowerCase();
        for (var k = 0; k < cCandidates.length; k++) {
          var cand = cCandidates[k];
          var cHref = cand.getAttribute ? (cand.getAttribute('href') || '') : '';
          var cTxt = (cand.innerText || cand.textContent || cand.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
          if (d.url && cHref) {
            try {
              if (new URL(cHref, BASE_URL).href === d.url) { ctaMatch = cand; break; }
            } catch (err) {}
          }
          if (wantLabel && cTxt.toLowerCase().indexOf(wantLabel) !== -1) { ctaMatch = cand; break; }
          if (!ctaMatch && (cHref.indexOf('tel:') === 0 || cHref.indexOf('mailto:') === 0 || LEAD_CTA_RE.test(cTxt + ' ' + cHref))) {
            ctaMatch = cand;
          }
        }
      } catch (e) {}
      if (ctaMatch) {
        ctaMatch.scrollIntoView && ctaMatch.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(function() {
          ctaMatch.click();
        }, 220);
      } else {
        emitLeadEvent('cta_click', d.label || d.url || 'Lead CTA');
        if (d.url && d.url !== BASE_URL) {
          navigateParent(d.url);
        }
      }
    } else if (d.type === 'ai_interact_form') {
      dispatchHumanSignal();
      pendingInteractions += 1;
      var targetForm = null;
      try {
        var allForms = document.querySelectorAll('form');
        for (var fi = 0; fi < allForms.length; fi++) {
          if (!isSearchForm(allForms[fi])) {
            targetForm = allForms[fi];
            break;
          }
        }
      } catch (e) {}
      if (targetForm) {
        targetForm.scrollIntoView && targetForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
        try {
          var firstInput = targetForm.querySelector('input:not([type="hidden"]):not([type="submit"]):not([type="button"]), textarea, select');
          if (firstInput && firstInput.focus) firstInput.focus();
        } catch (e) {}
        if (d.submit) {
          emitLeadSubmit(targetForm, d.label || 'Lead form');
        } else {
          emitFormStartOnce(targetForm, d.label || 'Lead form');
        }
      } else {
        if (d.submit) {
          emitFormStartOnce(null, d.label || 'Lead form');
          emitLeadEvent('generate_lead', d.label || 'Lead form', undefined, d.label ? { formName: String(d.label).slice(0, 80) } : undefined);
        } else {
          emitFormStartOnce(null, d.label || 'Lead form');
        }
      }
    }
  });

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    sendLoaded();
  } else {
    document.addEventListener('DOMContentLoaded', sendLoaded, { once: true });
    window.addEventListener('load', sendLoaded, { once: true });
  }

  setTimeout(function() {
    setInterval(function() {
      if (document.visibilityState === 'visible') {
        sendHeartbeat();
      }
    }, 2500);
  }, Math.floor(Math.random() * 1400));
})();
</script>`;

  if ($('body').length > 0) {
    $('body').append(bridgeScript);
  } else {
    $.root().append(bridgeScript);
  }

  return $.html();
}

const SERVER_BOOT_AT = Date.now();
const METRICS_STATE = {
  httpRequestsTotal: 0,
  httpErrorsTotal: 0,
  scrapeRunsTotal: 0,
  scrapeErrorsTotal: 0,
};

let sessionsDirty = false;
function markSessionsDirty() {
  sessionsDirty = true;
}

async function startServer() {
  initDatabase();
  const persisted = loadPersistedSessions();
  if (persisted.length > 0) {
    const bootNow = Date.now();
    for (const s of persisted) {
      const id = s.id;
      const numMatch = /^dev-(\d+)-/.exec(id);
      if (numMatch) {
        const n = Number(numMatch[1]);
        if (Number.isFinite(n) && n >= nextId) nextId = n + 1;
      }
      if (s.kind === 'emulated') {
        s.browserStatus = 'browsing';
        s.lastHeartbeatAt = bootNow;
      }
      sessions.set(id, s);
    }
    logStructured('info', 'sessions_restored', { count: persisted.length });
  } else {
    logStructured('info', 'sessions_restored', { count: 0 });
  }

  const app = express();
  app.set('trust proxy', 1);
  const allowedOriginRaw = process.env.PHONEFARM_ALLOWED_ORIGIN || '';
  const allowedOriginSet = new Set<string>(parseAllowedOrigins(allowedOriginRaw));
  // Always allow local Vite dev origin in non-production environments
  if (process.env.NODE_ENV !== 'production') {
    allowedOriginSet.add('http://localhost:5173');
    allowedOriginSet.add('http://127.0.0.1:5173');
  }

  // Lightweight gzip compression for JSON/text responses
  app.use((req, res, next) => {
    const origJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      try {
        const raw = JSON.stringify(body);
        const acceptEncoding = req.get('accept-encoding') || '';
        if (acceptEncoding.includes('gzip') && raw.length >= 1024 && !res.headersSent) {
          const compressed = zlib.gzipSync(Buffer.from(raw, 'utf8'));
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Vary', 'Accept-Encoding');
          return res.send(compressed);
        }
      } catch {
        // fallback to express json
      }
      return origJson(body);
    }) as typeof res.json;
    next();
  });

  // Request ID + structured logging
  app.use((req, res, next) => {
    const reqId = req.get('x-request-id') || createRequestId();
    const start = Date.now();
    (req as express.Request & { requestId?: string }).requestId = reqId;
    res.setHeader('X-Request-Id', reqId);
    METRICS_STATE.httpRequestsTotal += 1;

    res.on('finish', () => {
      if (res.statusCode >= 500) METRICS_STATE.httpErrorsTotal += 1;
      if (req.path.startsWith('/api/') && !req.path.includes('/realtime/stream') && !req.path.includes('/heartbeat')) {
        logStructured(res.statusCode >= 500 ? 'error' : 'info', 'http_request', {
          requestId: reqId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          durationMs: Date.now() - start,
        });
      }
    });
    next();
  });

  app.use('/api', (req, res, next) => {
    res.vary('Origin');
    const reqOrigin = (req.get('Origin') || '').trim();
    let canonicalOrigin = '';
    if (reqOrigin) {
      try {
        canonicalOrigin = new URL(reqOrigin).origin.toLowerCase();
      } catch {
        canonicalOrigin = '';
      }
    }
    const isAllowed = Boolean(canonicalOrigin && allowedOriginSet.has(canonicalOrigin));
    if (isAllowed) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-PhoneFarm-Role, X-Request-Id'
      );
      if (req.get('Access-Control-Request-Private-Network') === 'true') {
        res.setHeader('Access-Control-Allow-Private-Network', 'true');
      }
      if (req.method === 'OPTIONS') {
        res.sendStatus(204);
        return;
      }
    }
    next();
  });

  app.use('/api', csrfProtectionMiddleware(Array.from(allowedOriginSet).join(',')));
  app.use(express.json({ limit: '4mb' }));

  const outboundLimiter = createRateLimiter({ windowMs: 60_000, max: 120 });
  const mutationLimiter = createRateLimiter({ windowMs: 60_000, max: 300 });
  app.use('/api/scrape-all', outboundLimiter);
  app.use('/api/scrape/preview', outboundLimiter);
  app.use('/api/search', outboundLimiter);
  app.use('/api/proxy', outboundLimiter);
  app.use('/api/devices', mutationLimiter);

  const actorRoleOf = (req: express.Request): AuthRole => resolveAuthRole(req).role;
  const reqIdOf = (req: express.Request): string | undefined =>
    (req as express.Request & { requestId?: string }).requestId;

  function sendJsonWithEtag(
    req: express.Request,
    res: express.Response,
    payload: unknown,
    ttlSec = 10
  ) {
    const raw = JSON.stringify(payload);
    const etag = `"${crypto.createHash('sha1').update(raw).digest('hex').slice(0, 16)}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', `private, max-age=${ttlSec}`);
    if (req.get('if-none-match') === etag) {
      res.sendStatus(304);
      return;
    }
    res.json(payload);
  }

  app.get('/healthz', (_req, res) => {
    let dbStatus = 'sqlite';
    try {
      initDatabase().exec('SELECT 1;');
    } catch (err) {
      dbStatus = err instanceof Error ? err.message : 'degraded';
    }
    res.status(200).json({
      ok: true,
      status: 'healthy',
      uptimeSec: Math.round((Date.now() - SERVER_BOOT_AT) / 1000),
      sessions: sessions.size,
      sseClients: sseClients.size,
      db: dbStatus,
    });
  });

  app.get('/metrics', (req, res) => {
    const mem = process.memoryUsage();
    const uptimeSec = Math.round((Date.now() - SERVER_BOOT_AT) / 1000);
    if (req.query.format === 'json') {
      res.json({
        uptimeSec,
        activeSessions: sessions.size,
        sseClients: sseClients.size,
        httpRequestsTotal: METRICS_STATE.httpRequestsTotal,
        httpErrorsTotal: METRICS_STATE.httpErrorsTotal,
        scrapeRunsTotal: METRICS_STATE.scrapeRunsTotal,
        scrapeErrorsTotal: METRICS_STATE.scrapeErrorsTotal,
        rssBytes: mem.rss,
        heapUsedBytes: mem.heapUsed,
      });
      return;
    }
    const lines = [
      '# HELP phonefarm_active_sessions Number of currently open device sessions',
      '# TYPE phonefarm_active_sessions gauge',
      `phonefarm_active_sessions ${sessions.size}`,
      '# HELP phonefarm_sse_clients Connected real-time SSE subscribers',
      '# TYPE phonefarm_sse_clients gauge',
      `phonefarm_sse_clients ${sseClients.size}`,
      '# HELP phonefarm_http_requests_total Total HTTP requests handled',
      '# TYPE phonefarm_http_requests_total counter',
      `phonefarm_http_requests_total ${METRICS_STATE.httpRequestsTotal}`,
      '# HELP phonefarm_scrape_runs_total Total scrape runs invoked',
      '# TYPE phonefarm_scrape_runs_total counter',
      `phonefarm_scrape_runs_total ${METRICS_STATE.scrapeRunsTotal}`,
      '# HELP phonefarm_process_heap_used_bytes Node.js heap used bytes',
      '# TYPE phonefarm_process_heap_used_bytes gauge',
      `phonefarm_process_heap_used_bytes ${mem.heapUsed}`,
      '# HELP phonefarm_uptime_seconds Process uptime in seconds',
      '# TYPE phonefarm_uptime_seconds gauge',
      `phonefarm_uptime_seconds ${uptimeSec}`,
    ];
    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.send(lines.join('\n') + '\n');
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, sessions: sessions.size, db: 'sqlite', version: '2.0.0' });
  });

  app.get('/api/auth/session', (req, res) => {
    res.json(resolveAuthRole(req));
  });

  app.get('/api/audit-logs', requireRole('admin'), (req, res) => {
    const limit = Number(req.query.limit || 100);
    res.json({ logs: listAuditLogsFromDb(Number.isFinite(limit) ? limit : 100) });
  });

  app.get('/api/bridge/test', (req, res) => {
    const t0 = Date.now();
    const auth = resolveAuthRole(req);
    initDatabase().exec('SELECT 1;');
    res.json({
      ok: true,
      latencyMs: Math.max(1, Date.now() - t0),
      serverVersion: 'PhoneFarm 2.0.0',
      compatible: true,
      activeSessions: sessions.size,
      dbEngine: 'SQLite (WAL)',
      timestamp: Date.now(),
      authRequired: auth.authRequired,
      role: auth.role,
    });
  });

  app.get('/api/bridge/discover', (_req, res) => {
    const realSessions = Array.from(sessions.values())
      .filter((s) => s.kind === 'real')
      .map((s) => ({
        id: s.id,
        platform: s.platform,
        model: s.model,
        osVersion: s.osVersion || (s.platform === 'ios' ? 'iOS' : 'Android'),
        connection: s.platform === 'ios' ? ('wda' as const) : ('adb' as const),
        address: redactProxyUrl(
          s.wda_base || (s.platform === 'ios' ? 'http://127.0.0.1:8100' : 'http://127.0.0.1:5037')
        ),
        status:
          s.connectionState === 'offline'
            ? ('offline' as const)
            : s.browserStatus === 'idle'
              ? ('offline' as const)
              : ('ready' as const),
      }));
    res.json({ devices: realSessions, scannedAt: Date.now() });
  });

  app.get('/api/presets', (req, res) => {
    sendJsonWithEtag(req, res, { presets: listPresetsFromDb() }, 5);
  });

  app.post('/api/presets', requireRole('operator'), (req, res) => {
    const preset = req.body?.preset;
    if (!preset || typeof preset.id !== 'string' || typeof preset.name !== 'string') {
      res.status(400).json({ error: 'Valid preset payload required.' });
      return;
    }
    savePresetToDb(preset);
    appendAuditLogToDb({
      actorRole: actorRoleOf(req),
      action: 'preset_save',
      target: preset.name,
      requestId: reqIdOf(req),
    });
    res.status(201).json({ ok: true, preset });
  });

  app.delete('/api/presets/:id', requireRole('operator'), (req, res) => {
    deletePresetFromDb(req.params.id);
    appendAuditLogToDb({
      actorRole: actorRoleOf(req),
      action: 'preset_delete',
      target: req.params.id,
      requestId: reqIdOf(req),
    });
    res.json({ ok: true });
  });

  app.get('/api/analytics/views', (req, res) => {
    sendJsonWithEtag(req, res, { views: listSavedViewsFromDb() }, 5);
  });

  app.post('/api/analytics/views', requireRole('operator'), (req, res) => {
    const view = req.body?.view;
    if (!view || typeof view.id !== 'string' || typeof view.name !== 'string') {
      res.status(400).json({ error: 'Valid view payload required.' });
      return;
    }
    saveAnalyticsViewToDb(view);
    res.status(201).json({ ok: true, view });
  });

  app.delete('/api/analytics/views/:id', requireRole('operator'), (req, res) => {
    deleteAnalyticsViewFromDb(req.params.id);
    res.json({ ok: true });
  });

  app.get('/api/analytics/reports', (req, res) => {
    sendJsonWithEtag(req, res, { reports: listScheduledReportsFromDb() }, 5);
  });

  app.post('/api/analytics/reports', requireRole('operator'), (req, res) => {
    const report = req.body?.report;
    if (!report || typeof report.id !== 'string' || typeof report.name !== 'string') {
      res.status(400).json({ error: 'Valid scheduled report payload required.' });
      return;
    }
    saveScheduledReportToDb(report);
    res.status(201).json({ ok: true, report });
  });

  app.delete('/api/analytics/reports/:id', requireRole('operator'), (req, res) => {
    deleteScheduledReportFromDb(req.params.id);
    res.json({ ok: true });
  });

  app.post('/api/search/resolve', async (req, res) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 200) : '';
    const rawEngine = req.body?.engine;
    const engine: SearchEngineOption =
      rawEngine === 'google' ||
      rawEngine === 'bing' ||
      rawEngine === 'safari' ||
      rawEngine === 'duckduckgo'
        ? rawEngine
        : 'all';

    if (!query) {
      res.status(400).json({ error: 'Enter a URL or website name to search.' });
      return;
    }

    try {
      const resolved = await resolveWebsiteInput(query, engine);
      if (!resolved.isDirectUrl) {
        recordSearchImpressions(resolved, 1);
        broadcastRealtime();
      }
      res.json(resolved);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to locate a matching website.';
      res.status(404).json({ error: message });
    }
  });

  app.post('/api/search/click', (req, res) => {
    const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 200) : '';
    const position = typeof req.body?.position === 'number' ? req.body.position : 1;
    const deviceCount = typeof req.body?.deviceCount === 'number' ? req.body.deviceCount : 1;
    if (!url || !isSafeExternalHttpUrl(url)) {
      res.status(400).json({ error: 'Valid public URL is required.' });
      return;
    }
    recordSearchClickEvent({ query, url, position, deviceCount });
    broadcastRealtime(true);
    res.json({ ok: true });
  });

  app.post('/api/search/audit', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const fresh = req.body?.fresh === true;
    if (!rawUrl) {
      res.status(400).json({ error: 'URL is required to run an SEO audit.' });
      return;
    }
    const targetUrl = normalizeUrl(rawUrl);
    if (!isSafeExternalHttpUrl(targetUrl)) {
      res.status(400).json({ error: 'Only public http:// or https:// URLs are permitted.' });
      return;
    }
    try {
      const fetched = fresh
        ? await fetchTargetHtml(targetUrl, 'android', 'Pixel 8')
        : await fetchTargetHtmlCached(targetUrl, 'android', 'Pixel 8');
      const audit = recordSeoAudit(fetched.html, fetched.finalUrl);
      broadcastRealtime(true);
      res.json({ ok: true, audit });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to audit page.' });
    }
  });

  app.post('/api/search/verify-property', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'URL is required to verify property.' });
      return;
    }
    const targetUrl = normalizeUrl(rawUrl);
    try {
      await assertSafePublicUrl(targetUrl);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Only public http:// or https:// URLs are permitted.',
      });
      return;
    }

    try {
      const [fetched, robots] = await Promise.all([
        fetchTargetHtmlCached(targetUrl, 'android', 'Pixel 8'),
        checkRobotsTxt(targetUrl),
      ]);
      const $ = cheerio.load(fetched.html);
      const token =
        $('meta[name="google-site-verification"]').attr('content')?.trim() ||
        $('meta[name="msvalidate.01"]').attr('content')?.trim() ||
        null;
      const canonicalUrl = $('link[rel="canonical"]').attr('href')?.trim() || null;
      const robotsMeta = $('meta[name="robots"]').attr('content')?.toLowerCase() || '';
      const hasNoindex = robotsMeta.includes('noindex');
      const finalUrl = fetched.finalUrl || targetUrl;

      res.json({
        ok: true,
        url: targetUrl,
        finalUrl,
        httpStatus: 200,
        verified: Boolean(token),
        verificationMethod: token ? 'HTML Meta Tag' : 'None detected',
        verificationToken: token,
        isHttps: finalUrl.startsWith('https://'),
        robotsAllowed: robots.allowed,
        robotsRule: robots.rule,
        canonicalUrl,
        hasNoindex,
        checkedAt: Date.now(),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to verify property.',
      });
    }
  });

  app.post('/api/search/check-rank', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const rawQueries: unknown[] = Array.isArray(req.body?.queries) ? req.body.queries : [];
    const rawEngine = req.body?.engine;
    const engine: SearchEngineOption =
      rawEngine === 'google' ||
      rawEngine === 'bing' ||
      rawEngine === 'safari' ||
      rawEngine === 'duckduckgo'
        ? rawEngine
        : 'all';

    if (!rawUrl) {
      res.status(400).json({ error: 'Target page URL is required.' });
      return;
    }
    const targetUrl = normalizeUrl(rawUrl);
    if (!isSafeExternalHttpUrl(targetUrl)) {
      res.status(400).json({ error: 'Only public http:// or https:// URLs are permitted.' });
      return;
    }

    const queries: string[] = [];
    const seenQ = new Set<string>();
    for (const q of rawQueries) {
      if (typeof q !== 'string') continue;
      const trimmed = q.trim().slice(0, 200);
      const lower = trimmed.toLowerCase();
      if (!trimmed || seenQ.has(lower)) continue;
      seenQ.add(lower);
      queries.push(trimmed);
      if (queries.length >= 8) break;
    }
    if (queries.length === 0) {
      res.status(400).json({ error: 'Enter at least one search query to check.' });
      return;
    }

    const normalizeHost = (host: string) => host.toLowerCase().replace(/^www\./, '');
    const targetHost = normalizeHost(new URL(targetUrl).hostname);
    const matchesTargetHost = (candidateUrl: string): boolean => {
      try {
        const candHost = normalizeHost(new URL(candidateUrl).hostname);
        return (
          candHost === targetHost ||
          candHost.endsWith(`.${targetHost}`) ||
          targetHost.endsWith(`.${candHost}`)
        );
      } catch {
        return false;
      }
    };

    const results: SearchRankCheckItem[] = [];
    let recordedAny = false;
    for (const query of queries) {
      const checkedAt = Date.now();
      try {
        const resolved = await resolveWebsiteInput(query, engine);
        if (!resolved.isDirectUrl && resolved.results.length > 0) {
          recordSearchImpressions(resolved, 1);
          recordedAny = true;
        }
        const matched = resolved.results.find((cand) => matchesTargetHost(cand.url));
        const topCompetitor = resolved.results.find((cand) => !matchesTargetHost(cand.url));
        results.push({
          query,
          targetUrl,
          found: Boolean(matched),
          position: matched?.position ?? null,
          ...(matched ? { matchedUrl: matched.url } : {}),
          matchedEngine: matched?.engine || resolved.matchedEngine || engine,
          ...(topCompetitor ? { topCompetitorUrl: topCompetitor.url } : {}),
          checkedAt,
        });
      } catch {
        results.push({
          query,
          targetUrl,
          found: false,
          position: null,
          matchedEngine: engine,
          checkedAt,
        });
      }
    }

    if (recordedAny) {
      broadcastRealtime(true);
    }
    res.json({ results });
  });

  app.post('/api/search/reset', (_req, res) => {
    searchQueryStats.clear();
    searchPageStats.clear();
    seoAuditsMap.clear();
    searchTimelineEvents.length = 0;
    broadcastRealtime(true);
    res.json({ ok: true });
  });

  app.get('/api/models', (_req, res) => {
    res.json({ models: DEVICE_MODELS });
  });

  const listDevicesHandler: express.RequestHandler = (req, res) => {
    const rawPlatform = typeof req.query.platform === 'string' ? req.query.platform : 'all';
    const platformFilter: 'all' | DevicePlatform =
      rawPlatform === 'ios' ? 'ios' : rawPlatform === 'android' ? 'android' : 'all';
    const hasOffset = typeof req.query.offset === 'string';
    const hasLimit = typeof req.query.limit === 'string';
    const offset = hasOffset ? Math.max(0, Math.floor(Number(req.query.offset) || 0)) : 0;
    const rawLimit = hasLimit ? Math.floor(Number(req.query.limit) || 48) : 0;
    const limit = hasLimit ? Math.max(1, Math.min(2000, rawLimit)) : 0;

    let iosCount = 0;
    let androidCount = 0;
    for (const s of sessions.values()) {
      if (s.platform === 'ios') iosCount += 1;
      else androidCount += 1;
    }

    const totalAll = sessions.size;
    const total =
      platformFilter === 'ios'
        ? iosCount
        : platformFilter === 'android'
          ? androidCount
          : totalAll;

    const effectiveLimit = limit > 0 ? limit : total > 1500 ? 120 : total;
    const start = Math.min(offset, total);
    const end = Math.min(total, start + effectiveLimit);
    const devices: DeviceSession[] = [];

    if (platformFilter === 'all') {
      let idx = 0;
      for (const s of sessions.values()) {
        if (idx >= start && idx < end) {
          devices.push(s);
          if (devices.length >= effectiveLimit) break;
        }
        idx += 1;
      }
    } else {
      let idx = 0;
      for (const s of sessions.values()) {
        if (s.platform !== platformFilter) continue;
        if (idx >= start && idx < end) {
          devices.push(s);
          if (devices.length >= effectiveLimit) break;
        }
        idx += 1;
      }
    }

    res.json({
      devices,
      total,
      totalAll,
      iosCount,
      androidCount,
      offset: start,
      limit: effectiveLimit,
    });
  };
  app.get('/api/sessions', listDevicesHandler);
  app.get('/api/devices', listDevicesHandler);

  app.get('/api/realtime/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const rawId = typeof req.query.clientId === 'string' ? req.query.clientId.trim() : '';
    const clientId =
      rawId && rawId.length <= 64
        ? rawId
        : `sse-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    const prev = sseClients.get(clientId);
    if (prev && prev !== res) {
      try {
        prev.end();
      } catch {
        // ignore
      }
    }

    sseClients.set(clientId, res);
    const lastEventId =
      req.get('last-event-id') ||
      (typeof req.query.lastEventId === 'string' ? req.query.lastEventId : '');
    const initEventId = sseEventSeq++;
    res.write(
      `id: ${initEventId}\nretry: 3000\n${lastEventId ? `: resumed-from-${lastEventId}\n` : ''}data: ${JSON.stringify(buildRealtimeSnapshot())}\n\n`
    );
    broadcastRealtime();

    const keepAlive = setInterval(() => {
      if (res.writableEnded || res.destroyed) {
        clearInterval(keepAlive);
        if (sseClients.get(clientId) === res) {
          sseClients.delete(clientId);
          broadcastRealtime();
        }
        return;
      }
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        if (sseClients.get(clientId) === res) {
          sseClients.delete(clientId);
          broadcastRealtime();
        }
      }
    }, 15_000);

    const cleanup = () => {
      clearInterval(keepAlive);
      if (sseClients.get(clientId) === res) {
        sseClients.delete(clientId);
        broadcastRealtime();
      }
    };

    req.on('close', cleanup);
    res.on('close', cleanup);
  });

  app.get('/api/realtime/snapshot', (req, res) => {
    sendJsonWithEtag(req, res, buildRealtimeSnapshot(), 2);
  });

  function createDeviceSession(opts: {
    name: string;
    platform: DevicePlatform;
    spec: DeviceModel;
    kind: 'emulated' | 'real';
    url: string;
    loadMode?: LoadMode;
    wdaBase?: string;
    attribution?: TrafficAttributionInput;
    precomputedAttributedUrl?: string;
    precomputedAttribution?: ReturnType<typeof resolveTrafficAttribution>;
    now?: number;
    skipBroadcast?: boolean;
    skipLinkVisit?: boolean;
    isSimulated?: boolean;
    group?: string;
    tags?: string[];
    pinned?: boolean;
    seedKey?: string;
    localeOverride?: string;
    timezoneOverride?: string;
  }): DeviceSession {
    const now = opts.now ?? Date.now();
    const attributedUrl =
      opts.precomputedAttributedUrl ?? appendAttributionToUrl(opts.url, opts.attribution);
    const attribution =
      opts.precomputedAttribution ?? resolveTrafficAttribution(attributedUrl, opts.attribution);
    const id = createSessionId();
    const identity = buildDeterministicIdentity(
      opts.seedKey || id,
      opts.spec.userAgent,
      opts.kind
    );
    const session: DeviceSession = {
      id,
      name: opts.name,
      platform: opts.platform,
      model: opts.spec.model,
      osVersion: opts.spec.osVersion,
      kind: opts.kind,
      screen: opts.spec.screen,
      current_url: attributedUrl,
      landingUrl: attributedUrl,
      firstAttribution: attribution,
      sessionAttribution: attribution,
      leadStage: 'visitor',
      history: [attributedUrl],
      historyIndex: 0,
      loadMode: opts.loadMode === 'direct' ? 'direct' : 'proxy',
      ...(opts.wdaBase ? { wda_base: opts.wdaBase } : {}),
      createdAt: now,
      lastLoadedAt: now,
      browserStatus: opts.kind === 'emulated' ? 'browsing' : 'loading',
      inFocus: opts.kind === 'emulated',
      pageStartedAt: now,
      lastHeartbeatAt: opts.kind === 'emulated' ? now : 0,
      activeBrowseMs: 0,
      totalBrowseMs: 0,
      scrollPercent: 0,
      interactions: 0,
      locale: opts.localeOverride || identity.locale,
      timezone: opts.timezoneOverride || identity.timezone,
      carrier: identity.carrier,
      userAgent: identity.userAgent,
      proxyRegion: identity.proxyRegion,
      batteryPercent: identity.batteryPercent,
      networkType: identity.networkType,
      connectionState: opts.kind === 'emulated' ? 'online' : 'connecting',
      isSimulated: Boolean(opts.isSimulated),
      ...(opts.group ? { group: opts.group } : {}),
      ...(opts.tags && opts.tags.length > 0 ? { tags: opts.tags } : {}),
      pinned: Boolean(opts.pinned),
      activityLog: [],
      errorLog: [],
    };
    appendDeviceActivity(session, {
      type: opts.isSimulated ? 'demo_boot' : 'session_open',
      source: opts.isSimulated ? 'demo' : 'system',
      message: `${opts.isSimulated ? '[Simulated] ' : ''}Session opened on ${attributedUrl}`,
      url: attributedUrl,
      timestamp: now,
    });
    sessions.set(session.id, session);
    markSessionsDirty();
    if (!opts.skipLinkVisit) {
      recordLinkVisit(session, attributedUrl, [], 'open', opts.skipBroadcast);
    }
    return session;
  }

  app.post('/api/demo/launch', requireRole('operator'), (req, res) => {
    const now = Date.now();
    const demoSpecs = [
      {
        platform: 'ios' as DevicePlatform,
        model: 'iPhone 16 Pro',
        name: 'Demo iPhone 16 Pro',
        url: 'https://news.ycombinator.com',
        locale: 'en-US',
        timezone: 'America/New_York',
        tags: ['demo', 'ios', 'qa'],
        seedKey: 'demo-seed-iphone16pro-1',
        scrollPercent: 42,
        interactions: 6,
        activeBrowseMs: 38_000,
      },
      {
        platform: 'android' as DevicePlatform,
        model: 'Pixel 9 Pro',
        name: 'Demo Pixel 9 Pro',
        url: 'https://en.wikipedia.org/wiki/Mobile_web',
        locale: 'en-GB',
        timezone: 'Europe/London',
        tags: ['demo', 'android', 'research'],
        seedKey: 'demo-seed-pixel9pro-2',
        scrollPercent: 64,
        interactions: 9,
        activeBrowseMs: 54_000,
      },
      {
        platform: 'android' as DevicePlatform,
        model: 'Galaxy S25',
        name: 'Demo Galaxy S25',
        url: 'https://developer.mozilla.org/en-US/docs/Web/API',
        locale: 'ja-JP',
        timezone: 'Asia/Tokyo',
        tags: ['demo', 'android', 'docs'],
        seedKey: 'demo-seed-galaxys25-3',
        scrollPercent: 28,
        interactions: 4,
        activeBrowseMs: 26_000,
      },
    ];

    const created: DeviceSession[] = [];
    for (const item of demoSpecs) {
      const spec = getModelSpec(item.platform, item.model);
      const s = createDeviceSession({
        name: item.name,
        platform: item.platform,
        spec,
        kind: 'emulated',
        url: item.url,
        loadMode: 'proxy',
        now: now - item.activeBrowseMs,
        skipBroadcast: true,
        isSimulated: true,
        group: 'Demo Fleet',
        tags: item.tags,
        pinned: item.platform === 'ios',
        seedKey: item.seedKey,
        localeOverride: item.locale,
        timezoneOverride: item.timezone,
      });
      s.activeBrowseMs = item.activeBrowseMs;
      s.totalBrowseMs = item.activeBrowseMs;
      s.scrollPercent = item.scrollPercent;
      s.interactions = item.interactions;
      s.lastHeartbeatAt = now;
      appendDeviceActivity(s, {
        type: 'scroll',
        source: 'demo',
        message: `[Simulated] Scrolled to ${item.scrollPercent}% depth`,
        url: item.url,
        timestamp: now - 4000,
      });
      created.push(s);
    }

    appendAuditLogToDb({
      actorRole: actorRoleOf(req),
      action: 'demo.launch',
      target: '3 demo devices',
      detail: 'Launched deterministic simulated 3-device fleet',
      requestId: reqIdOf(req),
    });
    markSessionsDirty();
    broadcastRealtime(true);
    res.status(201).json({ devices: created, totalDevices: sessions.size });
  });

  app.post('/api/devices/emulated', requireRole('operator'), (req, res) => {
    const platform: DevicePlatform = req.body?.platform === 'ios' ? 'ios' : 'android';
    const spec = getModelSpec(platform, req.body?.model);
    const url = normalizeUrl(req.body?.url);
    const loadMode: LoadMode = req.body?.loadMode === 'direct' ? 'direct' : 'proxy';
    const attribution =
      req.body?.attribution && typeof req.body.attribution === 'object'
        ? (req.body.attribution as TrafficAttributionInput)
        : undefined;
    const session = createDeviceSession({
      name: `${spec.model} #${sessions.size + 1}`,
      platform,
      spec,
      kind: 'emulated',
      url,
      loadMode,
      attribution,
      group: typeof req.body?.group === 'string' ? req.body.group.trim().slice(0, 40) : undefined,
      tags: Array.isArray(req.body?.tags) ? req.body.tags.slice(0, 8) : undefined,
      isSimulated: Boolean(req.body?.isSimulated),
    });
    broadcastRealtime(true);
    res.status(201).json({ device: session });
  });

  app.post('/api/devices/batch', requireRole('operator'), (req, res) => {
    const rawItems = Array.isArray(req.body?.devices) ? req.body.devices : null;
    const batchAttribution =
      req.body?.attribution && typeof req.body.attribution === 'object'
        ? (req.body.attribution as TrafficAttributionInput)
        : undefined;
    const now = Date.now();
    let createdCount = 0;
    const previewDevices: DeviceSession[] = [];
    const hitUrlCounts = new Map<string, { count: number; samples: DeviceSession[] }>();

    const trackBatchHit = (url: string, session: DeviceSession) => {
      let bucket = hitUrlCounts.get(url);
      if (!bucket) {
        bucket = { count: 0, samples: [] };
        hitUrlCounts.set(url, bucket);
      }
      bucket.count += 1;
      if (bucket.samples.length < 20) {
        bucket.samples.push(session);
      }
    };

    if (rawItems) {
      const capped = rawItems.slice(0, 100_000);
      for (const item of capped) {
        const platform: DevicePlatform = item?.platform === 'ios' ? 'ios' : 'android';
        const spec = getModelSpec(platform, typeof item?.model === 'string' ? item.model : undefined);
        const url = normalizeUrl(typeof item?.url === 'string' ? item.url : undefined);
        const loadMode: LoadMode = item?.loadMode === 'direct' ? 'direct' : 'proxy';
        const itemAttribution =
          item?.attribution && typeof item.attribution === 'object'
            ? (item.attribution as TrafficAttributionInput)
            : batchAttribution;
        const s = createDeviceSession({
          name: `${spec.model} #${sessions.size + 1}`,
          platform,
          spec,
          kind: 'emulated',
          url,
          loadMode,
          attribution: itemAttribution,
          now,
          skipBroadcast: true,
          skipLinkVisit: true,
          group: typeof item?.group === 'string' ? item.group : undefined,
          tags: Array.isArray(item?.tags) ? item.tags : undefined,
        });
        createdCount += 1;
        if (previewDevices.length < 200) previewDevices.push(s);
        trackBatchHit(s.current_url, s);
      }
    } else {
      const rawCount = Number(req.body?.count ?? 1);
      const count = Number.isFinite(rawCount)
        ? Math.max(1, Math.min(100_000, Math.round(rawCount)))
        : 1;
      const platform: DevicePlatform = req.body?.platform === 'ios' ? 'ios' : 'android';
      const mixModels = Boolean(req.body?.mixModels);
      const url = normalizeUrl(req.body?.url);
      const loadMode: LoadMode = req.body?.loadMode === 'direct' ? 'direct' : 'proxy';
      const platformPool = DEVICE_MODELS.filter((m) => m.platform === platform);
      const baseSpec = getModelSpec(platform, req.body?.model);
      const attributedUrl = appendAttributionToUrl(url, batchAttribution);
      const attribution = resolveTrafficAttribution(attributedUrl, batchAttribution);
      const baseIndex = sessions.size;

      for (let i = 0; i < count; i++) {
        const spec = mixModels
          ? platformPool[i % platformPool.length] || baseSpec
          : baseSpec;
        const s = createDeviceSession({
          name: `${spec.model} #${baseIndex + i + 1}`,
          platform,
          spec,
          kind: 'emulated',
          url,
          loadMode,
          precomputedAttributedUrl: attributedUrl,
          precomputedAttribution: attribution,
          now,
          skipBroadcast: true,
          skipLinkVisit: true,
        });
        createdCount += 1;
        if (previewDevices.length < 200) previewDevices.push(s);
        trackBatchHit(attributedUrl, s);
      }
    }

    for (const [targetUrl, bucket] of hitUrlCounts.entries()) {
      recordBatchLinkVisit(targetUrl, bucket.count, bucket.samples, 'open');
    }

    appendAuditLogToDb({
      actorRole: actorRoleOf(req),
      action: 'devices.batch_create',
      target: `${createdCount} device(s)`,
      detail: `Total fleet size now ${sessions.size}`,
      requestId: reqIdOf(req),
    });
    markSessionsDirty();
    broadcastRealtime(true);
    res.status(201).json({
      devices: createdCount > 200 ? previewDevices.slice(0, 120) : previewDevices,
      totalDevices: sessions.size,
    });
  });

  app.post('/api/devices/android', requireRole('operator'), (req, res) => {
    const url = normalizeUrl(req.body?.url);
    const rawBridge = typeof req.body?.adb_bridge === 'string' ? req.body.adb_bridge.trim() : '';
    const adbBridge = rawBridge || 'http://127.0.0.1:5037';
    try {
      const parsed = new URL(adbBridge);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        res.status(400).json({ error: 'Local ADB Bridge URL must start with http:// or https://' });
        return;
      }
    } catch {
      res.status(400).json({ error: 'Invalid Local ADB Bridge URL.' });
      return;
    }
    const spec = getModelSpec('android', req.body?.model || 'Pixel 8');
    const attribution =
      req.body?.attribution && typeof req.body.attribution === 'object'
        ? (req.body.attribution as TrafficAttributionInput)
        : undefined;
    const session = createDeviceSession({
      name: `${spec.model} (ADB)`,
      platform: 'android',
      spec,
      kind: 'real',
      url,
      wdaBase: redactProxyUrl(adbBridge),
      attribution,
    });
    appendAuditLogToDb({
      actorRole: actorRoleOf(req),
      action: 'device.android_real_create',
      target: session.id,
      detail: `Bridge ${redactProxyUrl(adbBridge)}`,
      requestId: reqIdOf(req),
    });
    broadcastRealtime(true);
    res.status(201).json({ device: session });
  });

  app.post('/api/devices/ios', requireRole('operator'), (req, res) => {
    const rawWda = typeof req.body?.wda_base === 'string' ? req.body.wda_base.trim() : '';
    const wdaBase = rawWda || 'http://127.0.0.1:8100';
    try {
      const parsed = new URL(wdaBase);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        res.status(400).json({ error: 'WebDriverAgent URL must start with http:// or https://' });
        return;
      }
    } catch {
      res.status(400).json({ error: 'Invalid WebDriverAgent / Appium URL.' });
      return;
    }

    const spec = getModelSpec('ios', req.body?.model || 'iPhone 15');
    const url = normalizeUrl(req.body?.url);
    const attribution =
      req.body?.attribution && typeof req.body.attribution === 'object'
        ? (req.body.attribution as TrafficAttributionInput)
        : undefined;
    const session = createDeviceSession({
      name: `${spec.model} (WDA)`,
      platform: 'ios',
      spec,
      kind: 'real',
      url,
      wdaBase: redactProxyUrl(wdaBase),
      attribution,
    });
    appendAuditLogToDb({
      actorRole: actorRoleOf(req),
      action: 'device.ios_real_create',
      target: session.id,
      detail: `WDA ${redactProxyUrl(wdaBase)}`,
      requestId: reqIdOf(req),
    });
    broadcastRealtime(true);
    res.status(201).json({ device: session });
  });

  app.patch('/api/sessions/:id', requireRole('operator'), (req, res) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    if (typeof req.body?.group === 'string') {
      const g = req.body.group.trim().slice(0, 48);
      session.group = g || undefined;
    }
    if (Array.isArray(req.body?.tags)) {
      session.tags = req.body.tags
        .filter((t: unknown): t is string => typeof t === 'string')
        .map((t: string) => t.trim().slice(0, 32))
        .filter(Boolean)
        .slice(0, 10);
    }
    if (typeof req.body?.pinned === 'boolean') {
      session.pinned = req.body.pinned;
    }
    if (
      req.body?.connectionState === 'connecting' ||
      req.body?.connectionState === 'online' ||
      req.body?.connectionState === 'idle' ||
      req.body?.connectionState === 'reconnecting' ||
      req.body?.connectionState === 'offline'
    ) {
      session.connectionState = req.body.connectionState;
    }
    if (
      req.body?.networkType === '5G' ||
      req.body?.networkType === '4G LTE' ||
      req.body?.networkType === 'Wi-Fi' ||
      req.body?.networkType === '3G' ||
      req.body?.networkType === 'Offline'
    ) {
      session.networkType = req.body.networkType;
    }
    appendDeviceActivity(session, {
      type: 'session_update',
      source: 'user',
      message: 'Updated device metadata / tags',
    });
    markSessionsDirty();
    broadcastRealtime();
    res.json({ ok: true, device: session });
  });

  app.post('/api/sessions/bulk', requireRole('operator'), (req, res) => {
    const action = typeof req.body?.action === 'string' ? req.body.action : '';
    const ids = Array.isArray(req.body?.ids)
      ? req.body.ids.filter((id: unknown): id is string => typeof id === 'string')
      : [];

    if (action === 'restore') {
      const snapshotList = Array.isArray(req.body?.sessions) ? (req.body.sessions as DeviceSession[]) : [];
      let restored = 0;
      for (const item of snapshotList.slice(0, 1000)) {
        if (!item || typeof item.id !== 'string') continue;
        const copy: DeviceSession = {
          ...item,
          lastHeartbeatAt: Date.now(),
        };
        sessions.set(copy.id, copy);
        restored += 1;
      }
      appendAuditLogToDb({
        actorRole: actorRoleOf(req),
        action: 'sessions.bulk_restore',
        target: `${restored} session(s)`,
        detail: 'Restored sessions from undo history',
        requestId: reqIdOf(req),
      });
      markSessionsDirty();
      broadcastRealtime(true);
      res.json({ ok: true, affected: restored, devices: Array.from(sessions.values()).slice(0, 200) });
      return;
    }

    if (action === 'remove') {
      const role = actorRoleOf(req);
      if (role !== 'admin') {
        res.status(403).json({ error: 'Forbidden: admin role required to bulk-remove sessions.' });
        return;
      }
      let removed = 0;
      for (const id of ids) {
        if (sessions.delete(id)) {
          sessionProxyState.delete(id);
          aiDeviceIds.delete(id);
          deletePersistedSession(id);
          removed += 1;
        }
      }
      appendAuditLogToDb({
        actorRole: role,
        action: 'sessions.bulk_remove',
        target: `${removed} session(s)`,
        requestId: reqIdOf(req),
      });
      markSessionsDirty();
      broadcastRealtime(true);
      res.json({ ok: true, affected: removed });
      return;
    }

    let affected = 0;
    for (const id of ids) {
      const s = sessions.get(id);
      if (!s) continue;
      if (action === 'pin') {
        s.pinned = true;
        affected += 1;
      } else if (action === 'unpin') {
        s.pinned = false;
        affected += 1;
      } else if (action === 'group' && typeof req.body?.value === 'string') {
        s.group = req.body.value.trim().slice(0, 48) || undefined;
        affected += 1;
      } else if (action === 'tag' && typeof req.body?.value === 'string') {
        const tag = req.body.value.trim().slice(0, 32);
        if (tag) {
          const prev = s.tags || [];
          if (!prev.includes(tag)) s.tags = [...prev, tag].slice(0, 10);
          affected += 1;
        }
      }
    }
    appendAuditLogToDb({
      actorRole: actorRoleOf(req),
      action: `sessions.bulk_${action || 'update'}`,
      target: `${affected} session(s)`,
      detail: typeof req.body?.value === 'string' ? req.body.value.slice(0, 80) : undefined,
      requestId: reqIdOf(req),
    });
    markSessionsDirty();
    broadcastRealtime(true);
    res.json({ ok: true, affected });
  });

  app.delete('/api/sessions', requireRole('admin'), (req, res) => {
    const removed = sessions.size;
    sessions.clear();
    sessionProxyState.clear();
    linkHits.clear();
    recentHits.length = 0;
    aiSessionActive = false;
    aiDeviceIds.clear();
    aiSessionGivenUrls.clear();
    lastClientFrameBeatAt.clear();
    bgStepLastTickAt.clear();
    bgNextActionAt.clear();
    bgScrollDirections.clear();
    aiClaimedUrls.clear();
    sessionRecentUrls.clear();
    sessionPageSteps.clear();
    clearPersistedSessions();
    appendAuditLogToDb({
      actorRole: actorRoleOf(req),
      action: 'sessions.clear_all',
      target: `${removed} session(s)`,
      requestId: reqIdOf(req),
    });
    sessionsDirty = false;
    broadcastRealtime(true);
    res.json({ ok: true, removed });
  });

  app.delete('/api/sessions/:id', requireRole('admin'), (req, res) => {
    const existed = sessions.delete(req.params.id);
    if (!existed) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    sessionProxyState.delete(req.params.id);
    aiDeviceIds.delete(req.params.id);
    aiSessionGivenUrls.delete(req.params.id);
    lastClientFrameBeatAt.delete(req.params.id);
    bgStepLastTickAt.delete(req.params.id);
    bgNextActionAt.delete(req.params.id);
    bgScrollDirections.delete(req.params.id);
    aiClaimedUrls.delete(req.params.id);
    sessionRecentUrls.delete(req.params.id);
    sessionPageSteps.delete(req.params.id);
    deletePersistedSession(req.params.id);
    if (sessions.size === 0) {
      linkHits.clear();
      recentHits.length = 0;
    }
    appendAuditLogToDb({
      actorRole: actorRoleOf(req),
      action: 'session.delete',
      target: req.params.id,
      requestId: reqIdOf(req),
    });
    markSessionsDirty();
    broadcastRealtime(true);
    res.json({ ok: true });
  });

  app.post('/api/sessions/navigate-all', requireRole('operator'), (req, res) => {
    const now = Date.now();
    const attrInput =
      req.body?.attribution && typeof req.body.attribution === 'object'
        ? (req.body.attribution as TrafficAttributionInput)
        : undefined;
    const url = appendAttributionToUrl(normalizeUrl(req.body?.url), attrInput);
    const resolvedAttr = attrInput ? resolveTrafficAttribution(url, attrInput) : null;
    const canon = canonicalUrl(url);
    const updatedPreview: DeviceSession[] = [];
    const totalCount = sessions.size;
    const trackRecent = totalCount <= 2000;

    for (const session of sessions.values()) {
      session.history = session.history.slice(0, session.historyIndex + 1);
      if (session.history[session.history.length - 1] !== url) {
        session.history.push(url);
        if (session.history.length > 30) {
          session.history.shift();
        }
        session.historyIndex = session.history.length - 1;
      }
      session.current_url = url;
      if (resolvedAttr) {
        session.sessionAttribution = resolvedAttr;
      }
      session.lastLoadedAt = now;
      session.pageStartedAt = now;
      session.activeBrowseMs = 0;
      session.lastHeartbeatAt = now;
      session.scrollPercent = 0;
      session.interactions = 0;
      session.browserStatus = session.kind === 'emulated' ? 'browsing' : 'loading';
      session.inFocus = session.kind === 'emulated';
      session.connectionState = session.kind === 'emulated' ? 'online' : 'connecting';
      session.pageTitle = undefined;

      if (trackRecent) {
        appendDeviceActivity(session, {
          type: 'navigate_all',
          source: 'user',
          message: `Fleet navigated to ${url}`,
          url,
          timestamp: now,
        });
        if (isSessionAiBrowseEnabled(session.id)) {
          aiSessionGivenUrls.set(session.id, canon);
        }
        const recent = sessionRecentUrls.get(session.id) || [];
        if (recent[recent.length - 1] !== canon) {
          sessionRecentUrls.set(session.id, [...recent.slice(-7), canon]);
        }
      } else {
        aiSessionGivenUrls.delete(session.id);
      }
      lastClientFrameBeatAt.delete(session.id);
      aiClaimedUrls.delete(session.id);

      if (updatedPreview.length < 200) {
        updatedPreview.push(session);
      }
    }

    if (totalCount > 0) {
      recordBatchLinkVisit(url, totalCount, updatedPreview, 'open');
    }

    if (aiSessionActive && isSafeExternalHttpUrl(url)) {
      void ensureSiteLinksDiscovered(canon);
    }

    appendAuditLogToDb({
      actorRole: actorRoleOf(req),
      action: 'sessions.navigate_all',
      target: `${totalCount} device(s)`,
      detail: url.slice(0, 140),
      requestId: reqIdOf(req),
    });
    markSessionsDirty();
    broadcastRealtime(true);
    res.json({
      ok: true,
      devices: totalCount > 200 ? updatedPreview.slice(0, 120) : updatedPreview,
      totalDevices: totalCount,
    });
  });

  app.post('/api/sessions/:id/mode', requireRole('operator'), (req, res) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    const now = Date.now();
    session.loadMode = req.body?.loadMode === 'direct' ? 'direct' : 'proxy';
    session.browserStatus = session.kind === 'emulated' ? 'browsing' : 'loading';
    session.inFocus = session.kind === 'emulated';
    session.lastHeartbeatAt = session.kind === 'emulated' ? now : 0;
    appendDeviceActivity(session, {
      type: 'mode_change',
      source: 'user',
      message: `Switched load mode to ${session.loadMode}`,
      timestamp: now,
    });
    markSessionsDirty();
    broadcastRealtime();
    res.json({ ok: true, device: session });
  });

  app.post('/api/sessions/:id/storage-sync', (req, res) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    mergeSessionProxyState(session.id, req.body, session.current_url);
    res.json({ ok: true });
  });

  app.post('/api/sessions/:id/navigate', requireRole('operator'), (req, res) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    if (req.body?.storageState) {
      mergeSessionProxyState(session.id, req.body.storageState, session.current_url);
    }
    const now = Date.now();
    const attrInput =
      req.body?.attribution && typeof req.body.attribution === 'object'
        ? (req.body.attribution as TrafficAttributionInput)
        : undefined;
    const url = appendAttributionToUrl(normalizeUrl(req.body?.url), attrInput);
    if (attrInput) {
      session.sessionAttribution = resolveTrafficAttribution(url, attrInput);
    }
    session.history = session.history.slice(0, session.historyIndex + 1);
    if (session.history[session.history.length - 1] !== url) {
      session.history.push(url);
      if (session.history.length > 30) {
        session.history.shift();
      }
      session.historyIndex = session.history.length - 1;
    }
    session.current_url = url;
    session.lastLoadedAt = now;
    session.pageStartedAt = now;
    session.activeBrowseMs = 0;
    session.lastHeartbeatAt = session.kind === 'emulated' ? now : 0;
    session.scrollPercent = 0;
    session.interactions = 0;
    session.browserStatus = session.kind === 'emulated' ? 'browsing' : 'loading';
    session.inFocus = session.kind === 'emulated';
    session.connectionState = session.kind === 'emulated' ? 'online' : 'connecting';
    session.pageTitle = undefined;
    appendDeviceActivity(session, {
      type: 'navigate',
      source: 'user',
      message: `Navigated to ${url}`,
      url,
      timestamp: now,
    });

    const canon = canonicalUrl(url);
    if (isSessionAiBrowseEnabled(session.id)) {
      aiSessionGivenUrls.set(session.id, canon);
      if (isSafeExternalHttpUrl(canon)) {
        void ensureSiteLinksDiscovered(canon);
      }
    }
    lastClientFrameBeatAt.delete(session.id);
    const existingClaim = aiClaimedUrls.get(session.id);
    if (existingClaim && canonicalUrl(existingClaim.url) === canon) {
      aiClaimedUrls.delete(session.id);
    }
    const recent = sessionRecentUrls.get(session.id) || [];
    if (recent[recent.length - 1] !== canon) {
      sessionRecentUrls.set(session.id, [...recent.slice(-7), canon]);
    }

    markSessionsDirty();
    recordLinkVisit(session, url, session.detectedTrackers || [], 'open');
    broadcastRealtime();
    res.json({ ok: true, device: session });
  });

  app.post('/api/sessions/:id/input', requireRole('operator'), (req, res) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    if (req.body?.storageState) {
      mergeSessionProxyState(session.id, req.body.storageState, session.current_url);
    }
    const type = req.body?.type;
    session.interactions += 1;
    if (
      type === 'scroll' &&
      Boolean(req.body?.standby) &&
      typeof req.body?.dy === 'number' &&
      Number.isFinite(req.body.dy)
    ) {
      const deltaPct = Math.round((req.body.dy / 1600) * 100);
      session.scrollPercent = Math.max(0, Math.min(100, session.scrollPercent + deltaPct));
    }
    if (type === 'back') {
      if (session.historyIndex > 0) {
        const now = Date.now();
        session.historyIndex -= 1;
        session.current_url = session.history[session.historyIndex];
        session.lastLoadedAt = now;
        session.pageStartedAt = now;
        session.activeBrowseMs = 0;
        session.lastHeartbeatAt = session.kind === 'emulated' ? now : 0;
        session.scrollPercent = 0;
        session.interactions = 0;
        session.browserStatus = session.kind === 'emulated' ? 'browsing' : 'loading';
        session.inFocus = session.kind === 'emulated';
        appendDeviceActivity(session, {
          type: 'back',
          source: 'user',
          message: `Navigated back to ${session.current_url}`,
          url: session.current_url,
          timestamp: now,
        });
        markSessionsDirty();
        recordLinkVisit(session, session.current_url, session.detectedTrackers || [], 'open');
        broadcastRealtime();
      }
      res.json({ ok: true, device: session });
      return;
    }
    broadcastRealtime();
    res.json({ ok: true, device: session });
  });

  function evictProxyCacheForSession(session: DeviceSession): number {
    let evicted = 0;
    const key = `${session.platform}:${session.current_url}`;
    if (proxyHtmlCache.delete(key)) evicted += 1;
    return evicted;
  }

  function applySessionMemoryMitigation(
    session: DeviceSession,
    action: MemoryMitigationType,
    reason: string,
    now = Date.now()
  ): { trimmed: number; nonce: number } {
    let trimmed = trimNonEssentialDeviceState(session);
    if (action === 'soft_refresh') {
      trimmed += evictProxyCacheForSession(session);
      sessionRecentUrls.delete(session.id);
      sessionPageSteps.delete(session.id);
      session.lastHeartbeatAt = now;
    }
    const prevCount = session.memoryGuard?.cleanupCount ?? 0;
    const nonce = (session.memoryGuard?.pendingAction?.nonce ?? 0) + 1;
    session.memoryGuard = {
      level: classifyMemoryPressure(session.latestResource),
      lastCacheClearAt: now,
      lastSoftRefreshAt:
        action === 'soft_refresh' ? now : session.memoryGuard?.lastSoftRefreshAt,
      cleanupCount: prevCount + 1,
      pendingAction: {
        type: action,
        nonce,
        reason,
        triggeredAt: now,
      },
    };
    return { trimmed, nonce };
  }

  function sweepServerMemoryCaches(aggressive = false): {
    clearedCaches: number;
    softRefreshed: number;
    trimmedItems: number;
  } {
    const now = Date.now();
    let clearedCaches = 0;
    let softRefreshed = 0;
    let trimmedItems = 0;

    // Trim expired or excess proxy cache entries
    const maxProxyEntries = aggressive ? 30 : sessions.size >= 500 ? 80 : PROXY_CACHE_MAX;
    const ttlLimit = aggressive ? 20_000 : PROXY_CACHE_TTL_MS;
    for (const [k, entry] of proxyHtmlCache.entries()) {
      if (now - entry.fetchedAt > ttlLimit) {
        proxyHtmlCache.delete(k);
        trimmedItems += 1;
      }
    }
    while (proxyHtmlCache.size > maxProxyEntries) {
      const oldest = proxyHtmlCache.keys().next().value;
      if (!oldest) break;
      proxyHtmlCache.delete(oldest);
      trimmedItems += 1;
    }

    // Cap per-session recent URL history and prune orphaned proxy storage states
    for (const sid of sessionProxyState.keys()) {
      if (!sessions.has(sid)) {
        sessionProxyState.delete(sid);
        trimmedItems += 1;
      }
    }
    for (const [sid, list] of sessionRecentUrls.entries()) {
      if (!sessions.has(sid)) {
        sessionRecentUrls.delete(sid);
        trimmedItems += 1;
      } else if (list.length > 4) {
        sessionRecentUrls.set(sid, list.slice(-4));
        trimmedItems += list.length - 4;
      }
    }

    for (const session of sessions.values()) {
      const hasHeavyState = Boolean(
        session.latestResource ||
          (session.resourceHistory && session.resourceHistory.length > 0) ||
          session.history.length > 5 ||
          session.lastFramePng ||
          (session.leadEvents && session.leadEvents.length > 12)
      );
      if (!hasHeavyState) continue;

      if (session.latestResource) {
        const evalRes = evaluateDeviceMemory({
          sample: session.latestResource,
          lastCacheClearAt: session.memoryGuard?.lastCacheClearAt,
          lastSoftRefreshAt: session.memoryGuard?.lastSoftRefreshAt,
          now,
        });
        if (evalRes.action === 'soft_refresh') {
          const res = applySessionMemoryMitigation(session, 'soft_refresh', evalRes.reason, now);
          softRefreshed += 1;
          trimmedItems += res.trimmed;
          continue;
        } else if (evalRes.action === 'clear_cache') {
          const res = applySessionMemoryMitigation(session, 'clear_cache', evalRes.reason, now);
          clearedCaches += 1;
          trimmedItems += res.trimmed;
          continue;
        }
      }
      if (aggressive || sessions.size >= 500) {
        trimmedItems += trimNonEssentialDeviceState(session);
      }
    }

    return { clearedCaches, softRefreshed, trimmedItems };
  }

  function applySessionHeartbeat(
    session: DeviceSession,
    body: Record<string, unknown>,
    now: number,
    skipBroadcast = false
  ): { action: MemoryMitigationType; reason: string; nonce: number } | null {
    const visible = Boolean(body?.visible);
    const pageLoaded = Boolean(body?.pageLoaded);

    if (typeof body?.scrollPercent === 'number' && Number.isFinite(body.scrollPercent)) {
      session.scrollPercent = Math.max(0, Math.min(100, Math.round(body.scrollPercent)));
    }

    if (typeof body?.interactionsDelta === 'number' && Number.isFinite(body.interactionsDelta)) {
      const deltaInteractions = Math.max(0, Math.min(20, Math.round(body.interactionsDelta)));
      session.interactions += deltaInteractions;
    }

    if (typeof body?.title === 'string') {
      const cleanTitle = body.title.trim().slice(0, 160);
      if (cleanTitle) session.pageTitle = cleanTitle;
    }

    if (Array.isArray(body?.leadEvents)) {
      for (const rawEv of body.leadEvents.slice(0, 8)) {
        if (rawEv && typeof rawEv === 'object' && typeof (rawEv as HeartbeatLeadEventInput).type === 'string') {
          applyLeadEventToSession(session, rawEv as HeartbeatLeadEventInput, now);
        }
      }
    }

    const resourceSample = extractResourceSample(body, now);
    let mitigation: { action: MemoryMitigationType; reason: string; nonce: number } | null = null;
    if (resourceSample) {
      session.resourceHistory = appendResourceSample(session.resourceHistory, resourceSample, now);
      session.latestResource = resourceSample;

      const evalRes = evaluateDeviceMemory({
        sample: resourceSample,
        lastCacheClearAt: session.memoryGuard?.lastCacheClearAt,
        lastSoftRefreshAt: session.memoryGuard?.lastSoftRefreshAt,
        now,
      });

      if (evalRes.action) {
        const applied = applySessionMemoryMitigation(
          session,
          evalRes.action,
          evalRes.reason,
          now
        );
        mitigation = {
          action: evalRes.action,
          reason: evalRes.reason,
          nonce: applied.nonce,
        };
      } else if (session.memoryGuard) {
        session.memoryGuard.level = evalRes.level;
      } else if (evalRes.level !== 'normal') {
        session.memoryGuard = { level: evalRes.level, cleanupCount: 0 };
      }
    } else if (session.resourceHistory && session.resourceHistory.length > 0) {
      const pruned = pruneResourceHistory(session.resourceHistory, now);
      session.resourceHistory = pruned;
      session.latestResource = pruned.length > 0 ? pruned[pruned.length - 1] : undefined;
      if (session.memoryGuard) {
        session.memoryGuard.level = classifyMemoryPressure(session.latestResource);
      }
    }

    const wasLoading = session.browserStatus === 'loading';
    const inFocus = body?.inFocus !== false;
    if (typeof body?.hasGoogleTag === 'boolean') {
      session.hasGoogleTag = body.hasGoogleTag;
    } else if (
      !session.hasGoogleTag &&
      session.detectedTrackers?.some((t) =>
        /google|gtag|gtm|plausible|umami|posthog|mixpanel|amplitude|clarity|matomo|fathom/i.test(
          t.provider
        )
      )
    ) {
      session.hasGoogleTag = true;
    }
    session.inFocus = Boolean(visible && inFocus);

    if (visible && inFocus) {
      lastClientFrameBeatAt.set(session.id, now);
      let deltaMs = 0;
      if (session.browserStatus === 'browsing' && session.lastHeartbeatAt > 0) {
        deltaMs = Math.max(0, Math.min(now - session.lastHeartbeatAt, 8000));
      }
      session.activeBrowseMs += deltaMs;
      session.totalBrowseMs += deltaMs;

      const hit = linkHits.get(session.current_url);
      if (hit) {
        hit.totalBrowseMs += deltaMs;
        hit.lastActiveAt = now;
      } else {
        linkHits.set(session.current_url, {
          totalHits: 1,
          totalBrowseMs: deltaMs,
          lastActiveAt: now,
          trackers: session.detectedTrackers || [],
        });
      }

      session.browserStatus = 'browsing';
      session.lastHeartbeatAt = now;
    } else {
      lastClientFrameBeatAt.delete(session.id);
      if (session.kind === 'emulated' && body?.forceIdle !== true) {
        // Keep opened emulated devices online/browsing even when the user switches tabs or leaves the page
        session.inFocus = true;
        if (session.browserStatus !== 'browsing') {
          session.browserStatus = 'browsing';
        }
        session.lastHeartbeatAt = now;
      } else {
        session.browserStatus = 'idle';
        session.lastHeartbeatAt = now;
      }
    }

    maybeAutoQualifySession(session, now);

    if (pageLoaded && wasLoading) {
      recordLinkVisit(session, session.current_url, session.detectedTrackers || [], 'loaded', skipBroadcast);
    } else if (!skipBroadcast) {
      broadcastRealtime();
    }
    return mitigation;
  }

  app.post('/api/sessions/heartbeat-batch', (req, res) => {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    const now = Date.now();
    let updated = 0;
    const mitigations: Array<{ id: string; action: MemoryMitigationType; reason: string; nonce: number }> = [];
    for (const item of rawItems.slice(0, 1500)) {
      if (!item || typeof item !== 'object') continue;
      const id = typeof (item as { id?: unknown }).id === 'string' ? (item as { id: string }).id : '';
      const session = id ? sessions.get(id) : undefined;
      if (!session) continue;
      const mitigation = applySessionHeartbeat(session, item as Record<string, unknown>, now, true);
      if (mitigation) {
        mitigations.push({ id: session.id, ...mitigation });
      }
      updated += 1;
    }
    if (updated > 0) {
      broadcastRealtime();
    }
    res.json({ ok: true, updated, mitigations });
  });

  app.post('/api/sessions/:id/heartbeat', (req, res) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    const mitigation = applySessionHeartbeat(session, (req.body || {}) as Record<string, unknown>, Date.now());
    res.json({ ok: true, mitigation });
  });

  app.post('/api/sessions/:id/clear-cache', (req, res) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    const { trimmed } = applySessionMemoryMitigation(
      session,
      'clear_cache',
      'Non-essential cache cleared'
    );
    broadcastRealtime();
    res.json({ ok: true, trimmed, device: session });
  });

  app.post('/api/sessions/:id/soft-refresh', (req, res) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    const { trimmed } = applySessionMemoryMitigation(
      session,
      'soft_refresh',
      'Memory guard soft refresh'
    );
    broadcastRealtime();
    res.json({ ok: true, trimmed, device: session });
  });

  app.post('/api/memory/sweep', requireRole('admin'), (req, res) => {
    const result = sweepServerMemoryCaches(true);
    appendAuditLogToDb({
      actorRole: actorRoleOf(req),
      action: 'memory.sweep',
      detail: `Cleared ${result.clearedCaches} caches`,
      requestId: reqIdOf(req),
    });
    broadcastRealtime();
    res.json({ ok: true, ...result });
  });

  const VALID_LEAD_EVENT_TYPES = new Set<LeadEventType>([
    'form_start',
    'cta_click',
    'generate_lead',
    'qualify_lead',
    'close_convert_lead',
    'disqualify_lead',
    'close_unconvert_lead',
  ]);

  app.post('/api/sessions/:id/lead-event', (req, res) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    const rawType = req.body?.type as LeadEventType;
    if (!VALID_LEAD_EVENT_TYPES.has(rawType)) {
      res.status(400).json({ error: 'Invalid lead event type' });
      return;
    }
    const event = applyLeadEventToSession(
      session,
      {
        type: rawType,
        label: typeof req.body?.label === 'string' ? req.body.label : undefined,
        url: typeof req.body?.url === 'string' ? req.body.url : undefined,
        reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
        contact:
          req.body?.contact && typeof req.body.contact === 'object'
            ? req.body.contact
            : undefined,
      },
      Date.now()
    );
    broadcastRealtime();
    res.json({ ok: true, event, device: session });
  });

  app.post('/api/leads/auto-qualify', (req, res) => {
    const minBrowseMs =
      typeof req.body?.minBrowseMs === 'number' && Number.isFinite(req.body.minBrowseMs)
        ? Math.max(0, req.body.minBrowseMs)
        : undefined;
    const minScrollPercent =
      typeof req.body?.minScrollPercent === 'number' && Number.isFinite(req.body.minScrollPercent)
        ? Math.max(0, Math.min(100, req.body.minScrollPercent))
        : undefined;
    const minInteractions =
      typeof req.body?.minInteractions === 'number' && Number.isFinite(req.body.minInteractions)
        ? Math.max(0, req.body.minInteractions)
        : undefined;

    const result = autoQualifyEngagedLeads(sessions.values(), {
      minBrowseMs,
      minScrollPercent,
      minInteractions,
      now: Date.now(),
    });
    if (result.qualifiedCount > 0) {
      broadcastRealtime(true);
    }
    res.json({ ok: true, ...result });
  });

  app.get('/api/proxy', async (req, res) => {
    const sessionId = String(req.query.sessionId || '');
    const rawUrl = String(req.query.url || 'https://example.com');
    const session = sessions.get(sessionId);
    const requestedPlatform: DevicePlatform | null =
      req.query.platform === 'ios' ? 'ios' : req.query.platform === 'android' ? 'android' : null;
    const platform: DevicePlatform = session?.platform || requestedPlatform || 'android';
    const model = session?.model || (platform === 'ios' ? 'iPhone 16 Pro' : 'Pixel 8');
    const targetUrl = normalizeUrl(rawUrl);

    try {
      const fetched = await fetchTargetHtmlCached(targetUrl, platform, model);
      const { trackers, title } = fetched;
      let hostKey = '';
      try {
        hostKey = normalizeHost(new URL(fetched.finalUrl).hostname);
      } catch {
        hostKey = '';
      }
      const now = Date.now();
      const cachedAt = hostKey ? siteLinksFetchedAt.get(hostKey) || 0 : 0;
      if (!hostKey || now - cachedAt > SITE_LINKS_TTL_MS) {
        const discoveredLinks = extractInternalLinksFromHtml(fetched.html, fetched.finalUrl);
        recordSiteLinks(targetUrl, discoveredLinks);
        recordSiteLinks(fetched.finalUrl, discoveredLinks);
      }
      const canonFinal = canonicalUrl(fetched.finalUrl);
      const cachedSignal = sitePageSignals.get(canonFinal);
      if (!cachedSignal || now - cachedSignal.updatedAt > PROXY_CACHE_TTL_MS) {
        extractAndRecordPageSignals(fetched.html, fetched.finalUrl);
        if (targetUrl !== fetched.finalUrl) {
          extractAndRecordPageSignals(fetched.html, targetUrl);
        }
      }
      const existingAudit = seoAuditsMap.get(fetched.finalUrl);
      if (!existingAudit || now - existingAudit.auditedAt > PROXY_CACHE_TTL_MS) {
        recordSeoAudit(fetched.html, fetched.finalUrl);
      }
      if (session) {
        session.detectedTrackers = trackers;
        if (title) session.pageTitle = title;
        session.lastLoadedAt = Date.now();
        const existingHit = linkHits.get(targetUrl);
        linkHits.set(targetUrl, {
          totalHits: existingHit?.totalHits || 1,
          totalBrowseMs: existingHit?.totalBrowseMs || 0,
          lastActiveAt: Date.now(),
          trackers,
        });
        broadcastRealtime();
      }
      const referrer =
        session?.sessionAttribution?.referrer || session?.firstAttribution?.referrer || '';
      const initialProxyState = sessionId
        ? getSessionProxySiteState(sessionId, fetched.finalUrl, now)
        : undefined;
      if (fetched.status === 503 && fetched.html.length < 4000) {
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(`<!doctype html>
<html>
<head><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;font-family:-apple-system,system-ui,sans-serif;background:#fafafa;color:#111827;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;box-sizing:border-box;">
  <div style="max-width:300px;text-align:center;">
    <div style="font-size:15px;font-weight:600;margin-bottom:6px;">Site temporarily busy</div>
    <div style="font-size:13px;color:#6b7280;line-height:1.5;margin-bottom:14px;">The destination site paused the proxied preview. Switch this phone to Direct mode in the toolbar above to load it directly.</div>
    <div style="font-size:12px;color:#9ca3af;word-break:break-all;">${targetUrl.replace(/</g, '&lt;')}</div>
  </div>
</body>
</html>`);
        return;
      }
      const modified = injectBridgeIntoHtml(
        fetched.html,
        fetched.finalUrl,
        sessionId,
        referrer,
        initialProxyState
      );
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('X-Frame-Options', 'SAMEORIGIN');
      res.setHeader('Cache-Control', 'no-store');
      res.send(modified);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch page';
      res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(`<!doctype html>
<html>
<head><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;font-family:-apple-system,system-ui,sans-serif;background:#fafafa;color:#111827;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;box-sizing:border-box;">
  <div style="max-width:300px;text-align:center;">
    <div style="font-size:15px;font-weight:600;margin-bottom:6px;">Preview unavailable</div>
    <div style="font-size:13px;color:#6b7280;line-height:1.5;margin-bottom:14px;">${msg.replace(/</g, '&lt;')}</div>
    <div style="font-size:12px;color:#9ca3af;word-break:break-all;">${targetUrl.replace(/</g, '&lt;')}</div>
  </div>
</body>
</html>`);
    }
  });

  app.post('/api/scrape/preview', requireRole('operator'), async (req, res) => {
    const targetUrl = normalizeUrl(req.body?.url);
    const spec: ScrapeSpec = req.body?.spec && typeof req.body.spec === 'object'
      ? req.body.spec
      : {
          kind: req.body?.kind || 'selector',
          selector: req.body?.selector,
          attr: req.body?.attr ?? null,
          limit: req.body?.limit ?? 20,
          respectRobotsTxt: req.body?.respectRobotsTxt !== false,
          timeoutMs: req.body?.timeoutMs,
        };
    const start = Date.now();
    try {
      await assertSafePublicUrl(targetUrl);
      const robots =
        spec.respectRobotsTxt === false
          ? { allowed: true }
          : await checkRobotsTxt(targetUrl);
      const timeoutMs =
        typeof spec.timeoutMs === 'number' && Number.isFinite(spec.timeoutMs)
          ? Math.max(1500, Math.min(25_000, spec.timeoutMs))
          : 10_000;
      const fetched = await fetchTargetHtmlCached(targetUrl, 'android', 'Pixel 9 Pro', timeoutMs);
      const preview = buildScrapePreview(
        fetched.html,
        targetUrl,
        fetched.finalUrl,
        spec,
        Date.now() - start,
        robots
      );
      res.json(preview);
    } catch (err) {
      res.status(400).json({
        url: targetUrl,
        finalUrl: targetUrl,
        ok: false,
        matchCount: 0,
        samples: [],
        robotsAllowed: true,
        suggestedSelectors: [],
        durationMs: Date.now() - start,
        error: err instanceof Error ? err.message : 'Preview failed',
      });
    }
  });

  app.post('/api/scrape-all', requireRole('operator'), async (req, res) => {
    const spec: ScrapeSpec = {
      kind: req.body?.kind || 'selector',
      selector: req.body?.selector,
      attr: req.body?.attr ?? null,
      limit: req.body?.limit ?? null,
      paginationSelector:
        typeof req.body?.paginationSelector === 'string' ? req.body.paginationSelector.trim() : undefined,
      maxPages:
        typeof req.body?.maxPages === 'number' && Number.isFinite(req.body.maxPages)
          ? Math.max(1, Math.min(5, Math.floor(req.body.maxPages)))
          : 1,
      waitForSelector:
        typeof req.body?.waitForSelector === 'string' ? req.body.waitForSelector.trim() : undefined,
      waitMs:
        typeof req.body?.waitMs === 'number' && Number.isFinite(req.body.waitMs)
          ? Math.max(0, Math.min(3000, Math.floor(req.body.waitMs)))
          : 0,
      respectRobotsTxt: req.body?.respectRobotsTxt !== false,
      rateLimitMs:
        typeof req.body?.rateLimitMs === 'number' && Number.isFinite(req.body.rateLimitMs)
          ? Math.max(0, Math.min(5000, Math.floor(req.body.rateLimitMs)))
          : 0,
      timeoutMs:
        typeof req.body?.timeoutMs === 'number' && Number.isFinite(req.body.timeoutMs)
          ? Math.max(1500, Math.min(25_000, Math.floor(req.body.timeoutMs)))
          : 10_000,
      validation:
        req.body?.validation && typeof req.body.validation === 'object'
          ? req.body.validation
          : undefined,
    };

    METRICS_STATE.scrapeRunsTotal += 1;
    const allTargets = Array.from(sessions.values());
    const targets = allTargets.slice(0, 200);
    const results: ScrapeDeviceResult[] = new Array(targets.length);
    const CONCURRENCY = 6;
    const hostNextAllowed = new Map<string, number>();
    let cursor = 0;

    async function throttleHost(urlStr: string) {
      if (!spec.rateLimitMs || spec.rateLimitMs <= 0) return;
      let host = 'default';
      try {
        host = new URL(urlStr).hostname;
      } catch {
        // ignore
      }
      const now = Date.now();
      const nextAt = hostNextAllowed.get(host) || 0;
      const wait = Math.max(0, nextAt - now);
      hostNextAllowed.set(host, Math.max(now, nextAt) + spec.rateLimitMs);
      if (wait > 0) {
        await new Promise((r) => setTimeout(r, Math.min(wait, 5000)));
      }
    }

    async function worker() {
      while (true) {
        const idx = cursor++;
        if (idx >= targets.length) break;
        const session = targets[idx];
        const start = Date.now();
        try {
          if (spec.waitMs && spec.waitMs > 0) {
            await new Promise((r) => setTimeout(r, Math.min(spec.waitMs || 0, 1500)));
          }
          if (spec.respectRobotsTxt) {
            const robots = await checkRobotsTxt(session.current_url);
            if (!robots.allowed) {
              results[idx] = {
                id: session.id,
                name: session.name,
                platform: session.platform,
                model: session.model,
                url: session.current_url,
                ok: false,
                robotsBlocked: true,
                error: `Blocked by robots.txt (${robots.rule || 'Disallow'})`,
                durationMs: Date.now() - start,
              };
              continue;
            }
          }

          let nextUrl: string | null = session.current_url;
          const visitedUrls = new Set<string>();
          let pagesScraped = 0;
          const aggregated: unknown[] = [];
          let lastFinalUrl = session.current_url;
          let singleData: unknown = null;
          const maxPages = spec.maxPages || 1;

          while (nextUrl && pagesScraped < maxPages && !visitedUrls.has(nextUrl)) {
            visitedUrls.add(nextUrl);
            await throttleHost(nextUrl);
            const fetched = await fetchTargetHtmlCached(
              nextUrl,
              session.platform,
              session.model,
              spec.timeoutMs
            );
            lastFinalUrl = fetched.finalUrl;
            pagesScraped += 1;

            if (spec.waitForSelector) {
              const $check = cheerio.load(fetched.html);
              if ($check(spec.waitForSelector).length === 0) {
                throw new Error(`Wait selector "${spec.waitForSelector}" not found in HTML.`);
              }
            }

            const pageData = extractScrapeData(fetched.html, spec);
            if (Array.isArray(pageData)) {
              aggregated.push(...pageData);
            } else {
              singleData = pageData;
            }
            nextUrl =
              pagesScraped < maxPages
                ? findNextPaginationUrl(fetched.html, fetched.finalUrl, spec.paginationSelector)
                : null;
          }

          const finalData = aggregated.length > 0 || singleData === null ? aggregated : singleData;
          const validation = validateScrapeOutput(finalData, spec);
          appendDeviceActivity(session, {
            type: 'scrape',
            source: 'scraper',
            message: `Scraped (${spec.kind}, ${pagesScraped}p)${validation.valid ? '' : ' [validation warning]'}`,
            url: lastFinalUrl,
          });
          results[idx] = {
            id: session.id,
            name: session.name,
            platform: session.platform,
            model: session.model,
            url: lastFinalUrl,
            ok: true,
            data: finalData,
            pagesScraped,
            validation,
            durationMs: Date.now() - start,
          };
        } catch (err) {
          METRICS_STATE.scrapeErrorsTotal += 1;
          const errMsg = err instanceof Error ? err.message : 'Scrape failed';
          if (!session.errorLog) session.errorLog = [];
          session.errorLog.unshift({
            id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            timestamp: Date.now(),
            source: 'scraper',
            message: errMsg.slice(0, 180),
          });
          if (session.errorLog.length > 20) session.errorLog.length = 20;
          results[idx] = {
            id: session.id,
            name: session.name,
            platform: session.platform,
            model: session.model,
            url: session.current_url,
            ok: false,
            error: errMsg,
            durationMs: Date.now() - start,
          };
        }
      }
    }

    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, Math.max(1, targets.length)) }, () => worker())
    );

    appendAuditLogToDb({
      actorRole: actorRoleOf(req),
      action: 'scraper.run',
      target: `${targets.length} device(s)`,
      detail: `kind=${spec.kind}, maxPages=${spec.maxPages || 1}`,
      requestId: reqIdOf(req),
    });
    markSessionsDirty();
    res.json({ results });
  });

  const siteKnownLinks = new Map<string, Map<string, string>>();
  const siteLinksFetchedAt = new Map<string, number>();
  const sitePageTitles = new Map<string, string>();
  const sitePageSignals = new Map<
    string,
    { ctas: PageCtaOption[]; forms: PageFormOption[]; updatedAt: number }
  >();
  const inFlightSiteDiscovery = new Map<string, Promise<void>>();
  const aiClaimedUrls = new Map<string, { url: string; claimedAt: number }>();
  const sessionRecentUrls = new Map<string, string[]>();
  const sessionPageSteps = new Map<string, { url: string; steps: number }>();
  let aiSessionActive = false;
  let aiSessionStartedAt = 0;
  let aiSessionInstruction =
    'Browse naturally across separate pages on this site: read sections, scroll smoothly, and explore pages independently.';
  const aiDeviceIds = new Set<string>();
  const aiSessionGivenUrls = new Map<string, string>();
  const lastClientFrameBeatAt = new Map<string, number>();
  const bgStepLastTickAt = new Map<string, number>();
  const bgNextActionAt = new Map<string, number>();
  const bgScrollDirections = new Map<string, 1 | -1>();

  function isSessionAiBrowseEnabled(sessionId: string): boolean {
    return aiSessionActive || aiDeviceIds.has(sessionId);
  }
  const AI_CLAIM_TTL_MS = 25_000;
  const SITE_LINKS_TTL_MS = 120_000;
  const SERVER_LEAD_CTA_RE =
    /contact|quote|demo|book|schedule|sign\s*up|signup|get\s*started|inquir|enquir|request|consult|apply|trial|callback|lead|whatsapp|wa\.me|call|phone|hire|talk|chat|message|pricing|estimate|appointment|register|subscribe|join|reserve|free|proposal|audit|order|get\s*in\s*touch|reach\s*out/i;

  function normalizeHost(hostname: string): string {
    return hostname.toLowerCase().replace(/^www\./, '');
  }

  function canonicalUrl(raw: string): string {
    try {
      const parsed = new URL(raw);
      parsed.hash = '';
      if (!parsed.pathname) parsed.pathname = '/';
      return parsed.href;
    } catch {
      return raw.trim();
    }
  }

  function isLeadIntentUrl(rawUrl: string): boolean {
    try {
      const parsed = new URL(rawUrl);
      return SERVER_LEAD_CTA_RE.test(`${parsed.pathname}${parsed.search}`);
    } catch {
      return SERVER_LEAD_CTA_RE.test(rawUrl);
    }
  }

  function extractAndRecordPageSignals(html: string, baseUrl: string): {
    ctas: PageCtaOption[];
    forms: PageFormOption[];
  } {
    const ctas: PageCtaOption[] = [];
    const forms: PageFormOption[] = [];
    const seenCta = new Set<string>();
    try {
      const $ = cheerio.load(html);
      $('a[href], button, [role="button"]').each((_, el) => {
        if (ctas.length >= 12) return false;
        const rawHref = ($(el).attr('href') || '').trim();
        const text = (
          $(el).text() ||
          $(el).attr('aria-label') ||
          $(el).attr('title') ||
          ''
        )
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 80);
        const isDirect =
          rawHref.startsWith('tel:') ||
          rawHref.startsWith('mailto:') ||
          rawHref.includes('wa.me');
        if (!isDirect && !SERVER_LEAD_CTA_RE.test(`${text} ${rawHref}`)) return;
        let absHref: string | undefined;
        if (rawHref && !rawHref.startsWith('#') && !rawHref.startsWith('javascript:')) {
          try {
            absHref = isDirect ? rawHref : canonicalUrl(new URL(rawHref, baseUrl).href);
          } catch {
            absHref = undefined;
          }
        }
        const key = text || absHref || '';
        if (key && !seenCta.has(key)) {
          seenCta.add(key);
          ctas.push({ text: text || 'Contact CTA', ...(absHref ? { href: absHref } : {}) });
        }
      });

      $('form').each((_, el) => {
        if (forms.length >= 6) return false;
        const role = ($(el).attr('role') || '').toLowerCase();
        const action = ($(el).attr('action') || '').toLowerCase();
        if (role === 'search' || /\bsearch\b|\?s=/.test(action)) return;
        const fields = $(el).find(
          'input:not([type="hidden"]):not([type="submit"]):not([type="button"]), textarea, select'
        );
        if (fields.length === 0) return;
        if (fields.length === 1) {
          const f0 = fields.first();
          const t0 = (f0.attr('type') || '').toLowerCase();
          const hint0 = `${f0.attr('name') || ''} ${f0.attr('id') || ''}`.trim();
          if (t0 === 'search' || /^(s|q|search|query)$/i.test(hint0)) return;
        }
        const label = (
          $(el).attr('aria-label') ||
          $(el).attr('name') ||
          $(el).attr('id') ||
          'Lead form'
        )
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 80);
        const hasEmail =
          $(el).find('input[type="email"], input[name*="email" i], input[id*="email" i]').length > 0;
        const hasPhone =
          $(el).find('input[type="tel"], input[name*="phone" i], input[name*="tel" i]').length > 0;
        forms.push({ label, hasEmail, hasPhone });
      });

      const keyUrl = canonicalUrl(baseUrl);
      const rawTitle = $('title').first().text().replace(/\s+/g, ' ').trim().slice(0, 140);
      if (rawTitle) {
        if (sitePageTitles.size >= 400 && !sitePageTitles.has(keyUrl)) {
          const oldestTitle = sitePageTitles.keys().next().value;
          if (oldestTitle) sitePageTitles.delete(oldestTitle);
        }
        sitePageTitles.set(keyUrl, rawTitle);
      }
      if (sitePageSignals.size >= 400) {
        const oldest = sitePageSignals.keys().next().value;
        if (oldest) sitePageSignals.delete(oldest);
      }
      sitePageSignals.set(keyUrl, { ctas, forms, updatedAt: Date.now() });
    } catch {
      // ignore html signal parse errors
    }
    return { ctas, forms };
  }

  function extractInternalLinksFromHtml(html: string, baseUrl: string): PageLinkOption[] {
    const out: PageLinkOption[] = [];
    const seen = new Set<string>();
    try {
      const baseHost = normalizeHost(new URL(baseUrl).hostname);
      const $ = cheerio.load(html);
      $('a[href]').each((_, el) => {
        if (out.length >= 30) return false;
        const rawHref = ($(el).attr('href') || '').trim();
        if (
          !rawHref ||
          rawHref.startsWith('#') ||
          rawHref.startsWith('javascript:') ||
          rawHref.startsWith('mailto:') ||
          rawHref.startsWith('tel:')
        ) {
          return;
        }
        try {
          const resolved = new URL(rawHref, baseUrl);
          resolved.hash = '';
          if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return;
          if (normalizeHost(resolved.hostname) !== baseHost) return;
          if (/\.(png|jpe?g|gif|svg|webp|ico|pdf|zip|css|js|xml|json)$/i.test(resolved.pathname)) {
            return;
          }
          const href = resolved.href;
          if (!isSafeExternalHttpUrl(href) || seen.has(href)) return;
          seen.add(href);
          const rawLabel =
            $(el).text() || $(el).attr('aria-label') || $(el).attr('title') || '';
          const text = rawLabel.replace(/\s+/g, ' ').trim().slice(0, 80) || resolved.pathname || href;
          out.push({ text, href });
        } catch {
          // ignore malformed href
        }
      });
    } catch {
      // ignore html parse errors
    }
    return out;
  }

  function recordSiteLinks(baseUrl: string, candidateLinks: PageLinkOption[]) {
    try {
      const host = normalizeHost(new URL(baseUrl).hostname);
      siteLinksFetchedAt.set(host, Date.now());
      let hostMap = siteKnownLinks.get(host);
      if (!hostMap) {
        if (siteKnownLinks.size >= 200) {
          const oldestHost = siteKnownLinks.keys().next().value;
          if (oldestHost) {
            siteKnownLinks.delete(oldestHost);
            siteLinksFetchedAt.delete(oldestHost);
          }
        }
        hostMap = new Map<string, string>();
        siteKnownLinks.set(host, hostMap);
      }
      for (const item of candidateLinks) {
        if (!item?.href || !isSafeExternalHttpUrl(item.href)) continue;
        try {
          const parsed = new URL(item.href);
          parsed.hash = '';
          if (normalizeHost(parsed.hostname) !== host) continue;
          if (/\.(png|jpe?g|gif|svg|webp|ico|pdf|zip|css|js|xml|json)$/i.test(parsed.pathname)) {
            continue;
          }
          const cleanHref = parsed.href;
          if (!hostMap.has(cleanHref) && hostMap.size < 45) {
            hostMap.set(cleanHref, (item.text || parsed.pathname).trim().slice(0, 80));
          }
        } catch {
          // ignore invalid URL
        }
      }
    } catch {
      // ignore invalid baseUrl
    }
  }

  async function ensureSiteLinksDiscovered(targetUrl: string): Promise<void> {
    let host = '';
    try {
      host = normalizeHost(new URL(targetUrl).hostname);
    } catch {
      return;
    }
    const existingFlight = inFlightSiteDiscovery.get(host);
    if (existingFlight) {
      await existingFlight;
      return;
    }
    const lastFetchedHostAt = siteLinksFetchedAt.get(host) || 0;
    const existing = siteKnownLinks.get(host);
    if (Date.now() - lastFetchedHostAt <= SITE_LINKS_TTL_MS && existing && existing.size > 0) {
      return;
    }
    siteLinksFetchedAt.set(host, Date.now());
    const promise = (async () => {
      try {
        const fetched = await Promise.race([
          fetchTargetHtmlCached(targetUrl, 'android', 'Pixel 8'),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 2500)),
        ]);
        const discovered = extractInternalLinksFromHtml(fetched.html, fetched.finalUrl);
        recordSiteLinks(targetUrl, discovered);
        recordSiteLinks(fetched.finalUrl, discovered);
        extractAndRecordPageSignals(fetched.html, fetched.finalUrl);
        if (targetUrl !== fetched.finalUrl) {
          extractAndRecordPageSignals(fetched.html, targetUrl);
        }
        // Pre-scan up to 2 lead-intent subpages so standby devices know about contact/quote forms
        const leadSubpages = discovered
          .filter((l) => l.href !== fetched.finalUrl && isLeadIntentUrl(`${l.text} ${l.href}`))
          .slice(0, 2);
        for (const sub of leadSubpages) {
          if (sitePageSignals.has(canonicalUrl(sub.href))) continue;
          try {
            const subRes = await Promise.race([
              fetchTargetHtmlCached(sub.href, 'android', 'Pixel 8'),
              new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 1800)),
            ]);
            extractAndRecordPageSignals(subRes.html, subRes.finalUrl);
            if (sub.href !== subRes.finalUrl) {
              extractAndRecordPageSignals(subRes.html, sub.href);
            }
          } catch {
            // ignore subpage pre-scan timeout
          }
        }
      } catch {
        // continue smoothly even if site pre-fetch times out
      } finally {
        inFlightSiteDiscovery.delete(host);
      }
    })();
    inFlightSiteDiscovery.set(host, promise);
    await promise;
  }

  function getSiteLinksForUrl(givenHost: string, currentUrl: string): PageLinkOption[] {
    const siteMap = givenHost ? siteKnownLinks.get(givenHost) : undefined;
    const links: PageLinkOption[] = [];
    const seen = new Set<string>();
    if (siteMap) {
      for (const [href, text] of siteMap.entries()) {
        if (href === currentUrl || seen.has(href)) continue;
        seen.add(href);
        links.push({ text, href });
        if (links.length >= 30) break;
      }
    }
    return links;
  }

  function randomInt(min: number, max: number): number {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function buildNaturalBrowsePlan(opts: {
    sessionId: string;
    instruction: string;
    url: string;
    givenUrl: string;
    title: string;
    scrollPercent: number;
    historyDepth: number;
    links: PageLinkOption[];
    stepsOnPage: number;
    leadStage?: string;
    hasCtaClick?: boolean;
    ctas?: PageCtaOption[];
    forms?: PageFormOption[];
  }): AiBrowsePlanResponse {
    const pageLabel = opts.title
      ? opts.title.slice(0, 36)
      : (() => {
          try {
            const p = new URL(opts.url).pathname;
            return p === '/' ? 'Home page' : p.slice(0, 32);
          } catch {
            return 'Current page';
          }
        })();

    const instr = opts.instruction.toLowerCase();
    const fastPace = /\bfast|quick|rapid\b/.test(instr);
    const slowPace = /\bslow|careful|read\b/.test(instr);
    const leadFocus = /\blead|cta|contact|form|convert|submit|book|quote|sign\s*up\b/.test(instr);
    const minPause = fastPace ? 1400 : slowPace ? 4000 : 2400;
    const maxPause = fastPace ? 2200 : slowPace ? 6000 : 4200;
    const stayOnPage = /\bstay|only this page|no click|don't navigate\b/.test(instr);

    const actions: AiBrowseAction[] = [];
    const curStage = opts.leadStage || 'visitor';
    const ctas = opts.ctas || [];
    const forms = opts.forms || [];
    const ctaSiteLink = opts.links.find((l) => isLeadIntentUrl(`${l.text} ${l.href}`));
    const onLeadPage = isLeadIntentUrl(opts.url);

    // Natural conversion funnel steps when CTAs / forms / lead-intent pages are present
    if (curStage === 'form_started' && opts.stepsOnPage >= 1 && Math.random() < (leadFocus ? 0.9 : 0.72)) {
      const formLabel = forms[0]?.label || 'Lead form';
      actions.push(
        {
          type: 'scroll',
          dy: randomInt(100, 180),
          pauseMs: randomInt(1400, 2200),
          note: `Reviewing ${formLabel}`,
        },
        {
          type: 'submit_lead',
          label: formLabel,
          pauseMs: randomInt(1800, 2600),
          note: `Submitting ${formLabel}`.slice(0, 80),
        }
      );
      return {
        personaLabel: 'Auto Browse',
        thought: `Completing ${formLabel}`,
        actions,
      };
    }

    if (
      (curStage === 'visitor' || curStage === 'engaged') &&
      !opts.hasCtaClick &&
      opts.stepsOnPage >= 1 &&
      (ctas.length > 0 || ctaSiteLink || onLeadPage) &&
      Math.random() < (leadFocus ? 0.9 : 0.75)
    ) {
      const chosenCta = ctas[0] || (ctaSiteLink ? { text: ctaSiteLink.text, href: ctaSiteLink.href } : { text: 'Contact CTA' });
      const targetHref =
        !stayOnPage &&
        chosenCta.href &&
        (chosenCta.href.startsWith('http://') || chosenCta.href.startsWith('https://')) &&
        chosenCta.href !== opts.url
          ? chosenCta.href
          : undefined;
      actions.push(
        {
          type: 'scroll',
          dy: randomInt(120, 200),
          pauseMs: randomInt(1400, 2200),
          note: `Scanning ${pageLabel}`,
        },
        {
          type: 'click_cta',
          label: chosenCta.text,
          ...(targetHref ? { targetUrl: targetHref } : {}),
          pauseMs: randomInt(1600, 2400),
          note: `Clicking ${chosenCta.text}`.slice(0, 80),
        }
      );
      return {
        personaLabel: 'Auto Browse',
        thought: `Engaging with ${chosenCta.text}`,
        actions,
      };
    }

    if (
      (curStage === 'visitor' || curStage === 'engaged') &&
      opts.stepsOnPage >= 1 &&
      (forms.length > 0 || onLeadPage || opts.hasCtaClick) &&
      Math.random() < (leadFocus ? 0.88 : 0.68)
    ) {
      const formLabel = forms[0]?.label || (onLeadPage ? `${pageLabel} Form` : 'Contact Form');
      actions.push(
        {
          type: 'scroll',
          dy: randomInt(120, 200),
          pauseMs: randomInt(1400, 2200),
          note: `Locating ${formLabel}`,
        },
        {
          type: 'start_form',
          label: formLabel,
          pauseMs: randomInt(1800, 2600),
          note: `Starting ${formLabel}`.slice(0, 80),
        }
      );
      return {
        personaLabel: 'Auto Browse',
        thought: `Starting ${formLabel}`,
        actions,
      };
    }

    if (opts.scrollPercent >= 78 && opts.links.length === 0) {
      actions.push(
        {
          type: 'scroll',
          dy: -randomInt(160, 240),
          pauseMs: randomInt(minPause, maxPause),
          note: 'Reviewing earlier sections',
        },
        {
          type: 'scroll',
          dy: -randomInt(160, 240),
          pauseMs: randomInt(minPause, maxPause),
          note: 'Scrolling back up',
        }
      );
      return {
        personaLabel: 'Auto Browse',
        thought: `Reading ${pageLabel}`,
        actions,
      };
    }

    // Gentle human reading scroll steps (smaller distance + natural reading pause)
    const dir = bgScrollDirections.get(opts.sessionId) ?? 1;
    if (opts.scrollPercent >= 84) {
      bgScrollDirections.set(opts.sessionId, -1);
    } else if (opts.scrollPercent <= 8) {
      bgScrollDirections.set(opts.sessionId, 1);
    }
    const activeDir = bgScrollDirections.get(opts.sessionId) ?? dir;

    actions.push({
      type: 'scroll',
      dy: activeDir * randomInt(90, 145),
      pauseMs: randomInt(minPause, maxPause),
      note:
        activeDir < 0
          ? 'Scrolling slowly back up'
          : opts.stepsOnPage <= 1
            ? `Scanning ${pageLabel}`
            : 'Reading page slowly',
    });

    if (opts.stepsOnPage >= 2 && Math.random() < 0.2) {
      actions.push({
        type: 'scroll',
        dy: -activeDir * randomInt(65, 110),
        pauseMs: randomInt(minPause, maxPause),
        note: 'Re-reading section',
      });
    } else {
      actions.push({
        type: 'scroll',
        dy: activeDir * randomInt(95, 155),
        pauseMs: randomInt(minPause, maxPause),
        note: activeDir < 0 ? 'Scrolling slowly up' : 'Scrolling slowly down',
      });
    }

    // After reading through a page (or reaching bottom), visit another page on the same site
    const shouldExploreNext =
      !stayOnPage &&
      (opts.scrollPercent >= 78 || opts.stepsOnPage >= 4) &&
      (opts.links.length > 0 || opts.historyDepth > 0);

    if (shouldExploreNext && opts.links.length > 0) {
      const recent = new Set(sessionRecentUrls.get(opts.sessionId) || []);
      // Prefer links matching keywords in user's instruction, then unvisited links
      const scored = opts.links.map((link) => {
        const lowerText = `${link.text} ${link.href}`.toLowerCase();
        const words = instr.split(/\s+/).filter((w) => w.length >= 4);
        const keywordHit = words.some((w) => lowerText.includes(w)) ? 1 : 0;
        const unvisited = recent.has(link.href) ? 0 : 1;
        return { link, score: keywordHit * 2 + unvisited, jitter: Math.random() };
      });
      scored.sort((a, b) => b.score - a.score || b.jitter - a.jitter);
      const chosen = scored[0].link;
      actions.push({
        type: 'click_link',
        targetUrl: chosen.href,
        pauseMs: randomInt(1600, 2400),
        note: `Opening ${chosen.text}`.slice(0, 80),
      });
    } else if (shouldExploreNext && opts.historyDepth > 0) {
      actions.push({
        type: 'back',
        pauseMs: randomInt(1600, 2400),
        note: 'Returning to previous page',
      });
    } else {
      actions.push({
        type: 'pause',
        pauseMs: randomInt(minPause, maxPause),
        note: 'Reading page details',
      });
    }

    return {
      personaLabel: 'Auto Browse',
      thought: `Browsing ${pageLabel}`,
      actions,
    };
  }

  function assignSeparatePageForPhone(
    sessionId: string,
    normUrl: string,
    normGivenUrl: string,
    siteLinks: PageLinkOption[],
    basePlan: AiBrowsePlanResponse,
    stepsOnPage: number,
    scrollPercent: number
  ): AiBrowsePlanResponse {
    const now = Date.now();
    for (const [sid, claim] of aiClaimedUrls.entries()) {
      if (now - claim.claimedAt > AI_CLAIM_TTL_MS || !sessions.has(sid)) {
        aiClaimedUrls.delete(sid);
      }
    }

    // Preserve explicit lead-funnel interaction plans cleanly without overriding them
    if (
      basePlan.actions.some(
        (a) => a.type === 'click_cta' || a.type === 'start_form' || a.type === 'submit_lead'
      )
    ) {
      aiClaimedUrls.set(sessionId, { url: normUrl, claimedAt: now });
      return basePlan;
    }

    const mySession = sessions.get(sessionId);
    const myCreatedAt = mySession?.createdAt ?? now;

    // Count occupied pages across all OTHER open emulated phones
    const occupiedCounts = new Map<string, number>();
    let claimedByOtherOnCurrent = 0;
    let olderUnclaimedOnCurrent = 0;

    for (const other of sessions.values()) {
      if (other.id === sessionId || other.kind !== 'emulated') continue;
      const claim = aiClaimedUrls.get(other.id);
      const otherCurrent = canonicalUrl(other.current_url);
      const effective = claim ? canonicalUrl(claim.url) : otherCurrent;
      occupiedCounts.set(effective, (occupiedCounts.get(effective) || 0) + 1);

      if (claim && canonicalUrl(claim.url) === normUrl) {
        claimedByOtherOnCurrent += 1;
      } else if (!claim && otherCurrent === normUrl && other.createdAt < myCreatedAt) {
        olderUnclaimedOnCurrent += 1;
      }
    }

    const currentConflict = claimedByOtherOnCurrent + olderUnclaimedOnCurrent;
    const otherOnGivenUrl = occupiedCounts.get(normGivenUrl) || 0;

    // Build full list of same-site pages (excluding current URL)
    const candidateMap = new Map<string, PageLinkOption>();
    if (normGivenUrl !== normUrl) {
      candidateMap.set(normGivenUrl, { text: 'Main page', href: normGivenUrl });
    }
    for (const item of siteLinks) {
      const href = canonicalUrl(item.href);
      if (href !== normUrl && !candidateMap.has(href)) {
        candidateMap.set(href, { text: item.text, href });
      }
    }
    const candidates = Array.from(candidateMap.values());

    // Keep one phone on the main URL once this phone finishes browsing its current page
    const recentList = sessionRecentUrls.get(sessionId) || [];
    const justLeftGivenUrl = recentList[recentList.length - 1] === normGivenUrl;
    if (
      normUrl !== normGivenUrl &&
      otherOnGivenUrl === 0 &&
      (stepsOnPage >= 4 || scrollPercent >= 78) &&
      !justLeftGivenUrl
    ) {
      aiClaimedUrls.set(sessionId, { url: normGivenUrl, claimedAt: now });
      return {
        personaLabel: basePlan.personaLabel,
        thought: 'Returning to main page',
        actions: [
          { type: 'scroll', dy: 160, pauseMs: 2400, note: 'Finishing this page' },
          { type: 'click_link', targetUrl: normGivenUrl, pauseMs: 1600, note: 'Opening main URL' },
        ],
      };
    }

    const recent = new Set(recentList);
    const ranked = candidates
      .map((c) => {
        const occ = occupiedCounts.get(c.href) || 0;
        const wasRecent = recent.has(c.href) ? 1 : 0;
        return { ...c, occ, wasRecent };
      })
      .sort((a, b) => a.occ - b.occ || a.wasRecent - b.wasRecent);

    const bestTarget = ranked[0];

    // If another phone already owns or shares this exact page and an unoccupied page exists, branch out
    if (
      currentConflict > 0 &&
      bestTarget &&
      bestTarget.occ === 0
    ) {
      aiClaimedUrls.set(sessionId, { url: bestTarget.href, claimedAt: now });
      const prevScroll = basePlan.actions.find((a) => a.type === 'scroll');
      const shortIntro: AiBrowseAction = prevScroll
        ? { ...prevScroll, pauseMs: Math.min(prevScroll.pauseMs ?? 2400, 2400) }
        : { type: 'scroll', dy: 160, pauseMs: 2200, note: 'Scanning links' };

      return {
        personaLabel: basePlan.personaLabel,
        thought: `Exploring ${bestTarget.text}`,
        actions: [
          shortIntro,
          {
            type: 'click_link',
            targetUrl: bestTarget.href,
            pauseMs: 1600,
            note: `Opening ${bestTarget.text}`.slice(0, 80),
          },
        ],
      };
    }

    // Claim current page and ensure any click_link prefers unoccupied pages
    aiClaimedUrls.set(sessionId, { url: normUrl, claimedAt: now });

    const filteredActions: AiBrowseAction[] = [];
    for (const act of basePlan.actions) {
      if (act.type === 'click_link') {
        const leastOccupiedPool = ranked.slice(0, Math.min(3, ranked.length));
        const target =
          ranked.find((c) => c.occ === 0) ||
          leastOccupiedPool[Math.floor(Math.random() * leastOccupiedPool.length)] ||
          ranked.find((c) => c.href === act.targetUrl) ||
          ranked[0];
        if (target) {
          aiClaimedUrls.set(sessionId, { url: target.href, claimedAt: now });
          filteredActions.push({
            ...act,
            targetUrl: target.href,
            note: `Opening ${target.text}`.slice(0, 80),
          });
          break;
        }
        continue;
      }
      filteredActions.push(act);
    }

    if (filteredActions.length === 0) {
      filteredActions.push({
        type: 'scroll',
        dy: 170,
        pauseMs: 3000,
        note: 'Reading page content',
      });
    }

    return {
      personaLabel: basePlan.personaLabel,
      thought: basePlan.thought,
      actions: filteredActions,
    };
  }

  app.get('/api/ai/status', (_req, res) => {
    for (const sid of aiDeviceIds) {
      if (!sessions.has(sid)) {
        aiDeviceIds.delete(sid);
      }
    }
    res.json({
      active: aiSessionActive,
      instruction: aiSessionInstruction,
      startedAt: aiSessionStartedAt,
      activeDeviceIds: Array.from(aiDeviceIds),
    });
  });

  // Non-blocking start endpoint: immediately acknowledges start, seeds background browsing, and discovers same-site links
  app.post('/api/ai/start', requireRole('operator'), (req, res) => {
    const startedAt = Date.now();
    const scope = req.body?.scope === 'devices' ? 'devices' : 'all';
    if (typeof req.body?.instruction === 'string' && req.body.instruction.trim()) {
      aiSessionInstruction = req.body.instruction.trim().slice(0, 500);
    }

    if (scope === 'all') {
      aiSessionActive = true;
      aiSessionStartedAt = startedAt;
      aiClaimedUrls.clear();
      sessionPageSteps.clear();
    } else if (!aiSessionStartedAt) {
      aiSessionStartedAt = startedAt;
    }

    const rawTargets = Array.isArray(req.body?.devices) ? req.body.devices : [];
    const urlsToWarm = new Set<string>();

    for (const item of rawTargets.slice(0, 2000)) {
      if (!item || typeof item.url !== 'string') continue;
      const sid = typeof item.sessionId === 'string' ? item.sessionId.trim() : '';
      const rawUrl = normalizeUrl(item.url);
      const rawGiven =
        typeof item.givenUrl === 'string' && item.givenUrl.trim()
          ? normalizeUrl(item.givenUrl)
          : rawUrl;
      if (sid && sessions.has(sid)) {
        if (scope === 'devices') {
          aiDeviceIds.add(sid);
        }
        const anchor = isSafeExternalHttpUrl(rawGiven) ? canonicalUrl(rawGiven) : canonicalUrl(rawUrl);
        aiSessionGivenUrls.set(sid, anchor);
        if (!bgNextActionAt.has(sid)) {
          bgNextActionAt.set(sid, startedAt + randomInt(400, 1800));
        }
      }
      if (urlsToWarm.size < 40 && isSafeExternalHttpUrl(rawUrl)) {
        urlsToWarm.add(canonicalUrl(rawUrl));
      }
      if (urlsToWarm.size < 40 && isSafeExternalHttpUrl(rawGiven)) {
        urlsToWarm.add(canonicalUrl(rawGiven));
      }
    }

    const seedPerSessionAi = sessions.size <= 2000;
    for (const session of sessions.values()) {
      if (session.kind !== 'emulated') continue;
      if (seedPerSessionAi && scope === 'all' && !aiSessionGivenUrls.has(session.id)) {
        aiSessionGivenUrls.set(session.id, canonicalUrl(session.current_url));
        if (!bgNextActionAt.has(session.id)) {
          bgNextActionAt.set(session.id, startedAt + randomInt(400, 1800));
        }
      }
      if (urlsToWarm.size < 40) {
        const url = canonicalUrl(session.current_url);
        if (isSafeExternalHttpUrl(url)) {
          urlsToWarm.add(url);
        }
      }
      if ((!seedPerSessionAi || scope !== 'all') && urlsToWarm.size >= 40) {
        break;
      }
    }

    // Respond immediately so the client never blocks on button press
    appendAuditLogToDb({
      actorRole: actorRoleOf(req),
      action: 'auto_browse.start',
      target: scope === 'all' ? 'all devices' : `${rawTargets.length} selected`,
      detail: aiSessionInstruction.slice(0, 120),
      requestId: reqIdOf(req),
    });
    res.status(202).json({
      ok: true,
      active: aiSessionActive,
      startedAt: aiSessionStartedAt,
    });

    const warmQueue = Array.from(urlsToWarm);
    const warmWorkers = Array.from({ length: Math.min(3, warmQueue.length) }, async () => {
      while (warmQueue.length > 0) {
        const nextUrl = warmQueue.shift();
        if (!nextUrl) break;
        await ensureSiteLinksDiscovered(nextUrl);
      }
    });
    void Promise.all(warmWorkers);
  });

  app.post('/api/ai/stop', requireRole('operator'), (req, res) => {
    const rawIds = Array.isArray(req.body?.sessionIds) ? req.body.sessionIds : null;
    if (rawIds && rawIds.length > 0) {
      for (const rawId of rawIds) {
        if (typeof rawId !== 'string') continue;
        aiDeviceIds.delete(rawId);
        if (!aiSessionActive) {
          aiSessionGivenUrls.delete(rawId);
          bgStepLastTickAt.delete(rawId);
          bgNextActionAt.delete(rawId);
          aiClaimedUrls.delete(rawId);
          sessionPageSteps.delete(rawId);
        }
      }
      res.json({ ok: true, active: aiSessionActive });
      return;
    }

    aiSessionActive = false;
    aiDeviceIds.clear();
    aiSessionGivenUrls.clear();
    bgStepLastTickAt.clear();
    bgNextActionAt.clear();
    aiClaimedUrls.clear();
    sessionPageSteps.clear();
    appendAuditLogToDb({
      actorRole: actorRoleOf(req),
      action: 'auto_browse.stop',
      requestId: reqIdOf(req),
    });
    res.json({ ok: true, active: false });
  });

  app.post('/api/ai/browse-step', async (req, res) => {
    const sessionId =
      typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim().slice(0, 80) : '';
    const instruction =
      typeof req.body?.instruction === 'string' && req.body.instruction.trim()
        ? req.body.instruction.trim().slice(0, 500)
        : 'Browse naturally across separate pages on this site: read sections, scroll smoothly, and explore pages independently.';
    const rawUrl = normalizeUrl(typeof req.body?.url === 'string' ? req.body.url : 'https://example.com');
    if (!isSafeExternalHttpUrl(rawUrl)) {
      res.status(400).json({ error: 'Only public http:// or https:// URLs are supported.' });
      return;
    }
    const url = canonicalUrl(rawUrl);

    const rawGivenUrl =
      typeof req.body?.givenUrl === 'string' && req.body.givenUrl.trim()
        ? normalizeUrl(req.body.givenUrl)
        : url;
    const givenUrl = isSafeExternalHttpUrl(rawGivenUrl) ? canonicalUrl(rawGivenUrl) : url;

    let givenHost = '';
    try {
      givenHost = normalizeHost(new URL(givenUrl).hostname);
    } catch {
      givenHost = '';
    }

    const title =
      typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 160) : '';
    const scrollPercent =
      typeof req.body?.scrollPercent === 'number' && Number.isFinite(req.body.scrollPercent)
        ? Math.max(0, Math.min(100, Math.round(req.body.scrollPercent)))
        : 0;
    const historyDepth =
      typeof req.body?.historyDepth === 'number' && Number.isFinite(req.body.historyDepth)
        ? Math.max(0, Math.min(50, Math.round(req.body.historyDepth)))
        : 0;

    const rawLinks = Array.isArray(req.body?.links) ? req.body.links : [];
    const incomingLinks: PageLinkOption[] = [];
    for (const item of rawLinks.slice(0, 30)) {
      if (!item || typeof item.href !== 'string' || typeof item.text !== 'string') continue;
      const href = canonicalUrl(item.href.trim());
      const text = item.text.trim().slice(0, 80);
      if (!text || !isSafeExternalHttpUrl(href)) continue;
      try {
        if (givenHost && normalizeHost(new URL(href).hostname) !== givenHost) continue;
      } catch {
        continue;
      }
      incomingLinks.push({ text, href });
    }
    if (incomingLinks.length > 0) {
      recordSiteLinks(givenUrl, incomingLinks);
    }

    // Discover same-site links automatically if not already cached (supports Direct mode too)
    await ensureSiteLinksDiscovered(givenUrl);
    if (url !== givenUrl) {
      await ensureSiteLinksDiscovered(url);
    }

    const links = getSiteLinksForUrl(givenHost, url);
    const liveCtas = Array.isArray(req.body?.ctas)
      ? (req.body.ctas as PageCtaOption[]).filter((c) => c && typeof c.text === 'string').slice(0, 12)
      : [];
    const liveForms = Array.isArray(req.body?.forms)
      ? (req.body.forms as PageFormOption[]).filter((f) => f && typeof f.label === 'string').slice(0, 6)
      : [];
    const cachedSignals = sitePageSignals.get(url) || sitePageSignals.get(givenUrl);
    const ctas = liveCtas.length > 0 ? liveCtas : (cachedSignals?.ctas || []);
    const forms = liveForms.length > 0 ? liveForms : (cachedSignals?.forms || []);
    const session = sessionId ? sessions.get(sessionId) : undefined;
    const hasCtaClick = Boolean(session?.leadEvents?.some((ev) => ev.type === 'cta_click'));

    let stepsOnPage = 1;
    if (sessionId) {
      const prevStep = sessionPageSteps.get(sessionId);
      stepsOnPage = prevStep && prevStep.url === url ? prevStep.steps + 1 : 1;
      sessionPageSteps.set(sessionId, { url, steps: stepsOnPage });
    }

    const basePlan = buildNaturalBrowsePlan({
      sessionId,
      instruction,
      url,
      givenUrl,
      title,
      scrollPercent,
      historyDepth,
      links,
      stepsOnPage,
      leadStage: session?.leadStage,
      hasCtaClick,
      ctas,
      forms,
    });

    const coordinated = sessionId
      ? assignSeparatePageForPhone(
          sessionId,
          url,
          givenUrl,
          links,
          basePlan,
          stepsOnPage,
          scrollPercent
        )
      : basePlan;

    res.json(coordinated);
  });

  function navigateSessionInBackground(
    session: DeviceSession,
    rawTargetUrl: string,
    now: number,
    titleHint?: string
  ) {
    const normalized = normalizeUrl(rawTargetUrl);
    if (!isSafeExternalHttpUrl(normalized)) return;
    const targetUrl = canonicalUrl(normalized);
    if (canonicalUrl(session.current_url) === targetUrl) return;

    session.history = session.history.slice(0, session.historyIndex + 1);
    if (session.history[session.history.length - 1] !== targetUrl) {
      session.history.push(targetUrl);
      if (session.history.length > 30) {
        session.history = session.history.slice(-30);
      }
      session.historyIndex = session.history.length - 1;
    }
    session.current_url = targetUrl;
    session.lastLoadedAt = now;
    session.pageStartedAt = now;
    session.activeBrowseMs = 0;
    session.scrollPercent = 0;
    session.interactions = 1;
    session.browserStatus = 'browsing';
    session.inFocus = true;
    session.lastHeartbeatAt = now;
    session.pageTitle = sitePageTitles.get(targetUrl) || titleHint || session.pageTitle;

    const recent = sessionRecentUrls.get(session.id) || [];
    if (recent[recent.length - 1] !== targetUrl) {
      sessionRecentUrls.set(session.id, [...recent.slice(-7), targetUrl]);
    }
    sessionPageSteps.set(session.id, { url: targetUrl, steps: 0 });
    recordLinkVisit(session, targetUrl, session.detectedTrackers || [], 'open', true);
    void ensureSiteLinksDiscovered(targetUrl);
  }

  let bgDiscoveryInFlight = 0;
  let bgCursor = 0;
  let bgScrollCursor = 0;

  function runServerBackgroundBrowseTick() {
    if (sessions.size === 0) return;
    const now = Date.now();
    const eligible: DeviceSession[] = [];

    for (const sid of aiDeviceIds) {
      if (!sessions.has(sid)) {
        aiDeviceIds.delete(sid);
      }
    }

    for (const session of sessions.values()) {
      if (session.kind !== 'emulated') continue;
      eligible.push(session);
    }

    if (eligible.length === 0) return;

    const CLIENT_FOREGROUND_GRACE_MS = 4200;
    const INITIAL_LOAD_GRACE_MS = 1600;
    const largeFleet = eligible.length > 500;
    let backgroundUpdated = false;
    const deltaByUrl = new Map<string, number>();

    for (const session of eligible) {
      const lastClientBeat = lastClientFrameBeatAt.get(session.id) || 0;
      const clientDriving = lastClientBeat > 0 && now - lastClientBeat < CLIENT_FOREGROUND_GRACE_MS;
      if (clientDriving) {
        continue;
      }
      if (lastClientBeat === 0 && now - (session.lastLoadedAt || 0) < INITIAL_LOAD_GRACE_MS) {
        if (session.browserStatus === 'loading') {
          session.browserStatus = 'browsing';
          session.inFocus = true;
          session.lastHeartbeatAt = now;
          backgroundUpdated = true;
        }
        continue;
      }

      const prevRefAt = session.lastHeartbeatAt || 0;
      const deltaMs =
        session.browserStatus === 'browsing' && prevRefAt > 0
          ? Math.max(0, Math.min(now - prevRefAt, 6000))
          : 0;

      if (deltaMs > 0) {
        session.activeBrowseMs += deltaMs;
        session.totalBrowseMs += deltaMs;
        deltaByUrl.set(session.current_url, (deltaByUrl.get(session.current_url) || 0) + deltaMs);
      }

      if (!session.hasGoogleTag && hasAnalyticsProvider(session.detectedTrackers)) {
        session.hasGoogleTag = true;
      }

      session.browserStatus = 'browsing';
      session.inFocus = true;
      session.lastHeartbeatAt = now;
      backgroundUpdated = true;
    }

    for (const [targetUrl, deltaMs] of deltaByUrl.entries()) {
      const hit = linkHits.get(targetUrl);
      if (hit) {
        hit.totalBrowseMs += deltaMs;
        hit.lastActiveAt = now;
      } else {
        linkHits.set(targetUrl, {
          totalHits: 1,
          totalBrowseMs: deltaMs,
          lastActiveAt: now,
          trackers: [],
        });
      }
    }

    // Advance slow keep-alive scroll & AI browse actions in a bounded O(1) slice per tick
    const maxScrollSlice = largeFleet ? Math.min(eligible.length, 600) : eligible.length;
    const scrollStart = largeFleet ? bgScrollCursor % eligible.length : 0;
    if (largeFleet) {
      bgScrollCursor = (scrollStart + maxScrollSlice) % eligible.length;
    }

    const aiStepsBudget = 60;
    let aiStepsTaken = 0;

    for (let offsetIdx = 0; offsetIdx < maxScrollSlice; offsetIdx++) {
      const session = eligible[(scrollStart + offsetIdx) % eligible.length];
      const lastClientBeat = lastClientFrameBeatAt.get(session.id) || 0;
      if (lastClientBeat > 0 && now - lastClientBeat < CLIENT_FOREGROUND_GRACE_MS) continue;
      if (lastClientBeat === 0 && now - (session.lastLoadedAt || 0) < INITIAL_LOAD_GRACE_MS) continue;

      if (isSessionAiBrowseEnabled(session.id)) {
        if (aiStepsTaken < aiStepsBudget && now >= (bgNextActionAt.get(session.id) || 0)) {
          // Run full AI browse step on a round-robin slice
          const aiIdxSession = largeFleet
            ? eligible[(bgCursor++) % eligible.length]
            : session;
          if (!isSessionAiBrowseEnabled(aiIdxSession.id)) continue;
          aiStepsTaken += 1;

          const curUrl = canonicalUrl(aiIdxSession.current_url);
          const givenUrl = aiSessionGivenUrls.get(aiIdxSession.id) || curUrl;
          let givenHost = '';
          try {
            givenHost = normalizeHost(new URL(givenUrl).hostname);
          } catch {
            givenHost = '';
          }

          if (
            bgDiscoveryInFlight < 3 &&
            givenHost &&
            !siteKnownLinks.has(givenHost) &&
            isSafeExternalHttpUrl(givenUrl)
          ) {
            bgDiscoveryInFlight += 1;
            void ensureSiteLinksDiscovered(givenUrl).finally(() => {
              bgDiscoveryInFlight = Math.max(0, bgDiscoveryInFlight - 1);
            });
          }

          const links = getSiteLinksForUrl(givenHost, curUrl);
          const cachedSignals = sitePageSignals.get(curUrl) || sitePageSignals.get(givenUrl);
          const ctas = cachedSignals?.ctas || [];
          const forms = cachedSignals?.forms || [];
          const hasCtaClick = Boolean(aiIdxSession.leadEvents?.some((ev) => ev.type === 'cta_click'));

          const prevStep = sessionPageSteps.get(aiIdxSession.id);
          const stepsOnPage = prevStep && prevStep.url === curUrl ? prevStep.steps + 1 : 1;
          if (!largeFleet || stepsOnPage <= 8) {
            sessionPageSteps.set(aiIdxSession.id, { url: curUrl, steps: stepsOnPage });
          }

          const basePlan = buildNaturalBrowsePlan({
            sessionId: aiIdxSession.id,
            instruction: aiSessionInstruction,
            url: curUrl,
            givenUrl,
            title: aiIdxSession.pageTitle || sitePageTitles.get(curUrl) || '',
            scrollPercent: aiIdxSession.scrollPercent,
            historyDepth: aiIdxSession.historyIndex,
            links,
            stepsOnPage,
            leadStage: aiIdxSession.leadStage,
            hasCtaClick,
            ctas,
            forms,
          });

          const coordinated = assignSeparatePageForPhone(
            aiIdxSession.id,
            curUrl,
            givenUrl,
            links,
            basePlan,
            stepsOnPage,
            aiIdxSession.scrollPercent
          );

          const actionsToRun = coordinated.actions.slice(0, 2);
          let didNavigate = false;
          let nextDelayMs = randomInt(2000, 3800);

          for (const act of actionsToRun) {
            if (act.type === 'scroll') {
              const rawDy = act.dy ?? 180;
              const rawDelta = Math.round((rawDy / 1400) * 100);
              const deltaPct =
                rawDelta === 0 && rawDy !== 0 ? (rawDy > 0 ? 10 : -10) : rawDelta;
              aiIdxSession.scrollPercent = Math.max(
                0,
                Math.min(100, aiIdxSession.scrollPercent + deltaPct)
              );
              aiIdxSession.interactions += 1;
            } else if (act.type === 'pause') {
              aiIdxSession.interactions += 1;
            } else if (act.type === 'click_cta') {
              applyLeadEventToSession(
                aiIdxSession,
                {
                  type: 'cta_click',
                  label: act.label || 'Lead CTA',
                  url: act.targetUrl || aiIdxSession.current_url,
                },
                now
              );
              aiIdxSession.interactions += 1;
              if (act.targetUrl && canonicalUrl(act.targetUrl) !== curUrl) {
                navigateSessionInBackground(aiIdxSession, act.targetUrl, now, act.label);
                didNavigate = true;
                break;
              }
            } else if (act.type === 'start_form') {
              applyLeadEventToSession(
                aiIdxSession,
                {
                  type: 'form_start',
                  label: act.label || 'Lead form',
                  url: aiIdxSession.current_url,
                },
                now
              );
              aiIdxSession.interactions += 1;
            } else if (act.type === 'submit_lead') {
              applyLeadEventToSession(
                aiIdxSession,
                {
                  type: 'generate_lead',
                  label: act.label || 'Lead form',
                  url: aiIdxSession.current_url,
                  contact: act.label ? { formName: act.label } : undefined,
                },
                now
              );
              aiIdxSession.interactions += 1;
            } else if (act.type === 'click_link' && act.targetUrl) {
              const matchedLink = links.find((l) => canonicalUrl(l.href) === canonicalUrl(act.targetUrl || ''));
              navigateSessionInBackground(aiIdxSession, act.targetUrl, now, matchedLink?.text);
              didNavigate = true;
              break;
            } else if (act.type === 'back') {
              if (aiIdxSession.historyIndex > 0) {
                aiIdxSession.historyIndex -= 1;
                const backUrl = canonicalUrl(aiIdxSession.history[aiIdxSession.historyIndex]);
                aiIdxSession.current_url = backUrl;
                aiIdxSession.lastLoadedAt = now;
                aiIdxSession.pageStartedAt = now;
                aiIdxSession.activeBrowseMs = 0;
                aiIdxSession.scrollPercent = 0;
                aiIdxSession.interactions = 1;
                aiIdxSession.browserStatus = 'browsing';
                aiIdxSession.inFocus = true;
                aiIdxSession.lastHeartbeatAt = now;
                aiIdxSession.pageTitle = sitePageTitles.get(backUrl) || aiIdxSession.pageTitle;
                sessionPageSteps.set(aiIdxSession.id, { url: backUrl, steps: 0 });
                recordLinkVisit(aiIdxSession, backUrl, aiIdxSession.detectedTrackers || [], 'open', true);
              } else {
                navigateSessionInBackground(aiIdxSession, givenUrl, now);
              }
              didNavigate = true;
              break;
            }
            if (act.pauseMs) {
              nextDelayMs = Math.max(1800, Math.min(4500, act.pauseMs));
            }
          }

          if (didNavigate) {
            nextDelayMs = randomInt(2200, 3600);
          }
          maybeAutoQualifySession(aiIdxSession, now);
          if (!largeFleet) {
            bgNextActionAt.set(aiIdxSession.id, now + nextDelayMs);
          }
        } else {
          // For other AI-enabled phones in massive fleets, still advance slow up-and-down reading scroll
          let dir = bgScrollDirections.get(session.id) ?? 1;
          if (session.scrollPercent >= 96) dir = -1;
          else if (session.scrollPercent <= 4) dir = 1;
          bgScrollDirections.set(session.id, dir);
          const stepPct = largeFleet ? randomInt(6, 11) : randomInt(4, 7);
          session.scrollPercent = Math.max(0, Math.min(100, session.scrollPercent + dir * stepPct));
          session.interactions += 1;
        }
      } else if (largeFleet || now >= (bgNextActionAt.get(session.id) || 0)) {
        // Always-on slow up-and-down keep-alive scroll even when full AI navigation isn't active
        let dir = bgScrollDirections.get(session.id) ?? 1;
        if (session.scrollPercent >= 96) dir = -1;
        else if (session.scrollPercent <= 4) dir = 1;
        bgScrollDirections.set(session.id, dir);
        const stepPct = largeFleet ? randomInt(6, 11) : randomInt(4, 7);
        session.scrollPercent = Math.max(0, Math.min(100, session.scrollPercent + dir * stepPct));
        session.interactions += 1;
        if (!largeFleet) {
          bgNextActionAt.set(session.id, now + randomInt(2400, 3800));
        }
      }
    }

    if (backgroundUpdated) {
      broadcastRealtime();
    }
  }

  // 2-second autonomous server background browse loop: keeps all phones browsing when user leaves the page or switches tabs
  setInterval(() => {
    runServerBackgroundBrowseTick();
  }, 2000);

  // 1-second real-time presence ticker: checks active heartbeat timeouts and streams live browse timers
  let searchTickCounter = 0;
  setInterval(() => {
    if (sseClients.size === 0) return;
    if (sessions.size > 1000) {
      broadcastRealtime();
      return;
    }
    const now = Date.now();
    let hasLiveOrTransition = false;
    for (const session of sessions.values()) {
      if (session.browserStatus === 'browsing') {
        if (session.kind !== 'emulated' && now - session.lastHeartbeatAt > BROWSER_TIMEOUT_MS) {
          session.browserStatus = 'idle';
        }
        hasLiveOrTransition = true;
      }
      if (session.resourceHistory && session.resourceHistory.length > 0) {
        const pruned = pruneResourceHistory(session.resourceHistory, now);
        session.resourceHistory = pruned;
        session.latestResource = pruned.length > 0 ? pruned[pruned.length - 1] : undefined;
        hasLiveOrTransition = true;
      }
    }
    searchTickCounter = (searchTickCounter + 1) % 5;
    if (hasLiveOrTransition || (searchTimelineEvents.length > 0 && searchTickCounter === 0)) {
      broadcastRealtime();
    }
  }, 1000);

  // 5-second server memory & persistence monitor: cleans stale SSE clients/sessions, flushes SQLite snapshot, sweeps caches under pressure
  const STALE_REAL_SESSION_MS = 6 * 60 * 60_000;
  setInterval(() => {
    const now = Date.now();
    // Clean closed SSE clients proactively
    for (const [cid, client] of sseClients.entries()) {
      if (client.writableEnded || client.destroyed) {
        sseClients.delete(cid);
      }
    }
    // Clean long-abandoned real device sessions that missed heartbeats > 6h
    for (const [sid, s] of sessions.entries()) {
      if (s.kind === 'real' && s.lastHeartbeatAt > 0 && now - s.lastHeartbeatAt > STALE_REAL_SESSION_MS) {
        sessions.delete(sid);
        deletePersistedSession(sid);
        markSessionsDirty();
      }
    }
    if (sessionsDirty) {
      try {
        persistSessionsSnapshot(sessions);
        sessionsDirty = false;
      } catch (err) {
        logStructured('error', 'sqlite_persist_failed', {
          error: err instanceof Error ? err.message : 'unknown',
        });
      }
    }

    if (sessions.size === 0 && proxyHtmlCache.size === 0) return;
    const mem = process.memoryUsage();
    const heapRatio = mem.heapTotal > 0 ? mem.heapUsed / mem.heapTotal : 0;
    const rssMb = mem.rss / 1_048_576;
    const aggressive = heapRatio >= 0.85 || rssMb >= 768 || sessions.size >= 800;
    const result = sweepServerMemoryCaches(aggressive);
    if (result.clearedCaches > 0 || result.softRefreshed > 0) {
      broadcastRealtime();
    }
  }, 5000);

  const flushOnShutdown = () => {
    if (sessionsDirty) {
      try {
        persistSessionsSnapshot(sessions);
      } catch {
        // ignore
      }
    }
  };
  process.once('SIGTERM', () => {
    flushOnShutdown();
    process.exit(0);
  });
  process.once('SIGINT', () => {
    flushOnShutdown();
    process.exit(0);
  });

  const labInFlight = new Map<string, Promise<unknown>>();
  function runLabCoalesced<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const existing = labInFlight.get(key) as Promise<T> | undefined;
    if (existing) return existing;
    const promise = fn().finally(() => {
      labInFlight.delete(key);
    });
    labInFlight.set(key, promise);
    return promise;
  }

  let bingDailyCache: { at: number; payload: Record<string, string> } | null = null;
  app.get('/api/lab/bing-daily', async (_req, res) => {
    if (bingDailyCache && Date.now() - bingDailyCache.at < 30 * 60 * 1000) {
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.json(bingDailyCache.payload);
      return;
    }
    const payload = await runLabCoalesced('bing-daily', async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 6000);
      try {
        const r = await fetch('https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=1', { signal: ctrl.signal });
        if (!r.ok) return { ok: 'false' };
        const data = await r.json() as { images?: Array<{ url?: string; copyright?: string; title?: string; startdate?: string }> };
        const img = data?.images?.[0];
        if (!img?.url) return { ok: 'false' };
        const out = {
          ok: 'true',
          url: img.url.startsWith('http') ? img.url : `https://www.bing.com${img.url}`,
          title: String(img.title || 'Bing Image of the Day'),
          copyright: String(img.copyright || ''),
          date: String(img.startdate || ''),
        };
        bingDailyCache = { at: Date.now(), payload: out };
        return out;
      } catch {
        return { ok: 'false' };
      } finally {
        clearTimeout(timer);
      }
    });
    res.setHeader('Cache-Control', payload.ok === 'true' ? 'public, max-age=1800' : 'no-store');
    res.json(payload);
  });

  type LabYouTubeItem = {
    id: string;
    title: string;
    channel: string;
    views: string;
    published: string;
    duration: string;
    thumb: string;
  };
  const youtubeFeedCache = new Map<string, { at: number; items: LabYouTubeItem[] }>();
  const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;

  app.get('/api/lab/youtube', async (req, res) => {
    const rawQ = String(req.query.q || 'trending').trim().slice(0, 80);
    const q = rawQ || 'trending';
    const cacheKey = q.toLowerCase();
    const cached = youtubeFeedCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 5 * 60 * 1000) {
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json({ ok: true, query: q, items: cached.items });
      return;
    }

    const payload = await runLabCoalesced(`yt:${cacheKey}`, async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      try {
        const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=EgIQAQ%253D%253D`;
        const r = await fetch(searchUrl, {
          signal: ctrl.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        });
        if (!r.ok) return { ok: false, query: q, items: [] as LabYouTubeItem[] };
        const html = await r.text();
        const match = html.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/);
        if (!match) return { ok: false, query: q, items: [] as LabYouTubeItem[] };
        const parsed = JSON.parse(match[1]) as unknown;
        const items: LabYouTubeItem[] = [];
        const seen = new Set<string>();
        const walk = (node: unknown) => {
          if (!node || typeof node !== 'object' || items.length >= 16) return;
          if (Array.isArray(node)) {
            for (const el of node) {
              walk(el);
              if (items.length >= 16) break;
            }
            return;
          }
          const obj = node as Record<string, any>;
          const v = obj.videoRenderer;
          if (v && typeof v.videoId === 'string' && YT_ID_RE.test(v.videoId) && !seen.has(v.videoId)) {
            seen.add(v.videoId);
            const title = Array.isArray(v.title?.runs)
              ? v.title.runs.map((x: any) => String(x?.text || '')).join('')
              : String(v.title?.simpleText || '');
            const channel = Array.isArray(v.ownerText?.runs)
              ? v.ownerText.runs.map((x: any) => String(x?.text || '')).join('')
              : Array.isArray(v.longBylineText?.runs)
                ? v.longBylineText.runs.map((x: any) => String(x?.text || '')).join('')
                : 'YouTube';
            const views = String(v.shortViewCountText?.simpleText || v.viewCountText?.simpleText || '');
            const published = String(v.publishedTimeText?.simpleText || '');
            const duration = String(v.lengthText?.simpleText || '');
            if (title) {
              items.push({
                id: v.videoId,
                title,
                channel,
                views,
                published,
                duration,
                thumb: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
              });
            }
            return;
          }
          for (const val of Object.values(obj)) {
            walk(val);
            if (items.length >= 16) break;
          }
        };
        walk(parsed);

        if (items.length > 0) {
          if (youtubeFeedCache.size > 40) {
            const oldest = youtubeFeedCache.keys().next().value;
            if (oldest) youtubeFeedCache.delete(oldest);
          }
          youtubeFeedCache.set(cacheKey, { at: Date.now(), items });
        }
        return { ok: items.length > 0, query: q, items };
      } catch {
        return { ok: false, query: q, items: [] as LabYouTubeItem[] };
      } finally {
        clearTimeout(timer);
      }
    });
    res.setHeader('Cache-Control', payload.ok ? 'public, max-age=300' : 'no-store');
    res.json(payload);
  });

  const labCache = new Map<string, { at: number; payload: unknown }>();
  const LAB_UA =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
  const decodeXml = (s: string) =>
    String(s || '')
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
      .replace(/<[^>]*>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  const safeLabUrl = (raw: string) => {
    try {
      const u = new URL(decodeXml(raw));
      return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
    } catch {
      return '';
    }
  };
  const setLabCache = (key: string, payload: unknown) => {
    if (labCache.size > 120) {
      const oldest = labCache.keys().next().value;
      if (oldest) labCache.delete(oldest);
    }
    labCache.set(key, { at: Date.now(), payload });
  };

  app.get('/api/lab/search', async (req, res) => {
    const q = String(req.query.q || 'technology news').trim().slice(0, 120) || 'technology news';
    const ck = `search:${q.toLowerCase()}`;
    const hit = labCache.get(ck);
    if (hit && Date.now() - hit.at < 5 * 60 * 1000) {
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json(hit.payload);
      return;
    }
    const payload = await runLabCoalesced(ck, async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 7000);
      try {
        const r = await fetch(`https://www.bing.com/search?format=rss&q=${encodeURIComponent(q)}`, {
          signal: ctrl.signal,
          headers: { 'User-Agent': LAB_UA, 'Accept-Language': 'en-US,en;q=0.9' },
        });
        const xml = r.ok ? await r.text() : '';
        const items: Array<{ title: string; url: string; snippet: string; domain: string; date: string }> = [];
        const re = /<item>([\s\S]*?)<\/item>/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(xml)) && items.length < 12) {
          const blk = m[1];
          const title = decodeXml((blk.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');
          const url = safeLabUrl((blk.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || '');
          const snippet = decodeXml((blk.match(/<description>([\s\S]*?)<\/description>/) || [])[1] || '');
          const date = decodeXml((blk.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1] || '');
          if (!title || !url) continue;
          let domain = '';
          try { domain = new URL(url).hostname.replace(/^www\./i, ''); } catch {}
          items.push({ title, url, snippet, domain, date });
        }
        const out = { ok: items.length > 0, query: q, items };
        if (items.length > 0) setLabCache(ck, out);
        return out;
      } catch {
        return { ok: false, query: q, items: [] };
      } finally {
        clearTimeout(timer);
      }
    });
    res.setHeader('Cache-Control', payload.ok ? 'public, max-age=300' : 'no-store');
    res.json(payload);
  });

  app.get('/api/lab/jobs', async (req, res) => {
    const q = String(req.query.q || 'software').trim().slice(0, 80) || 'software';
    const loc = String(req.query.loc || '').trim().slice(0, 80);
    const ck = `jobs:${q.toLowerCase()}:${loc.toLowerCase()}`;
    const hit = labCache.get(ck);
    if (hit && Date.now() - hit.at < 10 * 60 * 1000) {
      res.setHeader('Cache-Control', 'public, max-age=600');
      res.json(hit.payload);
      return;
    }
    const payload = await runLabCoalesced(ck, async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      try {
        const params = new URLSearchParams({ keywords: q, start: '0' });
        if (loc) params.set('location', loc);
        const r = await fetch(
          `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?${params.toString()}`,
          {
            signal: ctrl.signal,
            headers: { 'User-Agent': LAB_UA, 'Accept-Language': 'en-US,en;q=0.9' },
          }
        );
        const html = r.ok ? await r.text() : '';
        const items: Array<{ id: string; title: string; company: string; logo: string; location: string; date: string; url: string }> = [];
        for (const chunk of html.split(/<li>/).slice(1)) {
          if (items.length >= 16) break;
          const title = decodeXml((chunk.match(/base-search-card__title[^>]*>([\s\S]*?)<\/h3>/) || [])[1] || '');
          const company =
            decodeXml((chunk.match(/hidden-nested-link[^>]*>([\s\S]*?)<\/a>/) || [])[1] || '') ||
            decodeXml((chunk.match(/base-search-card__subtitle[^>]*>([\s\S]*?)<\/h4>/) || [])[1] || '');
          const location = decodeXml((chunk.match(/job-search-card__location[^>]*>([\s\S]*?)<\/span>/) || [])[1] || '');
          const logo = safeLabUrl((chunk.match(/data-delayed-url="([^"]+)"/) || [])[1] || '');
          const url = safeLabUrl((chunk.match(/href="(https:\/\/[^"]*linkedin\.com\/jobs\/view\/[^"]+)"/) || [])[1] || '');
          const date = decodeXml((chunk.match(/<time[^>]*>([\s\S]*?)<\/time>/) || [])[1] || '');
          if (!title || !company) continue;
          const idMatch = url.match(/-(\d+)(?:\?|$)/);
          items.push({ id: idMatch ? idMatch[1] : `li-${items.length}-${title.slice(0, 12)}`, title, company, logo, location, date, url });
        }
        const out = { ok: items.length > 0, query: q, items };
        if (items.length > 0) setLabCache(ck, out);
        return out;
      } catch {
        return { ok: false, query: q, items: [] };
      } finally {
        clearTimeout(timer);
      }
    });
    res.setHeader('Cache-Control', payload.ok ? 'public, max-age=600' : 'no-store');
    res.json(payload);
  });

  const GNEWS_TOPICS: Record<string, string> = {
    top: 'https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en',
    world: 'https://news.google.com/rss/headlines/section/topic/WORLD?hl=en-US&gl=US&ceid=US:en',
    tech: 'https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=en-US&gl=US&ceid=US:en',
    business: 'https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=en-US&gl=US&ceid=US:en',
    science: 'https://news.google.com/rss/headlines/section/topic/SCIENCE?hl=en-US&gl=US&ceid=US:en',
    sports: 'https://news.google.com/rss/headlines/section/topic/SPORTS?hl=en-US&gl=US&ceid=US:en',
    entertainment: 'https://news.google.com/rss/headlines/section/topic/ENTERTAINMENT?hl=en-US&gl=US&ceid=US:en',
  };

  app.get('/api/lab/news', async (req, res) => {
    const rawTopic = String(req.query.topic || 'top').toLowerCase().trim();
    const topic = GNEWS_TOPICS[rawTopic] ? rawTopic : 'top';
    const ck = `news:${topic}`;
    const hit = labCache.get(ck);
    if (hit && Date.now() - hit.at < 5 * 60 * 1000) {
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json(hit.payload);
      return;
    }
    const payload = await runLabCoalesced(ck, async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 7000);
      try {
        const r = await fetch(GNEWS_TOPICS[topic], {
          signal: ctrl.signal,
          headers: { 'User-Agent': LAB_UA, 'Accept-Language': 'en-US,en;q=0.9' },
        });
        const xml = r.ok ? await r.text() : '';
        const items: Array<{ title: string; source: string; published: string; url: string }> = [];
        const re = /<item>([\s\S]*?)<\/item>/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(xml)) && items.length < 18) {
          const blk = m[1];
          const rawTitle = decodeXml((blk.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');
          const source = decodeXml((blk.match(/<source[^>]*>([\s\S]*?)<\/source>/) || [])[1] || '');
          const url = safeLabUrl((blk.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || '');
          const published = decodeXml((blk.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1] || '');
          if (!rawTitle || !url) continue;
          const cleanTitle = source && rawTitle.endsWith(` - ${source}`)
            ? rawTitle.slice(0, -(source.length + 3))
            : rawTitle;
          items.push({ title: cleanTitle, source: source || 'Google News', published, url });
        }
        const out = { ok: items.length > 0, topic, items };
        if (items.length > 0) setLabCache(ck, out);
        return out;
      } catch {
        return { ok: false, topic, items: [] };
      } finally {
        clearTimeout(timer);
      }
    });
    res.setHeader('Cache-Control', payload.ok ? 'public, max-age=300' : 'no-store');
    res.json(payload);
  });

  app.get('/api/lab/apps', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 80);
    const ck = `apps:${q.toLowerCase() || '__top__'}`;
    const hit = labCache.get(ck);
    if (hit && Date.now() - hit.at < 15 * 60 * 1000) {
      res.setHeader('Cache-Control', 'public, max-age=900');
      res.json(hit.payload);
      return;
    }
    const payload = await runLabCoalesced(ck, async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 7000);
      try {
        const url = q
          ? `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=software&country=us&limit=18`
          : 'https://rss.applemarketingtools.com/api/v2/us/apps/top-free/20/apps.json';
        const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': LAB_UA } });
        if (!r.ok) return { ok: false, query: q, items: [] };
        const data = await r.json() as any;
        const items = q
          ? (Array.isArray(data?.results) ? data.results : []).map((a: any) => ({
              id: String(a.trackId || ''),
              name: String(a.trackName || ''),
              artist: String(a.artistName || ''),
              icon: safeLabUrl(String(a.artworkUrl100 || a.artworkUrl60 || '')),
              genre: String(a.primaryGenreName || 'App'),
              rating: typeof a.averageUserRating === 'number' ? a.averageUserRating : 0,
              description: String(a.description || '').slice(0, 220),
              url: safeLabUrl(String(a.trackViewUrl || '')),
            }))
          : (Array.isArray(data?.feed?.results) ? data.feed.results : []).map((a: any) => ({
              id: String(a.id || ''),
              name: String(a.name || ''),
              artist: String(a.artistName || ''),
              icon: safeLabUrl(String(a.artworkUrl100 || '')),
              genre: String(a.genres?.[0]?.name || 'Top Free'),
              rating: 0,
              description: '',
              url: safeLabUrl(String(a.url || '')),
            }));
        const clean = items.filter((i: any) => i.name && i.icon);
        const out = { ok: clean.length > 0, query: q, items: clean };
        if (clean.length > 0) setLabCache(ck, out);
        return out;
      } catch {
        return { ok: false, query: q, items: [] };
      } finally {
        clearTimeout(timer);
      }
    });
    res.setHeader('Cache-Control', payload.ok ? 'public, max-age=900' : 'no-store');
    res.json(payload);
  });

  app.get('/api/lab/music', async (req, res) => {
    const q = String(req.query.q || 'top hits').trim().slice(0, 80) || 'top hits';
    const ck = `music:${q.toLowerCase()}`;
    const hit = labCache.get(ck);
    if (hit && Date.now() - hit.at < 15 * 60 * 1000) {
      res.setHeader('Cache-Control', 'public, max-age=900');
      res.json(hit.payload);
      return;
    }
    const payload = await runLabCoalesced(ck, async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 7000);
      try {
        const r = await fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=song&country=us&limit=18`,
          { signal: ctrl.signal, headers: { 'User-Agent': LAB_UA } }
        );
        if (!r.ok) return { ok: false, query: q, items: [] };
        const data = await r.json() as any;
        const items = (Array.isArray(data?.results) ? data.results : [])
          .map((t: any) => ({
            id: String(t.trackId || ''),
            title: String(t.trackName || ''),
            artist: String(t.artistName || ''),
            album: String(t.collectionName || ''),
            artwork: safeLabUrl(String(t.artworkUrl100 || '')),
            previewUrl: safeLabUrl(String(t.previewUrl || '')),
            url: safeLabUrl(String(t.trackViewUrl || '')),
            genre: String(t.primaryGenreName || ''),
          }))
          .filter((i: any) => i.title);
        const out = { ok: items.length > 0, query: q, items };
        if (items.length > 0) setLabCache(ck, out);
        return out;
      } catch {
        return { ok: false, query: q, items: [] };
      } finally {
        clearTimeout(timer);
      }
    });
    res.setHeader('Cache-Control', payload.ok ? 'public, max-age=900' : 'no-store');
    res.json(payload);
  });

  function sendGoogleApiError(res: express.Response, err: unknown, fallbackReason: string) {
    if (err instanceof GoogleIntegrationError) {
      res.status(err.statusCode).json({
        ok: false,
        configured: err.configured,
        reason: err.message,
        error: err.message,
        ...(err.hint ? { hint: err.hint } : {}),
        ...(err.missingEnvVars?.length ? { missingEnvVars: err.missingEnvVars } : {}),
        ...(err.validationErrors?.length ? { validationErrors: err.validationErrors } : {}),
      });
      return;
    }
    const msg = err instanceof Error ? err.message : fallbackReason;
    logStructured('error', 'google_api_error', { error: msg });
    res.status(503).json({
      ok: false,
      configured: false,
      reason: fallbackReason,
      error: msg,
    });
  }

  app.get('/api/google/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getGoogleConfigStatus());
  });

  app.get('/api/google/ga4/realtime', async (_req, res) => {
    try {
      const data = await fetchGa4Realtime();
      res.setHeader('Cache-Control', 'private, max-age=20');
      res.json(data);
    } catch (err) {
      sendGoogleApiError(res, err, 'Failed to load GA4 realtime report.');
    }
  });

  app.get('/api/google/ga4/report', async (_req, res) => {
    try {
      const data = await fetchGa4Report();
      res.setHeader('Cache-Control', 'private, max-age=60');
      res.json(data);
    } catch (err) {
      sendGoogleApiError(res, err, 'Failed to load GA4 28-day report.');
    }
  });

  app.get('/api/google/gsc/performance', async (req, res) => {
    try {
      const data = await fetchGscPerformance(req.query.rowLimit);
      res.setHeader('Cache-Control', 'private, max-age=60');
      res.json(data);
    } catch (err) {
      sendGoogleApiError(res, err, 'Failed to load Search Console performance report.');
    }
  });

  app.get(['/phone-lab', '/phone-lab/'], (_req, res) => {
    const file = path.resolve(__dirname, 'phone-lab', 'index.html');
    if (fs.existsSync(file)) {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(file);
    } else {
      res.status(404).send('phone-lab/index.html not found');
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vitePromise = createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use((req, res, next) => {
      vitePromise
        .then((vite) => vite.middlewares(req, res, next))
        .catch(next);
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const msg = err instanceof Error ? err.message : 'Unexpected server error';
    logStructured('error', 'unhandled_express_error', { error: msg });
    if (!res.headersSent) {
      res.status(500).json({ error: msg });
    }
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PhoneFarm server listening on http://0.0.0.0:${PORT}`);
  });
}

process.on('unhandledRejection', (reason) => {
  logStructured('error', 'unhandled_rejection', {
    error: reason instanceof Error ? reason.message : String(reason),
  });
});

startServer();
