import test from 'node:test'
import assert from 'node:assert/strict'
import { IDS, INPUT as B, createMatch, step } from '../src/shared/combat.js'

function run(m, n, a = 0, b = 0) {
  const events = []
  for (let i = 0; i < n; i++) {
    step(m, [a, b])
    events.push(...m.events)
  }
  return events
}
function fight(id = 'ronin', distance = 1) {
  const m = createMatch(id, 'zero')
  run(m, 90)
  m.players[0].x = -distance / 2
  m.players[1].x = distance / 2
  return m
}

test('fixed contract, best of three, timeout and draw', () => {
  assert.throws(() => createMatch('bogus', 'zero'), RangeError)
  assert.deepEqual(Object.values(B), Array.from({ length: 11 }, (_, i) => 1 << i))
  const m = createMatch('vanta', 'jade')
  assert.deepEqual(run(m, 90).map(e => [e.type, e.tick]), [['round', 1], ['fight', 90]])
  for (let round = 1; round <= 3; round++) {
    assert.equal(m.phase, 'fight')
    assert.equal(m.round, round)
    assert.equal(m.timer, 99)
    assert.equal(m.winner, -1)
    if (round < 3) m.players[round - 1].hp--
    const [end] = run(m, 5940)
    assert.equal(end.timeout, true)
    assert.equal(m.timer, 0)
    assert.equal(m.phase, 'ko')
    run(m, 115)
    if (round < 3) run(m, 90)
  }
  assert.equal(m.phase, 'over')
  assert.equal(m.winner, -1)
  assert.deepEqual(m.wins, [1, 1])
  const tick = m.tick
  assert.deepEqual(run(m, 2, B.heavy), [])
  assert.equal(m.tick, tick + 2)
})

test('all specials release on cue, have cooldowns and connect once per pulse', () => {
  const times = [[9], [12], [16], [7,14], [11], [8], [14], [18], [10,15,20], [11], [13], [10]]
  const ranged = [1, 5, 6, 8, 9, 11]
  for (const [i, id] of IDS.entries()) {
    const m = fight(id, 9)
    const events = run(m, 21, B.special)
    const swings = events.filter(e => e.type === 'swing')
    assert.deepEqual(swings.map(e => e.tick - events[0].tick), times[i], id)
    assert.equal(swings[0].ranged, ranged.includes(i))
    assert.equal(events.filter(e => e.type === 'special').length, 1)
    assert.equal(m.players[0].cooldown, 65)
    const hits = run(fight(id), 70, B.special).filter(e => e.type === 'hit')
    assert.deepEqual(hits.map(e => e.combo), times[i].map((_, j) => j + 1), id)
  }
})

test('all supers consume full meter and emit three distinct pulses', () => {
  for (const id of IDS) {
    const m = fight(id)
    assert.deepEqual(run(m, 1, B.super), [])
    m.players[0].energy = 100
    const events = run(m, 80, B.super)
    assert.equal(events[0].type, 'super')
    assert.equal(m.players[0].energy, 0)
    assert.deepEqual(events.filter(e => e.type === 'hit').map(e => e.pulse), [0, 1, 2], id)
    const far = fight(id, 9)
    far.players[0].energy = 100
    const swings = run(far, 29, B.super).filter(e => e.type === 'swing')
    assert.deepEqual(swings.map(e => e.tick - 91), [14, 21, 28], id)
  }
})

test('hitstop buffers a light into kick into slash, then a full super', () => {
  const m = fight()
  const p = m.players[0]
  p.energy = 100
  run(m, 5, B.light)
  assert.equal(p.combo, 1)
  assert.equal(m.pause, 3)
  run(m, 1, B.kick)
  run(m, 2)
  assert.equal(p.actionTick, 4)
  run(m, 9)
  assert.equal(p.action, 'kick')
  assert.equal(p.combo, 2)
  run(m, 15, B.special)
  assert.equal(p.combo, 3)
  const events = run(m, 60, B.super)
  assert.deepEqual(events.filter(e => e.type === 'hit').map(e => e.combo), [4, 5, 6])
  run(m, 40)
  assert.equal(p.combo, 0)
})

