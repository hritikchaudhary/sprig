import type { SVGProps } from "react";

// The journal mark, navigation and care pictograms use the same strokes at
// every size. Decorative by default. Controls provide their own names.
const strokes = {
  moon: <path d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4.3" />
      <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
    </>
  ),
  garden: (
    <>
      <path d="M12 21v-6C12 7 16 5 22 4c0 7-3 10-10 10ZM12 18c0-7-4-9-10-9 0 6 4 9 10 9Z" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M7.5 3v4m9-4v4M3 10h18M8 14h.3M12 14h.3M16 14h.3M8 17.5h.3M12 17.5h.3" />
    </>
  ),
  heart: (
    <>
      <path d="M20.4 5.8a5.4 5.4 0 0 0-7.7 0l-.7.8-.7-.8a5.4 5.4 0 0 0-7.7 7.7L12 21l8.4-7.5a5.4 5.4 0 0 0 0-7.7Z" />
    </>
  ),
  search: (
    <>
      <circle cx="10.6" cy="10.6" r="7.4" />
      <path d="m16 16 5 5" />
    </>
  ),
  settings: (
    <>
      <path d="M9.3 4.6 10 2h4l.8 2.6 2.3 1.3 2.6-.6 2 3.5-1.9 2V13l1.9 2-2 3.6-2.6-.6-2.3 1.3L14 22h-4l-.7-2.7L7 18l-2.6.6-2-3.6 1.8-2v-2.2l-1.8-2 2-3.5 2.6.6Z" />
      <circle cx="12" cy="12" r="3.3" />
    </>
  ),
  plus: (
    <>
      <path d="M12 5v14M5 12h14" />
    </>
  ),
  check: (
    <>
      <path strokeWidth="2.3" d="M4.5 12.3 9.5 17l10-10.3" />
    </>
  ),
  more: (
    <>
      <g stroke="none" fill="currentColor">
        <circle cx="5" cy="12" r="1.7" />
        <circle cx="12" cy="12" r="1.7" />
        <circle cx="19" cy="12" r="1.7" />
      </g>
    </>
  ),
  water: (
    <>
      <path
        d="M12 2.5c-1 3.8-7 8.1-7 12.2a7 7 0 1 0 14 0C19 10.6 13.2 6.2 12 2.5Z"
        fill="currentColor"
        fillOpacity=".13"
      />
      <path d="M8.5 15a3 3 0 0 0 2 3" />
    </>
  ),
  fertilize: (
    <>
      <path d="M6 18C-2 3 16 7 21 2c0 10-1 20-15 16Zm-3 3L15 10" />
    </>
  ),
  rotate: (
    <>
      <path d="M21 11a9 9 0 0 0-16-5L3 8m0-5v5h5M3 13a9 9 0 0 0 16 5l2-2m0 5v-5h-5" />
    </>
  ),
  prune: (
    <>
      <circle cx="6" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="m8 8 12 12M8 16 20 4" />
    </>
  ),
  mist: (
    <>
      <path d="M2 6h3m4 0h5m-9 5h3m4 0h8M3 16h8m4 0h5M9 21h4" />
    </>
  ),
  repot: (
    <>
      <path d="M4 10h16l-2 11H6Zm8 0C10 4 9 3 5 3q0 6 7 7Zm0 0c0-5 2-7 7-7q0 6-7 7Z" />
    </>
  ),
  done: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12 3 3 5-6" />
    </>
  ),
  down: (
    <>
      <path d="m6 9 6 6 6-6" />
    </>
  ),
  home: (
    <>
      <path d="M3 10 12 3l9 7v10H3Z" />
      <path d="M10 20v-6h4v6" />
    </>
  ),
  archive: (
    <>
      <rect x="3" y="4" width="18" height="4" rx="1" />
      <path d="M5 8v12h14V8m-9 5h4" />
    </>
  ),
  grid: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </>
  ),
  list: (
    <>
      <path d="M4 5h.2M4 12h.2M4 19h.2M9 5h12M9 12h12M9 19h12" />
    </>
  ),
  sort: (
    <>
      <path d="M3 7h3m6 0h9M3 17h9m6 0h3" />
      <circle cx="9" cy="7" r="2.8" />
      <circle cx="15" cy="17" r="2.8" />
    </>
  ),
  right: (
    <>
      <path d="m9 6 6 6-6 6" />
    </>
  ),
  left: (
    <>
      <path d="m15 6-6 6 6 6" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  edit: (
    <>
      <path d="m4 16 12-12q1-1 2 0l2 2q1 1 0 2L8 20l-5 1Zm10-10 4 4" />
    </>
  ),
  note: (
    <>
      <path d="M5 3h14q1 0 1 1v12l-5 5H5q-1 0-1-1V4q0-1 1-1Zm4 6h6m-6 4h3m3 8v-5h5" />
    </>
  ),
  spark: (
    <>
      <path d="M10 3c0 7 3 10 9 10-6 0-9 2-9 9 0-7-2-9-8-9 6 0 8-3 8-10ZM19 2v6m-3-3h6" />
    </>
  ),
};
export type GlyphName = keyof typeof strokes;
export function Glyph({
  name,
  size = 20,
  ...props
}: { name: GlyphName; size?: number } & Omit<SVGProps<SVGSVGElement>, "name">) {
  return (
    <svg
      className="i"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
      {...props}
    >
      {strokes[name]}
    </svg>
  );
}
