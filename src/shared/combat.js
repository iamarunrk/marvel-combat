// RIFT. Fixed 60 Hz. Every mutable value, including the CPU's RNG, lives in the match.
export const IDS = Object.freeze([
  'ronin', 'vanta', 'brass', 'jade', 'specter', 'volt',
  'tide', 'cinder', 'orchid', 'gale', 'regent', 'zero'
])
export const INPUT = Object.freeze({
  left: 1, right: 2, up: 4, down: 8, light: 16, heavy: 32, kick: 64,
  guard: 128, special: 256, super: 512, dash: 1024
})
const B = INPUT
const attacks = ['super', 'special', 'heavy', 'kick', 'light']
const normals = {
  light: { at: [4], length: 17, reach: 1.19, damage: 5, stun: 12, push: .09 },
  heavy: { at: [13], length: 39, reach: 1.66, damage: 14, stun: 21, push: .44 },
  kick:  { at: [8], length: 28, reach: 1.66, damage: 9, stun: 17, push: .23 }
}
// Reach is measured between roots. Travel is additional pre-impact movement.
const powers = {
  ronin:   { at: [9], length: 34, reach: 1.67, travel: 1.55, damage: 15, stun: 18 },
  vanta:   { at: [12], length: 40, speed: .118, height: 1.08, damage: 16, stun: 22 },
  brass:   { at: [16], length: 46, reach: 1.95, travel: .84, damage: 21, stun: 23, push: 1.25 },
  jade:    { at: [7, 14], length: 35, reach: 1.66, travel: .78, damage: 9, stun: 16 },
  specter: { at: [11], length: 39, reach: 1.22, travel: 2.16, damage: 13, stun: 18 },
  volt:    { at: [8], length: 35, speed: .32, height: 1.55, damage: 11, stun: 13 },
  tide:    { at: [14], length: 43, speed: .155, height: .32, damage: 15, stun: 19, low: true },
  cinder:  { at: [18], length: 48, reach: 2.85, travel: 0, damage: 20, stun: 21, push: .95, low: true },
  orchid:  { at: [10, 15, 20], length: 45, speed: .214, height: 1.17, damage: 6, stun: 12 },
  gale:    { at: [11], length: 38, speed: .21, height: .55, rise: .033, damage: 14, stun: 17 },
  regent:  { at: [13], length: 41, reach: 2.51, travel: .1, damage: 17, stun: 20 },
  zero:    { at: [10], length: 39, speed: .25, height: 1.05, damage: 13, stun: 24 }
}
// Down + special shares the primary's cooldown. Only primary data feeds supers.
const skillInput = B.down | B.special
const skills = {
  ronin:   { speed: .165, height: .76, rise: .025, damage: 12, stun: 16 },
  vanta:   { reach: 3.3, radius: true, height: 1.1, damage: 11, stun: 29, pull: 3.3 },
  brass:   { reach: 1.1, travel: 1.95, height: 1.18, damage: 16, stun: 19, push: 1 },
  jade:    { speed: .18, height: 1.55, damage: 12, stun: 16 },
  specter: { speed: .24, height: .35, low: true, damage: 11, stun: 15 },
  volt:    { reach: 1.3, travel: 1.7, height: 1.1, high: true, damage: 14, stun: 18 },
  tide:    { speed: .20, height: 1.13, damage: 10, stun: 25, pull: 3 },
  cinder:  { speed: .125, height: 1, damage: 17, stun: 21, push: .9 },
  orchid:  { reach: 2.45, height: .35, low: true, spike: true, damage: 13, stun: 17 },
  gale:    { reach: 1.8, height: 1.1, damage: 13, stun: 33, launch: .12, push: .13 },
  regent:  { speed: .21, height: 1.18, damage: 14, stun: 18, pierce: true },
  zero:    { reach: 1.26, travel: 1.55, height: .35, low: true, damage: 12, stun: 18 }
}
const supers = {}
for (const id of IDS) {
  skills[id] = { at: [12], length: 40, travel: 0, ...skills[id] }
  const s = powers[id]
  supers[id] = {
    at: [14, 21, 28], length: 58, damage: 13, stun: 19, push: 1.14,
    reach: (s.reach || 0) + .61, travel: (s.travel || 0) + 1.15,
    speed: s.speed && s.speed + .057, height: Math.min(1.32, s.height || 1), rise: s.rise
  }
}
const pace = [1, .98, .86, 1.09, 1.03, 1.15, .95, .88, 1.04, 1.08, .92, 1]
const clampX = x => Math.max(-5, Math.min(5, x))
const moveData = (id, move) => move === 'super' ? supers[id] :
  move === 'special' ? powers[id] : move === 'skill' ? skills[id] : normals[move]

