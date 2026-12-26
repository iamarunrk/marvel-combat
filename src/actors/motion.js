// RIFT | Procedural posing for a vertical, -Y limb bind. Units are metres and radians.
// Pose both fighters under the same parent at the same t before rendering.
// The caller owns the clock. progress is normalized. Optional actionTick is elapsed
// 60 Hz ticks (fractional is fine) for exact alignment with multi-hit attacks.
import { Euler, Matrix4, Quaternion, Vector3 } from 'three'

const { sin, cos, sqrt, acos, PI, abs, min, max } = Math
const clamp = (x) => max(0, min(1, x))
function ease(x) {
  x = clamp(x)
  return x * x * (3 - 2 * x)
}
const ramp = (p, a, b) => ease((p - a) / (b - a))
const pulse = (p, a, b, c, d) => ramp(p, a, b) * (1 - ramp(p, c, d))
const mix = (a, b, w) => a + (b - a) * w

// Stance depth, weight drop, shoulder turn, tempo, lead/rear wrist targets
// relative to shoulder centre, special release tick, total ticks.
const styles = {
  ronin: [0.4, 0.14, -0.72, 3.4, 0.14, -0.16, 0.62, -0.29, -0.31, 0.26, 9, 34],
  vanta: [0.28, 0.06, -0.48, 2.1, 0.29, 0.02, 0.55, -0.38, -0.12, 0.24, 12, 40],
  brass: [0.36, 0.11, -0.38, 3.1, 0.29, 0.02, 0.57, -0.36, 0.01, 0.36, 16, 46],
  jade: [0.32, 0.1, -0.87, 4.1, 0.13, 0.01, 0.66, -0.22, -0.07, 0.35, 7, 35],
  specter: [0.42, 0.15, -0.64, 2.8, 0.28, -0.22, 0.66, -0.49, -0.47, 0.0, 11, 39],
  volt: [0.4, 0.16, -0.58, 5.7, 0.15, -0.03, 0.48, -0.38, -0.35, 0.19, 8, 35],
  tide: [0.39, 0.12, -0.51, 2.5, 0.28, -0.09, 0.6, -0.33, -0.23, 0.23, 14, 43],
  cinder: [0.44, 0.17, -0.37, 2.9, 0.39, -0.28, 0.55, -0.46, -0.32, 0.26, 18, 48],
  orchid: [0.42, 0.11, -0.98, 3.3, 0.09, -0.14, 0.79, -0.42, -0.2, 0.07, 10, 45],
  gale: [0.33, 0.1, -0.74, 4.3, 0.26, 0.03, 0.59, -0.44, -0.18, 0.19, 11, 38],
  regent: [0.32, 0.08, -0.44, 2.3, 0.24, -0.14, 0.53, -0.4, -0.5, 0.04, 13, 41],
  zero: [0.44, 0.17, -0.82, 3.7, 0.12, -0.08, 0.6, -0.21, -0.25, 0.27, 10, 39],
}

// Portraits are composed directly in camera space, then reflected for slot two.
// Shoulder yaw, forward pitch, bank, gaze, chin, head tilt, far and near wrists.
const portraits = {
  ronin: [0.74, 0.22, -0.14, 0.48, 0.14, -0.11, 0.46, -0.47, -0.07, -0.19, -0.12, 0.55],
  vanta: [0.3, 0.06, 0.09, 0.28, 0.1, 0.1, 0.46, 0.23, 0.35, -0.54, -0.13, 0.46],
  brass: [0.55, 0.15, -0.08, 0.3, 0.07, -0.09, 0.48, -0.14, 0.25, -0.33, 0.02, 0.56],
  jade: [0.76, 0.03, 0.11, 0.38, -0.03, 0.08, 0.5, -0.29, 0.1, 0.12, -0.06, 0.43],
  specter: [0.44, 0.28, 0.17, 0.3, 0.11, 0.19, 0.55, -0.5, 0.03, -0.49, 0.17, 0.35],
  volt: [0.67, 0.34, -0.2, 0.47, 0.01, -0.12, 0.57, -0.36, -0.33, -0.11, 0.02, 0.49],
  tide: [0.37, 0.05, -0.08, 0.38, -0.08, -0.1, 0.53, -0.42, 0.16, 0.09, -0.21, 0.41],
  cinder: [0.29, 0.26, 0.12, 0.26, 0.16, 0.07, 0.6, -0.32, 0.18, -0.51, -0.43, 0.35],
  orchid: [0.93, 0.03, -0.12, 0.45, -0.05, -0.16, 0.35, -0.4, -0.21, -0.29, 0.12, 0.43],
  gale: [0.53, 0.12, 0.18, 0.32, -0.04, 0.13, 0.63, 0.05, 0.18, -0.4, -0.42, 0.28],
  regent: [0.23, -0.04, 0.02, 0.28, -0.14, 0.03, 0.42, -0.55, 0.05, -0.06, -0.22, 0.39],
  zero: [0.82, 0.24, 0.13, 0.47, 0.15, 0.14, 0.52, -0.22, -0.08, -0.34, 0.07, 0.54],
}

function wrists(p, w, x, y, z, u, v, r) {
  p.ax = mix(p.ax, x, w)
  p.ay = mix(p.ay, y, w)
  p.az = mix(p.az, z, w)
  p.bx = mix(p.bx, u, w)
  p.by = mix(p.by, v, w)
  p.bz = mix(p.bz, r, w)
}

function portrait(p, id, w, b) {
  const a = portraits[id] || portraits.ronin
  p.turn = mix(p.turn, a[0], w)
  p.lean = mix(p.lean, a[1] + 0.012 * b, w)
  p.bank = mix(p.bank, a[2], w)
  p.gaze = mix(p.gaze, a[3] + 0.022 * b, w)
  p.chin = mix(p.chin, a[4] - 0.018 * b, w)
  p.tilt = mix(p.tilt, a[5], w)
  p.pelvis = mix(p.pelvis, 0.32, w)
  p.drop = mix(p.drop, 0.043 - 0.009 * b, w)
  p.lx = mix(p.lx, 0.29, w)
  p.lz = mix(p.lz, -0.18, w)
  p.rx = mix(p.rx, -0.28, w)
  p.rz = mix(p.rz, 0.21, w)
  p.lt = mix(p.lt, 0.69, w)
  p.rt = mix(p.rt, 0.04, w)
  wrists(p, w, a[6], a[7] + 0.018 * b, a[8], a[9], a[10] - 0.011 * b, a[11])
}

