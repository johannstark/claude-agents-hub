import { SHAPES, type AgentKind, type PetState, type Shape } from './types'

type Tone = 0 | 1 | 2 | 3

interface Ramp {
  readonly tones: readonly [string, string, string, string]
  readonly edge: string
  readonly halo: string
  readonly satFill: string
  readonly satStroke: string
  readonly glyph: number
  readonly glyphTint: number
  readonly glyphDim: number
}

const RAMPS: Record<AgentKind, Ramp> = {
  claude: {
    tones: ['#F4A98E', '#D97757', '#A84C2F', '#7D331D'],
    edge: '#8F3F26',
    halo: '#E58868',
    satFill: '#D97757',
    satStroke: '#FCE0D4',
    glyph: 0xD97757,
    glyphTint: 0xF4A98E,
    glyphDim: 0xA84C2F,
  },
  gemini: {
    tones: ['#9DB2FF', '#666AF5', '#4339C6', '#2D268A'],
    edge: '#3730A3',
    halo: '#818CF8',
    satFill: '#666AF5',
    satStroke: '#E0E7FF',
    glyph: 0x818CF8,
    glyphTint: 0x9DB2FF,
    glyphDim: 0x4339C6,
  },
  other: {
    tones: ['#CBD5E1', '#94A3B8', '#64748B', '#475569'],
    edge: '#334155',
    halo: '#94A3B8',
    satFill: '#94A3B8',
    satStroke: '#F1F5F9',
    glyph: 0x9CA3AF,
    glyphTint: 0xCBD5E1,
    glyphDim: 0x64748B,
  },
}

interface ShapeGeom {
  readonly strokeWidth: string
  readonly glyph: string
  readonly facets: readonly (readonly [points: string, tone: Tone])[]
}

const GEOMS: Record<Shape, ShapeGeom> = {
  cube: {
    strokeWidth: '.6',
    glyph: '■',
    facets: [
      ['14,6.5 20.5,10.25 14,14 7.5,10.25', 0],
      ['7.5,10.25 14,14 14,21.5 7.5,17.75', 1],
      ['14,14 20.5,10.25 20.5,17.75 14,21.5', 2],
    ],
  },
  tetrahedron: {
    strokeWidth: '.6',
    glyph: '▲',
    facets: [
      ['14,6 6.8,17.4 15,21.2', 0],
      ['14,6 15,21.2 21.2,16.8', 2],
    ],
  },
  octahedron: {
    strokeWidth: '.6',
    glyph: '◆',
    facets: [
      ['14,5.8 7.5,14 14.8,15.6', 0],
      ['14,5.8 14.8,15.6 20.5,14', 1],
      ['7.5,14 14.8,15.6 14,22.2', 2],
      ['14.8,15.6 20.5,14 14,22.2', 3],
    ],
  },
  'hex-prism': {
    strokeWidth: '.6',
    glyph: '⬢',
    facets: [
      ['10.8,7 17.2,7 20.5,9.3 17.2,11.6 10.8,11.6 7.5,9.3', 0],
      ['7.5,9.3 10.8,11.6 10.8,20 7.5,17.7', 1],
      ['10.8,11.6 17.2,11.6 17.2,20 10.8,20', 2],
      ['17.2,11.6 20.5,9.3 20.5,17.7 17.2,20', 3],
    ],
  },
  icosahedron: {
    strokeWidth: '.55',
    glyph: '⬟',
    facets: [
      ['14,6.4 14,9.8 7.4,10.2', 0],
      ['14,6.4 20.6,10.2 14,9.8', 0],
      ['7.4,10.2 14,9.8 10.4,16.1', 1],
      ['14,9.8 17.6,16.1 10.4,16.1', 1],
      ['7.4,10.2 10.4,16.1 7.4,17.8', 1],
      ['14,9.8 20.6,10.2 17.6,16.1', 2],
      ['7.4,17.8 10.4,16.1 14,21.6', 2],
      ['10.4,16.1 17.6,16.1 14,21.6', 2],
      ['20.6,10.2 20.6,17.8 17.6,16.1', 3],
      ['17.6,16.1 20.6,17.8 14,21.6', 3],
    ],
  },
  wedge: {
    strokeWidth: '.6',
    glyph: '◢',
    facets: [
      ['16.8,7.4 9.2,9.5 6.8,17.4 14.4,20.4', 0],
      ['16.8,7.4 14.4,20.4 21.2,16.4', 2],
    ],
  },
  'bevel-cube': {
    strokeWidth: '.55',
    glyph: '❖',
    facets: [
      ['11,6.6 17,6.6 17.2,10.8 10.8,10.8', 0],
      ['11,6.6 10.8,10.8 6.6,11', 0],
      ['6.6,11 10.8,10.8 10.8,17.2 6.6,17', 1],
      ['10.8,10.8 17.2,10.8 17.2,17.2 10.8,17.2', 1],
      ['17,6.6 21.4,11 17.2,10.8', 1],
      ['6.6,17 10.8,17.2 11,21.4', 2],
      ['17.2,10.8 21.4,11 21.4,17 17.2,17.2', 2],
      ['10.8,17.2 17.2,17.2 17,21.4 11,21.4', 3],
      ['17.2,17.2 21.4,17 17,21.4', 3],
    ],
  },
  'hex-torus': {
    strokeWidth: '.55',
    glyph: '⬡',
    facets: [
      ['7.2,10.1 14,6.2 14,10.2 10.7,12.1', 0],
      ['14,6.2 20.8,10.1 17.3,12.1 14,10.2', 1],
      ['7.2,17.9 7.2,10.1 10.7,12.1 10.7,15.9', 1],
      ['20.8,10.1 20.8,17.9 17.3,15.9 17.3,12.1', 2],
      ['14,21.8 7.2,17.9 10.7,15.9 14,17.8', 2],
      ['20.8,17.9 14,21.8 14,17.8 17.3,15.9', 3],
    ],
  },
}