function fighter(id, side, energy = 0) {
  if (!IDS.includes(id)) throw new RangeError('Unknown fighter')
  return {
    id, facing: side, x: -side * 1.92, y: 0, hp: 100, energy, combo: 0,
    action: 'idle', actionTick: 0, progress: 0, length: 0, cooldown: 0,
    pace: pace[IDS.indexOf(id)], vy: 0, drift: 0, push: 0, dir: side,
    low: false, aerial: false, contact: false, connected: false,
    previous: 0, buffer: 0, ttl: 0
  }
}

export function createMatch(id1, id2, opts = {}) {
  return {
    players: [fighter(id1, 1), fighter(id2, -1)], phase: 'intro', round: 1,
    timer: 99, winner: -1, wins: [0, 0], tick: 0, events: [], projectiles: [],
    cpu: [1, 2, 3].includes(opts.cpu) ? opts.cpu : 0,
    seed: (opts.seed ?? 0x52494654) >>> 0, think: 0, plan: 0,
    remaining: 99 * 60, phaseTick: 0, pause: 0, serial: 0
  }
}

function emit(m, type, player, x, y, extra) {
  m.events.push({ type, player, x, y, tick: m.tick, ...extra })
}

function setAction(p, action, length = 0) {
  if (!length && p.action === action) return
  p.action = action
  p.actionTick = p.progress = 0
  p.length = length
  p.contact = p.connected = false
}

const horizontal = mask => Number(!!(mask & B.right)) - Number(!!(mask & B.left))

function capture(p, mask) {
  const edges = mask & ~p.previous
  let press = edges & (B.up | B.dash | B.light | B.kick | B.heavy | B.special | B.super)
  // Preserve held modifiers until the buffered action can actually start.
  if (edges & B.dash) press |= mask & (B.left | B.right)
  if (edges & B.kick) press |= mask & B.down
  // Latch the whole chord even when down arrives second during hitstop.
  if ((mask & skillInput) === skillInput && (edges & skillInput)) press |= skillInput
  p.previous = mask
  if (press) {
    p.buffer = press
    p.ttl = 9
  }
}

function canChain(from, to) {
  if (to === 'super') return from !== 'super'
  if (to === 'special' || to === 'skill') return !!normals[from]
  return from === 'light' && (to === 'kick' || to === 'heavy')
}

function decide(m, i, mask, facing) {
  const p = m.players[i]
  const axis = horizontal(mask)
  const locked = p.actionTick < p.length
  if (locked && !p.contact) return
  const low = !!(mask & B.down)
  if (!locked) {
    p.facing = facing
    p.low = low && !p.y
    if (!p.y && mask & B.guard) {
      setAction(p, 'guard')
      p.buffer = 0
      return
    }
    if (!p.y && (p.buffer & B.dash)) {
      p.dir = horizontal(p.buffer) || axis || p.facing
      p.buffer = 0
      setAction(p, 'dash', 14)
      emit(m, 'dash', i, p.x, 0, { dir: p.dir })
      return
    }
    if (!p.y && (p.buffer & B.up)) {
      p.buffer &= ~B.up
      p.vy = .154
      p.drift = axis * .069 * p.pace
      p.low = false
      setAction(p, 'jump')
      emit(m, 'jump', i, p.x, 0)
      return
    }
  }
  const powerMask = p.buffer & B.special ? p.buffer : mask
  for (const button of attacks) {
    if (!((mask | p.buffer) & B[button])) continue
    const power = button === 'special'
    const name = power && (powerMask & B.down) ? 'skill' : button
    if (locked && !canChain(p.action, name)) continue
    if (p.y && (p.aerial || !normals[name])) continue
    if (power && p.cooldown || name === 'super' && p.energy < 100) continue
    const data = moveData(p.id, name)
    if (power) p.cooldown = 85
    if (name === 'super') p.energy = 0
    if (p.y) p.aerial = true
    const sweep = (p.buffer & B.kick) && (p.buffer & B.down)
    p.low = name === 'kick' && !p.y && (low || !!sweep)
    p.buffer = 0
    setAction(p, name, data.length)
    if (!normals[name]) emit(m, name, i, p.x, 1, { move: name, pulse: 0, ranged: !!data.speed })
    return
  }
  if (locked) return
  if (p.y) {
    setAction(p, 'jump')
    p.drift += (axis * .073 * p.pace - p.drift) * .09
  } else if (low) setAction(p, 'crouch')
  else if (axis) {
    const forward = axis === p.facing
    setAction(p, forward ? 'walk' : 'back')
    p.x += axis * (forward ? .071 : .052) * p.pace
  } else setAction(p, 'idle')
}

