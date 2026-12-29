import { useId } from "react";

type BrandLogoProps = {
  size?: number;
  showWordmark?: boolean;
  subtitle?: string;
  className?: string;
};

export default function BrandLogo({
  size = 36,
  showWordmark = true,
  subtitle,
  className = "",
}: BrandLogoProps) {
  const uid = useId().replace(/:/g, "");
  const bgId = `br-bg-${uid}`;
  const emId = `br-em-${uid}`;

  return (
    <span className={`inline-flex items-center gap-3 ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        className="shrink-0 rounded-[9px] shadow-xs"
      >
        <defs>
          <linearGradient id={bgId} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0F172A" />
            <stop offset="100%" stopColor="#1E293B" />
          </linearGradient>
          <linearGradient id={emId} x1="28" y1="32" x2="52" y2="52" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#34D399" />
            <stop offset="100%" stopColor="#059669" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#${bgId})`} />
        <rect x="3" y="3" width="58" height="58" rx="15" stroke="#FFFFFF" strokeOpacity="0.14" strokeWidth="1.2" />
        <rect x="16" y="14" width="9.5" height="36" rx="4.75" fill="#FFFFFF" />
        <rect x="28.5" y="14" width="17.5" height="16" rx="8" fill="#FFFFFF" />
        <rect x="28.5" y="32.5" width="20.5" height="17.5" rx="8.75" fill={`url(#${emId})`} />
        <path
          d="M34.2 41.4L37.4 44.5L43.6 38.1"
          stroke="#0F172A"
          strokeWidth="2.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {showWordmark && (
        <span className="flex flex-col">
          <span className="text-[18px] leading-tight tracking-tight">
            <span className="font-extrabold text-[#0F172A]">Brief</span>
            <span className="font-semibold text-[#047857]">Ready</span>
          </span>
          {subtitle && <span className="text-xs font-normal text-slate-500">{subtitle}</span>}
        </span>
      )}
    </span>
  );
}