test('guard stance, nonlethal chip and blocked heavy punish window', () => {
  const low = B.down | B.guard
  for (const [attack, guard, result] of [
    [B.heavy, B.guard, 'block'], [B.heavy, low, 'hit'],
    [B.down | B.kick, B.guard, 'hit'], [B.down | B.kick, low, 'block']
  ]) assert.equal(run(fight(), 16, attack, guard).at(-1).type, result)
  const m = fight('tide')
  m.players[1].hp = 1
  assert.equal(run(m, 16, B.special, low).at(-1).damage, 0)
  assert.equal(m.players[1].hp, 1)
  const n = fight()
  run(n, 14, B.heavy, B.guard)
  const punish = run(n, 18, B.guard, B.light).find(e => e.type === 'hit')
  assert.equal(punish.player, 1)
  assert.equal(punish.punish, true)
  assert.equal(punish.damage, 7)
})

test('simultaneous lethal strikes trade, without player order advantage', () => {
  const m = fight()
  for (const p of m.players) p.hp = 5
  const events = run(m, 5, B.light, B.light)
  assert.equal(events.filter(e => e.type === 'hit').length, 2)
  assert.deepEqual(m.players.map(p => p.hp), [0, 0])
  assert.deepEqual(m.wins, [0, 0])
  assert.equal(m.phase, 'ko')
})

test('duck a high bolt, jump a wave, cross over and face the opponent', () => {
  assert.equal(run(fight('volt', 3), 60, B.special, B.down).some(e => e.type === 'hit'), false)
  const m = fight('tide', 2)
  run(m, 10, B.special)
  run(m, 50, 0, B.up | B.left)
  assert.equal(m.players[1].hp, 100)
  assert.equal(m.players[1].y, 0)
  assert.equal(m.players[1].facing, 1)
  assert.equal(m.players[0].facing, -1)
  run(m, 180, B.left, B.left)
  assert.equal(m.players[1].x, -5)
  assert.ok(m.players[0].x - m.players[1].x >= .719)
})

test('serialized AI resumes deterministically, ignores P2 and preserves invariants', () => {
  for (const cpu of [1, 2, 3]) {
    const m = createMatch('orchid', 'specter', { cpu, seed: 854 })
    run(m, 102, B.special)
    assert.equal(m.projectiles.length, 1)
    const copy = JSON.parse(JSON.stringify(m))
    let hits = 0
    for (let i = 0; i < 4500 && m.phase !== 'over'; i++) {
      const input = i % 120 < 30 ? B.right | B.up : i % 120 < 60 ? B.special : 0
      step(m, [input, 0])
      step(copy, [input, 2047])
      if (m.events.some(e => e.type === 'hit' && e.player === 1)) hits++
      for (const p of m.players) {
        assert.ok(Math.abs(p.x) <= 5 && p.y >= 0)
        assert.ok(p.hp >= 0 && p.hp <= 100 && p.energy >= 0 && p.energy <= 100)
        assert.ok(p.progress >= 0 && p.progress <= 1)
      }
      if (i % 120 === 0) assert.deepEqual(copy, m)
    }
    assert.ok(hits > 0)
    assert.deepEqual(copy, m)
  }
})

const skill = B.down | B.special
const skillShots = { ronin: .165, jade: .18, specter: .24, tide: .20, cinder: .125, regent: .21 }

test('one-tick skill presses release once at 12, recover at 40 and follow the FX contract', () => {
  const heights = [.76, 1.1, 1.18, 1.55, .35, 1.1, 1.13, 1, .35, 1.1, 1.18, .35]
  const travels = { brass: 1.95, volt: 1.7, zero: 1.55 }
  for (const [i, id] of IDS.entries()) {
    const m = fight(id, 9)
    const p = m.players[0], origin = p.x
    const [start] = run(m, 1, skill)
    assert.equal(start.type, 'skill', id)
    assert.equal(start.ranged, !!skillShots[id])
    assert.equal(p.action, 'skill')
    assert.equal(p.length, 40)
    assert.equal(p.actionTick, 0)
    assert.equal(p.cooldown, 85)
    assert.deepEqual(run(m, 11), [])
    const [swing] = run(m, 1)
    assert.equal(swing.type, 'swing')
    assert.equal(swing.tick - start.tick, 12)
    assert.equal(swing.y, heights[i], id)
    assert.equal(swing.move, 'skill')
    assert.equal(swing.pulse, 0)
    assert.equal(p.progress, .3)
    assert.ok(Math.abs(p.x - origin - (travels[id] || 0)) < 1e-8, id)
    assert.equal(m.projectiles.length, Number(start.ranged))
    if (start.ranged) {
      const [shot] = m.projectiles
      assert.equal(shot.vx, skillShots[id])
      assert.equal(shot.vy, id === 'ronin' ? .025 : 0)
      assert.equal(shot.move, 'skill')
      assert.equal(shot.y, swing.y + shot.vy)
    }
    assert.deepEqual(run(m, 27), [])
    assert.equal(p.actionTick, 39)
    run(m, 1)
    assert.equal(p.action, 'idle')
    assert.equal(p.cooldown, 45)
  }
})