function motion(p) {
  const data = moveData(p.id, p.action)
  if (p.action === 'dash' && p.actionTick < 9) p.x += p.dir * .17 * p.pace
  if (data && !data.speed && !p.y && p.actionTick < data.at[0]) {
    const travel = data.travel ?? (p.action === 'heavy' ? .29 : .11)
    p.x += p.facing * travel / data.at[0]
  }
  p.x = clampX(p.x + p.push + p.drift)
  p.push *= .76
  if (Math.abs(p.push) < .001) p.push = 0
  if (p.y || p.vy) {
    p.y = Math.max(0, p.y + p.vy)
    p.vy -= .008
    if (!p.y) {
      p.drift = p.vy = 0
      p.aerial = false
    }
  }
}

// Resolve body overlap symmetrically, transferring any wall overflow to the other body.
function separate(a, b, previousSide) {
  if (Math.abs(a.y - b.y) > 1.04 || Math.abs(a.x - b.x) >= .72) return
  const middle = Math.max(-4.64, Math.min(4.64, (a.x + b.x) * .5))
  const sign = Math.sign(b.x - a.x) || previousSide
  a.x = middle - sign * .36
  b.x = middle + sign * .36
}

function release(m, i, hits) {
  const p = m.players[i], q = m.players[1-i]
  const move = p.action, data = moveData(p.id, move)
  if (!data) return
  const pulse = data.at.indexOf(p.actionTick)
  const ranged = !!data.speed
  const low = (move === 'kick' && p.low) || !!data.low
  const y = p.y + (data.height ?? (low ? .35 : p.aerial ? .44 : 1.12))
  const dir = data.radius ? Math.sign(q.x - p.x) || p.facing : p.facing
  const dx = (q.x - p.x) * dir
  if (pulse >= 0) {
    const offset = data.radius ? 0 : data.spike ? Math.max(0, Math.min(dx, data.reach)) : .43
    const x = p.x + dir * offset
    emit(m, 'swing', i, x, y, { move, ranged, pulse })
    p.connected = false
    if (ranged) {
      m.projectiles.push({
        id: ++m.serial, player: i, x, y, vx: p.facing * data.speed,
        vy: data.rise || 0, move, pulse
      })
    }
  }
  if (ranged || p.connected) return
  // Three active frames per melee pulse, one contact per pulse.
  for (let j = 0; j < data.at.length; j++) {
    const age = p.actionTick - data.at[j]
    if (age < 0 || age > 2) continue
    const tall = data.launch || move === 'super' || p.id === 'regent' && move === 'special'
    const height = low ? .42 : tall ? 1.82 : 1.23
    if (dx < 0 || dx > data.reach + 1e-9 || q.y > p.y + height || y > q.y + 2) continue
    hits.push({ player: i, move, pulse: j, ranged, low, high: move === 'heavy' || p.aerial || data.high,
      dir, y, x: data.spike ? q.x : q.x - dir * .28 })
  }
}

function evade(p) {
  return (p.action === 'special' && p.id === 'specter' && p.actionTick >= 3 && p.actionTick < 10) ||
    (p.action === 'dash' && p.dir !== p.facing && p.actionTick < 4) ||
    (p.action === 'super' && p.actionTick < 6)
}

function advanceShots(m, hits) {
  let count = 0
  for (const shot of m.projectiles) {
    const q = m.players[1-shot.player]
    const dx = q.x - shot.x
    const height = q.low ? 1.25 : 1.98
    if (!shot.pierced && Math.abs(dx) <= .42 && shot.y >= q.y - .12 && shot.y <= q.y + height && !evade(q)) {
      const data = moveData(m.players[shot.player].id, shot.move)
      hits.push({ ...shot, ranged: true, low: data.low, high: false, dir: Math.sign(shot.vx) })
      if (!data.pierce || q.action === 'guard' || q.action === 'block') continue
      shot.pierced = true
    }
    shot.x += shot.vx
    shot.y += shot.vy
    if (Math.abs(shot.x) <= 5.55) m.projectiles[count++] = shot
  }
  m.projectiles.length = count
}

