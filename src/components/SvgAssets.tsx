import React, { useState } from 'react';
import type {
  EvidenceCategory,
  MeansCategory,
  RoleType,
} from '../shared/types.ts';

export const TITLE_BACKDROP_SRC =
  '/src/assets/images/title_noir_desk_1795938071387.jpg';
export const TABLE_MAT_SRC =
  '/src/assets/images/table_forensic_mat_1795938070447.jpg';
export const FORENSIC_ART_SRC =
  '/src/assets/images/role_emblem_forensic_1795938072342.jpg';
export const MURDERER_ART_SRC =
  '/src/assets/images/role_emblem_murderer_1795938073149.jpg';

export function TitleLockupSvg() {
  return (
    <svg
      viewBox="0 0 460 112"
      className="w-full max-w-[420px] h-auto select-none"
      role="img"
      aria-label="CS Files แฟ้มคดีปริศนา"
    >
      <defs>
        <linearGradient id="brassTitle" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FDE68A" />
          <stop offset="50%" stopColor="#D97706" />
          <stop offset="100%" stopColor="#92400E" />
        </linearGradient>
        <linearGradient id="crimsonBar" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#DC2626" />
          <stop offset="100%" stopColor="#7F1D1D" />
        </linearGradient>
      </defs>
      {/* Dossier Tab Accent */}
      <rect x="2" y="8" width="96" height="4" fill="url(#crimsonBar)" />
      <rect x="106" y="8" width="28" height="4" fill="#2563EB" />
      <text
        x="2"
        y="52"
        fill="#F8FAFC"
        fontFamily="Chakra Petch, sans-serif"
        fontWeight="700"
        fontSize="44"
        letterSpacing="2"
      >
        CS FILES
      </text>
      <text
        x="2"
        y="94"
        fill="url(#brassTitle)"
        fontFamily="IBM Plex Sans Thai, sans-serif"
        fontWeight="700"
        fontSize="30"
        letterSpacing="0.5"
      >
        แฟ้มคดีปริศนา
      </text>
      {/* Brass Shield Mark */}
      <g transform="translate(362, 16)">
        <path
          d="M36 4 L66 16 L60 54 C57 68 46 78 36 84 C26 78 15 68 12 54 L6 16 Z"
          fill="#111827"
          stroke="url(#brassTitle)"
          strokeWidth="2.5"
        />
        <circle
          cx="36"
          cy="40"
          r="15"
          fill="none"
          stroke="#F59E0B"
          strokeWidth="1.5"
          strokeDasharray="3 2"
        />
        <path
          d="M36 28 L39.5 36.5 L48.5 37 L41.5 42.5 L43.8 51.2 L36 46.2 L28.2 51.2 L30.5 42.5 L23.5 37 L32.5 36.5 Z"
          fill="url(#brassTitle)"
        />
      </g>
    </svg>
  );
}

