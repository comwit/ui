/**
 * Glass optics: traces light through a rounded slab of glass and bakes the result into two small textures.
 *
 * The solid (rounded extrusion with a domed crown), the sphere-marched refraction with one internal bounce, the
 * reflected softbox, the Fresnel term and the natural thickness are ported from glass.frag and element.ts of
 * liquid-glass (https://github.com/MuhammadaliMS/liquid-glass, commit 32cd7f8).
 * MIT License, Copyright (c) 2026 zerowing. The full notice is in core/LICENSE-liquid-glass.
 *
 * The original shades a canvas every frame because it draws its own backdrop. Here the backdrop is the live page,
 * which only CSS can sample, so the trace runs once per size and the browser applies it:
 * - displacement: where each pixel looks on the page behind, for an SVG feDisplacementMap (Chromium).
 * - shine: reflections, rim light and rim shade as a transparent image, for every browser.
 *
 * The slab is symmetric, so one quadrant is traced and mirrored. Only the light breaks the symmetry.
 */

export type GlassLensShape = 'pill' | 'circle' | 'panel'

export interface GlassProfile {
  /** Corner radius in px. */
  radius: number
  /** Half the thickness in px. */
  depth: number
  /** Radius of the rounded edge in px. */
  rounding: number
  /** How far the face crowns outward in px. */
  dome: number
  /** Index of refraction: 1.33 water, 1.38 default, 1.5 window glass. */
  ior: number
  /** Distance from the glass to the page behind, in px. Larger bends further. */
  gap: number
}

export interface GlassOptics {
  width: number
  height: number
  /** RGBA displacement map: R = x, G = y, 128 = no shift. */
  displacement: Uint8ClampedArray<ArrayBuffer>
  /** RGBA image of the light on the glass, straight alpha. */
  shine: Uint8ClampedArray<ArrayBuffer>
  /** feDisplacementMap scale in CSS px. */
  scale: number
}

type Vec3 = [number, number, number]

/** Longest texture side. Panels are upsampled; their rim is wide enough to stay smooth. */
const MAX_SIDE = 384
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

/** The natural slab for a size: thick small parts, thin large ones, so text panels keep a narrow rim. */
export function glassProfile(
  width: number,
  height: number,
  shape: GlassLensShape,
  radius?: number
): GlassProfile {
  const half = Math.min(width, height) / 2
  const depth = Math.min(
    shape === 'panel' ? 16 : 44,
    Math.max(half * 0.36, Math.min(half * 0.7, 14))
  )
  return {
    radius: clamp(radius ?? (shape === 'panel' ? 16 : half), 0, half),
    depth,
    rounding: Math.min(depth * 0.73, half * 0.9),
    // Flatter than the original's 0.48: page text behind a tab bar keeps its size, and the rim does the bending.
    dome: shape === 'panel' ? 0 : depth * 0.2,
    ior: 1.38,
    // The original looks at a backdrop 190px away. CSS can only sample the page under the glass itself, so the
    // gap follows the size: the rim still flips the page, and never reaches past the opposite edge.
    gap: shape === 'panel' ? 56 : clamp(half * 1.9, 24, 72),
  }
}

/** Signed distance to the slab and its gradient at p, for a box of the given half size. */
function solid(p: Vec3, hw: number, hh: number, g: GlassProfile, out: Float64Array) {
  const ax = Math.abs(p[0])
  const ay = Math.abs(p[1])
  const qx = ax - hw + g.radius
  const qy = ay - hh + g.radius
  const ox = Math.max(qx, 0)
  const oy = Math.max(qy, 0)
  const corner = Math.hypot(ox, oy)
  const edge = Math.min(Math.max(qx, qy), 0) + corner - g.radius
  let nx: number
  let ny: number
  if (corner > 1e-6) {
    nx = ox / corner
    ny = oy / corner
  } else if (qx > qy) {
    nx = 1
    ny = 0
  } else {
    nx = 0
    ny = 1
  }
  nx *= p[0] < 0 ? -1 : 1
  ny *= p[1] < 0 ? -1 : 1

  const rx = Math.max(hw, 20)
  const ry = Math.max(hh, 20)
  const dome = g.dome === 0 ? 0 : g.dome * Math.exp(-1.5 * ((p[0] / rx) ** 2 + (p[1] / ry) ** 2))
  const kx = edge + g.rounding
  const ky = Math.abs(p[2]) - g.depth - dome + g.rounding
  const outX = Math.max(kx, 0)
  const outY = Math.max(ky, 0)
  const length = Math.hypot(outX, outY)
  let wx: number
  let wy: number
  if (length > 1e-4) {
    wx = outX / length
    wy = outY / length
  } else if (kx > ky) {
    wx = 1
    wy = 0
  } else {
    wx = 0
    wy = 1
  }
  out[0] = Math.min(Math.max(kx, ky), 0) + length - g.rounding
  out[1] = wx * nx + (wy * 3 * dome * p[0]) / (rx * rx)
  out[2] = wx * ny + (wy * 3 * dome * p[1]) / (ry * ry)
  out[3] = wy * (p[2] < 0 ? -1 : 1)
}

