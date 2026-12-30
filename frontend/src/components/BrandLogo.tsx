import { useId } from 'react';

export function BrandLogo({ size = 36 }: { size?: number }) {
  const uid = useId().replace(/:/g, '');
  const goldId = `rf-gold-${uid}`;
  const bgId = `rf-bg-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0 drop-shadow-[0_2px_10px_rgba(201,169,110,0.2)]"
      aria-label="ReplayForge logo"
    >
      <defs>
        <linearGradient id={goldId} x1="12" y1="8" x2="52" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#f0dfbb" />
          <stop offset="50%" stopColor="#c9a96e" />
          <stop offset="100%" stopColor="#9e7d43" />
        </linearGradient>
        <linearGradient id={bgId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1b1b22" />
          <stop offset="100%" stopColor="#0b0b0d" />
        </linearGradient>
      </defs>
      <rect
        x="2.5"
        y="2.5"
        width="59"
        height="59"
        rx="15"
        fill={`url(#${bgId})`}
        stroke={`url(#${goldId})`}
        strokeOpacity="0.5"
        strokeWidth="2"
      />
      <path
        d="M45.8 24A16 16 0 1 1 31.5 16"
        stroke={`url(#${goldId})`}
        strokeWidth="4.2"
        strokeLinecap="round"
      />
      <path
        d="M27 11.2L33 16L27 20.8"
        stroke={`url(#${goldId})`}
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M28.5 25.5L39.5 32L28.5 38.5V25.5Z" fill={`url(#${goldId})`} />
    </svg>
  );
}