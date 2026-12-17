const P: Record<string, string> = {
  home: 'M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6h-6v6H4a1 1 0 01-1-1z',
  calendar: 'M3 5h18v16H3zM3 10h18M8 3v4M16 3v4',
  trend: 'M3 17l6-6 4 4 8-8M14 7h7v7',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  share: 'M12 15V4M8 8l4-4 4 4M6 12H5v8h14v-8h-1',
  chart: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  chat: 'M4 5h16v11H9l-5 4z',
  play: 'M8 5v14l11-7z',
  check: 'M5 12l5 5 9-10',
  x: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3zM12 17a4 4 0 100-8 4 4 0 000 8z',
  mic: 'M9 3h6v12H9zM5 11a7 7 0 0014 0M12 18v3',
  send: 'M4 12l16-8-6 16-3-7z',
  reset: 'M4 4v6h6M4.5 15a8 8 0 101.9-8.3L4 10',
  pause: 'M7 5h3v14H7zM14 5h3v14h-3z',
  users: 'M16 19v-1a4 4 0 00-4-4H6a4 4 0 00-4 4v1M9 10a3 3 0 100-6 3 3 0 000 6zM22 19v-1a4 4 0 00-3-3.9M16 4.1a3 3 0 010 5.8',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  dumbbell: 'M6 7v10M3 9v6M18 7v10M21 9v6M6 12h12',
  euro: 'M18 6a7 7 0 100 12M4 10h10M4 14h10',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4',
  link: 'M10 14a4 4 0 006 0l3-3a4 4 0 00-6-6l-1 1M14 10a4 4 0 00-6 0l-3 3a4 4 0 006 6l1-1',
  bell: 'M6 16V11a6 6 0 0112 0v5l2 2H4zM10 21h4',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  user: 'M20 21a8 8 0 00-16 0M12 12a4 4 0 100-8 4 4 0 000 8z',
  flame: 'M12 22c4 0 7-2.7 7-6.8 0-3.6-2.4-6-4.2-8.2-.4 2-1.4 3.2-2.8 3.7.3-3.2-1-6.3-3.8-8.7.2 3.4-1.5 5.6-3 7.5C3.9 11.2 5 13 5 15.2 5 19.3 8 22 12 22z',
  trophy: 'M8 4h8v6a4 4 0 01-8 0zM8 6H4v1a4 4 0 004 4M16 6h4v1a4 4 0 01-4 4M12 14v4M8 21h8M9 18h6',
  star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z',
  folder: 'M3 6a1 1 0 011-1h5l2 2h9a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1z',
  trendDown: 'M3 7l6 6 4-4 8 8M14 17h7v-7',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
  history: 'M3 12a9 9 0 109-9 9 9 0 00-6.4 2.6L3 8M3 3v5h5M12 7v5l3 2',
}
export function Icon({ name, size = 22, stroke = 2, fill = false }: { name: keyof typeof P | string; size?: number; stroke?: number; fill?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke={fill ? 'none' : 'currentColor'}
      strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[name] ?? ''} />
    </svg>
  )
}