test('one damage pulse and one block per skill, correct guard, nonlethal chip', () => {
  const damage = [12, 11, 16, 12, 11, 14, 10, 17, 13, 13, 14, 12]
  for (const [i, id] of IDS.entries()) {
    const m = fight(id)
    const hits = run(m, 70, skill).filter(e => e.type === 'hit')
    assert.deepEqual(hits.map(e => e.damage), [damage[i]], id)
    assert.equal(hits[0].move, 'skill')
    assert.equal(m.players[0].energy, damage[i] + 4)
    assert.equal(m.players[1].hp, 100 - damage[i])
    const low = ['specter', 'orchid', 'zero'].includes(id)
    const guard = low ? B.guard | B.down : B.guard
    const n = fight(id)
    n.players[1].hp = 1
    const blocks = run(n, 60, skill, guard).filter(e => e.type === 'block')
    assert.deepEqual(blocks.map(e => [e.move, e.damage]), [['skill', 0]], id)
    assert.equal(n.players[1].hp, 1)
    if (low || id === 'volt') {
      const wrong = run(fight(id), 50, skill, guard ^ B.down)
      assert.equal(wrong.at(-1).type, 'hit', id)
    }
  }
})

test('shared cooldown, hitstop and recovery buffers preserve the original modifier', () => {
  for (const [first, next] of [[skill, B.special], [B.special, skill]]) {
    const m = fight('brass', 9)
    run(m, 1, first)
    assert.equal(run(m, 84, next).some(e => e.type === 'special' || e.type === 'skill'), false)
    assert.equal(run(m, 1, next)[0].type, next === skill ? 'skill' : 'special')
    const n = fight('brass', 9)
    run(n, 12, B.dash)
    run(n, 1, first)
    const copy = JSON.parse(JSON.stringify(n))
    const events = run(copy, 2, first === skill ? 0 : B.down)
    assert.equal(events[0].type, first === skill ? 'skill' : 'special')
  }
  const m = fight('zero')
  run(m, 9, B.kick)
  assert.ok(m.pause)
  run(m, 1, skill)
  const events = run(m, 18)
  assert.equal(events[0].type, 'skill')
  assert.equal(events.at(-1).combo, 2)
  assert.equal(m.players[0].connected, true)
  assert.equal(m.players[0].contact, true)
  for (const first of [B.down, B.special]) {
    const n = fight('jade')
    run(n, 5, B.light)
    run(n, 1, first)
    run(n, 1, skill)
    assert.equal(run(n, 2)[0].type, 'skill')
  }
})

test('skill windups can be interrupted, whiffs recover and only confirmed melee cancels', () => {
  for (const id of IDS) {
    const m = fight(id)
    const events = run(m, 25, skill, B.light)
    assert.equal(events.some(e => e.move === 'skill' && e.type === 'swing'), false, id)
    assert.ok(m.players[0].cooldown > 0)
    assert.equal(m.projectiles.length, 0)
  }
  for (const guard of [0, B.guard]) {
    const m = fight('brass')
    m.players[0].energy = 100
    run(m, 13, skill, guard)
    assert.equal(m.players[0].connected, true)
    run(m, 7, B.super)
    assert.equal(m.players[0].action, guard ? 'skill' : 'super')
  }
  const whiff = fight('orchid', 3)
  run(whiff, 15, skill)
  run(whiff, 14, B.guard, B.dash)
  const punish = run(whiff, 9, B.guard, B.kick).find(e => e.type === 'hit')
  assert.equal(punish.punish, true)
})

