import type { ConnectionState, DeviceActivityEvent, DeviceActivitySource, DeviceSession, NetworkType } from '../types.ts';

interface IdentityProfile {
  locale: string;
  timezone: string;
  carrier: string;
  proxyRegion: string;
  networkType: NetworkType;
}

const PROFILES: IdentityProfile[] = [
  { locale: 'en-US', timezone: 'America/New_York', carrier: 'T-Mobile US', proxyRegion: 'US-East (Virginia)', networkType: '5G' },
  { locale: 'en-US', timezone: 'America/Los_Angeles', carrier: 'Verizon Wireless', proxyRegion: 'US-West (Oregon)', networkType: '5G' },
  { locale: 'en-GB', timezone: 'Europe/London', carrier: 'EE UK', proxyRegion: 'EU-West (London)', networkType: '5G' },
  { locale: 'en-CA', timezone: 'America/Toronto', carrier: 'Rogers 5G', proxyRegion: 'CA-Central (Toronto)', networkType: '4G LTE' },
  { locale: 'de-DE', timezone: 'Europe/Berlin', carrier: 'Telekom.de', proxyRegion: 'EU-Central (Frankfurt)', networkType: '5G' },
  { locale: 'fr-FR', timezone: 'Europe/Paris', carrier: 'Orange F', proxyRegion: 'EU-West (Paris)', networkType: '4G LTE' },
  { locale: 'ja-JP', timezone: 'Asia/Tokyo', carrier: 'NTT DOCOMO', proxyRegion: 'AP-Northeast (Tokyo)', networkType: '5G' },
  { locale: 'en-AU', timezone: 'Australia/Sydney', carrier: 'Telstra Mobile', proxyRegion: 'AP-Southeast (Sydney)', networkType: 'Wi-Fi' },
];

export function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function buildDeterministicIdentity(
  seedKey: string,
  userAgent?: string,
  kind: 'emulated' | 'real' = 'emulated'
): {
  locale: string;
  timezone: string;
  carrier: string;
  proxyRegion: string;
  networkType: NetworkType;
  batteryPercent: number;
  userAgent: string;
} {
  const h = hashSeed(seedKey);
  const profile = PROFILES[h % PROFILES.length];
  const batteryPercent = 64 + (h % 34); // 64..97% deterministic start
  return {
    locale: profile.locale,
    timezone: profile.timezone,
    carrier: kind === 'real' ? 'USB / Local Wi-Fi' : profile.carrier,
    proxyRegion: kind === 'real' ? 'Direct Hardware Bridge' : profile.proxyRegion,
    networkType: kind === 'real' ? 'Wi-Fi' : profile.networkType,
    batteryPercent,
    userAgent:
      userAgent ||
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  };
}

export function deriveConnectionState(session: DeviceSession): ConnectionState {
  if (session.connectionState === 'offline' || session.connectionState === 'reconnecting') {
    return session.connectionState;
  }
  if (session.browserStatus === 'loading') return 'connecting';
  if (session.browserStatus === 'browsing') return 'online';
  return 'idle';
}

export function appendDeviceActivity(
  session: DeviceSession,
  entry: {
    type: string;
    source: DeviceActivitySource;
    message: string;
    url?: string;
    timestamp?: number;
  }
): void {
  const ts = entry.timestamp ?? Date.now();
  const nextEvent: DeviceActivityEvent = {
    id: `act-${ts}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: ts,
    type: entry.type,
    source: entry.source,
    message: entry.message.slice(0, 160),
    ...(entry.url ? { url: entry.url } : {}),
  };
  session.lastAction = nextEvent.message;
  if (!session.activityLog) session.activityLog = [];
  session.activityLog.unshift(nextEvent);
  if (session.activityLog.length > 40) {
    session.activityLog.length = 40;
  }
}

export function tickDeviceBatteryAndNetwork(session: DeviceSession, now: number): void {
  const elapsedMin = Math.max(0, (now - session.createdAt) / 60_000);
  const baseBattery = buildDeterministicIdentity(session.id, session.userAgent, session.kind).batteryPercent;
  const drain = Math.floor(elapsedMin * 0.35);
  session.batteryPercent = Math.max(12, baseBattery - drain);

  if (!session.networkType) {
    session.networkType = buildDeterministicIdentity(session.id, session.userAgent, session.kind).networkType;
  }
}
