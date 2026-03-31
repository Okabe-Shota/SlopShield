const s = { width: "1em", height: "1em", fill: "currentColor", viewBox: "0 0 24 24" } as const;

export function IconShield(props: { className?: string }) {
  return (
    <svg {...s} className={props.className} viewBox="0 0 24 24">
      <path d="M12 2L3 7v5c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V7l-9-5zm0 2.18l7 3.89v4.43c0 4.5-3.08 8.71-7 9.93-3.92-1.22-7-5.43-7-9.93V8.07l7-3.89zM11 7v6h2V7h-2zm0 8v2h2v-2h-2z" />
    </svg>
  );
}

export function IconChart(props: { className?: string }) {
  return (
    <svg {...s} className={props.className} viewBox="0 0 24 24">
      <path d="M3 3v18h18v-2H5V3H3zm4 12h2V9H7v6zm4 0h2V5h-2v10zm4 0h2V7h-2v8z" />
    </svg>
  );
}

export function IconLock(props: { className?: string }) {
  return (
    <svg {...s} className={props.className} viewBox="0 0 24 24">
      <path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zM9 6c0-1.66 1.34-3 3-3s3 1.34 3 3v2H9V6zm9 14H6V10h12v10zm-6-3c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2z" />
    </svg>
  );
}

export function IconPackage(props: { className?: string }) {
  return (
    <svg {...s} className={props.className} viewBox="0 0 24 24">
      <path d="M20 2H4c-1.1 0-2 .9-2 2v3h2V4h16v3h2V4c0-1.1-.9-2-2-2zM2 19v3h20v-3H2zm18-4H4l-2 3h20l-2-3zM12 6l-7 5h4v4h6v-4h4l-7-5z" />
    </svg>
  );
}

export function IconBreaking(props: { className?: string }) {
  return (
    <svg {...s} className={props.className} viewBox="0 0 24 24">
      <path d="M7 2v11h3v9l7-12h-4l4-8H7z" />
    </svg>
  );
}

export function IconClock(props: { className?: string }) {
  return (
    <svg {...s} className={props.className} viewBox="0 0 24 24">
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67V7z" />
    </svg>
  );
}

export function IconBrain(props: { className?: string }) {
  return (
    <svg {...s} className={props.className} viewBox="0 0 24 24">
      <path d="M12 2a9 9 0 00-9 9c0 3.07 1.64 5.94 4 7.56V21h2v-2h6v2h2v-2.44A9.01 9.01 0 0021 11a9 9 0 00-9-9zm-2 15H8v-1.35A7.01 7.01 0 015 11a7 7 0 0114 0 7.01 7.01 0 01-3 5.65V17h-2v-3h-1v3h-1v-3h-1v3h-1zm1-8a1 1 0 11-2 0 1 1 0 012 0zm4 0a1 1 0 11-2 0 1 1 0 012 0z" />
    </svg>
  );
}

export function IconCheck(props: { className?: string }) {
  return (
    <svg {...s} className={props.className} viewBox="0 0 24 24">
      <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17z" />
    </svg>
  );
}

export function IconCircleFilled(props: { className?: string }) {
  return (
    <svg {...s} className={props.className} viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="10" />
    </svg>
  );
}

export function IconStar(props: { className?: string }) {
  return (
    <svg {...s} className={props.className} viewBox="0 0 24 24">
      <path d="M12 2l2.94 6.26L22 9.27l-5 4.87L18.18 22 12 18.27 5.82 22 7 14.14l-5-4.87 7.06-1.01L12 2z" />
    </svg>
  );
}

export function IconZap(props: { className?: string }) {
  return (
    <svg {...s} className={props.className} viewBox="0 0 24 24">
      <path d="M7 2v11h3v9l7-12h-4l4-8H7z" />
    </svg>
  );
}

export function IconDiamond(props: { className?: string }) {
  return (
    <svg {...s} className={props.className} viewBox="0 0 24 24">
      <path d="M12 2L2 12l10 10 10-10L12 2zm0 2.83L19.17 12 12 19.17 4.83 12 12 4.83z" />
    </svg>
  );
}