test('melee skills respect exact reach, projectile highs duck and lows clear a jump', () => {
  const reaches = { vanta: 3.3, brass: 3.05, volt: 3, orchid: 2.45, gale: 1.8, zero: 2.81 }
  for (const [id, range] of Object.entries(reaches)) {
    assert.equal(run(fight(id, range), 15, skill).at(-1).type, 'hit', id)
    assert.equal(run(fight(id, range + .01), 15, skill).at(-1).type, 'swing', id)
  }
  for (const id of ['zero', 'orchid', 'specter'])
    assert.equal(run(fight(id), 40, skill, B.up).some(e => e.type === 'hit'), false, id)
  assert.equal(run(fight('jade', 3), 60, skill, B.down).at(-1).type, 'swing')
  assert.equal(run(fight('ronin', 3), 60, skill, B.down).at(-1).type, 'hit')
})

test('Gravity Well and Riptide draw targets in on hit only, even facing left', () => {
  for (const id of ['vanta', 'tide']) {
    for (const guard of [0, B.guard]) {
      const m = fight(id, 3)
      const [p, q] = m.players
      p.x = 1.5
      q.x = -1.5
      run(m, 55, skill, guard)
      assert.ok(guard ? p.x - q.x > 3 : p.x - q.x > .9 && p.x - q.x < 1.05, id)
    }
  }
  const m = fight('vanta', 2)
  run(m, 10, skill)
  m.players[1].x = -3 // target crossed behind during startup
  run(m, 30)
  assert.ok(m.players[1].hp < 100 && m.players[1].x > -2.1)
})

test('Cyclone launches only on hit and Solar Disc pierces exactly once', () => {
  const m = fight('gale')
  run(m, 13, skill)
  assert.ok(m.players[1].vy > 0)
  run(m, 20)
  assert.ok(m.players[1].y > .9)
  run(m, 20)
  assert.equal(m.players[1].y, 0)
  const blocked = fight('gale')
  run(blocked, 20, skill, B.guard)
  assert.equal(blocked.players[1].y, 0)
  const n = fight('regent')
  run(n, 15, skill)
  assert.equal(n.projectiles[0].pierced, true)
  assert.deepEqual(run(n, 40), [])
  assert.equal(n.projectiles.length, 0)
  assert.equal(n.players[1].hp, 86)
})

test('CPU can choose every skill, avoids a short rush at range and guards incoming lows', () => {
  for (const id of IDS) {
    const m = createMatch('zero', id, { cpu: 3, seed: 15 })
    run(m, 90)
    m.players[0].x = -.6
    m.players[1].x = .6
    run(m, 1)
    assert.equal(m.players[1].action, 'skill', id)
  }
  const far = createMatch('ronin', 'brass', { cpu: 3, seed: 15 })
  run(far, 91)
  assert.notEqual(far.players[1].action, 'skill')
  const low = fight('orchid', 2)
  run(low, 5, skill)
  low.cpu = 3
  low.seed = 1
  run(low, 1)
  assert.equal(low.players[1].action, 'guard')
  assert.equal(low.players[1].low, true)
})

test('buffered backdash keeps its direction through whiff recovery on both sides', () => {
  for (const side of [0, 1]) {
    const back = side ? B.right : B.left
    const press = (m, n, mask) => side ? run(m, n, 0, mask) : run(m, n, mask)
    for (const hold of [false, true]) {
      const m = createMatch('ronin', 'ronin')
      run(m, 90)
      press(m, 1, B.light)
      run(m, 11)
      press(m, 1, back | B.dash) // tick 103, five ticks before recovery
      const saved = JSON.parse(JSON.stringify(m))
      const [dash] = press(saved, 5, hold ? back | B.dash : 0)
      assert.equal(dash.type, 'dash')
      assert.equal(dash.tick, 108)
      assert.equal(dash.dir, side ? 1 : -1)
      assert.equal(saved.players[side].dir, dash.dir)
    }
  }
})

test('a one-tick sweep during jab hitstop stays low without leaking into later kicks', () => {
  for (const hold of [false, true]) {
    const m = createMatch('ronin', 'ronin')
    run(m, 90)
    run(m, 40, B.right)
    run(m, 1, B.light)
    run(m, 4)
    assert.equal(m.pause, 3)
    run(m, 1, B.down | B.kick) // tick 136
    const [swing, hit] = run(m, 11, hold ? B.down | B.kick : 0)
    assert.equal(swing.tick, 147)
    assert.equal(swing.y, .35)
    assert.equal(hit.combo, 2)
    assert.equal(m.players[0].low, true)
    run(m, 28)
    const [mid] = run(m, 9, B.kick)
    assert.equal(mid.y, 1.12)
    assert.equal(m.players[0].low, false)
  }
})