// Rhythm shared by combinations. The weight loads first, the shoulder leads
// the strike and the fist comes home on a slower curve.
function attack(p, s, n, release, distance) {
  const { id, action: move } = s
  const ult = move === 'super'
  const power = ult || move === 'special'
  const kick = move === 'kick' || (power && id === 'jade')
  const light = move === 'light'
  const multi = ult || (power && (id === 'jade' || id === 'orchid'))
  const count = ult || (power && id === 'orchid') ? 3 : multi ? 2 : 1
  const gap = ult || id === 'jade' ? 7 : 5
  const end = release + gap * (count - 1)
  const k = max(0, min(count - 1, Math.floor((n - release) / gap + 0.5)))
  const d = n - release - k * gap
  // Three active ticks per melee pulse. The simulation reports contact at
  // the front of the hurt volume, 28 cm inside the opposing root spacing.
  const air = s.aerial && s.y > 0
  const low = s.low && move === 'kick'
  const height = low ? 0.35 : ult ? 1 : air ? 0.44 : 1.12
  const range = light ? 0.91 : id === 'brass' && power ? 1.67 : 1.38
  // Airborne bodies can overlap horizontally.
  const reach = max(air ? -0.27 : 0.44, min(ult && distance !== Infinity ? range + 0.61 : range, distance - 0.28))
  const extension = max(0, reach - range)
  const long = ramp(reach, 0.44, range)
  const short = 1 - ramp(reach, 0.52, 1.14)
  const load = pulse(n, -1, release * 0.58, release * 0.63, release + 0.3)
  const drive = pulse(n, release * 0.55, release - 0.55, end + 2, end + (light ? 10 : 16))
  const snap = pulse(d, light ? -3 : -4, 0, 2, light ? 8 : 13)
  const recall = pulse(n, end + 1, end + 5, end + 6, end + 14)
  // Smooth handoff at the midpoint between successive releases.
  const beat = n - release
  const chain = multi && beat >= 0 && n <= end
  const phase = chain ? beat % gap : 0
  const strike = chain ? 1 - 0.79 * pulse(phase, 1.7, gap * 0.58, gap * 0.63, gap) : snap
  const punch = multi ? max(strike, drive * 0.39) : strike
  const force = ult ? 1.2 : 1
  p.z += -0.1 * load + (light ? 0.08 : 0.16) * drive
  p.drop += 0.085 * load + 0.032 * drive + 0.038 * recall
  p.lean += -0.09 * load + 0.23 * drive
  p.lz += (light ? 0.05 : 0.15) * pulse(n, 0, release, end + 4, end + 18)
  p.ly += 0.075 * sin(PI * clamp(n / release))
  p.ry += 0.066 * drive
  p.rp += 0.31 * drive
  p.chin -= 0.08 * drive
  if (kick) {
    // Plant the rear heel, chamber, extend, then fold before touching down.
    const up = pulse(n, 0, release * 0.68, end + 4, end + 14)
    const chamber = up * (1 - strike)
    // Pivot on the rear foot and push the hip through a long kick. At
    // clinch distance tuck the knee outboard so it clears the breastplate.
    p.drop = mix(p.drop, low ? 0.34 : 0.105, up)
    p.z = mix(p.z, -0.18 + (low || air ? 0.5 : 0.42) * long + extension, up)
    p.x -= 0.075 * up
    p.turn = mix(p.turn, -0.34, up)
    p.pelvis = mix(p.pelvis, -0.95, up)
    p.lean = mix(p.lean, low ? -0.13 : -0.36, up)
    p.bank += 0.13 * up
    p.chin += (low ? 0.2 : 0.07) * up
    p.ry = p.rp = 0
    p.rz = mix(p.rz, -0.24 + 0.36 * long + extension, up)
    p.rt -= 0.37 * up
    p.lx = mix(p.lx, 0.28, up)
    p.lx = mix(p.lx, 0.028 + 0.085 * short, strike)
    p.ly = mix(p.ly, low ? 0.22 : 0.61, up)
    p.ly = mix(p.ly, height - (low ? 0.02 : 0.085), strike)
    p.lz = mix(p.lz, p.z + 0.3, up)
    p.lz = mix(p.lz, reach - (id === 'brass' || id === 'cinder' ? 0.22 : 0.166), strike)
    p.lp = 0.38 * chamber - (low ? -0.09 : 0.24) * strike
    p.lt = mix(p.lt, -0.2, up)
    wrists(p, up, 0.52, -0.36, -0.16, -0.18, 0.05, 0.42)
    return
  }
  if (!power || id === 'ronin' || id === 'brass' || id === 'specter') {
    p.reach = reach
    p.height = height
    if (light || (id === 'specter' && power)) p.lead = strike
    else p.rear = strike
    // Compress a straight into a hook for close hits.
    p.z = mix(p.z, -0.13 + (light ? 0.11 : 0.36) * long, drive)
    p.rz += ((light ? 0.025 : 0.27) * long + extension) * drive
    p.z += extension * drive
    p.lean -= 0.23 * short * drive
    p.lz += (extension - 0.27 * short) * drive
    p.gaze -= 0.08 * drive
    if (air) {
      p.lean += 0.56 * drive
      p.drop += 0.22 * drive
      p.chin += 0.45 * drive
      p.z += (0.11 * long - 0.18 * (1 - ramp(reach, -0.28, 0.33))) * drive
    }
  }
  if (light) {
    p.turn = mix(p.turn, -0.5 - 0.24 * long, drive)
    p.pelvis -= 0.19 * drive
    p.bank -= 0.11 * snap
    wrists(p, load, 0.25, -0.1, 0.42, -0.22, -0.03, 0.37)
    wrists(p, punch, 0.16, -0.12, 0.36, -0.24, -0.13, 0.25)
    return
  }
  p.turn += -0.34 * load + 1.29 * drive
  if (!power) p.turn = mix(p.turn, 0.05 + 0.77 * long, drive)
  p.pelvis += -0.17 * load + 0.62 * drive
  p.bank += 0.14 * load + 0.13 * drive
  wrists(p, load, 0.16, 0.02, 0.5, -0.57, -0.26, -0.06)
  wrists(p, punch, 0.27, -0.19, 0.21, -0.06, -0.045, 1.1)
  if (!power) {
    p.bx = mix(p.bx, -0.5, punch)
    p.bz = mix(p.bz, 0.28, punch)
    p.by -= 0.08 * recall
    p.bx -= 0.14 * recall
    return
  }

  // Windups and releases are authored by silhouette, with extra lift for supers.
  p.drop += 0.052 * load * force
  p.bank += 0.09 * load
  p.lean += 0.08 * drive
  switch (id) {
    case 'ronin':
      p.turn += (0.25 - 0.57 * short) * drive - 0.21 * load
      wrists(p, load, 0.02, -0.12, 0.38, -0.32, 0.43, 0.04)
      wrists(p, punch, 0.46, -0.35, -0.16, 0.22, 0.04 - 0.37 * recall, 0.97)
      p.bx += 0.26 * recall
      p.bz -= short * punch * 0.49
      break
    case 'brass':
      p.drop -= 0.066 * strike
      p.z += 0.18 * long * drive
      p.turn = mix(p.turn, 0.18 + 0.84 * long, drive)
      wrists(p, load, 0.24, 0.09, 0.44, -0.58, -0.33, -0.22)
      p.by += 0.14 * strike
      p.bz -= short * punch * 0.5
      break
    case 'specter':
      p.turn = mix(p.turn, -0.54 - 0.43 * long, drive)
      p.pelvis -= 0.84 * drive
      p.lean += 0.15 * long * drive
      wrists(p, punch, 0.18, -0.03, 0.54, -0.57, -0.23, -0.66)
      break
    case 'cinder':
      p.drop += 0.195 * drive
      p.lean += 0.63 * drive
      p.turn -= 0.56 * drive
      wrists(p, load, 0.41, 0.47, 0.12, -0.48, 0.51, 0.12)
      wrists(p, punch, 0.32, -0.72, 0.12, -0.32, -0.72, 0.27)
      break
    case 'regent':
    case 'vanta':
      p.turn = mix(p.turn, id === 'regent' ? -0.7 : 0, drive)
      p.lean -= 0.26 * drive
      p.drop -= 0.11 * drive
      wrists(p, load, 0.1, -0.24, 0.38, -0.11, -0.21, 0.4)
      if (id === 'regent') wrists(p, punch, 0.93, 0.41, 0.37, -0.93, 0.35, -0.36)
      else wrists(p, punch, 0.24, 0.08, 0.72, -0.24, 0.08, 0.72)
      break
    case 'volt':
      p.lean += 0.24 * drive
      p.ax += 0.33 * punch
      p.az -= 0.68 * punch
      break
    case 'tide':
      p.drop += 0.16 * drive
      p.by -= 0.3 * punch
      p.ay += 0.29 * drive
      break
    case 'gale':
      wrists(p, load, 0.56, -0.29, 0.11, -0.4, -0.53, 0.07)
      wrists(p, punch, 0.75, 0.21, -0.2, -0.25, 0.53, 0.67)
      break
    case 'orchid':
      p.turn -= 1.97 * drive
      p.pelvis -= 0.82 * drive
      wrists(p, load, 0.19, 0.08, 0.4, -0.44, -0.26, 0.12)
      wrists(p, punch, 0.04, 0.12 - 0.1 * k, 1.05, -0.59, 0.13, -0.48)
      break
    case 'zero':
      p.bank -= 0.36 * drive
      wrists(p, load, -0.04, -0.11, 0.42, -0.32, 0.15, 0.23)
      wrists(p, punch, 0.61, -0.36, -0.35, -0.03, 0.04, 0.99)
  }
  // Cast through the projectile as it leaves the 43 cm launch plane.
  // For rising gusts the throwing arm follows the vortex upward.
  const level = launch[id]
  if (level) {
    const sweep = ramp(d, 0, 4)
    const aimed = id === 'orchid' ? 'lead' : 'rear'
    p[aimed] = strike
    p.reach = 0.48 + (id === 'volt' ? 0.21 : 0.12) + sweep * 0.34
    p.height = (ult ? min(1.32, level) : level) + (id === 'gale' ? sweep * 0.95 : 0)
    p.z -= 0.18 * drive
    if (id === 'gale' || id === 'tide') {
      p.drop += (id === 'gale' ? 0.19 : 0.1) * drive
      p.lean += (id === 'gale' ? 0.27 : 0.21) * drive
      p.turn = mix(p.turn, 0.17, drive)
    } else if (id === 'vanta') {
      p.lead = strike
      p.spread = 0.18
    } else if (id === 'volt') {
      p.lean -= 0.56 * drive
      p.turn = mix(p.turn, -0.06, drive)
      p.bank -= 0.24 * drive
    } else if (id === 'zero') {
      p.turn = mix(p.turn, 0.15, drive)
      p.bank += 0.22 * drive
    }
  }
  if (ult) {
    p.lean -= 0.15 * load
    p.chin -= 0.16 * load
    p.ay += 0.24 * load
    p.by += 0.16 * load
  }
}

