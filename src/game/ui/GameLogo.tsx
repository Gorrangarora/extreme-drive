'use client';

interface GameLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showSubtitle?: boolean;
}

/**
 * Modern commercial motorsport emblem & speed-slash SVG identity for EXTREME DRIVE.
 */
export function GameLogo({ size = 'md', showSubtitle = false }: GameLogoProps) {
  const iconDim = size === 'lg' ? 54 : size === 'sm' ? 28 : 38;
  const titleSize =
    size === 'lg' ? 'text-4xl md:text-5xl' : size === 'sm' ? 'text-lg' : 'text-2xl';

  return (
    <div className="inline-flex items-center gap-3 select-none">
      {/* Precision Apex Carbon-Crimson Vector Emblem */}
      <svg
        width={iconDim}
        height={iconDim}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0 drop-shadow-[0_0_12px_rgba(239,68,68,0.55)]"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="edRedGrad" x1="8" y1="8" x2="58" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ff2e4c" />
            <stop offset="55%" stopColor="#dc2626" />
            <stop offset="100%" stopColor="#991b1b" />
          </linearGradient>
          <linearGradient id="edChromeGrad" x1="10" y1="12" x2="54" y2="52" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="60%" stopColor="#cbd5e1" />
            <stop offset="100%" stopColor="#64748b" />
          </linearGradient>
        </defs>
        {/* Skewed Motorsport Hex Shield */}
        <polygon
          points="16,6 54,6 60,26 48,58 10,58 4,38"
          fill="#0b0f17"
          stroke="url(#edRedGrad)"
          strokeWidth="3"
        />
        {/* Dynamic Twin Speed Slashes + Wheel Apex Tachometer Arc */}
        <path
          d="M15 44 L25 18 L47 18 L43 26 L30 26 L27 33 L39 33 L36 40 L24 40 L22 44 Z"
          fill="url(#edChromeGrad)"
        />
        <polygon points="34,44 45,18 53,18 42,44" fill="url(#edRedGrad)" />
        <path
          d="M14 50 H48"
          stroke="#06b6d4"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </svg>

      <div className="flex flex-col leading-none">
        <div className={`flex items-baseline gap-1.5 font-black italic tracking-tighter ${titleSize}`}>
          <span className="text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]">EXTREME</span>
          <span className="bg-gradient-to-r from-red-500 via-orange-400 to-red-500 bg-clip-text text-transparent">
            DRIVE
          </span>
        </div>
        {showSubtitle && (
          <span className="mt-1 text-[10px] font-bold uppercase tracking-[0.34em] text-cyan-400">
            Apex Motorsport Edition
          </span>
        )}
      </div>
    </div>
  );
}
