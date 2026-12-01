import type { SVGProps } from 'react'

type P = SVGProps<SVGSVGElement> & { size?: number }

function base({ size = 16, ...rest }: P, children: React.ReactNode): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...rest}
    >
      {children}
    </svg>
  )
}

export const IconCompose = (p: P) =>
  base(p, (
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </>
  ))
export const IconEye = ({ crossed, ...p }: P & { crossed?: boolean }) =>
  base(p, (
    <>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {crossed && <path d="m3 3 18 18" />}
    </>
  ))
export const IconSearch = (p: P) =>
  base(p, (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </>
  ))
export const IconFolder = (p: P) => base(p, <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />)
export const IconFolderPlus = (p: P) =>
  base(p, (
    <>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
      <path d="M12 10.5v5M9.5 13h5" />
    </>
  ))
export const IconFolderMove = (p: P) =>
  base(p, (
    <>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
      <path d="M9.5 13h5M12.5 10.5 15 13l-2.5 2.5" />
    </>
  ))
export const IconGroup = (p: P) =>
  base(p, (
    <>
      <path d="M3 8a2 2 0 0 1 2-2h3.5l1.5 1.8H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
      <path d="M3 11h18" />
    </>
  ))
export const IconPlus = (p: P) => base(p, <path d="M12 5v14M5 12h14" />)
export const IconChevronLeft = (p: P) => base(p, <path d="m15 6-6 6 6 6" />)
export const IconChevronRight = (p: P) => base(p, <path d="m9 6 6 6-6 6" />)
export const IconChevronDown = (p: P) => base(p, <path d="m6 9 6 6 6-6" />)
export const IconMore = (p: P) =>
  base(p, (
    <>
      <circle cx="5" cy="12" r="1" fill="currentColor" />
      <circle cx="12" cy="12" r="1" fill="currentColor" />
      <circle cx="19" cy="12" r="1" fill="currentColor" />
    </>
  ))
export const IconSettings = (p: P) =>
  base(p, (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
    </>
  ))