// Secondary attacks share a 12-tick tell and three active melee frames.
// The simulation owns horizontal travel. Only the centre of mass and
// the contact point shift locally, including during a held impact frame.
function skill(p, id, n, distance) {
  const coil = pulse(n, 0, 6, 7, 12)
  const step = pulse(n, 5, 11, 16, 34)
  const hit = pulse(n, 8, 12, 14, 24)
  const follow = pulse(n, 14, 19, 20, 32)
  const recoil = pulse(n, 17, 24, 26, 39)
  const contact = max(0.44, distance - 0.28)
  // At point blank a shot connects on the launch plane, before its first advance.
  const close = 1 - ramp(distance, 0.85, 0.91)
  const lunge = id === 'brass' || id === 'volt' || id === 'zero'

  p.drop += 0.12 * coil + 0.065 * recoil
  p.z += (lunge ? 0.04 : -0.11) * coil + 0.07 * step - 0.06 * recoil
  p.turn -= 0.22 * coil
  p.lean += (lunge ? 0.37 : -0.06) * coil + 0.1 * step
  p.chin += 0.09 * coil
  p.gaze -= 0.1 * step
  p.lz += 0.09 * step
  p.ly += 0.075 * pulse(n, 2, 7, 7, 11)
  p.ry += 0.07 * step
  p.rp += 0.24 * step
  switch (id) {
    case 'ronin': // Crescent. Sweep from the hip and cut up past the shoulder.
      p.turn += 1.05 * step + 0.34 * follow
      p.pelvis += 0.47 * step
      p.drop += 0.14 * step - 0.19 * follow
      p.bank += 0.25 * coil - 0.18 * follow
      wrists(p, coil, 0.24, -0.08, 0.44, -0.54, -0.48, -0.17)
      wrists(p, step, 0.49, -0.36, -0.31, -0.34, -0.41, 0.34)
      wrists(p, follow, 0.51, -0.36, -0.27, 0.19, 0.55, 0.47)
      p.rear = hit
      p.height = 0.785 - 0.025 * close + 0.69 * follow
      p.reach = 0.595 - 0.165 * close + 0.27 * follow
      break
    case 'vanta': {
      // Gravity Well. Reach, clasp, then wrench the centre inward.
      const pull = pulse(n, 12, 18, 23, 36)
      p.turn += 0.38 * step - 0.51 * pull
      p.lean += 0.18 * hit - 0.34 * pull
      p.z -= 0.15 * pull
      p.drop -= 0.08 * step
      wrists(p, coil, 0.59, 0.31, 0.15, -0.57, 0.25, 0.18)
      wrists(p, step, 0.13, -0.19, 0.73, -0.16, -0.24, 0.66)
      wrists(p, pull, 0.21, 0.06, 0.43, -0.3, -0.18, 0.21)
      break
    }
    case 'brass': {
      // Shock Ram. Align the leading shoulder plate with the body check.
      const brace = pulse(n, 2, 10, 16, 32)
      p.turn = mix(p.turn, 0.89, brace)
      p.pelvis = mix(p.pelvis, 0.27, brace)
      p.bank *= 1 - brace
      p.lean = mix(p.lean, 0.78, brace)
      p.drop = mix(p.drop, 0.29, brace)
      p.z = mix(p.z, min(0.82, contact) - 0.65, brace)
      p.ry += 0.095 * brace
      p.rz -= 0.12 * brace
      p.lz -= 0.16 * brace
      p.chin -= 0.05 * brace
      wrists(p, brace, 0.35, -0.25, -0.74, -0.3, -0.36, 0.18)
      break
    }
    case 'jade': // Mantis Fan. Cross-body windup and a flat, open release.
      p.turn += 0.93 * coil - 0.32 * step
      p.lean -= 0.2 * step
      p.bank += 0.21 * step
      p.drop -= 0.07 * step
      wrists(p, coil, -0.11, -0.09, 0.34, -0.36, -0.34, 0.19)
      wrists(p, step, 0.22, 0.14, 0.63, -0.73, -0.07, -0.32)
      wrists(p, follow, 0.64, 0.11, 0.56, -0.54, -0.13, -0.48)
      p.lead = hit
      p.reach = 0.61 - 0.18 * close + 0.28 * follow
      p.height = 1.55
      break
    case 'specter': // Phase Rift. Rake a seam through the floor.
      p.drop += 0.29 * step
      p.turn += 0.77 * step
      p.lean += 0.51 * step
      p.z -= 0.14 * step
      p.lx += 0.15 * step
      p.bank -= 0.22 * step
      p.chin += 0.18 * step
      wrists(p, coil, 0.44, -0.31, 0.12, -0.38, 0.35, 0.34)
      wrists(p, step, 0.48, 0.09, -0.49, -0.27, -0.53, 0.41)
      p.rear = hit
      p.reach = 0.67 - 0.24 * close + 0.31 * follow
      p.height = 0.35
      break
    case 'volt': {
      // Aftershock. Fold the shin tight behind a rising knee.
      const tuck = pulse(n, 4, 12, 14, 22)
      const hip = min(1.02, contact) - 0.556
      p.z = mix(p.z, hip, tuck)
      p.drop = mix(p.drop, 0.1, tuck)
      p.x = mix(p.x, -0.08, tuck)
      p.turn += 0.84 * step
      p.pelvis = mix(p.pelvis, -0.4, tuck)
      p.lean = mix(p.lean, -0.19, tuck)
      p.lx = mix(p.lx, 0.02, tuck)
      p.ly = mix(p.ly, 0.57, tuck)
      p.lz = mix(p.lz, hip + 0.245, tuck)
      p.lp += 0.98 * tuck
      p.rz = mix(p.rz, hip - 0.24, tuck)
      p.rp += 0.5 * tuck
      p.ry += 0.11 * tuck
      wrists(p, coil, 0.36, -0.42, -0.25, -0.23, 0.03, 0.48)
      wrists(p, step, 0.55, -0.33, -0.32, -0.24, 0.05, 0.59)
      break
    }
    case 'tide': // Riptide. Cast with the front hand, haul back with both.
      p.turn -= 0.39 * hit
      p.z -= 0.15 * follow
      p.lean -= 0.35 * follow
      p.bank += 0.12 * step
      wrists(p, coil, 0.42, 0.11, 0.14, -0.25, -0.24, 0.36)
      wrists(p, step, 0.26, -0.25, 0.63, -0.3, -0.17, 0.28)
      wrists(p, follow, 0.14, -0.27, 0.33, -0.37, -0.37, 0.13)
      p.lead = hit
      p.reach = 0.63 - 0.2 * close + 0.17 * follow
      p.height = 1.13
      break
    case 'cinder': // Molten Shot. Scoop the core between both gauntlets.
      p.drop += 0.19 * coil + 0.095 * step
      p.turn = mix(p.turn, 0, step)
      p.lean += 0.35 * coil - 0.22 * recoil
      wrists(p, coil, 0.31, -0.55, 0.27, -0.33, -0.52, 0.21)
      wrists(p, step, 0.53, 0.11, 0.46, -0.59, 0.15, 0.37)
      p.lead = p.rear = hit
      p.spread = 0.25
      p.reach = 0.555 - 0.125 * close + 0.24 * follow
      p.height = 1 + 0.26 * follow
      break
    case 'orchid': // Briar Trap. A heel stamp triggers the distant thorns.
      p.ly += 0.45 * pulse(n, 1, 8, 9, 12)
      p.lp += 0.58 * coil * ramp(n, 1, 3)
      p.lz += 0.12 * step
      p.turn += 0.43 * step
      p.lean += 0.17 * hit
      p.drop += 0.19 * hit
      p.bank -= 0.23 * hit
      p.chin += 0.27 * hit
      wrists(p, coil, 0.37, 0.39, 0.19, -0.24, -0.14, 0.36)
      wrists(p, step, 0.19, -0.51, 0.63, -0.6, 0.19, -0.21)
      break
    case 'gale': {
      // Cyclone. Uncoil into an uppercut and keep rising past contact.
      const reach = min(1.52, contact)
      const drive = ramp(reach, 0.44, 1.52)
      p.drop += 0.21 * coil - 0.07 * follow
      p.z = mix(p.z, -0.13 + 0.57 * drive, step)
      p.rz += 0.44 * step * drive
      p.turn = mix(p.turn, 0.17 + 0.72 * drive, step)
      p.pelvis += 0.56 * step
      p.lean += 0.32 * coil + 0.11 * drive * hit - 0.43 * follow
      p.chin -= 0.4 * follow
      p.ry += 0.12 * follow
      p.rp += 0.38 * follow
      wrists(p, coil, 0.25, -0.01, 0.39, -0.41, -0.54, -0.15)
      wrists(p, step, 0.36, -0.3, -0.27, -0.47, -0.24, 0.43)
      wrists(p, follow, 0.52, -0.36, -0.33, -0.27, 0.67, 0.31)
      p.rear = hit
      p.height = 1.1 + 1.05 * follow
      p.reach = reach - 0.31 * follow
      break
    }
    case 'regent': // Solar Disc. Draw a halo down to shoulder height.
      p.turn += 0.85 * step
      p.drop -= 0.075 * coil
      p.lean -= 0.19 * step
      p.chin -= 0.21 * coil
      wrists(p, coil, 0.48, 0.59, 0.32, -0.44, 0.62, 0.22)
      wrists(p, step, 0.74, 0.025, -0.17, -0.29, -0.13, 0.56)
      p.rear = hit
      p.height = 1.18
      p.reach = 0.64 - 0.21 * close + 0.32 * follow
      break
    case 'zero': {
      // Frost Step. Slide low, trailing one hand on the ice.
      const reach = min(0.98, contact)
      const crouch = pulse(n, 1, 10, 18, 36)
      p.drop = mix(p.drop, 0.55, crouch)
      p.z = mix(p.z, reach - 0.8, crouch)
      p.lean = mix(p.lean, 0.37, crouch)
      p.turn = mix(p.turn, -0.77, crouch)
      p.bank -= 0.26 * crouch
      p.chin += 0.12 * crouch
      p.lz = mix(p.lz, reach - 0.17, crouch)
      p.lx = mix(p.lx, 0.055, crouch)
      p.ly = mix(p.ly, 0.27, hit)
      p.lp = -0.18 * hit
      p.rz = mix(p.rz, reach - 1.21, crouch)
      p.rx -= 0.17 * crouch
      p.rt -= 0.36 * crouch
      p.ry *= 1 - crouch
      p.rp *= 1 - crouch
      wrists(p, crouch, 0.24, 0.04, 0.46, -0.56, -0.63, -0.37)
      break
    }
  }
}

