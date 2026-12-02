// Window backdrops. Each one is plain SVG plus a set of CSS colour variables (index.css) that also
// recolours the rest of the interface. No images, no heavy filters.

import { useEffect, useId, useMemo, useState } from "react"

import { useApp, type BackgroundId } from "@/lib/store"
import { cn } from "@/lib/utils"

function seeded(seed: number) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

export function normalizeBackdropId(id?: string): BackgroundId {
  if (id === "miniature" || id === "cosmos") return "cosmos"
  if (id === "jade" || id === "quantum" || id === "aurora" || id === "girih" || id === "helix" || id === "plain")
    return id
  return "jade"
}

/* ── jade: soft petrol-teal & saffron washes with calm flowing contour lines ── */

function Jade() {
  const uid = useId().replace(/:/g, "")
  return (
    <div className="bd-jade">
      <span className="bd-jade-wash bd-jade-wash-1" />
      <span className="bd-jade-wash bd-jade-wash-2" />
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden>
        <defs>
          <linearGradient id={`${uid}-jd-ribbon-1`} x1="0" y1="0" x2="1" y2="0.4">
            <stop offset="0%" stopColor="var(--th-accent-1)" stopOpacity="0" />
            <stop offset="30%" stopColor="var(--th-accent-1)" stopOpacity="0.24" />
            <stop offset="72%" stopColor="var(--th-accent-1)" stopOpacity="0.16" />
            <stop offset="100%" stopColor="var(--th-accent-2)" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`${uid}-jd-ribbon-2`} x1="1" y1="0" x2="0" y2="0.4">
            <stop offset="0%" stopColor="var(--th-accent-1)" stopOpacity="0" />
            <stop offset="32%" stopColor="var(--th-accent-1)" stopOpacity="0.18" />
            <stop offset="70%" stopColor="var(--th-accent-2)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--th-accent-2)" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* upper flowing contour waves framing the top margin */}
        <g fill="none">
          <path
            d="M -60 155 C 240 60, 490 210, 820 120 C 1110 42, 1340 165, 1660 88"
            stroke={`url(#${uid}-jd-ribbon-1)`}
            strokeWidth="1.25"
          />
          <path
            d="M -60 205 C 255 112, 515 256, 840 168 C 1135 88, 1365 208, 1660 138"
            stroke="var(--th-line)"
            strokeWidth="0.95"
            strokeOpacity="0.78"
          />
          <path
            d="M -60 258 C 275 168, 540 302, 865 218 C 1160 142, 1385 254, 1660 192"
            stroke="var(--th-line)"
            strokeWidth="0.8"
            strokeOpacity="0.54"
          />
        </g>

        {/* lower flowing contour waves framing the bottom margin */}
        <g fill="none">
          <path
            d="M -60 715 C 260 635, 520 770, 840 688 C 1140 612, 1370 725, 1660 645"
            stroke="var(--th-line)"
            strokeWidth="0.8"
            strokeOpacity="0.52"
          />
          <path
            d="M -60 768 C 250 688, 505 820, 825 740 C 1125 664, 1355 776, 1660 700"
            stroke="var(--th-line)"
            strokeWidth="0.95"
            strokeOpacity="0.76"
          />
          <path
            d="M -60 822 C 235 745, 485 868, 810 792 C 1110 722, 1345 826, 1660 756"
            stroke={`url(#${uid}-jd-ribbon-2)`}
            strokeWidth="1.25"
          />
        </g>
      </svg>
      <div className="bd-jade-calm" />
    </div>
  )
}

/* ── quantum: node graph and orbits ── */

const NEURAL_NODES: [number, number, number][] = [
  [210, 190, 4.5],
  [370, 130, 3.5],
  [480, 260, 5],
  [310, 340, 3.8],
  [640, 180, 4],
  [590, 370, 3.5],
  [1020, 165, 4.2],
  [1190, 250, 5.2],
  [1360, 175, 3.6],
  [1270, 390, 4.4],
  [1050, 340, 3.5],
  [260, 660, 4.2],
  [440, 730, 3.8],
  [580, 620, 4.5],
  [1120, 680, 4.5],
  [1310, 630, 5],
  [1420, 760, 3.5],
]

