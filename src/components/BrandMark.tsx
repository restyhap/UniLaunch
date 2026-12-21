import { useId } from 'react';

interface BrandMarkProps {
  size?: number;
  className?: string;
  /** 单色用于加载器外的小装饰时不需要；默认保持彩色品牌图形。 */
}

/** UniLaunch 品牌图形：玻璃底板 + 三个应用块 + 一枚起飞的暖色箭头块。 */
export function BrandMark({ size = 28, className }: BrandMarkProps) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const bg = `bm-bg-${uid}`;
  const glow = `bm-glow-${uid}`;
  const warm = `bm-warm-${uid}`;
  const tile = `bm-tile-${uid}`;
  const spark = `bm-spark-${uid}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={bg} x1="10" y1="8" x2="55" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#3CC8FF" />
          <stop offset="0.46" stopColor="#4C6FFF" />
          <stop offset="1" stopColor="#8B3DFF" />
        </linearGradient>
        <radialGradient id={glow} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(19 15) rotate(48) scale(38 35)">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.55" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={warm} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(48 50) rotate(-135) scale(28 27)">
          <stop offset="0" stopColor="#FF7AD9" stopOpacity="0.72" />
          <stop offset="1" stopColor="#FF7AD9" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={tile} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#E6EDFF" />
        </linearGradient>
        <linearGradient id={spark} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFE082" />
          <stop offset="1" stopColor="#FF7A59" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="56" height="56" rx="14" fill={`url(#${bg})`} />
      <rect x="4" y="4" width="56" height="56" rx="14" fill={`url(#${glow})`} />
      <rect x="4" y="4" width="56" height="56" rx="14" fill={`url(#${warm})`} />
      <rect x="4.5" y="4.5" width="55" height="55" rx="13.5" stroke="#FFFFFF" strokeOpacity="0.22" />
      <rect x="11.5" y="12.5" width="41" height="40" rx="9" fill="#FFFFFF" fillOpacity="0.13" />
      <rect x="11.5" y="12.5" width="41" height="40" rx="9" stroke="#FFFFFF" strokeOpacity="0.34" />
      <rect x="17.5" y="30" width="11.5" height="11.5" rx="3.2" fill={`url(#${tile})`} fillOpacity="0.86" />
      <rect x="32" y="30" width="11.5" height="11.5" rx="3.2" fill={`url(#${tile})`} fillOpacity="0.6" />
      <rect x="17.5" y="17.2" width="11.5" height="11.5" rx="3.2" fill={`url(#${tile})`} />
      <g transform="rotate(10 37 21.8)">
        <rect x="31" y="14.8" width="13" height="13" rx="3.8" fill={`url(#${spark})`} />
        <rect x="31" y="14.8" width="13" height="13" rx="3.8" stroke="#FFFFFF" strokeOpacity="0.4" />
        <path d="M37.5 25V17.2M34.6 20.1L37.5 17L40.4 20.1" stroke="#FFFFFF" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}
