'use client';

import { useState } from 'react';

interface Line { key: string; label: string; color: string; values: number[] }

const W = 600;
const H = 200;
const PAD = { l: 28, r: 8, t: 10, b: 22 };

export function PlatformLines({ weeks, lines }: { weeks: { label: string }[]; lines: Line[] }) {
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const toggle = (k: string) =>
    setHidden((h) => {
      const n = new Set(h);
      if (!n.delete(k)) n.add(k);
      return n;
    });

  const visible = lines.filter((l) => !hidden.has(l.key));
  const max = Math.max(1, ...visible.flatMap((l) => l.values));
  const n = weeks.length;
  const x = (i: number) => PAD.l + (n > 1 ? (i / (n - 1)) * (W - PAD.l - PAD.r) : 0);
  const y = (v: number) => PAD.t + (1 - v / max) * (H - PAD.t - PAD.b);
  const summary = lines.length
    ? `Line chart of ads running per week over the last ${n} weeks. ${lines
        .map((l) => `${l.label}: ${l.values[n - 1]} now, peak ${Math.max(...l.values)}`)
        .join('; ')}.`
    : 'No platform data.';

  return (
    <>
      <div className="card-head">
        <div className="card-title">Active ads, last 12 weeks</div>
        <div className="legend">
          {lines.map((l) => (
            <button
              key={l.key}
              type="button"
              className="legend-chip"
              style={{ '--chip': l.color } as React.CSSProperties}
              aria-pressed={!hidden.has(l.key)}
              onClick={() => toggle(l.key)}
            >
              {l.label}
            </button>
          ))}
        </div>
      </div>
      <svg className="chart-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary}>
        <line x1={PAD.l} x2={W - PAD.r} y1={y(0)} y2={y(0)} stroke="#e4e4e7" />
        <line x1={PAD.l} x2={W - PAD.r} y1={y(max)} y2={y(max)} stroke="#f4f4f5" />
        <text x={PAD.l - 6} y={y(max) + 3} textAnchor="end">{max}</text>
        <text x={PAD.l - 6} y={y(0) + 3} textAnchor="end">0</text>
        {weeks.map((w, i) =>
          (n - 1 - i) % 2 === 0 ? <text key={i} x={x(i)} y={H - 6} textAnchor="middle">{w.label}</text> : null,
        )}
        {visible.map((l) => (
          <g key={l.key}>
            <polyline
              fill="none"
              stroke={l.color}
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              points={l.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}
            />
            {l.values.map((v, i) => (
              <circle key={i} cx={x(i)} cy={y(v)} r="2.5" fill={l.color}>
                <title>{`${l.label}, week ending ${weeks[i].label}: ${v} ads`}</title>
              </circle>
            ))}
          </g>
        ))}
      </svg>
    </>
  );
}