const NEURAL_EDGES: [number, number][] = [
  [0, 1],
  [1, 2],
  [0, 3],
  [2, 3],
  [1, 4],
  [2, 4],
  [2, 5],
  [3, 5],
  [4, 5],
  [6, 7],
  [7, 8],
  [7, 9],
  [6, 10],
  [7, 10],
  [9, 10],
  [11, 12],
  [11, 13],
  [12, 13],
  [5, 13],
  [14, 15],
  [15, 16],
  [14, 16],
  [9, 15],
]

function Quantum() {
  const uid = useId().replace(/:/g, "")
  const ticks = useMemo(() => Array.from({ length: 72 }, (_, i) => i * 5), [])
  return (
    <div className="bd-quantum">
      <div className="bd-quantum-glow" />
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden>
        <defs>
          <pattern id={`${uid}-q-grid`} width="80" height="80" patternUnits="userSpaceOnUse">
            <path d="M 80 0 L 0 0 0 80" fill="none" stroke="var(--th-line)" strokeWidth="0.7" strokeOpacity="0.45" />
            <path d="M 37 40 L 43 40 M 40 37 L 40 43" stroke="var(--th-line)" strokeWidth="0.9" strokeOpacity="0.55" />
          </pattern>
          <radialGradient id={`${uid}-q-core`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--th-accent-1)" stopOpacity="0.28" />
            <stop offset="55%" stopColor="var(--th-accent-2)" stopOpacity="0.08" />
            <stop offset="100%" stopColor="var(--th-accent-2)" stopOpacity="0" />
          </radialGradient>
        </defs>

        <rect width="1600" height="900" fill={`url(#${uid}-q-grid)`} />
        <circle cx="800" cy="450" r="440" fill={`url(#${uid}-q-core)`} />

        {/* graph edges and nodes */}
        <g className="q-network">
          {NEURAL_EDGES.map(([a, b], i) => {
            const [x1, y1] = NEURAL_NODES[a]
            const [x2, y2] = NEURAL_NODES[b]
            return (
              <line
                key={i}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="var(--th-line)"
                strokeWidth="1.1"
                strokeDasharray={i % 3 === 0 ? "4 4" : undefined}
              />
            )
          })}
          {NEURAL_NODES.map(([x, y, r], i) => (
            <g key={i}>
              <circle cx={x} cy={y} r={r * 2.4} fill="var(--th-accent-1)" fillOpacity="0.12" />
              <circle cx={x} cy={y} r={r} fill="var(--th-node)" stroke="var(--th-accent-1)" strokeWidth="1.4" />
            </g>
          ))}
        </g>

        {/* orbits in the middle */}
        <g className="q-orbits" transform="translate(800 450)">
          <circle r="330" fill="none" stroke="var(--th-line)" strokeWidth="1" strokeDasharray="3 7" />
          <circle r="245" fill="none" stroke="var(--th-line)" strokeWidth="1.1" />
          <circle r="155" fill="none" stroke="var(--th-accent-1)" strokeWidth="1" strokeOpacity="0.4" strokeDasharray="8 6" />
          {ticks.map((deg) => (
            <line
              key={deg}
              x1="0"
              y1="-245"
              x2="0"
              y2={deg % 30 === 0 ? "-233" : "-239"}
              stroke="var(--th-line)"
              strokeWidth={deg % 30 === 0 ? "1.4" : "0.8"}
              transform={`rotate(${deg})`}
            />
          ))}
          <g transform="rotate(-28)">
            <ellipse rx="290" ry="96" fill="none" stroke="var(--th-accent-1)" strokeWidth="1.25" strokeOpacity="0.5" />
            <circle cx="290" cy="0" r="4.5" fill="var(--th-accent-1)" />
          </g>
          <g transform="rotate(32)">
            <ellipse rx="290" ry="96" fill="none" stroke="var(--th-accent-2)" strokeWidth="1.25" strokeOpacity="0.45" />
            <circle cx="-290" cy="0" r="4.5" fill="var(--th-accent-2)" />
          </g>
          <g transform="rotate(88)">
            <ellipse rx="260" ry="72" fill="none" stroke="var(--th-line)" strokeWidth="1" strokeDasharray="5 5" />
          </g>
          <line x1="-380" y1="0" x2="380" y2="0" stroke="var(--th-line)" strokeWidth="0.75" strokeDasharray="2 6" />
          <line x1="0" y1="-380" x2="0" y2="380" stroke="var(--th-line)" strokeWidth="0.75" strokeDasharray="2 6" />
        </g>
      </svg>
      <div className="bd-vignette" />
    </div>
  )
}