export function PoliceBadgeSvg({
  active,
  size = 24,
}: {
  active: boolean;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      className={`shrink-0 transition-opacity duration-200 ${
        active ? 'opacity-100' : 'opacity-35 grayscale'
      }`}
      aria-label={active ? 'มีตราตำรวจ' : 'ใช้ตราตำรวจแล้ว'}
    >
      <defs>
        <linearGradient id="badgeGold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FDE047" />
          <stop offset="55%" stopColor="#D97706" />
          <stop offset="100%" stopColor="#78350F" />
        </linearGradient>
      </defs>
      <path
        d="M16 2 L27 6.5 L25 19 C24 24 20 27.8 16 30 C12 27.8 8 24 7 19 L5 6.5 Z"
        fill={active ? 'url(#badgeGold)' : '#334155'}
        stroke={active ? '#FEF08A' : '#64748B'}
        strokeWidth="1.4"
      />
      <path
        d="M16 8.5 L18 13 L23 13.4 L19.2 16.6 L20.4 21.4 L16 18.8 L11.6 21.4 L12.8 16.6 L9 13.4 L14 13 Z"
        fill={active ? '#1E1B18' : '#0F172A'}
      />
      {!active && (
        <line
          x1="6"
          y1="6"
          x2="26"
          y2="26"
          stroke="#EF4444"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

export function WoodenBulletSvg({
  size = 20,
  extra = false,
}: {
  size?: number;
  extra?: boolean;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      className="shrink-0 animate-bullet-drop"
      aria-label="กระสุนไม้นิติวิทยาศาสตร์"
    >
      <defs>
        <linearGradient id="woodBody" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={extra ? '#F43F5E' : '#F5D0A9'} />
          <stop offset="50%" stopColor={extra ? '#BE123C' : '#B46932'} />
          <stop offset="100%" stopColor={extra ? '#881337' : '#6D3714'} />
        </linearGradient>
      </defs>
      {/* Bullet Tip + Wooden Casing */}
      <path
        d="M14 2 C17.8 2 20 6.5 20 11 L20 22 L8 22 L8 11 C8 6.5 10.2 2 14 2 Z"
        fill="url(#woodBody)"
        stroke="#FEF3C7"
        strokeWidth="0.9"
      />
      {/* Brass rim */}
      <rect x="7" y="21.5" width="14" height="3.5" rx="1" fill="#D97706" />
      <line
        x1="11.5"
        y1="6"
        x2="11.5"
        y2="20"
        stroke="rgba(255,255,255,0.28)"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function MeansIconSvg({ category }: { category: MeansCategory }) {
  const common = 'w-4 h-4 shrink-0 text-sky-300';
  switch (category) {
    case 'blade':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={common}>
          <path d="M19 3L9 13l-2 6 6-2L21 7l-2-4z" />
          <path d="M8 14l2 2" />
        </svg>
      );
    case 'poison':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={common}>
          <path d="M9 3h6M10 3v5l-5 9a2 2 0 001.7 3h10.6a2 2 0 001.7-3l-5-9V3" />
          <path d="M8 15h8" />
        </svg>
      );
    case 'medical':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={common}>
          <path d="M18 2l4 4M17 7l-9 9-4 1 1-4 9-9" />
          <path d="M12 5l7 7" />
        </svg>
      );
    case 'rope':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={common}>
          <circle cx="12" cy="14" r="6" />
          <path d="M12 2v6M9 5h6" />
        </svg>
      );
    case 'gun':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={common}>
          <path d="M3 8h16v4H12l-2 7H6l1.5-7H3V8z" />
          <path d="M19 9h2v2h-2" />
        </svg>
      );
    case 'electric':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={common}>
          <path d="M13 2L4 14h7l-1 8 10-12h-7l0-8z" />
        </svg>
      );
    case 'fire':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={common}>
          <path d="M12 2c3 4 6 6.5 6 11a6 6 0 11-12 0c0-2.5 1.5-4.5 3-6 0 2 1 3 2 3 0-3 1-5 1-8z" />
        </svg>
      );
    case 'heavy':
    case 'blunt':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={common}>
          <path d="M14 4l6 6-3 3-6-6 3-3z" />
          <path d="M12 9L4 17l3 3 8-8" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={common}>
          <path d="M12 3l9 16H3L12 3z" />
          <path d="M12 10v4M12 17h.01" />
        </svg>
      );
  }
}

export function EvidenceIconSvg({ category }: { category: EvidenceCategory }) {
  const common = 'w-4 h-4 shrink-0 text-rose-300';
  switch (category) {
    case 'bio':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={common}>
          <path d="M12 2.5C12 2.5 6 10 6 14.5a6 6 0 0012 0C18 10 12 2.5 12 2.5z" />
        </svg>
      );
    case 'document':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={common}>
          <path d="M6 2h9l5 5v15H6V2z" />
          <path d="M14 2v6h6M9 13h6M9 17h4" />
        </svg>
      );
    case 'accessory':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={common}>
          <circle cx="12" cy="14" r="6" />
          <path d="M9 4h6l-1 4h-4L9 4z" />
        </svg>
      );
    case 'tech':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={common}>
          <rect x="6" y="2" width="12" height="20" rx="2" />
          <path d="M11 18h2" />
        </svg>
      );
    case 'food':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={common}>
          <path d="M7 3h10l-1 7a4 4 0 01-8 0L7 3zM12 14v7M8 21h8" />
        </svg>
      );
    case 'currency':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={common}>
          <rect x="2" y="6" width="20" height="12" rx="2" />
          <circle cx="12" cy="12" r="2.5" />
        </svg>
      );
    case 'fabric':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={common}>
          <path d="M4 6l4-2 4 2 4-2 4 2v12l-4 2-4-2-4 2-4-2V6z" />
        </svg>
      );
    case 'nature':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={common}>
          <path d="M19 5c-7 0-12 4-13 13 9-1 13-6 13-13z" />
          <path d="M6 18L13 11" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={common}>
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-4-4" />
        </svg>
      );
  }
}

