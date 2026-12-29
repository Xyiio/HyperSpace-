// Small stroke icons for the terminal's rails and menus. 18px, currentColor.
import type { ReactNode } from 'react';

const P: Record<string, ReactNode> = {
  cursor: <path d="M5 3l12 7-5.5 1.5L9 17z" />,
  trend: (
    <>
      <path d="M4 16L16 4" />
      <circle cx="4" cy="16" r="1.6" />
      <circle cx="16" cy="4" r="1.6" />
    </>
  ),
  hline: (
    <>
      <path d="M2 10h16" />
      <circle cx="10" cy="10" r="1.6" />
    </>
  ),
  rect: <rect x="3.5" y="5" width="13" height="10" rx="1" />,
  fib: <path d="M3 4h14M3 8h14M3 11.5h14M3 16h14" />,
  pen: <path d="M3 16c3-1 4-6 7-7s3 3 7-5" />,
  text: <path d="M4 5h12M10 5v11M7.5 16h5" />,
  arrowUp: <path d="M10 16V4M5 9l5-5 5 5" />,
  arrowDown: <path d="M10 4v12M5 11l5 5 5-5" />,
  avwap: <path d="M10 3v14M6 7h8M4 12c0 3 3 5 6 5s6-2 6-5" />,
  trash: <path d="M4 6h12M8 6V4h4v2M6 6l1 11h6l1-11" />,
  list: <path d="M7 5h10M7 10h10M7 15h10M3 5h.01M3 10h.01M3 15h.01" />,
  book: (
    <>
      <path d="M3 4h7M3 7h10M3 10h5" />
      <path d="M3 13h9M3 16h12" />
    </>
  ),
  ticket: (
    <>
      <rect x="3.5" y="3" width="13" height="14" rx="2" />
      <path d="M7 8h6M7 12h4" />
    </>
  ),
  positions: (
    <>
      <rect x="3" y="6" width="14" height="10" rx="1.5" />
      <path d="M7.5 6V4.5h5V6M3 10.5h14" />
    </>
  ),
  layers: <path d="M10 3l7 4-7 4-7-4zM3 11l7 4 7-4" />,
  wallet: (
    <>
      <rect x="3" y="5" width="14" height="11" rx="2" />
      <path d="M13 10.5h4" />
    </>
  ),
  bell: <path d="M6 13V9a4 4 0 018 0v4l1.5 2h-11zM8.5 17h3" />,
  share: <path d="M10 13V3M6 7l4-4 4 4M4 12v4h12v-4" />,
  style: (
    <>
      <path d="M6 3v14M14 3v14" />
      <rect x="4" y="6" width="4" height="7" rx=".5" />
      <rect x="12" y="8" width="4" height="5" rx=".5" />
    </>
  ),
  fx: <path d="M8 4c-2 0-2 2-2.5 5S5 16 3 16M3.5 9h5M11 8l5 7M16 8l-5 7" />,
  grid1: <rect x="3" y="4" width="14" height="12" rx="1" />,
  grid2: (
    <>
      <rect x="3" y="4" width="14" height="12" rx="1" />
      <path d="M10 4v12" />
    </>
  ),
  grid4: (
    <>
      <rect x="3" y="4" width="14" height="12" rx="1" />
      <path d="M10 4v12M3 10h14" />
    </>
  ),
  chevron: <path d="M6 8l4 4 4-4" />,
  close: <path d="M5 5l10 10M15 5L5 15" />,
  undo: <path d="M7 5L3.5 8.5 7 12M4 8.5h8a4.5 4.5 0 010 9H9" />,
  redo: <path d="M13 5l3.5 3.5L13 12M16 8.5H8a4.5 4.5 0 000 9h3" />,
};

export type IconName = keyof typeof P;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {P[name]}
    </svg>
  );
}