/* ── aurora: soft colour bands and waves ── */

function wavePath(yBase: number, amp1: number, amp2: number, phase: number): string {
  const pts: string[] = []
  const steps = 16
  for (let i = 0; i <= steps; i++) {
    const x = (i / steps) * 1600
    const t = (i / steps) * Math.PI * 2 + phase
    const y = yBase + Math.sin(t) * amp1 + Math.cos(t * 1.5 - phase * 0.6) * amp2
    pts.push(`${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`)
  }
  return pts.join(" ")
}

function Aurora() {
  const uid = useId().replace(/:/g, "")
  const waves = useMemo(
    () =>
      Array.from({ length: 9 }, (_, i) => ({
        d: wavePath(450 + (i - 4) * 26, 75 + i * 11, 38 - i * 3, i * 0.42),
        accent: i % 2 === 0,
        opacity: 0.22 + (4 - Math.abs(i - 4)) * 0.08,
      })),
    [],
  )
  return (
    <div className="bd-aurora">
      <span className="bd-blob bd-blob-1" />
      <span className="bd-blob bd-blob-2" />
      <span className="bd-blob bd-blob-3" />
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden>
        <defs>
          <linearGradient id={`${uid}-au-wave-1`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--th-accent-1)" stopOpacity="0" />
            <stop offset="25%" stopColor="var(--th-accent-1)" stopOpacity="0.85" />
            <stop offset="75%" stopColor="var(--th-accent-2)" stopOpacity="0.85" />
            <stop offset="100%" stopColor="var(--th-accent-2)" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`${uid}-au-wave-2`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--th-accent-2)" stopOpacity="0" />
            <stop offset="30%" stopColor="var(--th-accent-2)" stopOpacity="0.7" />
            <stop offset="70%" stopColor="var(--th-accent-1)" stopOpacity="0.7" />
            <stop offset="100%" stopColor="var(--th-accent-1)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {/* ruler lines */}
        <g stroke="var(--th-line)" strokeWidth="0.65" strokeOpacity="0.4">
          {[200, 400, 600, 800, 1000, 1200, 1400].map((x) => (
            <line key={x} x1={x} y1="120" x2={x} y2="780" strokeDasharray="2 8" />
          ))}
        </g>
        <g className="au-waves" fill="none">
          {waves.map((w, i) => (
            <path
              key={i}
              d={w.d}
              stroke={w.accent ? `url(#${uid}-au-wave-1)` : `url(#${uid}-au-wave-2)`}
              strokeWidth={i === 4 ? "2" : "1.25"}
              strokeOpacity={w.opacity}
            />
          ))}
        </g>
      </svg>
      <div className="bd-vignette" />
    </div>
  )
}

/* ── girih: star pattern and astrolabe ── */

const C = 40
const R = 27
function starPoints(cx: number, cy: number, r: number, rot = 0): string {
  const inner = r * 0.62
  return Array.from({ length: 16 }, (_, i) => {
    const a = ((i * 22.5 + rot) * Math.PI) / 180
    const rr = i % 2 ? inner : r
    return `${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`
  }).join(" ")
}
function octagon(cx: number, cy: number, r: number): string {
  return Array.from({ length: 8 }, (_, i) => {
    const a = ((i * 45 + 22.5) * Math.PI) / 180
    return `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`
  }).join(" ")
}
function lozenge(cx: number, cy: number, w: number, h: number): string {
  return `${cx - w},${cy} ${cx},${cy - h} ${cx + w},${cy} ${cx},${cy + h}`
}

