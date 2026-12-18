import React, { useEffect, useState } from 'react';
import {
  Activity,
  Check,
  CheckCircle2,
  Copy,
  Key,
  Plug,
  RefreshCw,
  Server,
  Shield,
  Smartphone,
  Terminal,
  Wifi,
} from 'lucide-react';
import type {
  AuditLogEntry,
  AuthRole,
  BridgeTestResult,
  DiscoveredBridgeDevice,
} from '../types.ts';
import {
  api,
  getApiBase,
  getAuthToken,
  getDemoRole,
  setApiBase,
  setAuthToken,
  setDemoRole,
} from '../lib/api.ts';
import { useWorkspace } from '../lib/workspaceContext.tsx';

interface BridgePanelProps {
  onEndpointChanged: () => void;
}

type TunnelMode = 'cloudflare' | 'tailscale' | 'ssh' | 'adb';

const TUNNEL_GUIDES: Record<
  TunnelMode,
  { title: string; subtitle: string; commands: Array<{ label: string; cmd: string }> }
> = {
  cloudflare: {
    title: 'Cloudflare Tunnel (HTTPS)',
    subtitle: 'Expose your local PhoneFarm server or bridge daemon behind managed TLS without opening router ports.',
    commands: [
      { label: 'Install & expose local port 3000', cmd: 'cloudflared tunnel --url http://localhost:3000' },
      { label: 'Expose local WebDriverAgent (iOS)', cmd: 'cloudflared tunnel --url http://127.0.0.1:8100' },
    ],
  },
  tailscale: {
    title: 'Tailscale Serve (Private Mesh HTTPS)',
    subtitle: 'Zero-trust device bridge restricted strictly to your authenticated tailnet peers.',
    commands: [
      { label: 'Serve HTTPS to tailnet', cmd: 'tailscale serve --bg 3000' },
      { label: 'Check tailnet status', cmd: 'tailscale status' },
    ],
  },
  ssh: {
    title: 'SSH Port Forwarding',
    subtitle: 'Encrypted point-to-point tunnel to forward remote ADB or WDA ports safely.',
    commands: [
      { label: 'Forward WDA 8100 from Mac host', cmd: 'ssh -N -L 8100:127.0.0.1:8100 user@mac-bridge-host' },
      { label: 'Forward ADB server 5037', cmd: 'ssh -N -L 5037:127.0.0.1:5037 user@linux-adb-host' },
    ],
  },
  adb: {
    title: 'Local Android ADB & iOS WDA Setup',
    subtitle: 'Connect USB devices locally and verify WebDriverAgent responsiveness.',
    commands: [
      { label: 'List attached Android devices', cmd: 'adb devices -l' },
      { label: 'Enable ADB over Wi-Fi (port 5555)', cmd: 'adb tcpip 5555' },
      { label: 'Verify iOS WebDriverAgent', cmd: 'curl -s http://127.0.0.1:8100/status' },
    ],
  },
};