function impact(m, hit) {
  const { player, move, pulse, ranged, dir, x, y } = hit
  const p = m.players[player], q = m.players[1-player]
  const data = moveData(p.id, move)
  const last = pulse === data.at.length - 1
  const guard = (q.action === 'guard' || q.action === 'block') &&
    (!hit.low || q.low) && (!hit.high || !q.low)
  if (!ranged && p.action === move) {
    p.connected = true
    if (!guard && last) p.contact = true
  }
  const opposing = moveData(q.id, q.action)
  const punish = opposing ? q.actionTick > opposing.at.at(-1) + (opposing.speed ? 0 : 2) :
    q.action === 'dash' && q.actionTick >= 9
  const damage = guard ? (normals[move] ? 0 : Math.min(q.hp - 1, Math.ceil(data.damage * .12))) :
    Math.min(q.hp, Math.round((data.damage + (punish ? 2 : 0)) * Math.max(.55, 1 - p.combo * .09)))
  q.hp = Math.max(0, q.hp - damage)
  q.low = guard && q.low
  q.push = dir * .24 * (last ? (data.push ?? .67) : .05) * (guard ? .64 : 1)
  if (data.pull && !guard) {
    // With .76 decay, .24 of the desired displacement approaches it without overshoot.
    const gap = p.x - q.x
    const distance = Math.min(data.pull, Math.max(0, Math.abs(gap) - .96))
    q.push = Math.sign(gap) * .24 * distance
  }
  if (data.launch && !guard) q.vy = data.launch
  q.drift = 0
  setAction(q, guard ? 'block' : 'hit', guard ? (move === 'light' ? 7 : 10) : data.stun)
  if (!guard) p.combo++
  if (move !== 'super') p.energy = Math.min(100, p.energy + (guard ? 3 : damage + 4))
  q.energy = Math.min(100, q.energy + (guard ? 2 : damage))
  m.pause = Math.max(m.pause, guard ? 1 : !last ? 2 : move === 'light' ? 3 : 5)
  emit(m, guard ? 'block' : 'hit', player, x, y, {
    move, ranged, pulse, target: 1-player, damage, combo: p.combo, punish
  })
}

function random(m) {
  m.seed = (Math.imul(m.seed, 1664525) + 1013904223) >>> 0
  return m.seed / 4294967296
}

function inRange(data, q, d) {
  if (data.low && q.y && q.vy > 0) return false
  if (!data.speed) return d <= data.reach + data.travel
  const height = data.height + (data.rise || 0) * Math.max(0, d - .85) / data.speed
  return height <= (q.low ? 1.25 : 1.98) + q.y
}

function choosePower(m, p, q, d) {
  const primary = powers[p.id], secondary = skills[p.id]
  const usePrimary = inRange(primary, q, d)
  if (!inRange(secondary, q, d)) return usePrimary ? B.special : 0
  if (!usePrimary || (secondary.launch && q.y)) return skillInput
  if (q.action === 'guard') {
    if (secondary.low && !q.low || secondary.high && q.low) return skillInput
    if (primary.low && !q.low) return B.special
  }
  // Favor close-range tools over a projectile when both will reach.
  const chance = secondary.speed && !primary.speed ? .22 : !secondary.speed && primary.speed ? .7 : .45
  return random(m) < chance ? skillInput : B.special
}

// Read only visible state from the preceding tick. Decisions persist between samples.
function cpuInput(m) {
  if (m.think-- > 0) return m.plan
  const [q, p] = m.players
  const skill = m.cpu
  m.think = [0, 21, 11, 5][skill] + Math.floor(random(m) * 4)
  const d = Math.abs(q.x - p.x)
  const forward = q.x > p.x ? B.right : B.left
  const back = forward === B.left ? B.right : B.left
  const move = moveData(q.id, q.action)
  const incoming = m.projectiles.find(s => s.player === 0 && !s.pierced &&
    (p.x - s.x) * s.vx > 0 && Math.abs((p.x - s.x) / s.vx) < 19)
  const threat = move && !move.speed && q.actionTick <= move.at.at(-1) + 1 &&
    d <= move.reach + (move.travel ?? .3)
  const r = random(m)
  if (p.contact && r < skill * .32) {
    if (p.energy === 100) return m.plan = B.super
    if (p.action === 'light') return m.plan = B.kick
    if (!p.cooldown) return m.plan = choosePower(m, p, q, d)
  }
  if ((incoming || threat) && r < [0, .18, .53, .83][skill]) {
    const low = incoming ? moveData(q.id, incoming.move).low : q.low || move.low
    if (incoming && d > 2.5 && random(m) < .33) return m.plan = forward | B.up
    return m.plan = B.guard | (low ? B.down : 0)
  }
  if (r < [0, .32, .14, .045][skill]) return m.plan = r < .06 ? back : 0
  if (p.y) return m.plan = forward | (d < 1.6 && p.vy < .04 ? B.kick : 0)
  const power = powers[p.id]
  if (p.energy === 100 && (power.speed || d < power.reach + power.travel + 1.45) && r < .84)
    return m.plan = B.super
  if (q.action === 'guard' && d < 1.63 && random(m) < .27 * skill)
    return m.plan = q.low ? B.heavy : B.down | B.kick
  if (!p.cooldown && r > .52) {
    const choice = choosePower(m, p, q, d)
    if (choice) return m.plan = choice
  }
  if (d > 1.66) {
    const burst = d > 2.45 && r > .72 ? B.dash : d > 2 && r < .23 ? B.up : 0
    return m.plan = forward | burst
  }
  if (d < 1.23 && (r < .63 || skill === 3 && q.length - q.actionTick > 5))
    return m.plan = B.light
  return m.plan = r < .68 ? B.kick : B.heavy
}

