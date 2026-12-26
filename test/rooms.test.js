import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { WebSocket } from 'ws'
import { attachRooms } from '../server/rooms.js'
import { INPUT as B } from '../src/shared/combat.js'

async function fixture(t, options) {
  const server = createServer()
  const dispose = attachRooms(server, options)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    dispose()
    server.close()
  })
  const host = '127.0.0.1:' + server.address().port
  return async (options = {}) => {
    const ws = new WebSocket('ws://' + host + '/ws', { origin: 'http://' + host, ...options })
    const messages = []
    ws.on('message', (data, binary) => {
      assert.equal(binary, false)
      messages.push(JSON.parse(data))
    })
    await once(ws, 'open')
    return {
      ws, messages,
      send: (type, fields) => ws.send(JSON.stringify({ type, ...fields })),
      async next(type, skipStates = false) {
        for (;;) {
          if (!messages.length) await once(ws, 'message', { signal: AbortSignal.timeout(2500) })
          const msg = messages.shift()
          if (skipStates && msg.type === 'state') continue
          assert.equal(msg.type, type)
          return msg
        }
      }
    }
  }
}

test('friend code, host stage, loading barrier, departure and code cleanup', async t => {
  const connect = await fixture(t)
  const a = await connect(), b = await connect(), c = await connect()
  a.send('host', { id: 'ronin', stage: 3 })
  const { code } = await a.next('waiting')
  assert.match(code, /^[A-Z2-9]{6}$/)
  b.send('join', { code: code.toLowerCase(), id: 'zero', stage: 0 })
  const start = await b.next('start')
  assert.equal(start.stage, 3)
  assert.equal(start.player, 1)
  assert.equal(start.match.tick, 0)
  assert.deepEqual(start.match, (await a.next('start')).match)
  c.send('join', { code, id: 'volt' })
  assert.equal((await c.next('error')).reason, 'full')
  a.send('ready')
  a.send('ready')
  await delay(140)
  assert.deepEqual(a.messages, [])
  assert.deepEqual(b.messages, [])
  b.send('ready')
  const first = await a.next('state')
  assert.deepEqual(first, await b.next('state'))
  assert.equal(first.match.tick, 2)
  assert.equal(first.match.events[0].tick, 1)
  b.ws.close()
  assert.equal((await a.next('left', true)).reason, 'opponent')
  c.send('join', { code, id: 'volt' })
  assert.equal((await c.next('error')).reason, 'not_found')
})

test('only the unready socket is dropped on loading timeout', async t => {
  const connect = await fixture(t, { readyTimeoutMs: 150 })
  const a = await connect(), b = await connect()
  a.send('quick', { id: 'volt' })
  await a.next('waiting')
  b.send('quick', { id: 'zero' })
  await a.next('start')
  const closed = once(b.ws, 'close')
  a.send('ready')
  assert.equal((await a.next('left')).reason, 'ready_timeout')
  assert.equal((await closed)[0], 4001)
  a.send('host', { id: 'orchid' })
  await a.next('waiting')
})

test('invalid messages cannot seat or move a player, leave cancels quick play', async t => {
  const connect = await fixture(t)
  const a = await connect(), b = await connect()
  a.ws.send('x')
  a.send('quick', { id: 'bogus' })
  a.send('host', { id: 'jade', stage: 4 })
  a.send('input', { mask: -1 })
  a.send('rematch')
  for (const reason of ['json', 'fighter', 'stage', 'mask', 'not_over'])
    assert.equal((await a.next('error')).reason, reason)
  a.send('quick', { id: 'tide' })
  await a.next('waiting')
  a.send('leave')
  assert.equal((await a.next('left')).reason, 'self')
  b.send('quick', { id: 'jade' })
  assert.equal((await b.next('waiting')).code, null)
  const closed = once(a.ws, 'close')
  for (let i = 0; i < 210; i++) a.send('input', { mask: 0 })
  assert.equal((await closed)[0], 1008)
})

