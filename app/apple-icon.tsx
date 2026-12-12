import { ImageResponse } from 'next/og';

export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', background: '#18181B', display: 'flex' }}>
        <svg width="180" height="180" viewBox="0 0 64 64">
          <circle cx="28" cy="28" r="13" fill="none" stroke="#FFFFFF" strokeWidth="5" />
          <circle cx="28" cy="28" r="4.5" fill="#1F3FD1" />
          <path d="M38 38l12 12" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
        </svg>
      </div>
    ),
    size,
  );
}
