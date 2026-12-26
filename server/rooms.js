// One authority per HTTP server. Only this module advances online matches.
import { randomInt } from 'node:crypto'
import { WebSocket, WebSocketServer } from 'ws'
import { stages } from '../src/shared/stages.js'
import { IDS, INPUT as B, createMatch, step } from '../src/shared/combat.js'

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const interval = 1000 / 60
const tapButtons = B.up | B.dash | B.light | B.heavy | B.kick | B.special | B.super
const rounded = n => Math.round(n * 1000) / 1000

// Never expose input buffers, CPU plans, or other simulation internals.
function snapshot(m, events) {
  const { phase, round, timer, winner, wins, tick, pause, phaseTick } = m
  const players = m.players.map(p => ({
    id: p.id, x: rounded(p.x), y: rounded(p.y), facing: p.facing, hp: p.hp,
    energy: p.energy, action: p.action, progress: rounded(p.progress), combo: p.combo,
    actionTick: p.actionTick, cooldown: p.cooldown, low: p.low,
    connected: p.connected, aerial: p.aerial, dir: p.dir, vy: rounded(p.vy), length: p.length
  }))
  const projectiles = m.projectiles.map(s => ({ ...s, x: rounded(s.x), y: rounded(s.y) }))
  return { phase, round, timer, winner, wins, tick, pause, phaseTick, players, projectiles, events }
}

function send(c, data) {
  const ws = c.ws
  if (ws.readyState !== WebSocket.OPEN) return
  if (ws.bufferedAmount > 64 * 1024) return ws.terminate()
  ws.send(data)
}

function broadcast(room, msg) {
  const data = JSON.stringify(msg)
  for (const c of room.clients) send(c, data)
}

function error(c, reason) {
  send(c, JSON.stringify({ type: 'error', reason }))
}

