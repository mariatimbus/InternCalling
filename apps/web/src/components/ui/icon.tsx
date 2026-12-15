import type { ComponentPropsWithoutRef } from "react";

export type IconName = "jobs" | "profile" | "applications" | "settings" | "arrow" | "external-link" | "bookmark" | "location" | "menu" | "search" | "filter" | "sliders" | "check" | "clock" | "globe" | "chevron" | "grid" | "columns" | "wallet" | "calendar" | "resume" | "plus" | "more" | "code" | "x" | "award" | "pencil" | "pause" | "play" | "panel-left" | "sign-out" | "target" | "building" | "arrow-left";
const paths: Record<IconName, string> = {
  pause: "M9 5v14 M15 5v14",
  play: "M7 4.5v15l12-7.5z",
  resume: "M6 3h9l4 4v14H6z M14 3v5h5 M9 8h2 M9 12h7 M9 16h7",
  plus: "M12 5v14 M5 12h14",
  code: "M8 7l-5 5 5 5 M16 7l5 5-5 5 M14 4l-4 16",
  x: "M6 6l12 12 M18 6L6 18",
  award: "M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12 M8.5 13.5L7 22l5-3 5 3-1.5-8.5",
  pencil: "m15 5 4 4 M4 20l4-1 12-12a2.8 2.8 0 0 0-4-4L4 15z",
  more: "M5 12h.01 M12 12h.01 M19 12h.01",
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  columns: "M3 4h18v16H3z M12 4v16",
  wallet: "M3 6h17v14H3z M3 6V4h15v2 M15 11h6v5h-6z M17 13.5h1",
  calendar: "M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4",
  filter: "M4 7h16 M7 12h10 M10 17h4 M8 4v6 M16 9v6",
  sliders: "M4 5h16 M4 12h16 M4 19h16 M8 2v6 M16 9v6 M10 16v6",
  check: "M5 12l4 4L19 6",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 7v5l3 2",
  globe: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M3 12h18 M12 3c5 5 5 13 0 18 M12 3c-5 5-5 13 0 18",
  chevron: "M9 5l7 7-7 7",
  jobs: "M8 6V4h8v2 M3 7h18v13H3z M3 12c6 3 12 3 18 0 M10 13h4",
  profile: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21v-2a8 8 0 0 1 16 0v2",
  applications: "M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7 M9 16h5",
  settings: "M4 6h16 M4 12h16 M4 18h16 M8 3v6 M16 9v6 M10 15v6",
  arrow: "M5 12h14 M13 6l6 6-6 6",
  "external-link": "M13 5h6v6 M19 5l-8 8 M10 6H5v13h13v-5",
  bookmark: "M6 3h12v18l-6-4-6 4z",
  location: "M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0 M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  menu: "M4 6h16 M4 12h16 M4 18h16",
  // Sidebar toggle: a rounded panel with a thin bar near its left edge.
  "panel-left": "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M9 4v16",
  // Companies: an office block with a lower wing.
  building: "M4 21V4h10v17 M14 9h6v12 M2 21h20 M7.5 8h3 M7.5 12h3 M7.5 16h3 M17 13h.01 M17 17h.01",
  "arrow-left": "M19 12H5 M11 6l-6 6 6 6",
  target: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z M12 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z",
  "sign-out": "M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3 M14 8l4 4-4 4 M18 12H9",
  search: "M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0 M14 14l6 6",
};

/** Original decorative line icon. Label the containing control. @example <Icon name="jobs" /> */
export function Icon({ name, className = "", ...props }: ComponentPropsWithoutRef<"svg"> & { name: IconName }) {
  return <svg {...props} aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={`size-5 shrink-0 ${className}`}><path d={paths[name]} /></svg>;
}