// A planted ankle travels exactly opposite the moving root. The other
// ankle steps through with zero vertical velocity at either contact.
const stride = 0.78
function stepOffset(phase) {
  return stride * (phase < 0.5 ? 0.25 - phase : 0.5 * ease(2 * phase - 1) - 0.25)
}

function compose(p, s, t, c, n) {
  const id = s.id,
    m = s.action,
    a = styles[id] || styles.ronin
  const u = clamp(s.progress || 0)
  const phase = t * a[3] + a[2] * 4
  const b = sin(phase),
    h = cos(phase)
  p.x = 0.018 * h
  p.z = 0.029 * h
  p.drop = a[1] - 0.018 * b
  p.pelvis = a[2] * 0.55 + 0.033 * h
  p.turn = a[2] + 0.055 * h
  p.lean = 0.13 - 0.026 * b
  p.bank = -0.035 + 0.022 * h
  p.chin = 0.045 + 0.018 * h
  p.gaze = -0.085 + 0.017 * b
  p.tilt = -0.02 * h
  p.ax = a[4] + 0.019 * h
  p.ay = a[5] + 0.027 * b
  p.az = a[6] - 0.023 * h
  p.bx = a[7]
  p.by = a[8] - 0.025 * h
  p.bz = a[9] + 0.018 * b
  p.lx = 0.19
  p.rx = -0.22
  p.lz = a[0]
  p.rz = -a[0]
  p.lt = 0.03
  p.rt = -0.94
  p.lp = p.rp = p.ly = p.ry = 0
  p.fall = p.lead = p.rear = p.reach = p.height = 0
  p.spread = 0.032
  const walk = m === 'walk' || m === 'back'
  if (m === 'select') {
    portrait(p, id, 1, sin(t * 1.95))
    return
  }
  if (m === 'idle') {
    p.gaze -= 0.105
    if (id === 'brass') {
      p.ay -= 0.085
      p.by -= 0.14
    }
    // Secondary rhythms keep the two sides out of lockstep.
    const accent = sin(phase * 1.83 + (s.facing === -1 ? 1.6 : 0))
    if (id === 'volt' || id === 'jade' || id === 'gale') {
      p.drop += 0.037 * accent
      p.z += 0.048 * accent
      p.bz -= 0.047 * accent
    } else if (id === 'vanta' || id === 'specter') {
      p.ay += 0.082 * h
      p.by -= 0.062 * b
      p.ax += 0.06 * accent
      p.chin += 0.042 * b
    } else if (id === 'brass' || id === 'cinder' || id === 'tide') {
      p.bank += 0.059 * b
      p.lean += 0.06 * h
      p.drop += 0.024 * accent
    } else {
      p.ax -= 0.038 * h
      p.turn += 0.046 * accent
      p.chin += 0.031 * accent
    }
  }
  if (walk) {
    // Half a stride of stance time. Speed follows displacement, including slow motion.
    const f = c.stride - Math.floor(c.stride),
      step = cos(2 * PI * f)
    p.lz += stepOffset(f)
    p.rz += stepOffset((f + 0.5) % 1)
    const lift = sin(2 * PI * f)
    p.ly = 0.118 * max(0, -lift) ** 2
    p.ry = 0.118 * max(0, lift) ** 2
    p.lp = 0.27 * p.ly * 8
    p.rp = 0.3 * p.ry * 8
    p.drop += 0.041 + 0.039 * cos(4 * PI * f)
    p.x += 0.045 * lift
    p.turn += 0.17 * step
    p.lean += m === 'back' ? -0.085 : 0.09
    p.az -= 0.115 * step
    p.bz += 0.1 * step
  } else if (m === 'crouch' || s.crouching) {
    p.drop += 0.34
    p.lean += 0.35
    p.chin -= 0.14
    p.z -= 0.085
    p.lx += 0.09
    p.rx -= 0.07
    p.ay -= 0.14
    p.by += 0.04
  }
  if (m === 'dash') {
    const w = pulse(u, -0.12, 0.29, 0.64, 1.15)
    const retreat = s.dir === -s.facing
    p.lean += (retreat ? -0.42 : 0.65) * w
    p.drop += 0.18 * w
    p.z += (retreat ? -0.18 : 0.14) * w
    p.rz -= 0.18 * w
    p.ry += 0.18 * w
    p.rp += 0.69 * w
    p.turn += 0.54 * w
    wrists(p, w, 0.21, -0.13, 0.57, -0.51, -0.27, -0.66)
    p.by -= 0.21 * sin(w * PI)
    if (retreat) {
      p.ly += 0.18 * w
      p.lz += 0.13 * w
      p.rz -= 0.11 * w
      p.ry = p.rp = 0
      wrists(p, w, 0.19, 0.02, 0.58, -0.23, 0.05, 0.36)
    }
  } else if (m === 'guard' || m === 'block') {
    const j = m === 'block' ? 1 - ramp(u, 0.05, 0.93) : 0
    const low = c.low
    p.z -= 0.08 + 0.08 * j
    p.drop += 0.32 * low
    p.lx += 0.065 * low
    p.rx -= 0.06 * low
    p.lean += 0.21 * low
    p.lean += 0.2 - 0.36 * j
    p.drop += 0.108 + 0.055 * j
    p.turn += 0.36
    p.chin += 0.092 - 0.22 * j - 0.13 * low
    p.gaze -= 0.18
    const width = id === 'brass' || id === 'cinder' ? 0.21 : 0.127
    wrists(p, 1, width, 0.045 - 0.16 * low, 0.48, -width, -0.063 - 0.17 * low, 0.42)
  } else if (m === 'hit' || m === 'ko') {
    const j = m === 'ko' ? 1 : 1 - ramp(u, 0.22, 1)
    const low = s.crouching || s.length === 12 || s.length === 17
    p.z -= 0.15 * j
    p.lean += (low ? 0.49 : -0.53) * j
    p.chin += (low ? 0.31 : -0.47) * j
    p.turn += 0.69 * j
    p.bank -= 0.25 * j
    p.drop += 0.09 * j
    wrists(p, j, 0.55, -0.31, 0.3, -0.62, -0.29, 0.1)
    if (m === 'ko') p.fall = u
  } else if (m === 'intro' || m === 'win') {
    const w = m === 'win' ? ramp(u, 0, 0.45) : 1 - ramp(u, 0.5, 0.93)
    p.turn += 0.21 * w
    p.lean -= 0.15 * w
    p.drop -= 0.068 * w
    p.chin += (m === 'win' ? -0.22 : 0.31 - 0.35 * ramp(u, 0.16, 0.5)) * w
    if (m === 'win') {
      p.turn -= 0.62 * w
      p.gaze -= 0.68 * w
      wrists(p, w, 0.31, 0.65, 0.32, -0.47, -0.54, 0.03)
      if (id === 'vanta' || id === 'regent' || id === 'gale') wrists(p, w, 0.8, 0.36, 0.23, -0.8, 0.36, 0.23)
      if (id === 'zero' || id === 'ronin') wrists(p, w, -0.15, -0.19, 0.41, -0.35, -0.57, 0.06)
    } else {
      wrists(p, w, 0.39, -0.52, 0.13, -0.4, -0.58, 0.06)
      wrists(p, pulse(u, 0.14, 0.41, 0.52, 0.83), a[4], a[5] + 0.2, a[6], a[7], a[8] + 0.19, a[9])
    }
  } else if (m === 'skill') {
    skill(p, id, n, c.distance)
  } else if (m === 'light' || m === 'heavy' || m === 'kick' || m === 'special' || m === 'super') {
    const release = m === 'light' ? 4 : m === 'heavy' ? 13 : m === 'kick' ? 8 : m === 'super' ? 14 : a[10]
    attack(p, s, n, release, c.distance)
  }
  if ((s.y || 0) > 0 || m === 'jump') {
    const air = ease((s.y || 0) * 2.2)
    const load = m === 'jump' ? 1 - air : 0
    p.drop += 0.12 * load
    p.lean += 0.13 * air
    p.gaze -= 0.13 * air
    p.turn -= 0.19 * air
    if (m !== 'kick' && !(id === 'jade' && (m === 'special' || m === 'super'))) {
      p.ly += 0.48 * air
      p.lz -= 0.12 * air
      p.lp += 0.69 * air
    }
    p.ry += (s.aerial ? 0.46 : 0.23) * air
    p.rp += 0.94 * air
    if (m === 'jump') {
      const descent = s.vy == null ? u : clamp(0.5 - s.vy / 0.308)
      p.turn += air * (0.4 * descent - 0.12)
      p.ly -= air * 0.35 * ramp(descent, 0.55, 1)
      p.ry += 0.16 * air * sin(PI * descent)
      p.rz += 0.2 * air * descent
      p.lean -= 0.17 * air * descent
      p.chin += 0.24 * air * descent
      wrists(p, air, 0.23, 0.33 - 0.53 * descent, 0.5, -0.48, -0.28 + 0.29 * descent, 0.29 * descent)
    }
  }
}