function Girih() {
  const uid = useId().replace(/:/g, "")
  const corners: [number, number][] = [
    [0, 0],
    [80, 0],
    [0, 80],
    [80, 80],
  ]
  const edges: [number, number, boolean][] = [
    [0, C, true],
    [80, C, true],
    [C, 0, false],
    [C, 80, false],
  ]
  return (
    <div className="bd-girih">
      <div className="bd-girih-wash" />
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" className="bd-girih-svg" aria-hidden>
        <defs>
          <pattern id={`${uid}-bd-girih-p`} width="80" height="80" patternUnits="userSpaceOnUse" patternTransform="scale(1.3)">
            {[[C, C] as [number, number], ...corners].map(([x, y], i) => (
              <g key={i}>
                <polygon className="g-star" points={starPoints(x, y, R)} />
                <polygon className="g-oct" points={octagon(x, y, R * 0.42)} />
                <circle className="g-dot" cx={x} cy={y} r={2} />
              </g>
            ))}
            {edges.map(([x, y, horiz], i) => (
              <polygon key={i} className="g-loz" points={horiz ? lozenge(x, y, 9, 13) : lozenge(x, y, 13, 9)} />
            ))}
          </pattern>
        </defs>
        <rect width="1600" height="900" fill={`url(#${uid}-bd-girih-p)`} />

        {/* astrolabe in the middle */}
        <g className="g-astrolabe" transform="translate(800 450)" fill="none">
          <circle r="340" stroke="var(--gi-line)" strokeWidth="1.6" />
          <circle r="318" stroke="var(--gi-line)" strokeWidth="1" strokeDasharray="4 6" />
          <circle r="240" stroke="var(--gi-line)" strokeWidth="1.2" />
          <circle r="150" stroke="var(--gi-line)" strokeWidth="1.1" />
          {/* off-centre ring */}
          <circle cx="0" cy="-58" r="222" stroke="var(--th-accent-2)" strokeWidth="1.5" strokeOpacity="0.65" />
          <circle cx="0" cy="58" r="180" stroke="var(--th-accent-1)" strokeWidth="1.1" strokeOpacity="0.5" strokeDasharray="6 6" />
          {Array.from({ length: 12 }, (_, i) => (
            <line
              key={i}
              x1="-340"
              y1="0"
              x2="340"
              y2="0"
              stroke="var(--gi-line)"
              strokeWidth={i % 3 === 0 ? "1.2" : "0.7"}
              transform={`rotate(${i * 15})`}
            />
          ))}
        </g>
      </svg>
      <div className="bd-girih-calm" />
    </div>
  )
}

/* ── helix: hexagon grid and double helix ── */

function Helix() {
  const uid = useId().replace(/:/g, "")
  const { strandA, strandB, rungs } = useMemo(() => {
    const a: string[] = []
    const b: string[] = []
    const r: { x: number; y1: number; y2: number }[] = []
    const steps = 32
    for (let i = 0; i <= steps; i++) {
      const x = (i / steps) * 1600
      const angle = (i / steps) * Math.PI * 3.2 + 0.4
      const yCenter = 450 - (x - 800) * 0.16
      const y1 = yCenter + Math.sin(angle) * 115
      const y2 = yCenter - Math.sin(angle) * 115
      a.push(`${i === 0 ? "M" : "L"}${x.toFixed(1)},${y1.toFixed(1)}`)
      b.push(`${i === 0 ? "M" : "L"}${x.toFixed(1)},${y2.toFixed(1)}`)
      if (i % 2 === 1) r.push({ x, y1, y2 })
    }
    return { strandA: a.join(" "), strandB: b.join(" "), rungs: r }
  }, [])

  return (
    <div className="bd-helix">
      <div className="bd-quantum-glow" />
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden>
        <defs>
          {/* hexagon grid */}
          <pattern id={`${uid}-hx-hex`} width="92.38" height="160" patternUnits="userSpaceOnUse" patternTransform="scale(0.95)">
            <path
              d="M46.19 0 L92.38 26.67 L92.38 80 L46.19 106.67 L0 80 L0 26.67 Z M46.19 106.67 L46.19 160 M0 80 L-46.19 106.67 M92.38 80 L138.57 106.67"
              fill="none"
              stroke="var(--th-line)"
              strokeWidth="0.9"
              strokeOpacity="0.5"
            />
            <circle cx="46.19" cy="0" r="2.2" fill="var(--th-line)" />
            <circle cx="92.38" cy="26.67" r="2.2" fill="var(--th-line)" />
            <circle cx="92.38" cy="80" r="2.2" fill="var(--th-line)" />
            <circle cx="46.19" cy="106.67" r="2.2" fill="var(--th-line)" />
            <circle cx="0" cy="80" r="2.2" fill="var(--th-line)" />
            <circle cx="0" cy="26.67" r="2.2" fill="var(--th-line)" />
          </pattern>
        </defs>

        <rect width="1600" height="900" fill={`url(#${uid}-hx-hex)`} />

        {/* Base-pair rungs */}
        <g stroke="var(--th-line)" strokeWidth="1.2">
          {rungs.map((rg, i) => (
            <g key={i}>
              <line x1={rg.x} y1={rg.y1} x2={rg.x} y2={rg.y2} strokeDasharray="3 4" />
              <circle cx={rg.x} cy={rg.y1} r="4.2" fill="var(--th-accent-1)" />
              <circle cx={rg.x} cy={rg.y2} r="4.2" fill="var(--th-accent-2)" />
            </g>
          ))}
        </g>

        {/* helix strands */}
        <path d={strandA} fill="none" stroke="var(--th-accent-1)" strokeWidth="2.2" strokeOpacity="0.7" />
        <path d={strandB} fill="none" stroke="var(--th-accent-2)" strokeWidth="2.2" strokeOpacity="0.65" />
      </svg>
      <div className="bd-vignette" />
    </div>
  )
}