// Returns a disposer. Non-game upgrade paths remain available to Vite/HMR.
export function attachRooms(httpServer, { origins, publicOrigin, readyTimeoutMs = 45000 } = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 512, perMessageDeflate: false })
  const friends = new Map(), active = new Set(), clients = new Set()
  let queued = null, clock = null, due = 0, disposed = false

  function release(room, leaver, reason) {
    if (!room) return
    if (queued === room) queued = null
    if (room.code) friends.delete(room.code)
    clearTimeout(room.deadline)
    active.delete(room)
    for (const c of room.clients) {
      c.room = null
      c.expires = performance.now() + 60000
      send(c, JSON.stringify({ type: 'left', reason: c === leaver ? 'self' : reason }))
    }
  }

  function simulate(room) {
    const m = room.match
    for (const c of room.clients) {
      room.inputs[c.player] = c.mask | c.taps
      c.taps = 0
    }
    step(m, room.inputs)
    for (const event of m.events) room.events.push(event)
    const done = m.phase === 'over'
    if (!(m.tick % 2) || done) {
      broadcast(room, { type: 'state', match: snapshot(m, room.events) })
      room.events.length = 0
    }
    if (done) {
      active.delete(room)
      for (const c of room.clients) c.expires = performance.now() + 120000
    }
  }

  function pump() {
    const now = performance.now()
    // Bounded catch-up after event-loop stalls. Rebase instead of spinning indefinitely.
    due = Math.max(due, now - 4 * interval)
    while (due <= now && active.size) {
      for (const room of active) simulate(room)
      due += interval
    }
    clock = active.size ? setTimeout(pump, Math.max(1, Math.ceil(due - performance.now()))).unref() : null
  }

  function start(room) {
    room.match = createMatch(room.clients[0].id, room.clients[1].id)
    room.votes = [false, false]
    const match = snapshot(room.match, [])
    for (const c of room.clients) {
      c.ready = false
      c.mask = c.taps = 0
      c.expires = Infinity
      send(c, JSON.stringify({ type: 'start', code: room.code, player: c.player, stage: room.stage, match }))
    }
    room.deadline = setTimeout(() => {
      release(room, null, 'ready_timeout')
      for (const c of room.clients) if (!c.ready) c.ws.close(4001, 'ready_timeout')
    }, readyTimeoutMs).unref()
  }

  function seat(c, msg) {
    const { type, id, stage = 0 } = msg
    if (!IDS.includes(id)) return error(c, 'fighter')
    if (type !== 'join' && (!Number.isInteger(stage) || stage < 0 || stage >= stages.length))
      return error(c, 'stage')
    let room
    if (type === 'join') {
      const code = typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : ''
      room = friends.get(code)
      if (!room) return error(c, 'not_found')
      if (room.match) return error(c, 'full')
    } else if (type === 'quick' && queued) {
      room = queued
      queued = null
    } else {
      room = { code: null, stage, clients: [], events: [], inputs: [0, 0] }
      if (type === 'host') {
        do {
          room.code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('')
        } while (friends.has(room.code))
        friends.set(room.code, room)
      } else queued = room
    }
    c.player = room.clients.length
    c.id = id
    c.room = room
    room.clients.push(c)
    if (c.player === 1) return start(room)
    c.expires = performance.now() + 300000
    send(c, JSON.stringify({ type: 'waiting', code: room.code, stage }))
  }

  function receive(c, data, binary) {
    if (c.ws.readyState !== WebSocket.OPEN) return
    const now = performance.now()
    c.tokens = Math.min(150, c.tokens + (now - c.last) * .12)
    c.last = now
    if (--c.tokens < 0) return c.ws.close(1008, 'rate')
    if (binary) return c.ws.close(1003, 'text_only')
    let msg
    try { msg = JSON.parse(data.toString()) } catch { return error(c, 'json') }
    const room = c.room
    if (msg?.type === 'input') {
      if (!Number.isInteger(msg.mask) || msg.mask < 0 || msg.mask > 2047) return error(c, 'mask')
      if (room?.match && c.ready && room.match.phase !== 'over') {
        // Latch short presses that begin and end between two simulation steps.
        c.taps |= msg.mask & ~c.mask & tapButtons
        const chord = B.down | B.special
        if ((msg.mask & chord) === chord && (c.mask & chord) !== chord) c.taps |= chord
        c.mask = msg.mask
      }
      return
    }
    c.tokens -= 9
    switch (msg?.type) {
      case 'host': case 'join': case 'quick':
        return room ? error(c, 'busy') : seat(c, msg)
      case 'leave':
        return release(room, c, 'opponent')
      case 'ready':
        if (!room?.match || c.ready) return
        c.ready = true
        if (room.clients.every(peer => peer.ready)) {
          clearTimeout(room.deadline)
          active.add(room)
          if (!clock) {
            due = performance.now() + interval
            clock = setTimeout(pump, Math.ceil(interval)).unref()
          }
        }
        return
      case 'rematch':
        if (room?.match?.phase !== 'over') return error(c, 'not_over')
        if (room.votes[c.player]) return
        room.votes[c.player] = true
        broadcast(room, { type: 'votes', votes: room.votes })
        if (room.votes.every(Boolean)) start(room)
        return
      default:
        return error(c, 'type')
    }
  }

  function connect(ws) {
    const now = performance.now()
    const c = { ws, room: null, alive: true, expires: now + 60000, tokens: 150, last: now }
    clients.add(c)
    ws.on('pong', () => { c.alive = true })
    ws.on('message', (data, binary) => receive(c, data, binary))
    ws.on('error', () => ws.terminate())
    ws.on('close', () => {
      clients.delete(c)
      release(c.room, c, 'opponent')
    })
  }

  const heartbeat = setInterval(() => {
    const now = performance.now()
    for (const c of clients) {
      if (!c.alive || c.ws.readyState !== WebSocket.OPEN) c.ws.terminate()
      else if (now >= c.expires) c.ws.close(4002, 'expired')
      else {
        c.alive = false
        c.ws.ping()
      }
    }
  }, 15000).unref()

  function upgrade(req, socket, head) {
    if (req.url.split('?')[0] !== '/ws') {
      if (httpServer.listenerCount('upgrade') === 1) socket.destroy()
      return
    }
    const { origin, host } = req.headers
    const allowed = origins ? Array.isArray(origins) && origins.includes(origin) :
      origin === undefined || origin === publicOrigin || origin === 'https://' + host || origin === 'http://' + host
    if (!allowed || clients.size >= 512) {
      const status = allowed ? '503 Service Unavailable' : '403 Forbidden'
      return socket.end('HTTP/1.1 ' + status + '\r\nConnection: close\r\n\r\n')
    }
    wss.handleUpgrade(req, socket, head, connect)
  }

  function close() {
    if (disposed) return
    disposed = true
    httpServer.off('upgrade', upgrade)
    httpServer.off('close', close)
    clearInterval(heartbeat)
    clearTimeout(clock)
    for (const c of clients) {
      clearTimeout(c.room?.deadline)
      c.ws.terminate()
    }
    wss.close()
  }

  httpServer.on('upgrade', upgrade)
  httpServer.once('close', close)
  return close
}