const STATE_CSS: Record<Exclude<PetState, 'finished'>, string> = {
  'needs-you':
    '.pet-need .solid{transform-origin:14px 14px;animation:pn-tap 1.6s ease-in-out infinite}' +
    '.pet-need .radar1{transform-origin:14px 14px;animation:pn-rad 1.6s ease-out infinite}' +
    '.pet-need .radar2{transform-origin:14px 14px;animation:pn-rad 1.6s ease-out infinite}' +
    '.pet-need .pip{transform-origin:22.5px 5.5px;animation:pn-pip 1.6s ease-in-out infinite}' +
    '@keyframes pn-tap{0%,56%,100%{transform:translateY(0)}14%{transform:translateY(-2.2px)}28%{transform:translateY(0)}42%{transform:translateY(-1.4px)}}' +
    '@keyframes pn-rad{0%{transform:scale(.76);opacity:.85}85%,100%{transform:scale(1.24);opacity:0}}' +
    '@keyframes pn-pip{0%,100%{transform:scale(.9);opacity:.85}28%{transform:scale(1.2);opacity:1}}' +
    '@media (prefers-reduced-motion: reduce){*{animation:none!important}.pet-need .radar1{opacity:.55}.pet-need .radar2{opacity:.25;transform:scale(1.12)}}',
  working:
    '.pet-work .solid{transform-origin:14px 14px;animation:pw-bob 2s ease-in-out infinite}' +
    '.pet-work .sat-arm{transform-origin:0 0;animation:pw-orb 2s linear infinite}' +
    '@keyframes pw-bob{0%,100%{transform:translateY(.6px) rotate(-2deg)}50%{transform:translateY(-1.4px) rotate(2deg)}}' +
    '@keyframes pw-orb{0%{transform:rotate(0deg)}100%{transform:rotate(360deg)}}' +
    '@media (prefers-reduced-motion: reduce){*{animation:none!important}.pet-work .sat-arm{transform:rotate(35deg)}}',
  done:
    '.pet-done .solid{transform-origin:14px 14px;animation:pd-lift 2.6s ease-in-out infinite}' +
    '.pet-done .ping{transform-origin:14px 14px;animation:pd-ping 2.6s ease-out infinite}' +
    '.pet-done .glint{transform-origin:22.2px 5.8px;animation:pd-glint 2.6s ease-in-out infinite}' +
    '@keyframes pd-lift{0%,100%{transform:translateY(0)}45%{transform:translateY(-1.4px)}}' +
    '@keyframes pd-ping{0%{transform:scale(.82);opacity:.72}75%,100%{transform:scale(1.18);opacity:0}}' +
    '@keyframes pd-glint{0%,100%{transform:scale(.82);opacity:.72}45%{transform:scale(1.18);opacity:1}}' +
    '@media (prefers-reduced-motion: reduce){*{animation:none!important}.pet-done .ping{opacity:.48}}',
  idle:
    '.pet-idle .solid{transform-origin:14px 14px;animation:pi-flt 4.2s ease-in-out infinite}' +
    '.pet-idle .halo{transform-origin:14px 14px;animation:pi-hal 4.2s ease-in-out infinite}' +
    '@keyframes pi-flt{0%,100%{transform:translateY(.5px)}50%{transform:translateY(-.9px)}}' +
    '@keyframes pi-hal{0%,100%{transform:scale(.94);opacity:.7}50%{transform:scale(1.06);opacity:1}}' +
    '@media (prefers-reduced-motion: reduce){*{animation:none!important}}',
  error:
    '.pet-err .solid{transform-origin:14px 14px;animation:pe-shk 2.4s ease-in-out infinite}' +
    '.pet-err .ring{animation:pe-rng 2.4s ease-in-out infinite}' +
    '@keyframes pe-shk{0%,28%,100%{transform:rotate(-7deg) translateX(0)}6%{transform:rotate(-7deg) translateX(-1.3px)}12%{transform:rotate(-7deg) translateX(1.3px)}18%{transform:rotate(-7deg) translateX(-.8px)}23%{transform:rotate(-7deg) translateX(.5px)}}' +
    '@keyframes pe-rng{0%,100%{opacity:.5}20%{opacity:.95}}' +
    '@media (prefers-reduced-motion: reduce){*{animation:none!important}.pet-err .solid{transform:rotate(-7deg)}}',
}