/* ── cosmos: night sky ── */

// Ursa Major (Big Dipper) coordinates with Mizar & Alcor
const URSA_MAJOR: { x: number; y: number; r: number; name?: string; highlight?: boolean }[] = [
  { x: 1180, y: 230, r: 4.5, name: "Dubhe" },
  { x: 1145, y: 315, r: 4.0, name: "Merak" },
  { x: 995, y: 335, r: 3.8, name: "Phecda" },
  { x: 985, y: 255, r: 3.5, name: "Megrez" },
  { x: 855, y: 225, r: 4.2, name: "Alioth" },
  { x: 735, y: 195, r: 4.6, name: "Mizar" },
  { x: 716, y: 181, r: 3.2, name: "Alcor", highlight: true },
  { x: 590, y: 245, r: 4.4, name: "Alkaid" },
]

const URSA_LINES: [number, number][] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
  [3, 4],
  [4, 5],
  [5, 7],
]

function Cosmos() {
  const stars = useMemo(() => {
    const r = seeded(42)
    return Array.from({ length: 85 }, () => ({
      x: r() * 1600,
      y: r() * 900,
      s: 0.7 + r() * 1.7,
      a: 0.25 + r() * 0.65,
    }))
  }, [])

  return (
    <div className="bd-cosmos">
      <div className="bd-quantum-glow" />
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden>
        {/* stars */}
        <g fill="var(--th-node)">
          {stars.map((s, i) => (
            <circle key={i} cx={s.x} cy={s.y} r={s.s} fillOpacity={s.a} />
          ))}
        </g>

        {/* sky chart grid */}
        <g transform="translate(1320 110)" fill="none" stroke="var(--th-line)">
          {[160, 320, 480, 680, 900, 1150].map((r) => (
            <circle key={r} r={r} strokeWidth="0.8" strokeDasharray={r % 320 === 0 ? undefined : "4 8"} strokeOpacity="0.55" />
          ))}
          {Array.from({ length: 18 }, (_, i) => (
            <line
              key={i}
              x1="0"
              y1="0"
              x2="-1400"
              y2="0"
              strokeWidth="0.65"
              strokeOpacity="0.4"
              transform={`rotate(${i * 10 - 30})`}
            />
          ))}
        </g>

        {/* orbit arc */}
        <ellipse
          cx="800"
          cy="560"
          rx="680"
          ry="240"
          transform="rotate(-14 800 560)"
          fill="none"
          stroke="var(--th-accent-2)"
          strokeWidth="1.2"
          strokeOpacity="0.45"
          strokeDasharray="8 6"
        />

        {/* Big Dipper */}
        <g>
          {URSA_LINES.map(([a, b], i) => (
            <line
              key={i}
              x1={URSA_MAJOR[a].x}
              y1={URSA_MAJOR[a].y}
              x2={URSA_MAJOR[b].x}
              y2={URSA_MAJOR[b].y}
              stroke="var(--th-accent-1)"
              strokeWidth="1.35"
              strokeOpacity="0.65"
            />
          ))}
          {URSA_MAJOR.map((st, i) => (
            <g key={i}>
              {st.highlight && (
                <>
                  <circle cx={st.x} cy={st.y} r="24" fill="none" stroke="var(--th-accent-2)" strokeWidth="1.2" strokeDasharray="3 3" />
                  <circle cx={st.x} cy={st.y} r="13" fill="var(--th-accent-2)" fillOpacity="0.18" />
                </>
              )}
              <circle cx={st.x} cy={st.y} r={st.r * 2.2} fill="var(--th-accent-1)" fillOpacity="0.18" />
              <circle cx={st.x} cy={st.y} r={st.r} fill={st.highlight ? "var(--th-accent-2)" : "var(--th-node)"} />
            </g>
          ))}
        </g>
      </svg>
      <div className="bd-vignette" />
    </div>
  )
}