export const IconArrowUp = (p: P) => base(p, <path d="M12 19V5M5 12l7-7 7 7" />)
export const IconArrowDown = (p: P) => base(p, <path d="M12 5v14M5 12l7 7 7-7" />)
export const IconStop = (p: P) => base(p, <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" />)
export const IconTerminal = (p: P) =>
  base(p, (
    <>
      <path d="m4 17 6-5-6-5" />
      <path d="M12 19h8" />
    </>
  ))
export const IconFile = (p: P) =>
  base(p, (
    <>
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z" />
      <path d="M14 3v6h6" />
    </>
  ))
export const IconEdit = (p: P) =>
  base(p, (
    <>
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5" />
      <path d="M17.5 3.5a2.1 2.1 0 0 1 3 3L13 14l-4 1 1-4Z" />
    </>
  ))
export const IconGlobe = (p: P) =>
  base(p, (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
    </>
  ))
export const IconCheck = (p: P) => base(p, <path d="m5 12 5 5L20 7" />)
export const IconX = (p: P) => base(p, <path d="M18 6 6 18M6 6l12 12" />)
export const IconCopy = (p: P) =>
  base(p, (
    <>
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
    </>
  ))
export const IconDiff = (p: P) =>
  base(p, (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M15 3v18" />
    </>
  ))
export const IconSidebar = (p: P) =>
  base(p, (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M9 3v18" />
    </>
  ))
export const IconPin = (p: P) => base(p, <path d="M12 17v5M9 3h6l-1 6 4 4H6l4-4Z" />)
export const IconArchive = (p: P) =>
  base(p, (
    <>
      <rect x="3" y="4" width="18" height="5" rx="1" />
      <path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4" />
    </>
  ))
export const IconTrash = (p: P) => base(p, <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />)
export const IconBranch = (p: P) =>
  base(p, (
    <>
      <circle cx="6" cy="5" r="2" />
      <circle cx="6" cy="19" r="2" />
      <circle cx="18" cy="7" r="2" />
      <path d="M6 7v10M18 9a7 7 0 0 1-7 7H6" />
    </>
  ))
export const IconRefresh = (p: P) => base(p, <path d="M20 11a8 8 0 0 0-14.9-3M4 5v4h4M4 13a8 8 0 0 0 14.9 3M20 19v-4h-4" />)
export const IconBot = (p: P) =>
  base(p, (
    <>
      <rect x="4" y="8" width="16" height="12" rx="3" />
      <path d="M12 8V4M9 13v1M15 13v1M10 17h4" />
    </>
  ))
export const IconImport = (p: P) => base(p, <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />)
export const IconSparkle = (p: P) =>
  base(p, <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18" />)
export const IconBrain = (p: P) =>
  base(p, (
    <>
      <path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a2 2 0 0 0-3-1Z" />
      <path d="M15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1" />
    </>
  ))
export const IconGrip = (p: P) =>
  base(p, (
    <>
      <circle cx="9" cy="6" r="1" fill="currentColor" />
      <circle cx="15" cy="6" r="1" fill="currentColor" />
      <circle cx="9" cy="12" r="1" fill="currentColor" />
      <circle cx="15" cy="12" r="1" fill="currentColor" />
      <circle cx="9" cy="18" r="1" fill="currentColor" />
      <circle cx="15" cy="18" r="1" fill="currentColor" />
    </>
  ))
export const IconList = (p: P) => base(p, <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />)
export const IconShield = (p: P) => base(p, <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6Z" />)
export const IconSliders = (p: P) =>
  base(p, (
    <>
      <path d="M4 6h16M4 12h16M4 18h16" />
      <circle cx="9" cy="6" r="2" fill="var(--bg-elev)" />
      <circle cx="15" cy="12" r="2" fill="var(--bg-elev)" />
      <circle cx="10" cy="18" r="2" fill="var(--bg-elev)" />
    </>
  ))
export const IconExternal = (p: P) => base(p, <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />)
export const IconCursor = (p: P) =>
  base(p, (
    <>
      <path d="M12 2 3 7v10l9 5 9-5V7Z" />
      <path d="M3 7l9 5 9-5M12 12v10" />
    </>
  ))

export const IconVSCode = (p: P) =>
  base(p, (
    <>
      <path d="m16 3 5 2v14l-5 2-11-9-3 3v-6l3 3 11-9Z" />
      <path d="M16 3v18M5 12l11-7M5 12l11 7" />
    </>
  ))

export const IconPlug = (p: P) =>
  base(p, (
    <>
      <path d="M12 22v-5" />
      <path d="M9 8V2M15 8V2" />
      <path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z" />
    </>
  ))

export const IconCpu = (p: P) =>
  base(p, (
    <>
      <rect x="6" y="6" width="12" height="12" rx="2" />
      <rect x="9.5" y="9.5" width="5" height="5" rx="0.5" />
      <path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" />
    </>
  ))

export const IconChart = (p: P) =>
  base(p, (
    <>
      <path d="M3 3v18h18" />
      <path d="M7 16v-4M12 16V8M17 16v-6" />
    </>
  ))

export const IconBell = (p: P) =>
  base(p, (
    <>
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" />
    </>
  ))

export const IconWifi = (p: P) =>
  base(p, (
    <>
      <path d="M5 12.6a10 10 0 0 1 14 0" />
      <path d="M8.5 16.1a5 5 0 0 1 7 0" />
      <path d="M2 8.8a15 15 0 0 1 20 0" />
      <circle cx="12" cy="19.5" r="0.8" fill="currentColor" />
    </>
  ))

export const IconPalette = (p: P) =>
  base(p, (
    <>
      <path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8Z" />
      <circle cx="13.5" cy="6.5" r="0.7" fill="currentColor" />
      <circle cx="17.5" cy="10.5" r="0.7" fill="currentColor" />
      <circle cx="8.5" cy="7.5" r="0.7" fill="currentColor" />
      <circle cx="6.5" cy="12.5" r="0.7" fill="currentColor" />
    </>
  ))

export function Spinner({ size = 14 }: { size?: number }): React.ReactElement {
  return <span className="spinner" style={{ width: size, height: size }} />
}
