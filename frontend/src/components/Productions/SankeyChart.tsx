'use client';

import { useState } from 'react';
import { bar, layout, type SankeyData } from './sankey';

function wrap(text: string, limit: number) {
  const lines: string[] = [];
  for (const word of text.trim().split(/\s+/)) {
    const last = lines.length - 1;
    if (last < 0 || lines[last].length + word.length + 1 > limit) lines.push(word);
    else lines[last] += ' ' + word;
  }
  return lines;
}

function fit(text: string, width: number, fontSize: number) {
  const estimated = Array.from(text).reduce(
    (s, c) => s + (/[MW%@]/.test(c) ? 0.95 : /[ijl .,:]/.test(c) ? 0.32 : /[A-Z]/.test(c) ? 0.74 : 0.59),
    0,
  );
  return Math.min(fontSize, width / estimated);
}

function ribbon(x: number, y: number, x2: number, y2: number, thickness: number) {
  const d = (x2 - x) * 0.47,
    half = thickness / 2;
  return [
    'M',
    x,
    y - half,
    'C',
    x + d,
    y - half,
    x2 - d,
    y2 - half,
    x2,
    y2 - half,
    'L',
    x2,
    y2 + half,
    'C',
    x2 - d,
    y2 + half,
    x + d,
    y + half,
    x,
    y + half,
    'Z',
  ].join(' ');
}