// Each target is solved in root space. A reference plane fixes the hinge
// even at full extension. The limb lengths are read from the supplied rig.
const Y = new Vector3(),
  X = new Vector3(),
  Z = new Vector3()
// Parallel transport from a relaxed forward reach keeps the elbow plane
// continuous when a wrist sweeps behind the shoulder during a dash.
const referenceY = new Vector3(0, 0.9, -0.436).normalize()
const basis = new Matrix4(),
  euler = new Euler()
const q = new Quaternion(),
  rot = new Quaternion(),
  torso = new Quaternion()
function angles(out, pitch, yaw, roll = 0) {
  return out.setFromEuler(euler.set(pitch, yaw, roll, 'YXZ'))
}

function limb(top, mid, end, parent, x, y, z, side, footYaw, footPitch, contact = 0) {
  const a = mid.position.length(),
    b = end.position.length() + contact
  const arm = footYaw === undefined
  // Route the fist around the pauldron and soften the final few cm of reach.
  if (arm) x += side * 0.23 * (1 - ramp(contact, 0, 0.14)) * (1 - ramp(x * x + y * y + z * z, 0.01, 0.15))
  const r = Y.set(-x, -y, -z).length()
  let d = min(a + b - 0.00015, max(abs(a - b) + 0.001, r))
  if (arm && r > a + b - 0.1) {
    const t = (r - a - b + 0.1) * 10
    d = mix(a + b - 0.001 - 0.099 / (1 + t + t * t), d, ramp(contact, 0, 0.14))
  }
  if (r < 0.00001) Y.set(0, 1, 0)
  else Y.multiplyScalar(1 / r)
  if (arm) {
    // Elbows open out and down. The pole moves behind a raised fist.
    q.setFromUnitVectors(referenceY, Y)
    Z.set(-side * 0.61, 0.436, 0.9).applyQuaternion(q)
    X.crossVectors(Y, Z)
  } else {
    X.set(cos(footYaw), 0, -sin(footYaw))
    Z.crossVectors(X, Y)
    X.crossVectors(Y, Z)
  }
  if (X.lengthSq() < 1e-7) X.set(0, 1, 0).cross(Y)
  X.normalize()
  Z.crossVectors(X, Y)
  const bend = (arm ? 1 : -1) * acos((d * d + a * a - b * b) / (2 * d * a))
  const hinge = (arm ? -1 : 1) * acos((d * d - a * a - b * b) / (2 * a * b))
  q.setFromRotationMatrix(basis.makeBasis(X, Y, Z)).multiply(angles(rot, bend, 0))
  top.quaternion.copy(parent).invert().multiply(q)
  angles(mid.quaternion, hinge, 0)
  if (arm) {
    // Rotate the guard towards knuckles-down as the arm straightens.
    angles(end.quaternion, -0.07 * (1 - ramp(contact, 0, 0.14)), side * (0.18 + 0.88 * ramp(d / (a + b), 0.72, 1)))
  } else {
    q.multiply(mid.quaternion).invert()
    end.quaternion.multiplyQuaternions(q, angles(rot, footPitch, footYaw))
  }
}

