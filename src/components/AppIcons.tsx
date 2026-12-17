import React from 'react';

export type MobileAppId =
  | 'youtube'
  | 'google'
  | 'bing'
  | 'safari'
  | 'chrome'
  | 'instagram'
  | 'tiktok'
  | 'x'
  | 'facebook'
  | 'snapchat'
  | 'whatsapp'
  | 'reddit'
  | 'spotify'
  | 'maps'
  | 'gmail'
  | 'settings';

export interface MobileAppDefinition {
  id: MobileAppId;
  name: string;
  url?: string;
  action?: 'browser' | 'settings';
  badgeCount?: number;
}

export const IOS_HOME_APPS: MobileAppDefinition[] = [
  { id: 'youtube', name: 'YouTube', url: 'https://m.youtube.com' },
  { id: 'google', name: 'Google', url: 'https://www.google.com' },
  { id: 'bing', name: 'Bing', url: 'https://www.bing.com' },
  { id: 'instagram', name: 'Instagram', url: 'https://www.instagram.com', badgeCount: 3 },
  { id: 'tiktok', name: 'TikTok', url: 'https://www.tiktok.com' },
  { id: 'x', name: 'X', url: 'https://x.com' },
  { id: 'facebook', name: 'Facebook', url: 'https://m.facebook.com' },
  { id: 'snapchat', name: 'Snapchat', url: 'https://www.snapchat.com' },
  { id: 'reddit', name: 'Reddit', url: 'https://www.reddit.com' },
  { id: 'maps', name: 'Maps', url: 'https://maps.google.com' },
  { id: 'gmail', name: 'Gmail', url: 'https://mail.google.com', badgeCount: 12 },
  { id: 'settings', name: 'Settings', action: 'settings' },
];

export const IOS_DOCK_APPS: MobileAppDefinition[] = [
  { id: 'safari', name: 'Safari', action: 'browser' },
  { id: 'whatsapp', name: 'WhatsApp', url: 'https://web.whatsapp.com', badgeCount: 2 },
  { id: 'youtube', name: 'YouTube', url: 'https://m.youtube.com' },
  { id: 'spotify', name: 'Spotify', url: 'https://open.spotify.com' },
];

export const PIXEL_HOME_APPS: MobileAppDefinition[] = [
  { id: 'youtube', name: 'YouTube', url: 'https://m.youtube.com' },
  { id: 'instagram', name: 'Instagram', url: 'https://www.instagram.com', badgeCount: 2 },
  { id: 'tiktok', name: 'TikTok', url: 'https://www.tiktok.com' },
  { id: 'x', name: 'X', url: 'https://x.com' },
  { id: 'bing', name: 'Bing', url: 'https://www.bing.com' },
  { id: 'facebook', name: 'Facebook', url: 'https://m.facebook.com' },
  { id: 'reddit', name: 'Reddit', url: 'https://www.reddit.com' },
  { id: 'settings', name: 'Settings', action: 'settings' },
];

export const PIXEL_DOCK_APPS: MobileAppDefinition[] = [
  { id: 'gmail', name: 'Gmail', url: 'https://mail.google.com' },
  { id: 'maps', name: 'Maps', url: 'https://maps.google.com' },
  { id: 'chrome', name: 'Chrome', action: 'browser' },
  { id: 'whatsapp', name: 'WhatsApp', url: 'https://web.whatsapp.com' },
  { id: 'youtube', name: 'YouTube', url: 'https://m.youtube.com' },
];

export const GALAXY_HOME_APPS: MobileAppDefinition[] = [
  { id: 'youtube', name: 'YouTube', url: 'https://m.youtube.com' },
  { id: 'google', name: 'Google', url: 'https://www.google.com' },
  { id: 'bing', name: 'Bing', url: 'https://www.bing.com' },
  { id: 'instagram', name: 'Instagram', url: 'https://www.instagram.com', badgeCount: 4 },
  { id: 'tiktok', name: 'TikTok', url: 'https://www.tiktok.com' },
  { id: 'x', name: 'X', url: 'https://x.com' },
  { id: 'facebook', name: 'Facebook', url: 'https://m.facebook.com' },
  { id: 'snapchat', name: 'Snapchat', url: 'https://www.snapchat.com' },
  { id: 'reddit', name: 'Reddit', url: 'https://www.reddit.com' },
  { id: 'gmail', name: 'Gmail', url: 'https://mail.google.com', badgeCount: 8 },
  { id: 'maps', name: 'Maps', url: 'https://maps.google.com' },
  { id: 'settings', name: 'Settings', action: 'settings' },
];