export function RoleArtBadge({
  role,
  size = 'md',
}: {
  role: RoleType;
  size?: 'sm' | 'md' | 'lg';
}) {
  const [imgErr, setImgErr] = useState(false);
  const dims =
    size === 'lg'
      ? 'w-24 h-24'
      : size === 'sm'
        ? 'w-9 h-9'
        : 'w-14 h-14';

  const imgSrc =
    role === 'forensic'
      ? FORENSIC_ART_SRC
      : role === 'murderer'
        ? MURDERER_ART_SRC
        : null;

  if (imgSrc && !imgErr) {
    return (
      <div
        className={`${dims} rounded-lg overflow-hidden border border-white/15 bg-[#0D111A] shrink-0`}
      >
        <img
          src={imgSrc}
          alt={role}
          referrerPolicy="no-referrer"
          onError={() => setImgErr(true)}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  // Custom noir woodcut SVG emblems for Accomplice, Witness, Investigator (and fallback)
  const palette: Record<RoleType, { bg: string; stroke: string; accent: string }> =
    {
      forensic: { bg: '#0E1A2F', stroke: '#38BDF8', accent: '#0284C7' },
      murderer: { bg: '#260B11', stroke: '#FB7185', accent: '#DC2626' },
      accomplice: { bg: '#251019', stroke: '#F43F5E', accent: '#9F1239' },
      witness: { bg: '#211B0B', stroke: '#FBBF24', accent: '#D97706' },
      investigator: { bg: '#0F1B2D', stroke: '#60A5FA', accent: '#2563EB' },
    };
  const c = palette[role];

  return (
    <div
      className={`${dims} rounded-lg border border-white/15 flex items-center justify-center shrink-0`}
      style={{ backgroundColor: c.bg }}
    >
      <svg viewBox="0 0 48 48" className="w-3/4 h-3/4" fill="none">
        {role === 'witness' && (
          <>
            <path
              d="M6 24C11 14 17 10 24 10C31 10 37 14 42 24C37 34 31 38 24 38C17 38 11 34 6 24Z"
              stroke={c.stroke}
              strokeWidth="2.5"
            />
            <circle cx="24" cy="24" r="6" fill={c.accent} stroke={c.stroke} strokeWidth="2" />
            <circle cx="24" cy="24" r="2.2" fill="#FFFBEB" />
          </>
        )}
        {role === 'accomplice' && (
          <>
            <path
              d="M12 18C12 12 17 8 24 8C31 8 36 12 36 18V25C36 33 30 39 24 41C18 39 12 33 12 25V18Z"
              stroke={c.stroke}
              strokeWidth="2.4"
              fill="#14080D"
            />
            <path d="M17 22H22M26 22H31" stroke={c.stroke} strokeWidth="2.5" strokeLinecap="round" />
            <path d="M19 31C21.5 29 26.5 29 29 31" stroke={c.accent} strokeWidth="2.2" strokeLinecap="round" />
          </>
        )}
        {(role === 'investigator' || role === 'forensic' || role === 'murderer') && (
          <>
            <circle cx="21" cy="21" r="10" stroke={c.stroke} strokeWidth="2.5" />
            <path d="M29 29L39 39" stroke={c.stroke} strokeWidth="3.5" strokeLinecap="round" />
            <path d="M17 21H25M21 17V25" stroke={c.accent} strokeWidth="2" strokeLinecap="round" />
          </>
        )}
      </svg>
    </div>
  );
}