/* ── plain: faint grid ── */

function Plain() {
  const uid = useId().replace(/:/g, "")
  return (
    <div className="bd-plain">
      <svg width="100%" height="100%" aria-hidden>
        <defs>
          <pattern id={`${uid}-pl-dots`} width="28" height="28" patternUnits="userSpaceOnUse">
            <circle cx="14" cy="14" r="1" fill="var(--th-line)" fillOpacity="0.55" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${uid}-pl-dots)`} />
      </svg>
      <div className="bd-vignette" />
    </div>
  )
}

/* ── list shown in Settings ── */

export const BACKGROUNDS: {
  id: BackgroundId
  titleKey: `backdrop.${BackgroundId}.title`
  hintKey: `backdrop.${BackgroundId}.hint`
  swatches: [string, string, string]
}[] = [
  {
    id: "jade",
    titleKey: "backdrop.jade.title",
    hintKey: "backdrop.jade.hint",
    swatches: ["#04686c", "#d38e22", "#1b1f20"],
  },
  {
    id: "aurora",
    titleKey: "backdrop.aurora.title",
    hintKey: "backdrop.aurora.hint",
    swatches: ["#4285f4", "#a855f7", "#1e2436"],
  },
  {
    id: "girih",
    titleKey: "backdrop.girih.title",
    hintKey: "backdrop.girih.hint",
    swatches: ["#d97757", "#d4a359", "#282622"],
  },
  {
    id: "quantum",
    titleKey: "backdrop.quantum.title",
    hintKey: "backdrop.quantum.hint",
    swatches: ["#06b6d4", "#3b82f6", "#1b2434"],
  },
  {
    id: "helix",
    titleKey: "backdrop.helix.title",
    hintKey: "backdrop.helix.hint",
    swatches: ["#10b981", "#14b8a6", "#1a2824"],
  },
  {
    id: "cosmos",
    titleKey: "backdrop.cosmos.title",
    hintKey: "backdrop.cosmos.hint",
    swatches: ["#8b5cf6", "#f59e0b", "#221f33"],
  },
  {
    id: "plain",
    titleKey: "backdrop.plain.title",
    hintKey: "backdrop.plain.hint",
    swatches: ["#3b82f6", "#71717a", "#242429"],
  },
]

export function BackdropArt({ id }: { id: BackgroundId }) {
  const norm = normalizeBackdropId(id)
  if (norm === "jade") return <Jade />
  if (norm === "quantum") return <Quantum />
  if (norm === "girih") return <Girih />
  if (norm === "helix") return <Helix />
  if (norm === "cosmos") return <Cosmos />
  if (norm === "plain") return <Plain />
  if (norm === "aurora") return <Aurora />
  return <Jade />
}

export function Backdrop() {
  const rawId = useApp((s) => s.settings.background)
  const id = normalizeBackdropId(rawId)
  const motion = useApp((s) => s.settings.backgroundMotion)
  const [inactive, setInactive] = useState(() => document.hidden)

  useEffect(() => {
    const sync = () => setInactive(document.hidden || !document.hasFocus())
    document.addEventListener("visibilitychange", sync)
    window.addEventListener("blur", sync)
    window.addEventListener("focus", sync)
    return () => {
      document.removeEventListener("visibilitychange", sync)
      window.removeEventListener("blur", sync)
      window.removeEventListener("focus", sync)
    }
  }, [])

  useEffect(() => {
    document.documentElement.dataset.backdrop = id
  }, [id])

  return (
    <div className={cn("backdrop", (!motion || inactive) && "backdrop-still")} aria-hidden>
      <BackdropArt id={id} />
    </div>
  )
}