export const GALAXY_DOCK_APPS: MobileAppDefinition[] = [
  { id: 'chrome', name: 'Chrome', action: 'browser' },
  { id: 'whatsapp', name: 'WhatsApp', url: 'https://web.whatsapp.com' },
  { id: 'spotify', name: 'Spotify', url: 'https://open.spotify.com' },
  { id: 'snapchat', name: 'Snapchat', url: 'https://www.snapchat.com' },
];

export const BROWSER_FAVORITES: MobileAppDefinition[] = [
  { id: 'google', name: 'Google', url: 'https://www.google.com' },
  { id: 'bing', name: 'Bing', url: 'https://www.bing.com' },
  { id: 'youtube', name: 'YouTube', url: 'https://m.youtube.com' },
  { id: 'instagram', name: 'Instagram', url: 'https://www.instagram.com' },
  { id: 'tiktok', name: 'TikTok', url: 'https://www.tiktok.com' },
  { id: 'x', name: 'X', url: 'https://x.com' },
  { id: 'facebook', name: 'Facebook', url: 'https://m.facebook.com' },
  { id: 'reddit', name: 'Reddit', url: 'https://www.reddit.com' },
];

interface AppIconSvgProps {
  id: MobileAppId;
  shape: 'ios' | 'pixel' | 'galaxy';
  size?: number;
}