export function SankeyChart({ data, dark = false }: { data: SankeyData; dark?: boolean }) {
  const [focus, setFocus] = useState('');
  let result;
  try {
    result = layout(data);
  } catch (err) {
    return (
      <p role="alert" className="text-sm text-ink-muted">
        {(err as Error).message}
      </p>
    );
  }
  const { list, links, total, bottom, canvasWidth: w } = result;
  const paper = dark ? '#0B1220' : '#ffffff',
    ink = dark ? '#f3f7fc' : '#102e48',
    muted = dark ? '#c2d0df' : '#435c70';
  const rule = dark ? '#304157' : '#cad7df',
    accent = dark ? '#63d7c1' : '#006e6b';
  const unit = data.unit?.trim() || '';
  const amount = (x: number) =>
    (x > 0 && x < 0.005
      ? '<0.01'
      : x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) +
    (unit ? ' ' + unit : '');
  const pct = (x: number) => (x / total < 0.0005 ? '<0.1%' : ((100 * x) / total).toFixed(1) + '%');
  const notes = data.notes ?? [];
  const col = (w - 96) / Math.max(notes.length, 1);
  const lines = notes.map((n) => wrap(n.text, Math.floor((col - 36) / 10.2)));
  const h = bottom + (notes.length ? 92 + Math.max(...lines.map((l) => l.length)) * 24 : 28);
  const title = data.title || 'Flow of funds';
  const isNear = (name: string) =>
    !focus ||
    focus === name ||
    links.some(
      (l) => (l.a.name === focus && l.b.name === name) || (l.b.name === focus && l.a.name === name),
    );
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${w} ${h}`}
      width={w}
      height={h}
      style={{ display: 'block', width: '100%', height: '100%' }}
      role="img"
      aria-label={title}
      fontFamily="Arial, Helvetica, sans-serif"
      fill={ink}
    >
      <title>{title}</title>
      <desc>{links.map((l) => l.a.name + ' to ' + l.b.name + ' ' + amount(l.amount)).join('. ')}</desc>
      <rect width={w} height={h} fill={paper} />
      <text x="48" y="56" fontSize={fit(title, w - 600, 42)} fontWeight="700">
        {title}
      </text>
      <text x="49" y="93" fill={muted} fontSize={fit(data.subtitle || '', w - 545, 21)}>
        {data.subtitle || 'Ribbon widths show amounts. Percentages use total inflows.'}
      </text>
      <text
        x={w - 48}
        y="51"
        textAnchor="end"
        fontSize={fit(amount(total), 430, 39)}
        fontWeight="700"
        fill={accent}
      >
        {amount(total)}
      </text>
      <text
        x={w - 48}
        y="86"
        textAnchor="end"
        fontSize="18"
        fontWeight="700"
        letterSpacing="2"
        fill={muted}
      >
        TOTAL INFLOW
      </text>
      <path d={`M48 114 H${w - 48}`} stroke={rule} strokeWidth="2" />
      {(
        [
          ['SOURCES', 294, 'end'],
          ['DESTINATIONS', w - 294, 'start'],
          ...(list.some((n) => n.incoming && n.outgoing) ? [['FLOW OF FUNDS', w / 2, 'middle']] : []),
        ] as const
      ).map(([s, x, a]) => (
        <text
          key={s}
          x={x}
          y="148"
          textAnchor={a as 'start' | 'end' | 'middle'}
          fontSize="17"
          fontWeight="700"
          letterSpacing="2.2"
          fill={muted}
        >
          {s}
        </text>
      ))}
      {links.map(({ a, b, amount: value, note, start, end, size }, i) => {
        const color = b.outgoing ? a.color : b.color;
        const dim = focus && a.name !== focus && b.name !== focus;
        const label = a.name + ' → ' + b.name + ' · ' + amount(value) + (note ? ' · ' + note : '');
        return (
          <path
            key={i}
            d={ribbon(a.x + bar / 2, start, b.x - bar / 2, end, Math.max(size, 1.1))}
            fill={color}
            opacity={dim ? 0.065 : focus ? 0.72 : dark ? 0.65 : 0.46}
          >
            <title>{label}</title>
          </path>
        );
      })}
      {list.map((n) => {
        const middle = !!(n.incoming && n.outgoing),
          source = !n.incoming;
        const dx = middle ? 0 : source ? -26 : 26,
          dy = middle ? -n.height / 2 - 39 : -4;
        const label =
          amount(Math.max(n.incoming, n.outgoing)) +
          (middle ? '' : '   ·   ' + pct(n.incoming || n.outgoing));
        const anchor = middle ? 'middle' : source ? 'end' : 'start';
        const value = middle ? label : label.replace(/ +/g, ' ');
        return (
          <g
            key={n.name}
            transform={`translate(${n.x} ${n.y})`}
            opacity={isNear(n.name) ? 1 : 0.28}
            onMouseEnter={() => setFocus(n.name)}
            onMouseLeave={() => setFocus('')}
            onFocus={() => setFocus(n.name)}
            onBlur={() => setFocus('')}
            tabIndex={0}
            aria-label={n.name + ' ' + label + ' ' + n.detail}
          >
            <title>{n.name + ' · ' + label + (n.detail ? ' · ' + n.detail : '')}</title>
            <rect
              x={-bar / 2}
              y={-Math.max(10, n.height) / 2}
              width={bar}
              height={Math.max(10, n.height)}
              rx="1.5"
              fill={n.color}
            />
            <g
              textAnchor={anchor}
              stroke={paper}
              strokeWidth={middle ? 6 : 0}
              paintOrder="stroke"
              strokeLinejoin="round"
            >
              <text x={dx} y={dy} fontSize={fit(n.name, 262, 23)} fontWeight="700">
                {n.name}
              </text>
              <text x={dx} y={dy + 26} fill={muted} fontSize={fit(value, 266, 20)}>
                {value}
              </text>
            </g>
          </g>
        );
      })}
      {!!notes.length && <path d={`M48 ${bottom + 16} H${w - 48}`} stroke={rule} strokeWidth="2" />}
      {notes.map(({ heading }, i) => (
        <g key={i} transform={`translate(${48 + col * i} ${bottom + 54})`}>
          <text fontSize={fit(heading, col - 35, 22)} fill={ink} fontWeight="700">
            {heading}
          </text>
          {lines[i].map((line, j) => (
            <text key={j} y={30 + 24 * j} fontSize={fit(line, col - 28, 19)} fill={muted}>
              {line}
            </text>
          ))}
        </g>
      ))}
    </svg>
  );
}