const offset = new Vector3(),
  left = new Vector3(),
  right = new Vector3()
function clearance(v, h, leg, shin, foot, x, y, z) {
  v.copy(leg.position).applyQuaternion(h.quaternion).add(h.position)
  v.set(x - v.x, y - v.y, z - v.z)
  const reach = shin.position.length() + foot.position.length() - 0.007
  // Negative clearance lowers the entire pelvis to preserve both contacts.
  return v.y + sqrt(max(0, reach * reach - v.x * v.x - v.z * v.z))
}

function applyPose(c, j, p, f) {
  const h = j.hips,
    chest = j.chest
  h.position.set(c.bind.x + f * p.x, c.bind.y - p.drop, c.bind.z + p.z)
  angles(h.quaternion, 0, f * p.pelvis)
  angles(torso, p.lean, f * p.turn, f * p.bank)
  chest.quaternion.copy(h.quaternion).invert().multiply(torso)
  j.head.quaternion
    .copy(torso)
    .invert()
    .multiply(angles(rot, p.chin, f * p.gaze, f * p.tilt))
  const L = f === 1 ? c.L : c.R,
    R = f === 1 ? c.R : c.L
  const l = clearance(left, h, L.thigh, L.shin, L.foot, f * p.lx, L.heel + p.ly, p.lz)
  const r = clearance(right, h, R.thigh, R.shin, R.foot, f * p.rx, R.heel + p.ry, p.rz)
  const lower = min(0, p.ly < 0.12 ? l : 0, p.ry < 0.12 ? r : 0)
  h.position.y += lower
  limb(L.thigh, L.shin, L.foot, h.quaternion, left.x, left.y - lower, left.z, f, f * p.lt, p.lp)
  limb(R.thigh, R.shin, R.foot, h.quaternion, right.x, right.y - lower, right.z, -f, f * p.rt, p.rp)

  // Keep the target relative to the shoulder midpoint for wide armour.
  offset.subVectors(L.arm.position, R.arm.position).multiplyScalar(0.5).applyQuaternion(torso)
  // Shift striking knuckles from shoulder space to the combat plane.
  const w = max(p.lead, p.rear)
  if (w > 0) {
    right.copy(L.arm.position).add(R.arm.position).multiplyScalar(0.5).applyQuaternion(torso)
    right.add(chest.position).add(h.position)
  } else right.set(0, 0, 0)
  const ty = p.height - right.y,
    tz = p.reach - right.z
  const tx = -right.x
  // Carry the wrist around the shoulder guard before turning it over.
  const hook = 4 * w * (1 - w)
  const lateral = 0.15 * hook
  limb(
    L.arm,
    L.fore,
    L.hand,
    torso,
    mix(f * p.ax, tx + f * p.spread, p.lead) - offset.x + (p.lead ? f * lateral : 0),
    mix(p.ay, ty, p.lead) - offset.y,
    mix(p.az, tz, p.lead) - offset.z,
    f,
    undefined,
    undefined,
    p.lead * c.fist,
  )
  limb(
    R.arm,
    R.fore,
    R.hand,
    torso,
    mix(f * p.bx, tx - f * p.spread, p.rear) + offset.x - (p.rear ? f * lateral : 0),
    mix(p.by, ty, p.rear) + offset.y,
    mix(p.bz, tz, p.rear) + offset.z,
    -f,
    undefined,
    undefined,
    p.rear * c.fist,
  )
  if (p.fall) fall(j, L, R, p.fall, f)
}