export const AppIconSvg: React.FC<AppIconSvgProps> = ({ id, shape, size = 54 }) => {
  const uid = React.useId().replace(/:/g, '');
  const radiusClass =
    shape === 'pixel'
      ? 'rounded-full'
      : shape === 'galaxy'
        ? 'rounded-[32%]'
        : 'rounded-[23%]';

  const renderGlyph = () => {
    switch (id) {
      case 'youtube':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <rect width="64" height="64" fill="#FFFFFF" />
            <rect x="9" y="16" width="46" height="32" rx="10" fill="#FF0000" />
            <polygon points="27,24 27,40 42,32" fill="#FFFFFF" />
          </svg>
        );
      case 'google':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <rect width="64" height="64" fill="#FFFFFF" />
            <path
              d="M50 32.5c0-1.4-.1-2.7-.4-4H32v7.6h10.1c-.4 2.3-1.8 4.3-3.8 5.6v4.7h6.1c3.6-3.3 5.6-8.2 5.6-13.9z"
              fill="#4285F4"
            />
            <path
              d="M32 51c5.1 0 9.4-1.7 12.5-4.6l-6.1-4.7c-1.7 1.1-3.8 1.8-6.4 1.8-4.9 0-9.1-3.3-10.6-7.8h-6.3v4.9C18.3 46.8 24.7 51 32 51z"
              fill="#34A853"
            />
            <path
              d="M21.4 35.7c-.4-1.1-.6-2.4-.6-3.7s.2-2.6.6-3.7v-4.9h-6.3C13.8 26 13 28.9 13 32s.8 6 2.1 8.6l6.3-4.9z"
              fill="#FBBC05"
            />
            <path
              d="M32 20.5c2.8 0 5.3 1 7.3 2.8l5.4-5.4C41.4 14.8 37.1 13 32 13c-7.3 0-13.7 4.2-16.9 10.4l6.3 4.9c1.5-4.5 5.7-7.8 10.6-7.8z"
              fill="#EA4335"
            />
          </svg>
        );
      case 'bing':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <defs>
              <linearGradient id={`bingBg-${uid}`} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#00B4D8" />
                <stop offset="100%" stopColor="#0077B6" />
              </linearGradient>
            </defs>
            <rect width="64" height="64" fill={`url(#bingBg-${uid})`} />
            <path
              d="M22 14v30.5l8.8 5.2 13.8-8.1v-9.4l-9.7-3.4 4.1 8.2-9.5 5.5V19.2L22 14z"
              fill="#FFFFFF"
              opacity="0.96"
            />
            <path d="M30.8 49.7l13.8-8.1v-9.4l-13.8 8.2v9.3z" fill="#A5F3FC" opacity="0.85" />
          </svg>
        );
      case 'safari':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <defs>
              <linearGradient id={`safariDial-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#38BDF8" />
                <stop offset="100%" stopColor="#1D4ED8" />
              </linearGradient>
            </defs>
            <rect width="64" height="64" fill="#FFFFFF" />
            <circle cx="32" cy="32" r="24" fill={`url(#safariDial-${uid})`} />
            <circle cx="32" cy="32" r="21" fill="none" stroke="#FFFFFF" strokeWidth="1" strokeDasharray="1.5 3.8" opacity="0.8" />
            <polygon points="35,35 29,29 45,19" fill="#EF4444" />
            <polygon points="35,35 29,29 19,45" fill="#FFFFFF" />
            <circle cx="32" cy="32" r="2.2" fill="#E2E8F0" />
          </svg>
        );
      case 'chrome':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <rect width="64" height="64" fill="#FFFFFF" />
            <path d="M32 10a22 22 0 0 1 19.1 11H32a11 11 0 0 0-9.5 5.5L13.1 19A22 22 0 0 1 32 10z" fill="#EA4335" />
            <path d="M13.1 19l9.4 16.5A11 11 0 0 0 32 43l-9.5 16.5A22 22 0 0 1 13.1 19z" fill="#34A853" />
            <path d="M51.1 21A22 22 0 0 1 22.5 59.5L32 43a11 11 0 0 0 0-22h19.1z" fill="#FBBC05" />
            <circle cx="32" cy="32" r="10.5" fill="#FFFFFF" />
            <circle cx="32" cy="32" r="8.2" fill="#4285F4" />
          </svg>
        );
      case 'instagram':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <defs>
              <radialGradient id={`igGrad-${uid}`} cx="25%" cy="100%" r="120%">
                <stop offset="0%" stopColor="#FED373" />
                <stop offset="30%" stopColor="#F15245" />
                <stop offset="65%" stopColor="#D92E7F" />
                <stop offset="100%" stopColor="#515BD4" />
              </radialGradient>
            </defs>
            <rect width="64" height="64" fill={`url(#igGrad-${uid})`} />
            <rect x="14" y="14" width="36" height="36" rx="10" fill="none" stroke="#FFFFFF" strokeWidth="3.8" />
            <circle cx="32" cy="32" r="8.5" fill="none" stroke="#FFFFFF" strokeWidth="3.8" />
            <circle cx="42.5" cy="21.5" r="2.4" fill="#FFFFFF" />
          </svg>
        );
      case 'tiktok':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <rect width="64" height="64" fill="#0B0B0F" />
            <path
              d="M37 15v21.5a8 8 0 1 1-6.5-7.8v5.1a3.2 3.2 0 1 0 2 3V15h4.5c.8 4.4 4.3 7.8 8.7 8.4v4.7c-3.5-.3-6.7-1.9-8.7-4.5z"
              fill="#25F4EE"
              transform="translate(-1.8,-1.5)"
            />
            <path
              d="M37 15v21.5a8 8 0 1 1-6.5-7.8v5.1a3.2 3.2 0 1 0 2 3V15h4.5c.8 4.4 4.3 7.8 8.7 8.4v4.7c-3.5-.3-6.7-1.9-8.7-4.5z"
              fill="#FE2C55"
              transform="translate(1.8,1.5)"
            />
            <path
              d="M37 15v21.5a8 8 0 1 1-6.5-7.8v5.1a3.2 3.2 0 1 0 2 3V15h4.5c.8 4.4 4.3 7.8 8.7 8.4v4.7c-3.5-.3-6.7-1.9-8.7-4.5z"
              fill="#FFFFFF"
            />
          </svg>
        );
      case 'x':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <rect width="64" height="64" fill="#09090B" />
            <path
              d="M35.6 29.7L49.2 14h-3.2L34.1 27.6 24.7 14H13.8l14.3 20.6L13.8 51H17l12.5-14.4L39.5 51h10.9L35.6 29.7zm-4.4 5.1l-1.5-2.1-11.5-16.2h5l9.3 13.1 1.5 2.1 12.1 17h-5l-9.9-13.9z"
              fill="#FFFFFF"
            />
          </svg>
        );
      case 'facebook':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <rect width="64" height="64" fill="#1877F2" />
            <path
              d="M42.8 40.5l1.4-9.2h-8.8v-6c0-2.5 1.2-5 5.2-5h4v-7.8s-3.6-.6-7.1-.6c-7.3 0-12 4.4-12 12.4v7h-8v9.2h8V64h9.9V40.5h7.4z"
              fill="#FFFFFF"
            />
          </svg>
        );
      case 'snapchat':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <rect width="64" height="64" fill="#FFFC00" />
            <path
              d="M32 14c-6.8 0-11.5 4.9-11.5 11.4 0 2.1.4 4.3.7 5.7-.9.4-2.1.3-2.9.1-.7-.2-1.4.2-1.5.9-.2.9.7 1.7 2.2 2.2 1.1.4 1.6 1 1.2 1.9-1.2 2.7-4 5-7.4 6-.8.2-1.1 1.1-.6 1.7.8 1 3.1 1.6 5.3 2 .4 1.2.9 2.3 2.1 2.4 1.2.1 2.6-.7 4.4-.7 1.8 0 3.7 2.4 8 2.4s6.2-2.4 8-2.4c1.8 0 3.2.8 4.4.7 1.2-.1 1.7-1.2 2.1-2.4 2.2-.4 4.5-1 5.3-2 .5-.6.2-1.5-.6-1.7-3.4-1-6.2-3.3-7.4-6-.4-.9.1-1.5 1.2-1.9 1.5-.5 2.4-1.3 2.2-2.2-.1-.7-.8-1.1-1.5-.9-.8.2-2 .3-2.9-.1.3-1.4.7-3.6.7-5.7C43.5 18.9 38.8 14 32 14z"
              fill="#FFFFFF"
              stroke="#111827"
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
          </svg>
        );
      case 'whatsapp':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <defs>
              <linearGradient id={`waBg-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#5FF376" />
                <stop offset="100%" stopColor="#1DB954" />
              </linearGradient>
            </defs>
            <rect width="64" height="64" fill={`url(#waBg-${uid})`} />
            <path
              d="M32 14c-9.9 0-18 7.8-18 17.5 0 3.5 1.1 6.9 3 9.7L15 50l9.2-2.4c2.4 1.3 5.1 2 7.8 2 9.9 0 18-7.8 18-17.5S41.9 14 32 14z"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="3.4"
              strokeLinejoin="round"
            />
            <path
              d="M26.5 23.5c-.5-1.1-1.1-1.1-1.6-1.1h-1.3c-.5 0-1.3.2-1.9.9-.6.7-2.4 2.3-2.4 5.6s2.4 6.5 2.8 7c.3.5 4.7 7.4 11.6 10.1 5.7 2.2 6.9 1.8 8.1 1.7 1.2-.1 4-1.6 4.6-3.2.5-1.6.5-2.9.4-3.2-.2-.3-.6-.4-1.3-.8-.7-.3-4-1.9-4.6-2.2-.6-.2-1.1-.3-1.5.3-.4.7-1.7 2.2-2.1 2.6-.4.4-.8.5-1.5.2-.7-.3-2.9-1-5.5-3.3-2-1.8-3.4-4-3.8-4.7-.4-.7 0-1 .3-1.4.3-.3.7-.8 1-1.2.3-.4.4-.7.6-1.1.2-.5.1-.9-.1-1.2-.2-.4-1.4-3.5-2-4.8z"
              fill="#FFFFFF"
            />
          </svg>
        );
      case 'reddit':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <rect width="64" height="64" fill="#FF4500" />
            <circle cx="32" cy="36" r="14" fill="#FFFFFF" />
            <circle cx="19" cy="32" r="4" fill="#FFFFFF" />
            <circle cx="45" cy="32" r="4" fill="#FFFFFF" />
            <path d="M32 22l3.5-8.5 7 1.5" fill="none" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="44" cy="15.5" r="3" fill="#FFFFFF" />
            <circle cx="26.5" cy="34.5" r="2.4" fill="#FF4500" />
            <circle cx="37.5" cy="34.5" r="2.4" fill="#FF4500" />
            <path d="M26.5 41c1.8 1.8 9.2 1.8 11 0" fill="none" stroke="#FF4500" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        );
      case 'spotify':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <rect width="64" height="64" fill="#121212" />
            <circle cx="32" cy="32" r="21" fill="#1ED760" />
            <path d="M21 26.5c7.2-2.2 16.4-1.9 22.8 1.2" fill="none" stroke="#121212" strokeWidth="3.5" strokeLinecap="round" />
            <path d="M22.8 33.2c5.9-1.8 13.5-1.5 18.8 1" fill="none" stroke="#121212" strokeWidth="3" strokeLinecap="round" />
            <path d="M24.6 39.4c4.6-1.3 10.6-1.1 14.8.8" fill="none" stroke="#121212" strokeWidth="2.6" strokeLinecap="round" />
          </svg>
        );
      case 'maps':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <rect width="64" height="64" fill="#FFFFFF" />
            <path d="M32 12c-8.8 0-16 7.1-16 15.8 0 11.4 16 25.2 16 25.2s16-13.8 16-25.2C48 19.1 40.8 12 32 12z" fill="#34A853" />
            <path d="M32 12c-8.8 0-16 7.1-16 15.8 0 4.5 2.5 9.6 5.8 14.1L32 27.8V12z" fill="#EA4335" />
            <path d="M32 12v15.8l10.2 14.1C45.5 37.4 48 32.3 48 27.8 48 19.1 40.8 12 32 12z" fill="#4285F4" />
            <circle cx="32" cy="27.5" r="6.2" fill="#FFFFFF" />
          </svg>
        );
      case 'gmail':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <rect width="64" height="64" fill="#FFFFFF" />
            <path d="M12 22v24c0 1.7 1.3 3 3 3h7V30.5L12 22z" fill="#4285F4" />
            <path d="M52 22v24c0 1.7-1.3 3-3 3h-7V30.5L52 22z" fill="#34A853" />
            <path d="M42 30.5l10-8.5v-3c0-2.5-2.8-3.9-4.8-2.4L32 28.2 16.8 16.6C14.8 15.1 12 16.5 12 19v3l10 8.5L32 38l10-7.5z" fill="#EA4335" />
            <path d="M52 19v3l-10 8.5V19.2l5.2-2.6c2-1.5 4.8-.1 4.8 2.4z" fill="#FBBC05" />
          </svg>
        );
      case 'settings':
        return (
          <svg viewBox="0 0 64 64" className="w-full h-full">
            <defs>
              <linearGradient id={`settingsBg-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#94A3B8" />
                <stop offset="100%" stopColor="#475569" />
              </linearGradient>
            </defs>
            <rect width="64" height="64" fill={`url(#settingsBg-${uid})`} />
            <circle cx="32" cy="32" r="14" fill="none" stroke="#E2E8F0" strokeWidth="6" strokeDasharray="5.5 4.2" />
            <circle cx="32" cy="32" r="10" fill="none" stroke="#F8FAFC" strokeWidth="2.5" />
            <circle cx="32" cy="32" r="4.5" fill="#1E293B" />
          </svg>
        );
    }
  };

  return (
    <div
      className={`overflow-hidden shadow-md shrink-0 select-none ${radiusClass}`}
      style={{ width: size, height: size }}
    >
      {renderGlyph()}
    </div>
  );
};
