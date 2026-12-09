import type { ReactNode } from "react";

const paths: Record<string, ReactNode> = {
  search: (
    <>
      <circle cx="10.6" cy="10.6" r="6.9" />
      <path d="m16 16 5 5" />
    </>
  ),
  map: (
    <>
      <path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15" />
    </>
  ),
  route: (
    <>
      <circle cx="5" cy="6" r="2" />
      <circle cx="19" cy="18" r="2" />
      <path d="M7 6h8a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h8" />
    </>
  ),
  bus: (
    <>
      <rect x="4" y="3" width="16" height="16" rx="4" />
      <path d="M4 12h16M7 19v2m10-2v2M8 15h1m6 0h1M6 6h12" />
    </>
  ),
  sliders: (
    <>
      <path d="M3 6h8m4 0h6M3 12h2m4 0h12M3 18h11m4 0h3" />
      <circle cx="13" cy="6" r="2" />
      <circle cx="7" cy="12" r="2" />
      <circle cx="16" cy="18" r="2" />
    </>
  ),
  flag: (
    <>
      <path d="M5 21V4m1 1c5-5 8 4 14 0v10c-6 4-9-5-14 0" />
    </>
  ),
  cross: (
    <>
      <circle cx="12" cy="12" r="7" />
      <circle cx="12" cy="12" r="2" />
      <path d="M12 2v3m0 14v3M2 12h3m14 0h3" />
    </>
  ),
  fit: (
    <>
      <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
  link: (
    <>
      <path d="m9 15 6-6m-6 4-2 2a3 3 0 0 0 4 4l4-4m0-4 2-2a3 3 0 0 0-4-4l-4 4" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <ellipse cx="12" cy="12" rx="4" ry="9" />
      <path d="M3 12h18" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5m0-9v.4" />
    </>
  ),
  walk: (
    <>
      <circle cx="14" cy="4" r="1.8" />
      <path d="m8 20 4-6 4 7m-4-7 1-6 3 4 4 1M5 13l4-4 4-1" />
    </>
  ),
  train: (
    <>
      <rect x="5" y="3" width="14" height="15" rx="4" />
      <path d="M5 10h14M9 18l-3 4m9-4 3 4M9 14h.2m5.6 0h.2" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 6v6l4 2" />
    </>
  ),
  home: (
    <>
      <path d="m3 10 9-7 9 7M5 9v11h14V9m-10 11v-7h6v7" />
    </>
  ),
  pin: (
    <>
      <path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z" />
      <circle cx="12" cy="10" r="2" />
    </>
  ),
  umbrella: (
    <>
      <path d="M2 12a10 10 0 0 1 20 0c-2-1.8-4-1.8-6 0-2-1.8-4-1.8-6 0-3-1.8-5-1.8-8 0Zm10 0v7a2 2 0 0 0 4 0" />
    </>
  ),
  sort: (
    <>
      <path d="M3 6h16M3 12h11M3 18h6" />
    </>
  ),
  down: (
    <>
      <path d="m6 9 6 6 6-6" />
    </>
  ),
  chevron: (
    <>
      <path d="m9 6 6 6-6 6" />
    </>
  ),
  x: (
    <>
      <path d="m6 6 12 12M6 18 18 6" />
    </>
  ),
  minus: (
    <>
      <path d="M5 12h14" />
    </>
  ),
  plus: (
    <>
      <path d="M5 12h14m-7-7v14" />
    </>
  ),
  arrow: (
    <>
      <path d="M4 12h15m-6-6 6 6-6 6" />
    </>
  ),
  back: (
    <>
      <path d="M20 12H5m6-6-6 6 6 6" />
    </>
  ),
  list: (
    <>
      <path d="M8 6h13M8 12h13M8 18h13M3 6h.2M3 12h.2M3 18h.2" />
    </>
  ),
  layers: (
    <>
      <path d="m3 9 9-5 9 5-9 5zM3 14l9 5 9-5" />
    </>
  ),
  rightUp: (
    <>
      <path d="M5 19 19 5M7 5h12v12" />
    </>
  ),
  bed: (
    <>
      <path d="M3 20V6m0 12h18m0 2v-8H9v6M3 11h4v4H3" />
    </>
  ),
  area: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="1" />
      <path d="m4 9 5-5m6 16 5-5" />
    </>
  ),
};
export function Icon({ name }: { name: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}