// The shoulders hit first. Legs continue upwards and settle a beat later.
function fall(j, L, R, u, f) {
  const back = ramp(u, 0.04, 0.61),
    weight = ramp(u, 0.1, 0.64)
  const bounce = pulse(u, 0.59, 0.69, 0.7, 0.84)
  const legs = ramp(u, 0.13, 0.62)
  j.hips.position.y =
    mix(j.hips.position.y, 0.214, weight) +
    0.085 * bounce +
    0.33 * sin(weight * PI) +
    0.071 * pulse(u, 0.04, 0.16, 0.23, 0.35)
  j.hips.position.z = mix(j.hips.position.z, -0.22, weight)
  j.hips.quaternion.slerp(angles(rot, -1.57, 0.05 * f, 0.07 * f), back)
  j.chest.quaternion.slerp(angles(rot, 0.02 + 0.19 * bounce, 0), back)
  j.head.quaternion.slerp(angles(rot, 0.04 + 0.23 * bounce, -0.66 * f), back)
  for (let i = 0; i < 2; i++) {
    const limb = i ? R : L,
      s = i ? -f : f
    const tuck = 0.65 * pulse(u, 0.26, 0.58, 0.64, 0.91)
    limb.thigh.quaternion.slerp(angles(rot, -0.09 - tuck - 0.17 * bounce, s * 0.14, s * 0.29), legs)
    limb.shin.quaternion.slerp(angles(rot, 0.22 + tuck * 0.8, 0), legs)
    limb.foot.quaternion.slerp(angles(rot, 0.35, s * 0.38), legs)
    limb.arm.quaternion.slerp(angles(rot, 0.11, -s * 0.02, s * (limb === L ? 1.22 : 0.7)), back)
    limb.fore.quaternion.slerp(angles(rot, -0.05 - 0.54 * bounce, 0), back)
  }
}