test('live 60 Hz quick match, two KOs, voting and rematch readiness', { timeout: 45000 }, async t => {
  const connect = await fixture(t)
  const a = await connect(), b = await connect()
  a.send('quick', { id: 'ronin', stage: 1 })
  await a.next('waiting')
  b.send('quick', { id: 'zero', stage: 2 })
  assert.equal((await a.next('start')).player, 0)
  assert.equal((await b.next('start')).stage, 1)
  a.send('ready')
  b.send('ready')
  const events = []
  let tick = 0, bytes = 0, count = 0
  const start = performance.now()
  while (true) {
    const state = await a.next('state')
    assert.deepEqual(state, await b.next('state'))
    const m = state.match
    assert.equal(m.tick, tick + (m.phase === 'over' && m.tick % 2 ? 1 : 2))
    bytes += JSON.stringify(state).length
    count++
    for (const e of m.events) {
      assert.ok(e.tick > tick && e.tick <= m.tick)
      events.push(e)
      if (e.type === 'fight') {
        a.send('input', { mask: B.dash | B.right })
        a.send('input', { mask: B.right })
        b.send('input', { mask: B.special })
        b.send('input', { mask: 0 })
      }
      if (e.type === 'hit' && e.player === 1) b.send('input', { mask: B.guard })
      if (e.type === 'block') b.send('input', { mask: 0 })
      if (e.type === 'ko') {
        a.send('input', { mask: 0 })
        b.send('input', { mask: 0 })
      }
    }
    const [p, q] = m.players
    if (m.phase === 'fight' && !['dash', 'hit'].includes(p.action)) {
      const advance = p.x < q.x ? B.right : B.left
      a.send('input', { mask: Math.abs(q.x - p.x) > 1.68 ? advance : B.heavy })
    }
    tick = m.tick
    if (m.phase === 'over') {
      assert.deepEqual(m.wins, [2, 0])
      assert.equal(m.winner, 0)
      break
    }
  }
  const secs = (performance.now() - start) / 1000
  t.diagnostic(count + ' snapshots, ' + Math.round(bytes / count) + ' mean bytes, ' +
    (count / secs).toFixed(1) + ' Hz')
  assert.ok(bytes / count < 1000)
  for (const type of ['dash', 'block', 'special', 'over']) assert.ok(events.some(e => e.type === type), type)
  assert.equal(events.filter(e => e.type === 'ko').length, 2)
  a.send('rematch')
  assert.deepEqual((await b.next('votes')).votes, [true, false])
  await a.next('votes')
  b.send('rematch')
  for (const c of [a, b]) {
    assert.deepEqual((await c.next('votes')).votes, [true, true])
    const { match } = await c.next('start')
    assert.equal(match.tick, 0)
    assert.deepEqual(match.wins, [0, 0])
  }
  b.send('ready')
  await delay(140)
  assert.deepEqual(a.messages, [])
  a.send('ready')
  assert.equal((await b.next('state')).match.tick, 2)
})

test('short down + special input retains the modifier until the simulation step', async t => {
  const connect=await fixture(t)
  const a=await connect(), b=await connect()
  a.send('quick',{id:'ronin',stage:3})
  await a.next('waiting')
  b.send('quick',{id:'zero'})
  await a.next('start')
  await b.next('start')
  a.send('ready')
  b.send('ready')
  while((await a.next('state')).match.phase==='intro') {}
  a.send('input',{mask:B.down})
  a.send('input',{mask:B.down|B.special})
  a.send('input',{mask:0})
  for(let i=0;i<10;i++) {
    const {match}=await a.next('state')
    if(match.players[0].action==='skill') return
  }
  assert.fail('Missed short secondary special')
})