function normalize(x: number, y: number, z: number): Vec3 {
  const length = Math.hypot(x, y, z) || 1
  return [x / length, y / length, z / length]
}
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** GLSL refract(): null on total internal reflection. */
function refract(i: Vec3, n: Vec3, eta: number): Vec3 | null {
  const d = dot(n, i)
  const k = 1 - eta * eta * (1 - d * d)
  if (k < 0) return null
  const t = eta * d + Math.sqrt(k)
  return [eta * i[0] - t * n[0], eta * i[1] - t * n[1], eta * i[2] - t * n[2]]
}
function reflect(i: Vec3, n: Vec3): Vec3 {
  const d = 2 * dot(n, i)
  return [i[0] - d * n[0], i[1] - d * n[1], i[2] - d * n[2]]
}

export interface GlassTrace {
  /** Shift in px from this pixel to the point of the page seen through it. */
  dx: number
  dy: number
  /** Surface normal where the eye meets the glass. */
  normal: Vec3
}

const VIEW: Vec3 = [0, 0, -1]

/**
 * Follow one ray from the eye through the slab to the page. Coordinates are px from the centre. The eye is head-on
 * at every point, as a page is read, so a flat face bends nothing and text in the middle of a panel stays put.
 */
export function traceGlass(
  x: number,
  y: number,
  hw: number,
  hh: number,
  g: GlassProfile
): GlassTrace | null {
  const field = new Float64Array(4)
  const point: Vec3 = [0, 0, 0]
  const march = (from: Vec3, dir: Vec3, start: number, limit: number, side: 1 | -1) => {
    let travel = start
    for (let i = 0; i < 56; i += 1) {
      point[0] = from[0] + dir[0] * travel
      point[1] = from[1] + dir[1] * travel
      point[2] = from[2] + dir[2] * travel
      solid(point, hw, hh, g, field)
      const distance = field[0]! * side
      if (distance < 0.12 && (side === 1 || i > 1)) return travel
      travel += Math.max(side === 1 ? 0.06 : 0.1, distance * 0.74)
      if (travel > limit) return side === 1 ? -1 : travel
    }
    return side === 1 ? -1 : travel
  }

  // A flat face seen head-on: straight through.
  const edge = Math.max(
    Math.abs(x) - hw + g.rounding,
    Math.abs(y) - hh + g.rounding,
    Math.hypot(
      Math.max(Math.abs(x) - hw + Math.max(g.radius, g.rounding), 0),
      Math.max(Math.abs(y) - hh + Math.max(g.radius, g.rounding), 0)
    ) -
      Math.max(g.radius, g.rounding) +
      g.rounding
  )
  if (g.dome === 0 && edge < -0.5) return { dx: 0, dy: 0, normal: [0, 0, 1] }

  const top = g.depth + g.dome + 2
  if (march([x, y, top], VIEW, 0, 2 * top, 1) < 0) return null
  const normal = normalize(field[1]!, field[2]!, field[3]!)
  let inside = refract(VIEW, normal, 1 / g.ior)!
  const limit = 4 * (hw + hh) + 2 * g.depth
  march([...point], inside, 0.6, limit, -1)
  let rear = normalize(field[1]!, field[2]!, field[3]!)
  let out = refract(inside, [-rear[0], -rear[1], -rear[2]], g.ior)
  // Light that cannot leave bounces once inside, instead of leaving a dark band.
  if (!out) {
    inside = reflect(inside, rear)
    march([...point], inside, 0.6, limit, -1)
    rear = normalize(field[1]!, field[2]!, field[3]!)
    out = refract(inside, [-rear[0], -rear[1], -rear[2]], g.ior) ?? reflect(inside, rear)
  }
  // Light leaving sideways or upward never reaches the page: look as far as the gap allows.
  const reach = (g.gap + point[2] + g.depth) / Math.max(0.35, -out[2])
  return { dx: point[0] + out[0] * reach - x, dy: point[1] + out[1] * reach - y, normal }
}

/** Softbox above the left shoulder, a narrow fill on the right, and a fainter bounce from below. */
function environment(d: Vec3, flat: boolean) {
  const softbox = Math.exp(-(((d[0] + 0.42) / 0.3) ** 2) - ((d[1] + 0.58) / 0.34) ** 4)
  // On a text panel the fill would draw a second line inside the rim.
  if (flat) return softbox * 0.8
  const fill = Math.exp(-(((d[0] - 0.7) / 0.16) ** 2) - (d[1] / 0.55) ** 4)
  const bounce = Math.exp(-(((d[0] - 0.42) / 0.3) ** 2) - ((d[1] - 0.58) / 0.3) ** 4)
  return softbox * 1.65 + fill * 0.32 + bounce * 0.9
}