// Pair only arena actors posed under the same scene parent. A standalone
// preview uses the attack's full range. Never mutate the network snapshot.
const lastActor = new WeakMap()
function spacing(root, c, t, f, x) {
  const parent = root.parent
  if (!parent) return Infinity
  const other = lastActor.get(parent)
  if (other !== root) {
    lastActor.set(parent, root)
    if (other) cache.get(other).other = root
    c.other = other
  }
  c.time = t
  if (!c.other || c.other.parent !== parent || abs(t - cache.get(c.other).time) > 0.12) return Infinity
  const d = (c.other.position.x - x) * f
  return d >= 0 ? d : Infinity
}
const cache = new WeakMap()
function chain(j, s) {
  const thigh = j['thigh' + s],
    shin = j['shin' + s],
    foot = j['foot' + s]
  const heel = j.hips.position.y + thigh.position.y + shin.position.y + foot.position.y
  return { thigh, shin, foot, heel, arm: j['arm' + s], fore: j['fore' + s], hand: j['hand' + s] }
}

const launch = { vanta: 1.08, volt: 1.55, tide: 0.32, orchid: 1.17, gale: 0.55, zero: 1.05 }
const durations = { light: 17, heavy: 39, kick: 28, skill: 40, super: 58 }
export function poseFighter(actor, state, t, dt) {
  const { root, joints: j } = actor,
    m = state.action
  const f = state.facing === -1 ? -1 : 1
  const u = clamp(state.progress || 0)
  let c = cache.get(root)
  if (!c) {
    c = {
      joints: j,
      L: chain(j, 'L'),
      R: chain(j, 'R'),
      bind: j.hips.position.clone(),
      pose: {},
      from: {},
      stride: 0.25,
      x: state.x || 0,
      age: 0,
      fist: state.id === 'brass' ? 0.19 : 0.15,
      low: Number(!!state.low),
    }
    cache.set(root, c)
  }
  const x = state.x || 0,
    y = state.y || 0
  dt = max(0, min(0.1, dt || 0))
  const changed = m !== c.m || (u < c.u - 0.3 && (durations[m] || m === 'special'))
  if (changed) {
    Object.assign(c.from, c.pose)
    c.blend =
      !c.m || m === 'select' || c.m === 'select' || c.m === 'ko' || m === 'intro'
        ? 0
        : m === 'hit' || m === 'block' || m === 'light'
          ? 0.044
          : m === 'guard' || m === 'dash' || m === 'jump'
            ? 0.075
            : 0.112
    c.age = 0
    c.stride = 0.25
  }
  c.age += dt
  if ((m === 'walk' || m === 'back') && abs(x - c.x) < 0.3) {
    c.stride += ((x - c.x) * f) / stride
  }
  c.distance = m === 'select' ? Infinity : spacing(root, c, t, f, x)
  const duration = state.length || durations[m] || (styles[state.id] || styles.ronin)[11]
  // Interpolate between ticks until the simulation confirms contact.
  const frame = u * duration
  const n =
    state.actionTick == null || (!state.connected && state.length && abs(frame - state.actionTick) < 1)
      ? frame
      : state.actionTick
  if (durations[m] || m === 'special') c.age = max(c.age, n / 60)
  const release = m === 'super' ? 14 : m === 'special' && state.id === 'jade' ? 7 : 0
  const beat = release ? Math.floor((n - release + 3) / 7) : 0
  if (!state.connected || changed || beat !== c.beat) c.locked = null
  c.contact = null
  if (state.connected) {
    if (c.locked == null) {
      c.locked = c.distance
      c.contact = state
      c.n = n
    } else c.distance = c.locked
  }
  c.low = mix(c.low, Number(!!state.low), 1 - Math.exp(-dt * 31))
  c.beat = beat
  compose(c.pose, state, t, c, n)
  if (!c.keys) c.keys = Object.keys(c.pose)
  if (c.age < c.blend) {
    const w = ease(c.age / c.blend)
    for (const k of c.keys) c.pose[k] = mix(c.from[k], c.pose[k], w)
  }
  root.position.set(x, y, 0)
  root.rotation.set(0, m === 'select' ? 0 : f * PI * 0.5, 0)
  applyPose(c, j, c.pose, f)
  if (j.scarf || j.cape) drape(c, j, state, f, t, dt, x, y)
  // Finalize new contacts once both roots have the current positions.
  if (m !== 'select' && root.parent && c.other?.parent === root.parent) {
    const peer = cache.get(c.other)
    if (peer.time === t && peer.contact) {
      const s = peer.contact
      peer.contact = null
      const d = (x - c.other.position.x) * s.facing
      if (d >= 0 && d !== peer.locked) {
        peer.distance = peer.locked = d
        compose(peer.pose, s, t, peer, peer.n)
        applyPose(peer, peer.joints, peer.pose, s.facing)
        drape(peer, peer.joints, s, s.facing, t, 0, peer.x, peer.y)
      }
    }
  }
  c.m = m
  c.x = x
  c.y = y
  c.u = u
}

// Rigid cloth pivots supplied by the rig. Compute drag in facing space,
// then remove the chest rotation so a hard twist cannot whip cloth through
// the face. The cape pitches up as its anchor approaches the floor.
function drape(c, j, s, f, t, dt, x, y) {
  const cloth = j.scarf || j.cape
  if (!cloth) return
  if (s.action === 'select') {
    cloth.quaternion.identity()
    c.wind = c.lift = 0
    return
  }
  const vx = dt && abs(x - c.x) < 0.5 ? ((x - c.x) * f) / dt : 0
  const vy = dt && c.y != null ? (y - c.y) / dt : 0
  const drag = 1 - Math.exp(-dt * 10)
  c.wind = mix(c.wind || 0, max(-0.45, min(1, vx / 8)), drag)
  c.lift = mix(c.lift || 0, max(-1, min(1, -vy / 7)), drag)
  const flutter = sin(t * 8.6) + 0.45 * sin(t * 14.7)
  const still = 1 - ramp(c.pose.fall, 0.29, 0.69)
  torso.multiplyQuaternions(j.hips.quaternion, j.chest.quaternion)
  offset.copy(cloth.position).applyQuaternion(torso)
  left.copy(j.chest.position).applyQuaternion(j.hips.quaternion)
  const h = j.hips.position.y + y + left.y + offset.y
  if (j.scarf) {
    angles(
      rot,
      (0.16 * flutter + 0.24 * c.wind + 0.33 * c.lift) * still,
      -0.79 + 0.19 * still * sin(5 * t),
      -0.14 + 0.09 * still * cos(7 * t),
    )
  } else {
    const length = s.id === 'regent' ? 1.52 : s.id === 'vanta' ? 1.44 : 1.32
    const minPitch = acos(clamp((h - 0.045) / length)) - 0.13
    const flow = 0.2 + (0.44 * c.wind + 0.21 * c.lift + 0.065 * flutter) * still
    angles(rot, max(minPitch, flow), 0.39 * f * c.pose.turn * still, 0.045 * still * sin(t * 4))
  }
  cloth.quaternion.copy(torso).invert().multiply(rot)
}
