import React, { useId } from 'react';

interface SparklineSeries {
  values: number[];
  color: string;
  fillOpacity?: number;
}

interface SparklineChartProps {
  series: SparklineSeries[];
  max?: number;
  height?: number;
  ariaLabel: string;
}

export const SparklineChart: React.FC<SparklineChartProps> = ({
  series,
  max,
  height = 88,
  ariaLabel,
}) => {
  const uid = useId().replace(/:/g, '');
  const width = 420;
  const padY = 6;
  const usableH = height - padY * 2;

  const allValues = series.flatMap((s) => s.values);
  const computedMax =
    max !== undefined
      ? max
      : Math.max(10, ...allValues) * 1.15;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={ariaLabel}
      style={{ width: '100%', height, display: 'block' }}
    >
      <defs>
        {series.map((s, idx) => (
          <linearGradient key={idx} id={`grad-${uid}-${idx}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={s.color} stopOpacity={s.fillOpacity ?? 0.34} />
            <stop offset="100%" stopColor={s.color} stopOpacity={0.02} />
          </linearGradient>
        ))}
      </defs>

      {[0.25, 0.5, 0.75].map((ratio) => (
        <line
          key={ratio}
          x1={0}
          x2={width}
          y1={padY + usableH * ratio}
          y2={padY + usableH * ratio}
          stroke="rgba(148, 163, 184, 0.1)"
          strokeDasharray="3 4"
        />
      ))}

      {series.map((s, idx) => {
        if (s.values.length < 2) return null;
        const stepX = width / Math.max(1, s.values.length - 1);
        const pts = s.values.map((v, i) => {
          const x = i * stepX;
          const clamped = Math.max(0, Math.min(computedMax, v));
          const y = padY + usableH - (clamped / computedMax) * usableH;
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        });
        const linePath = `M ${pts.join(' L ')}`;
        const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`;

        return (
          <g key={idx}>
            <path d={areaPath} fill={`url(#grad-${uid}-${idx})`} />
            <path
              d={linePath}
              fill="none"
              stroke={s.color}
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
              strokeLinejoin="round"
            />
          </g>
        );
      })}
    </svg>
  );
};