/** The bright line where the edge turns toward the light, and a fainter one where it leaves on the far side. */
function rimLight(nx: number, ny: number, facing: number) {
  const tilt = Math.hypot(nx, ny)
  if (tilt < 1e-3) return 0
  const toward = (nx * -0.55 + ny * -0.835) / tilt
  const amount = toward > 0 ? toward ** 2 : 0.62 * toward ** 2
  return amount * clamp((1 - facing - 0.12) * 2.4, 0, 1) * 0.85
}

/** Keep a sample on the page area the filter can read: the box of the glass itself, minus a pixel. */
function keepInside(target: number, half: number) {
  const limit = half - 1
  const size = Math.abs(target)
  if (size <= limit * 0.8) return target
  const over = (size - limit * 0.8) / (limit * 0.2)
  return Math.sign(target) * limit * (0.8 + 0.2 * (over / (1 + over)))
}

/**
 * Longest shift in px. The map has 8 bits per axis, so a shorter range means finer steps; the few rays at the very
 * edge that travel further are eased down to it.
 */
const MAX_SHIFT = 44
const ease = (shift: number) => MAX_SHIFT * Math.tanh(shift / MAX_SHIFT)

/** Trace the whole slab. Cost grows with the texture, not the element: at most 384px on the long side. */
export function traceOptics(width: number, height: number, profile: GlassProfile): GlassOptics {
  const ratio = Math.min(1, MAX_SIDE / Math.max(width, height))
  // Even sizes keep the mirrored halves identical.
  const w = Math.max(2, Math.ceil((width * ratio) / 2) * 2)
  const h = Math.max(2, Math.ceil((height * ratio) / 2) * 2)
  const hw = width / 2
  const hh = height / 2
  const columns = w / 2
  const rows = h / 2
  const shifts = new Float32Array(columns * rows * 2)
  const shine = new Uint8ClampedArray(w * h * 4)
  const f0 = ((profile.ior - 1) / (profile.ior + 1)) ** 2
  let strongest = 1

  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      // The quadrant right of and below the centre.
      const x = ((column + 0.5) * hw) / columns
      const y = ((row + 0.5) * hh) / rows
      const trace = traceGlass(x, y, hw, hh, profile)
      const at = (row * columns + column) * 2
      if (!trace) continue
      const dx = keepInside(x + ease(trace.dx), hw) - x
      const dy = keepInside(y + ease(trace.dy), hh) - y
      shifts[at] = dx
      shifts[at + 1] = dy
      strongest = Math.max(strongest, Math.abs(dx), Math.abs(dy))

      const [nx, ny, nz] = trace.normal
      const facing = clamp(nz, 0, 1)
      const fresnel = f0 + (1 - f0) * (1 - facing) ** 5
      // Absorption through the slab and the grazing rim read as a thin shade that outlines the glass on white.
      const shade = clamp((1 - facing) ** 2 * 0.34, 0, 0.3)
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          const reflected = reflect(VIEW, [nx * sx, ny * sy, nz])
          const light = clamp(
            environment(reflected, profile.dome === 0) * (0.3 + fresnel * 1.5) +
              rimLight(nx * sx, ny * sy, facing),
            0,
            0.96
          )
          const alpha = light + shade * (1 - light)
          const px = sx < 0 ? columns - 1 - column : columns + column
          const py = sy < 0 ? rows - 1 - row : rows + row
          const index = (py * w + px) * 4
          const level = alpha > 0 ? (255 * light) / alpha : 0
          shine[index] = level * 0.97
          shine[index + 1] = level * 0.985
          shine[index + 2] = level
          shine[index + 3] = alpha * 255
        }
      }
    }
  }

  const displacement = new Uint8ClampedArray(w * h * 4)
  for (let py = 0; py < h; py += 1) {
    for (let px = 0; px < w; px += 1) {
      const sx = px < columns ? -1 : 1
      const sy = py < rows ? -1 : 1
      const column = sx < 0 ? columns - 1 - px : px - columns
      const row = sy < 0 ? rows - 1 - py : py - rows
      const at = (row * columns + column) * 2
      const index = (py * w + px) * 4
      displacement[index] = 128 + Math.round((127 * sx * shifts[at]!) / strongest)
      displacement[index + 1] = 128 + Math.round((127 * sy * shifts[at + 1]!) / strongest)
      displacement[index + 2] = 128
      displacement[index + 3] = 255
    }
  }
  return { width: w, height: h, displacement, shine, scale: (strongest * 2 * 255) / 254 }
}
