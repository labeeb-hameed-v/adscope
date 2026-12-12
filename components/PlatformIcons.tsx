import { adPlatforms, type PlatformKey } from '@/lib/metrics';

const common = {
  width: 12, height: 12, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2,
  strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
} as const;

// Simple generic glyphs in the spirit of each platform (not the brand artwork).
const GLYPHS: Record<PlatformKey, React.ReactNode> = {
  FACEBOOK: (
    <svg {...common} fill="currentColor" stroke="none">
      <path d="M13.5 21v-7.5h2.6l.5-3.2h-3.100V8.400c0-.9.400-1.600 1.700-1.600h1.500V4.100C16.400 4 15.500 3.900 14.500 3.900c-2.600 0-4.200 1.500-4.200 4.300v2.100H7.700v3.200h2.600V21h3.200z" />
    </svg>
  ),
  INSTAGRAM: (
    <svg {...common}>
      <rect x="3.500" y="3.500" width="17" height="17" rx="5" />
      <circle cx="12" cy="12" r="3.800" />
      <circle cx="17.200" cy="6.800" r="0.500" fill="currentColor" />
    </svg>
  ),
  MESSENGER: (
    <svg {...common}>
      <path d="M12 3C7 3 3.500 6.500 3.500 11c0 2.400 1.100 4.400 2.900 5.800V21l3.100-1.700c.8.200 1.600.3 2.500.3 5 0 8.500-3.500 8.500-8.600S17 3 12 3z" fill="currentColor" stroke="none" />
      <path d="M7.500 13.500l3-3.200 2 2 3-3.200-3 3.500-2-2z" stroke="#fff" strokeWidth="1.600" fill="#fff" />
    </svg>
  ),
  THREADS: (
    <svg {...common}>
      <path d="M17 9.800C16.500 7.300 14.800 5.800 12.200 5.800 8.900 5.800 7 8.300 7 12s1.900 6.200 5.200 6.200c2.600 0 4.300-1.300 4.300-3.100 0-1.800-1.600-2.700-3.800-2.700-1.900 0-3.100.9-3.100 2.100 0 1 .9 1.700 2.100 1.700 1.800 0 2.900-1.400 2.900-3.800v-1.700" />
    </svg>
  ),
  WHATSAPP: (
    <svg {...common}>
      <path d="M4 20l1.200-4.100A8 8 0 1 1 8.100 18.800L4 20z" />
      <path d="M9.500 8.800c-.3.700 0 2.200 1.300 3.600s2.800 1.800 3.500 1.500l.8-1.100-1.700-1-.7.600c-.6-.3-1.100-.8-1.400-1.400l.6-.7-1-1.700-.4.200z" fill="currentColor" stroke="none" />
    </svg>
  ),
};

/** Small circular white badges, one per known platform an ad runs on. */
export function PlatformBadges({ platforms }: { platforms: string[] | null }) {
  const plats = adPlatforms(platforms);
  if (plats.length === 0) return null;
  return (
    <div className="plat-badges">
      {plats.map((p) => (
        <span key={p.key} className="plat-badge" role="img" aria-label={p.label} title={p.label} style={{ color: p.color }}>
          {GLYPHS[p.key]}
        </span>
      ))}
    </div>
  );
}