const STATE_CLASS: Record<PetState, string> = {
  'needs-you': 'pet-need',
  working: 'pet-work',
  done: 'pet-done',
  idle: 'pet-idle',
  error: 'pet-err',
  finished: 'pet-fin',
}

function fnv1a32(str: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** Stable: FNV-1a 32-bit hash of the name, modulo SHAPES.length. Empty name -> 'cube'. */
export function shapeFor(name: string): Shape {
  if (name.length === 0) return 'cube'
  return SHAPES[fnv1a32(name) % SHAPES.length] ?? 'cube'
}

/** Stable 0..1999 phase offset in ms from the name (a different hash seed), for animation-delay. */
export function phaseFor(name: string): number {
  return fnv1a32(name, 0x9e3779b9) % 2000
}

function solidGroup(geom: ShapeGeom, ramp: Ramp, attrs: string, strokeOpacity = '.55'): string {
  const polys = geom.facets
    .map(([pts, tone]) => `<polygon points="${pts}" fill="${ramp.tones[tone]}"/>`)
    .join('')
  return `<g ${attrs} stroke="${ramp.edge}" stroke-opacity="${strokeOpacity}" stroke-width="${geom.strokeWidth}" stroke-linejoin="round">${polys}</g>`
}

/** One complete `<svg ...>...</svg>` document, viewBox 0 0 28 28, width/height = size (default 28). */
export function petSvg(opts: {
  shape: Shape
  kind: AgentKind
  state: PetState
  phaseMs?: number
  size?: number
}): string {
  const geom = GEOMS[opts.shape] ?? GEOMS.cube
  const ramp = RAMPS[opts.kind] ?? RAMPS.other
  const state: PetState = opts.state in STATE_CLASS ? opts.state : 'idle'
  const size =
    typeof opts.size === 'number' && Number.isFinite(opts.size) && opts.size > 0
      ? Math.round(opts.size * 100) / 100
      : 28
  const delay =
    typeof opts.phaseMs === 'number' && Number.isFinite(opts.phaseMs)
      ? Math.max(0, Math.round(opts.phaseMs))
      : 0

  const cls = STATE_CLASS[state]
  const head = `<svg xmlns="http://www.w3.org/2000/svg" class="${cls}" width="${size}" height="${size}" viewBox="0 0 28 28">`

  if (state === 'finished') {
    const body = solidGroup(geom, ramp, 'opacity=".42" transform="translate(0 1)"', '.5')
    return `${head}${body}</svg>`
  }

  const style = `<style>${STATE_CSS[state]}</style>`
  const dAttr = `style="animation-delay:-${delay}ms"`
  const solid = solidGroup(geom, ramp, `class="solid" ${dAttr}`)

  let layers = ''
  switch (state) {
    case 'needs-you':
      layers =
        `<circle cx="14" cy="14" r="10.5" fill="#F59E0B" opacity=".14"/>` +
        `<circle class="radar1" ${dAttr} cx="14" cy="14" r="10.2" fill="none" stroke="#F59E0B" stroke-width="1.2"/>` +
        `<circle class="radar2" style="animation-delay:-${delay + 1120}ms" cx="14" cy="14" r="10.2" fill="none" stroke="#FBBF24" stroke-width="1"/>` +
        solid +
        `<g class="pip" ${dAttr}><polygon points="22.5,2.7 25.3,5.5 22.5,8.3 19.7,5.5" fill="#F59E0B" stroke="#B45309" stroke-width=".5"/><circle cx="22.5" cy="5.5" r=".95" fill="#FEF3C7"/></g>`
      break
    case 'working':
      layers =
        `<circle cx="14" cy="14" r="10.5" fill="${ramp.halo}" opacity=".14"/>` +
        `<circle cx="14" cy="14" r="7.5" fill="${ramp.halo}" opacity=".12"/>` +
        `<ellipse cx="14" cy="14" rx="11.5" ry="4.6" transform="rotate(-22 14 14)" fill="none" stroke="${ramp.halo}" stroke-opacity=".5" stroke-width=".9"/>` +
        solid +
        `<g transform="translate(14 14) rotate(-22) scale(1 .4)"><g class="sat-arm" ${dAttr}><circle cx="11.5" cy="0" r="2.2" fill="${ramp.satFill}" stroke="${ramp.satStroke}" stroke-width=".7"/></g></g>`
      break
    case 'done':
      layers =
        `<circle cx="14" cy="14" r="10.2" fill="#22C55E" opacity=".13"/>` +
        `<circle class="ping" ${dAttr} cx="14" cy="14" r="10.2" fill="none" stroke="#22C55E" stroke-width="1.1"/>` +
        solid +
        `<polygon class="glint" ${dAttr} points="22.2,2.8 23.1,4.9 25.2,5.8 23.1,6.7 22.2,8.8 21.3,6.7 19.2,5.8 21.3,4.9" fill="#22C55E"/>`
      break
    case 'idle':
      layers =
        `<g class="halo" ${dAttr}><circle cx="14" cy="14" r="10.2" fill="${ramp.halo}" opacity=".12"/><circle cx="14" cy="14" r="7.2" fill="${ramp.halo}" opacity=".1"/></g>` +
        solid
      break
    case 'error':
      layers =
        `<circle cx="14" cy="14" r="10.2" fill="#EF4444" opacity=".14"/>` +
        `<circle class="ring" ${dAttr} cx="14" cy="14" r="10.4" fill="none" stroke="#EF4444" stroke-width="1.15" stroke-dasharray="4 3.2"/>` +
        solid +
        `<g stroke="#EF4444" stroke-width="1.5" stroke-linecap="round"><line x1="20.6" y1="3.8" x2="24.4" y2="7.6"/><line x1="24.4" y1="3.8" x2="20.6" y2="7.6"/></g>`
      break
  }

  return `${head}${style}${layers}</svg>`
}

const TERMINAL_FRAMES: Record<PetState, readonly string[]> = {
  'needs-you': ['!', '◈', '!', '·'],
  working: ['⠋', '⠙', '⠸', '⠴'],
  done: ['✦', '·'],
  idle: ['·', ' '],
  error: ['×', '▪'],
  finished: [' '],
}

/** Repaint interval per state for the terminal (0 = static). */
export const PET_FRAME_MS: Record<PetState, number> = {
  'needs-you': 300,
  working: 250,
  done: 400,
  idle: 400,
  error: 350,
  finished: 0,
}

/** Terminal fallback: two cells. `frame` is any integer; wrap it per state. */
export function petGlyph(
  shape: Shape,
  kind: AgentKind,
  state: PetState,
  frame: number,
): {
  cells: [string, string]
  /** 0xRRGGBB colors for each cell. */
  colors: [number, number]
} {
  const geom = GEOMS[shape] ?? GEOMS.cube
  const ramp = RAMPS[kind] ?? RAMPS.other
  const safeState: PetState = state in TERMINAL_FRAMES ? state : 'idle'
  const frames = TERMINAL_FRAMES[safeState]
  const n = frames.length
  const f = Number.isFinite(frame) ? Math.trunc(frame) : 0
  const idx = ((f % n) + n) % n
  const cell2 = frames[idx] ?? ' '

  let color1 = ramp.glyph
  let color2 = ramp.glyph
  switch (safeState) {
    case 'needs-you':
      color2 = 0xF59E0B
      break
    case 'working':
      color2 = ramp.glyphTint
      break
    case 'done':
      color2 = 0x34D399
      break
    case 'idle':
      color2 = ramp.glyphDim
      break
    case 'error':
      color2 = 0xF87171
      break
    case 'finished':
      color1 = 0x6B7280
      color2 = 0x6B7280
      break
  }

  return {
    cells: [geom.glyph, cell2],
    colors: [color1, color2],
  }
}