export const BridgePanel: React.FC<BridgePanelProps> = ({ onEndpointChanged }) => {
  const { authRole, authRequired, refreshAuth, pushToast } = useWorkspace();
  const [endpoint, setEndpoint] = useState(() => getApiBase());
  const [tokenInput, setTokenInput] = useState(() => getAuthToken());
  const [roleChoice, setRoleChoice] = useState<AuthRole>(() => getDemoRole());
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 4>(1);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<BridgeTestResult | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const [discovering, setDiscovering] = useState(false);
  const [discovered, setDiscovered] = useState<DiscoveredBridgeDevice[]>([]);
  const [discoverNote, setDiscoverNote] = useState<string | null>(null);

  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);

  const [tunnelMode, setTunnelMode] = useState<TunnelMode>('cloudflare');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyCommand = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1600);
    } catch {
      // clipboard unavailable
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestError(null);
    try {
      const res = await api.testBridge();
      setTestResult(res);
      setWizardStep((prev) => (prev < 2 ? 2 : prev));
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Unable to reach PhoneFarm server');
      setTestResult(null);
    } finally {
      setTesting(false);
    }
  };

  const handleDiscover = async () => {
    setDiscovering(true);
    try {
      const res = await api.discoverBridgeDevices();
      setDiscovered(res.devices || []);
      setDiscoverNote(res.note || null);
      setWizardStep((prev) => (prev < 3 ? 3 : prev));
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Device discovery failed');
    } finally {
      setDiscovering(false);
    }
  };

  const loadAuditLogs = async () => {
    setLoadingAudit(true);
    try {
      const res = await api.getAuditLogs(60);
      setAuditLogs(res.logs || []);
    } catch {
      // ignore if viewer role or unavailable
    } finally {
      setLoadingAudit(false);
    }
  };

  useEffect(() => {
    void handleTestConnection();
    void loadAuditLogs();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setApiBase(endpoint);
    setAuthToken(tokenInput);
    setDemoRole(roleChoice);
    await refreshAuth();
    setSavedMsg(
      endpoint.trim()
        ? 'Endpoint and credentials saved.'
        : 'Saved credentials using the same-origin PhoneFarm server.'
    );
    onEndpointChanged();
    void handleTestConnection();
    void loadAuditLogs();
  };

  const handleReset = async () => {
    setEndpoint('');
    setApiBase('');
    setSavedMsg('Switched to same-origin PhoneFarm backend.');
    onEndpointChanged();
    await refreshAuth();
    void handleTestConnection();
  };

  const steps = [
    { step: 1 as const, label: 'Endpoint & Auth' },
    { step: 2 as const, label: 'Test Health' },
    { step: 3 as const, label: 'Discover Hardware' },
    { step: 4 as const, label: 'Secure Tunnel' },
  ];

  const guide = TUNNEL_GUIDES[tunnelMode];

  return (
    <section className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-50">
            Device Bridge &amp; Security
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1 leading-relaxed">
            Connect physical Android/iOS bridges, test compatibility &amp; latency, configure RBAC
            credentials, and inspect admin audit logs.
          </p>
        </div>

        <button
          type="button"
          disabled={testing}
          onClick={() => void handleTestConnection()}
          className="min-h-[40px] px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl inline-flex items-center gap-2 cursor-pointer self-start sm:self-auto"
        >
          <Activity className={`w-4 h-4 ${testing ? 'animate-spin' : ''}`} />
          <span>{testing ? 'Testing connection…' : 'Test connection'}</span>
        </button>
      </div>

      {/* Step-by-step Wizard Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {steps.map((s) => {
          const active = wizardStep === s.step;
          return (
            <button
              key={s.step}
              type="button"
              onClick={() => setWizardStep(s.step)}
              className={`px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                active
                  ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                  : 'border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#131720] text-neutral-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800/40'
              }`}
            >
              <div className="text-[11px] font-mono opacity-75">Step {s.step}</div>
              <div className="text-xs font-semibold mt-0.5">{s.label}</div>
            </button>
          );
        })}
      </div>

      {/* Live Connection Health & Version Compatibility */}
      <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
              Connection Health &amp; Compatibility
            </h2>
          </div>
          {testResult && (
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-lg ${
                testResult.ok && testResult.compatible
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {testResult.compatible ? 'Healthy & Compatible' : 'Version mismatch'}
            </span>
          )}
        </div>

        {testError ? (
          <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
            {testError}
          </div>
        ) : testResult ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div className="rounded-xl bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 p-3">
              <div className="text-neutral-500">Latency</div>
              <div className="font-mono font-semibold text-neutral-900 dark:text-neutral-100 mt-0.5">
                {testResult.latencyMs} ms
              </div>
            </div>
            <div className="rounded-xl bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 p-3">
              <div className="text-neutral-500">Server Version</div>
              <div className="font-mono font-semibold text-neutral-900 dark:text-neutral-100 mt-0.5">
                v{testResult.serverVersion}
              </div>
            </div>
            <div className="rounded-xl bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 p-3">
              <div className="text-neutral-500">Persistence</div>
              <div className="font-mono font-semibold text-neutral-900 dark:text-neutral-100 mt-0.5">
                {testResult.dbEngine}
              </div>
            </div>
            <div className="rounded-xl bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 p-3">
              <div className="text-neutral-500">Active Fleet</div>
              <div className="font-mono font-semibold text-neutral-900 dark:text-neutral-100 mt-0.5">
                {testResult.activeSessions.toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 p-3">
              <div className="text-neutral-500">RBAC Auth</div>
              <div className="font-mono font-semibold text-neutral-900 dark:text-neutral-100 mt-0.5">
                {testResult.authRequired ? 'Enforced' : 'Header / Open'}
              </div>
            </div>
            <div className="rounded-xl bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 p-3">
              <div className="text-neutral-500">Your Role</div>
              <div className="font-mono font-semibold text-blue-600 dark:text-blue-400 mt-0.5 uppercase">
                {authRole || testResult.role}
              </div>
            </div>
          </div>
        ) : (
          <p className="text-xs text-neutral-500">Checking bridge telemetry…</p>
        )}
      </div>

      {/* Step 1: Endpoint & RBAC Credentials */}
      <form
        onSubmit={(e) => void handleSave(e)}
        className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-4"
      >
        <div className="flex items-center gap-2">
          <Key className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
            Endpoint, API Token &amp; Role Access
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-1">
            <label
              htmlFor="bridge-url-input"
              className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5"
            >
              External API Base URL
            </label>
            <input
              id="bridge-url-input"
              type="text"
              value={endpoint}
              onChange={(e) => setEndpoint(e.target.value)}
              placeholder="Same-origin (default) or https://..."
              className="w-full min-h-[42px] px-3 text-xs font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="md:col-span-1">
            <label
              htmlFor="bridge-token-input"
              className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5"
            >
              API Bearer Token {authRequired ? '(required)' : '(optional)'}
            </label>
            <input
              id="bridge-token-input"
              type="password"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="Bearer token from server env"
              className="w-full min-h-[42px] px-3 text-xs font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="md:col-span-1">
            <label
              htmlFor="bridge-role-select"
              className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5"
            >
              Session Role (when un-keyed)
            </label>
            <select
              id="bridge-role-select"
              value={roleChoice}
              onChange={(e) => setRoleChoice(e.target.value as AuthRole)}
              className="w-full min-h-[42px] px-3 text-xs font-medium bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-600"
            >
              <option value="admin">Admin (full control + audit logs)</option>
              <option value="operator">Operator (launch, navigate &amp; scrape)</option>
              <option value="viewer">Viewer (read-only analytics)</option>
            </select>
          </div>
        </div>

        {savedMsg && <p className="text-xs text-blue-600 dark:text-blue-400">{savedMsg}</p>}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => void handleReset()}
            className="min-h-[38px] px-4 py-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer"
          >
            Use built-in
          </button>
          <button
            type="submit"
            className="min-h-[38px] px-4 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer"
          >
            Save &amp; verify
          </button>
        </div>
      </form>

      {/* Step 3: Device Discovery */}
      <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50 flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Hardware Device Discovery
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Scan configured ADB / WebDriverAgent local targets and check device readiness.
            </p>
          </div>
          <button
            type="button"
            disabled={discovering}
            onClick={() => void handleDiscover()}
            className="min-h-[36px] px-3.5 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${discovering ? 'animate-spin' : ''}`} />
            <span>{discovering ? 'Scanning…' : 'Scan local bridges'}</span>
          </button>
        </div>

        {discoverNote && (
          <p className="text-xs text-neutral-500 dark:text-neutral-400">{discoverNote}</p>
        )}

        {discovered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-neutral-200 dark:border-neutral-800 p-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
            Click <strong>Scan local bridges</strong> to probe localhost ADB (5555) and WDA (8100)
            endpoints.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {discovered.map((dev) => (
              <div
                key={dev.id}
                className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-3.5 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                    <Plug className="w-3.5 h-3.5 text-neutral-400" />
                    <span>{dev.model}</span>
                    <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800">
                      {dev.connection}
                    </span>
                  </div>
                  <div className="font-mono text-neutral-500 dark:text-neutral-400 mt-1 truncate">
                    {dev.address} · {dev.osVersion}
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded font-medium shrink-0 ${
                    dev.status === 'ready'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                      : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-500'
                  }`}
                >
                  {dev.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Step 4: Secure Tunnel Guidance & Copyable Commands */}
      <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50 flex items-center gap-2">
              <Shield className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              Secure Tunnel &amp; Bridge Commands
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Always terminate HTTPS and keep raw ADB/WDA ports bound to loopback.
            </p>
          </div>
          <div className="flex flex-wrap gap-1">
            {(
              [
                { id: 'cloudflare', label: 'Cloudflare' },
                { id: 'tailscale', label: 'Tailscale' },
                { id: 'ssh', label: 'SSH Tunnel' },
                { id: 'adb', label: 'ADB / WDA' },
              ] as Array<{ id: TunnelMode; label: string }>
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTunnelMode(t.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-lg cursor-pointer transition-colors ${
                  tunnelMode === t.id
                    ? 'bg-blue-600 text-white'
                    : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2.5">
          <p className="text-xs text-neutral-600 dark:text-neutral-300">{guide.subtitle}</p>
          {guide.commands.map((item, idx) => {
            const key = `${tunnelMode}-${idx}`;
            return (
              <div
                key={key}
                className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0b0e14] p-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5">
                    <Terminal className="w-3 h-3" />
                    <span>{item.label}</span>
                  </div>
                  <code className="block text-xs font-mono text-neutral-900 dark:text-neutral-100 mt-1 truncate">
                    {item.cmd}
                  </code>
                </div>
                <button
                  type="button"
                  onClick={() => void copyCommand(key, item.cmd)}
                  className="min-h-[32px] px-2.5 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#131720] text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copiedKey === key ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Admin Audit Logs */}
      <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Wifi className="w-4 h-4 text-neutral-500" />
            <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
              Administrative Audit Log
            </h2>
          </div>
          <button
            type="button"
            disabled={loadingAudit}
            onClick={() => void loadAuditLogs()}
            className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
          >
            {loadingAudit ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>

        {auditLogs.length === 0 ? (
          <div className="p-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
            No administrative audit entries recorded yet (or current role cannot read admin logs).
          </div>
        ) : (
          <div className="divide-y divide-neutral-200 dark:divide-neutral-800 max-h-64 overflow-y-auto">
            {auditLogs.map((entry) => (
              <div
                key={entry.id}
                className="px-5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono text-[11px] text-neutral-400 shrink-0 tabular-nums">
                    {new Date(entry.timestamp).toLocaleTimeString()}
                  </span>
                  <span className="font-mono uppercase text-[10px] px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300">
                    {entry.actorRole}
                  </span>
                  <span className="font-medium text-neutral-900 dark:text-neutral-100">
                    {entry.action}
                  </span>
                  {entry.target && (
                    <span className="font-mono text-neutral-500 truncate">{entry.target}</span>
                  )}
                </div>
                <div className="font-mono text-[11px] text-neutral-400 truncate">
                  {entry.detail || entry.requestId || ''}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