function finishRound(m) {
  const [a, b] = m.players
  const w = a.hp === b.hp ? -1 : a.hp > b.hp ? 0 : 1
  m.phase = 'ko'
  m.pause = m.phaseTick = 0
  m.winner = w
  if (w >= 0) m.wins[w]++
  m.projectiles.length = 0
  for (let i = 0; i < 2; i++) {
    const p = m.players[i]
    p.y = p.vy = p.drift = p.push = 0
    setAction(p, w === i ? 'win' : w < 0 && p.hp ? 'idle' : 'ko')
  }
  const loser = w === 0 ? b : a
  emit(m, 'ko', w, loser.x, 1, { timeout: !!(a.hp && b.hp), winner: w })
}

function intermission(m) {
  if (m.phase === 'over') return
  m.phaseTick++
  if (m.phase === 'intro') {
    if (m.tick === 1) emit(m, 'round', -1, 0, 1, { round: m.round })
    if (m.phaseTick >= 90) {
      m.phase = 'fight'
      m.phaseTick = 0
      emit(m, 'fight', -1, 0, 1)
    }
    return
  }
  for (const p of m.players) p.progress = Math.min(1, ++p.actionTick / 54)
  if (m.phaseTick < 115) return
  if (m.round === 3 || m.wins.includes(2)) {
    m.phase = 'over'
    m.phaseTick = 0
    m.winner = m.wins[0] === m.wins[1] ? -1 : m.wins[0] > m.wins[1] ? 0 : 1
    emit(m, 'over', m.winner, 0, 1, { winner: m.winner })
  } else {
    m.players = m.players.map((p, i) => fighter(p.id, i ? -1 : 1, p.energy))
    m.round++
    m.phase = 'intro'
    m.phaseTick = m.think = m.plan = 0
    m.timer = 99
    m.remaining = 99 * 60
    m.winner = -1
    emit(m, 'round', -1, 0, 1, { round: m.round })
  }
}

export function step(m, inputs) {
  m.events = []
  m.tick++
  if (m.phase !== 'fight') {
    intermission(m)
    return m
  }
  const [a, b] = m.players
  const first = inputs[0] & 2047
  const second = m.cpu ? (m.pause ? m.plan : cpuInput(m)) : inputs[1] & 2047
  capture(a, first)
  capture(b, second)
  if (m.pause) {
    m.pause--
    return m
  }

  m.phaseTick++
  m.timer = Math.ceil(--m.remaining / 60)
  for (const p of m.players) {
    p.actionTick++
    if (p.cooldown) p.cooldown--
  }
  if (a.action !== 'hit' || a.actionTick >= a.length) b.combo = 0
  if (b.action !== 'hit' || b.actionTick >= b.length) a.combo = 0
  // Sample both sides before either walk updates x. During a corner jump the
  // roots can coincide for several ticks, so retain their last distinct order.
  m.side = Math.sign(b.x - a.x) || m.side || 1
  decide(m, 0, first, m.side)
  decide(m, 1, second, -m.side)
  motion(a)
  motion(b)
  separate(a, b, m.side)

  // Sample both attack volumes before applying either reaction, allowing trades.
  const hits = []
  release(m, 0, hits)
  release(m, 1, hits)
  advanceShots(m, hits)
  const dodgeA = evade(a), dodgeB = evade(b)
  for (const h of hits) {
    if (!(h.player ? dodgeA : dodgeB) && m.players[1-h.player].hp) impact(m, h)
  }
  for (const p of m.players) {
    if (p.ttl && !--p.ttl) p.buffer = 0
    p.progress = p.length ? p.actionTick / p.length :
      p.action === 'jump' ? Math.min(1, p.actionTick / 39) : (p.actionTick % 40) / 40
  }
  if (!a.hp || !b.hp || !m.remaining) finishRound(m)
  return m
}