test('same-host and public origins receive identical compressed and plain animation data', async t => {
  const publicOrigin = 'https://arena.example'
  const connect = await fixture(t, { publicOrigin })
  await assert.rejects(connect({ origin: 'https://other.example' }), /403/)
  const a = await connect({ origin: publicOrigin })
  const b = await connect({ perMessageDeflate: false })
  assert.equal(a.ws.extensions, 'permessage-deflate')
  assert.equal(b.ws.extensions, '')
  a.send('quick', { id: 'volt' })
  await a.next('waiting')
  b.send('quick', { id: 'tide' })
  await a.next('start')
  await b.next('start')
  a.send('ready')
  b.send('ready')
  for (let tick = 2; tick <= 12; tick += 2) {
    const { match } = await a.next('state')
    assert.deepEqual(match, (await b.next('state')).match)
    assert.equal(match.tick, tick)
    for (const p of match.players) {
      for (const key of ['connected', 'aerial', 'dir', 'vy', 'length', 'low', 'actionTick', 'progress'])
        assert.ok(Object.hasOwn(p, key), key)
      assert.equal(Object.hasOwn(p, 'buffer'), false)
    }
  }
})

test('closing quick and private hosts cannot claim another player during the close handshake', async t => {
  const connect = await fixture(t)
  for (const type of ['quick', 'host']) {
    const host = await connect()
    const fresh = await connect()
    host.send(type, { id: 'tide' })
    const { code } = await host.next('waiting')
    host.ws.pause() // close response deliberately delayed
    host.ws.send(Buffer.from('binary'))
    await delay(50)
    if (type === 'quick') {
      fresh.send('quick', { id: 'jade' })
      await fresh.next('waiting')
    } else {
      fresh.send('join', { id: 'jade', code })
      assert.equal((await fresh.next('error')).reason, 'not_found')
    }
    const closed = once(host.ws, 'close')
    host.ws.resume()
    assert.equal((await closed)[0], 1003)
    fresh.send('leave')
    if (type === 'quick') await fresh.next('left')
  }
})

test('quick backdash and sweep keep held directions when released between ticks', async t => {
  const connect = await fixture(t)
  const a = await connect(), b = await connect()
  a.send('quick', { id: 'orchid' })
  await a.next('waiting')
  b.send('quick', { id: 'ronin' })
  await a.next('start')
  await b.next('start')
  a.send('ready')
  b.send('ready')
  while ((await a.next('state')).match.phase === 'intro') {}
  a.send('input', { mask: B.left })
  b.send('input', { mask: B.down })
  await a.next('state')
  await a.next('state')
  a.send('input', { mask: B.left | B.dash })
  a.send('input', { mask: 0 })
  b.send('input', { mask: B.down | B.kick })
  b.send('input', { mask: 0 })
  let dash = false, kick = false
  for (let i = 0; i < 10; i++) {
    const { match } = await a.next('state')
    const [p, q] = match.players
    if (p.action === 'dash') {
      assert.equal(p.dir, -1)
      dash = true
    }
    if (q.action === 'kick') {
      assert.equal(q.low, true)
      kick = true
    }
    if (kick && dash) return
  }
  assert.fail('Both short presses must reach the simulation')
})

test('a jump into the corner keeps the grounded seat facing in and preserves order', async t => {
  const connect = await fixture(t)
  const a = await connect(), b = await connect()
  a.send('quick', { id: 'ronin' })
  await a.next('waiting')
  b.send('quick', { id: 'zero' })
  await a.next('start')
  await b.next('start')
  for (const peer of [a, b]) {
    peer.send('ready')
    peer.send('input', { mask: B.left })
  }
  let jumping = false, overlap = false
  for (let i = 0; i < 145; i++) {
    const { match } = await a.next('state')
    const [left, right] = match.players
    if (!jumping && left.x === -5 && right.x === -4.28) {
      a.send('input', { mask: 0 })
      b.send('input', { mask: B.up | B.left })
      jumping = true
    }
    if (jumping && left.x === right.x) {
      overlap = true
      assert.deepEqual([left.facing, right.facing], [1, -1])
    }
    if (overlap && right.y === 0) {
      assert.deepEqual([left.x, right.x], [-5, -4.28])
      return
    }
  }
  assert.fail('Expected an airborne overlap and landing in the left corner')
})
