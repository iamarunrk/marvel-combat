// RIFT | World-space combat effects. Pass only newly received events each frame.
// One streamed mesh. RGB adds light, independent coverage can also occlude
// the background (void cores, facets). No textures or renderer hooks needed.
import {
  BufferGeometry,
  Color,
  CustomBlending,
  DoubleSide,
  DynamicDrawUsage,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
} from 'three'

const { sin, cos, min, max, PI, sqrt, abs } = Math
const tau = 2 * PI
const white = new Color(0xfffbef),
  ice = new Color(0x92eeff),
  dark = new Color(0x0b0621)
// Primary, hot edge, charge in ticks
const palette = {
  ronin: [0xff4425, 0xffac46, 9],
  vanta: [0x9856ef, 0xf296ff, 12],
  brass: [0xffad21, 0xffef91, 16],
  jade: [0x2cde91, 0xccff85, 7],
  specter: [0xbfd4d9, 0xfcffff, 11],
  volt: [0xffdf30, 0xfffcad, 8],
  tide: [0x12d5ce, 0x85ffed, 14],
  cinder: [0xff7025, 0xffce44, 18],
  orchid: [0xf45397, 0xffb4de, 10],
  gale: [0x76d5ff, 0xe5fcff, 11],
  regent: [0xf0cf84, 0xfff3b0, 13],
  zero: [0x2475ff, 0x54e5ff, 10],
}
for (const a of Object.values(palette)) {
  a[0] = new Color(a[0])
  a[1] = new Color(a[1])
}

// Height at release and maximum melee reach (root to root).
const skillLane = {
  ronin: 0.76,
  vanta: 1.1,
  brass: 1.18,
  jade: 1.55,
  specter: 0.35,
  volt: 1.1,
  tide: 1.13,
  cinder: 1,
  orchid: 0.35,
  gale: 1.1,
  regent: 1.18,
  zero: 0.35,
}
const skillRange = { vanta: 3.3, brass: 1.1, volt: 1.3, orchid: 2.45, gale: 1.8, zero: 1.26 }

function batch(scene) {
  const data = new Float32Array(36000 * 10)
  const buffer = new InterleavedBuffer(data, 10).setUsage(DynamicDrawUsage)
  const g = new BufferGeometry()
  g.setAttribute('position', new InterleavedBufferAttribute(buffer, 3, 0))
  g.setAttribute('tint', new InterleavedBufferAttribute(buffer, 3, 3))
  g.setAttribute('power', new InterleavedBufferAttribute(buffer, 2, 6))
  g.setAttribute('disc', new InterleavedBufferAttribute(buffer, 2, 8))
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    side: DoubleSide,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    vertexShader: `
      attribute vec3 tint;
      attribute vec2 power, disc;
      varying vec3 dye;
      varying vec4 shape;
      void main(){
        dye=tint;
        shape=vec4(power,disc);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 dye;
      varying vec4 shape;
      void main(){
        float k=max(0.,1.-length(shape.zw));
        gl_FragColor=vec4(dye,1.);
        #include <colorspace_fragment>
        gl_FragColor=vec4(gl_FragColor.rgb*shape.x,shape.y)*k*k*k;
      }`,
  })
  const mesh = new Mesh(g, material)
  mesh.name = 'Rift FX'
  mesh.visible = false
  mesh.frustumCulled = false
  mesh.renderOrder = 12
  scene.add(mesh)
  let cursor = 0
  function v(x, y, z, c, a, o = 0, u = 0, w = 0) {
    if (cursor >= data.length) return
    data[cursor++] = x
    data[cursor++] = y
    data[cursor++] = z
    data[cursor++] = c.r
    data[cursor++] = c.g
    data[cursor++] = c.b
    data[cursor++] = a
    data[cursor++] = o
    data[cursor++] = u
    data[cursor++] = w
  }
  function flush() {
    mesh.visible = cursor > 0
    g.setDrawRange(0, cursor / 10)
    if (cursor) {
      buffer.clearUpdateRanges()
      buffer.addUpdateRange(0, cursor)
      buffer.needsUpdate = true
    }
    cursor = 0
  }
  function dispose() {
    mesh.removeFromParent()
    g.dispose()
    material.dispose()
  }
  return { v, flush, dispose }
}

export function createFX(scene) {
  const { v, flush, dispose } = batch(scene)
  function glow(x, y, z, w, h, c, a) {
    v(x - w, y - h, z, c, a, 0, -1, -1)
    v(x + w, y - h, z, c, a, 0, 1, -1)
    v(x + w, y + h, z, c, a, 0, 1, 1)
    v(x - w, y - h, z, c, a, 0, -1, -1)
    v(x + w, y + h, z, c, a, 0, 1, 1)
    v(x - w, y + h, z, c, a, 0, -1, 1)
  }

  // A taper from tail to tip. One lit facet, one darker facet.
  function blade(x, y, z, dx, dy, w, c, a, edge = c, j = 0.74, cover = 0) {
    const scale = w / sqrt(dx * dx + dy * dy + 0.0000001)
    const u = dy * scale,
      b = -dx * scale,
      X = x + dx * j,
      Y = y + dy * j
    v(x, y, z, c, a * 0.09, cover)
    v(X + u, Y + b, z, c, a, cover)
    v(x + dx, y + dy, z, edge, a, cover)
    v(x, y, z, c, a * 0.09, cover)
    v(X - u, Y - b, z, c, a * 0.47, cover)
    v(x + dx, y + dy, z, edge, a, cover)
  }

  // Elliptic ribbons in XY or XZ. The crest stays sharp as the inner edge fades.
  function arc(x, y, z, rx, ry, begin, span, width, c, alpha, depth = 0, taper = true, steps = 24) {
    let u = x + rx * cos(begin),
      b = y + ry * sin(begin),
      k = z + depth * sin(begin)
    let U = u,
      V = b,
      A = taper ? 0 : alpha
    const scale = width / max(0.001, abs(rx), abs(ry))
    if (!taper) {
      U -= rx * scale * cos(begin)
      V -= ry * scale * sin(begin)
    }
    let K = k - (taper ? 0 : depth * scale * sin(begin))
    for (let i = 1; i <= steps; i++) {
      const p = i / steps,
        r = begin + span * p,
        s = sin(r),
        h = cos(r)
      const f = taper ? sin(p * PI) : 1,
        inset = 1 - f * scale
      const l = x + rx * h,
        m = y + ry * s,
        n = z + depth * s
      const L = x + rx * h * inset,
        M = y + ry * s * inset,
        N = z + depth * s * inset
      const a = alpha * (taper ? sqrt(max(0, f)) : 1)
      v(u, b, k, c, A)
      v(l, m, n, c, a)
      v(U, V, K, c, A * 0.07)
      v(U, V, K, c, A * 0.07)
      v(l, m, n, c, a)
      v(L, M, N, c, a * 0.07)
      u = l
      b = m
      k = n
      U = L
      V = M
      K = N
      A = a
    }
  }
  function ring(x, y, z, r, width, c, a) {
    arc(x, y, z, r, r, 0, tau, width, c, a, 0, false, 36)
  }
  function floor(x, z, r, w, c, a) {
    arc(x, 0.025, z, r, 0, 0, tau, w, c, a, r, false, 36)
  }
  function star(x, y, z, r, c, a) {
    blade(x - r, y, z, 2 * r, 0, r * 0.073, c, a, white, 0.5)
    blade(x, y - r * 0.77, z, 0, r * 1.54, r * 0.066, c, a, white, 0.5)
    glow(x, y, z, r, r, c, 0.66 * a)
  }
  function bolt(x, y, z, dx, dy, w, c, a, phase) {
    let X = x,
      Y = y
    for (let i = 1; i <= 9; i++) {
      const p = i / 9,
        d = sin(phase + 3.62 * i) * sin(p * PI) * w * 4.8
      const l = x + dx * p,
        m = y + dy * p + d
      blade(X, Y, z, (l - X) * 1.1, (m - Y) * 1.1, w, c, a, white, 0.33)
      X = l
      Y = m
    }
  }

  // Bounded round-robin pools. Particles are sampled ballistically from their
  // birth pose so frame rate and render interpolation don't change the paths.
  const bursts = Array.from({ length: 48 }, () => ({ life: 0 }))
  const sparks = Array.from({ length: 384 }, () => ({ life: 0 }))
  let next = 0,
    tail = 0,
    seed = 1
  function rand() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
  function scatter(e, count, speed, up, spread, gravity, kind = 0) {
    for (let i = 0; i < count; i++) {
      const s = sparks[tail++ % sparks.length]
      const r = (rand() - 0.5) * spread,
        velocity = (0.3 + rand() * 0.81) * speed
      s.life = 0.16 + rand() * 0.35
      s.age = 0
      s.x = e.x
      s.y = e.y
      s.z = 0.26 + rand() * 0.32
      s.dx = cos(r) * velocity * e.f
      s.dy = sin(r) * velocity + up
      s.dz = rand() * 2 - 1
      s.g = gravity
      s.size = 0.008 + rand() * 0.021
      s.c = i % 4 === 0 ? white : i % 3 === 0 ? e.edge : e.c
      s.kind = kind
      s.spin = rand() * tau
    }
  }
  function particle(s) {
    const t = s.age,
      a = 1 - t / s.life
    const x = s.x + s.dx * t,
      y = s.y + t * (s.dy - 0.5 * s.g * t),
      z = s.z + s.dz * t
    if (y < 0) {
      s.life = 0
      return
    }
    const w = s.size * sqrt(a),
      l = min(0.058 * a + 0.012, t + 0.007)
    if (s.kind === 1) {
      const r = s.spin + t * 11
      blade(x, y, z, cos(r) * w * 5, sin(r) * w * 5, w * 1.4, s.c, a, white, 0.51, a * 0.42)
    } else if (s.kind === 2) {
      glow(x, y, z, 0.21 + t * 0.5, 0.15 + t * 0.4, s.c, a * 0.19)
    } else {
      blade(x - s.dx * l, y - (s.dy - s.g * t) * l, z, s.dx * l, (s.dy - s.g * t) * l, w, s.c, a * 1.3, white)
    }
  }

  function spawn(event, players) {
    const p = players[event.player],
      type = event.type
    if (type === 'round' || type === 'fight') {
      for (const item of bursts) item.life = 0
      for (const item of sparks) item.life = 0
      return
    }
    if (
      !p ||
      (type !== 'hit' &&
        type !== 'block' &&
        type !== 'skill' &&
        type !== 'special' &&
        type !== 'super' &&
        type !== 'jump' &&
        type !== 'dash' &&
        type !== 'swing' &&
        type !== 'ko')
    )
      return
    const e = bursts[next++ % bursts.length],
      id = p.id
    const colors = palette[id] || palette.ronin
    const f = p.facing === -1 ? -1 : 1
    e.id = id
    e.f = f
    e.type = type
    e.player = event.player
    e.move = event.move || p.action
    e.ult = e.move === 'super' || type === 'super'
    e.power = e.ult || e.move === 'special' || e.move === 'skill'
    e.ranged = event.ranged
    e.pulse = event.pulse || 0
    e.age = 0
    e.c = colors[0]
    e.edge = colors[1]
    e.x = event.x ?? p.x
    e.y = event.y ?? p.y + 1
    e.baseX = p.x
    e.baseY = p.y || 0
    e.height = e.y
    e.distance = 0
    seed = ((event.tick || 0) + 7) * 1399 + event.player * 269 + e.pulse * 31
    e.phase = rand() * tau
    if (type === 'skill') {
      e.life = 12 / 60
    } else if (type === 'special' || type === 'super') {
      e.life = (e.ult ? 14 : colors[2]) / 60
    } else if (type === 'jump' || type === 'dash') {
      e.x = p.x
      e.y = 0.065 + e.baseY
      e.f = -(event.dir || f)
      e.life = 0.28
      scatter(e, 11, 3.5, 1.02, 1.31, 6)
      scatter(e, 7, 2.1, 0.45, 0.48, 1, 2)
    } else if (type === 'swing') {
      e.life = e.ult ? 0.29 : e.power ? 0.245 : e.move === 'light' ? 0.13 : 0.19
      // Cancel the windup on the actual release, even after a frame skip.
      if (e.power) {
        for (const charge of bursts) {
          if (charge.player === e.player && charge.type === e.move) charge.life = 0
        }
      }
      if (e.move === 'skill') {
        e.y = event.y ?? e.baseY + skillLane[id]
        releaseSkill(e, players)
        return
      }
      // Swing events mark the launch plane.
      // Keep the trail on the same lane as its release, including sweeps
      // and air attacks. Area powers can extend beyond a physical limb.
      const opponent = players[1 - event.player]
      const separation = opponent ? (opponent.x - p.x) * f : Infinity
      const reach = !e.power
        ? e.move === 'light'
          ? 0.91
          : 1.38
        : (id === 'regent' ? 2.23 : id === 'cinder' ? 2.57 : id === 'brass' ? 1.67 : id === 'specter' ? 0.94 : 1.39) +
          (e.ult ? 0.61 : 0)
      e.distance = e.ranged
        ? abs(e.x - p.x)
        : separation >= 0
          ? max(p.aerial ? -0.27 : 0.44, min(reach, separation - 0.28))
          : reach
      e.x = p.x + f * e.distance
      if (e.power) {
        if (id === 'cinder') {
          e.y = 0.06
          scatter(e, 23, 4.6, 4.8, tau, 16, 1)
        } else {
          scatter(e, e.ult ? 14 : 9, 3.8, 0.42, 3.6, 5, id === 'orchid' ? 1 : 0)
        }
      }
    } else {
      const block = type === 'block'
      if (block) {
        e.c = ice
        e.edge = white
      }
      e.scale = type === 'ko' ? 1.7 : block ? 0.73 : min(1.45, 0.72 + (event.damage || 8) * 0.042)
      e.life = type === 'ko' ? 0.56 : block ? 0.21 : 0.255
      scatter(e, block ? 11 : type === 'ko' ? 45 : 23, 6.4 * e.scale, 0.54, tau, 10)
      if (!block) scatter(e, 8, 8 * e.scale, 0.62, 1.51, 8)
    }
  }

  function impact(e, a) {
    const { x, y, c, edge } = e,
      s = e.scale * (e.id === 'brass' && !e.ult ? .64 : 1),
      z = 0.53,
      k = 1 - a * a
    const block = e.type === 'block'
    const shield = min(0.62, y - 0.035)
    glow(x, y, z, 0.62 * s, 0.51 * s, c, a * a * 0.67)
    glow(x, y, z, 1.25 * s, 0.095 * s, edge, a * a * 0.67)
    if (block) {
      arc(x + e.f * 0.24, y, z, -e.f * (0.32 + k * 0.22), shield, -1.75, 3.5, 0.094, ice, a)
      arc(x + e.f * 0.24, y, z, -e.f * (0.34 + k * 0.23), shield + 0.026, -1.75, 3.5, 0.027, white, a)
      arc(x, y, z, 0.18 + 0.21 * k, 0.24 + 0.27 * k, PI / 6, tau, 0.038, c, a, 0, false, 6)
    } else {
      ring(x, y, z, 0.13 + 0.57 * s * k, 0.083 * a, c, a * 0.54)
      for (let i = 0; i < 10; i++) {
        const r = e.phase + i * 2.398,
          b = 0.26 + s * (i % 3 === 0 ? 0.64 : 0.22)
        const d = b * (0.68 + 0.32 * k),
          u = cos(r),
          v = sin(r)
        blade(x + u * d, y + v * d, z, -u * d * a, -v * d * a, 0.053 * s * a, c, a, edge, 0.86)
      }
    }
    star(x, y, z + 0.005, 0.22 * s * a, white, a * 0.84)
  }

  function charge(e, p, a, player, t) {
    const { c, edge, f, ult } = e
    const x = player.x + f * 0.22,
      y = (player.y || 0) + 1.21 - (e.id === 'tide' || e.id === 'gale' ? 0.65 * p : 0),
      z = 0.4
    const r = (ult ? 1.14 : 0.67) * (0.42 + 0.58 * a)
    glow(x, y, z, r, r, c, 0.12 + p * 0.53)
    for (let i = 0; i < (ult ? 16 : 8); i++) {
      const u = (p + i * 0.37) % 1,
        b = i * 2.4 + t * 1.7
      const d = r * (1.54 - 1.22 * u),
        h = cos(b),
        v = sin(b)
      blade(x + d * h, y + d * v, z, -h * 0.22, -v * 0.22, 0.019, c, sin(u * PI), edge)
    }
    if (ult) {
      floor(player.x, 0, 1.35 - 0.49 * p, 0.16, c, 0.87)
      for (let i = 0; i < 3; i++) arc(x, y, 0.05, r, r, t * 8 + (i * tau) / 3, 1.76, 0.067, c, 0.91)
      star(x, y, z, p * 0.53, edge, p)
    }
  }

  function slash(x, y, z, f, r, start, sweep, c, edge, a, w) {
    arc(x, y, z, f * r, r * 0.92, start, sweep, w, c, a * 0.94, 0.11)
    arc(x, y, z + 0.01, f * r, r * 0.92, start, sweep, 0.047, edge, a * 1.42, 0.11)
    arc(x, y, z, f * (r + 0.064), r * 0.92 + 0.064, start + sweep * 0.16, sweep * 0.72, 0.016, c, a, 0.11)
    arc(x, y, z, f * (r - 0.14), r * 0.92 - 0.14, start + sweep * 0.49, sweep * 0.49, 0.029, c, a * 0.81, 0.11)
  }

  function swing(e, p, a) {
    const { baseX: X, baseY: Y, id, f, c, edge, ult, pulse } = e
    const k = 1 - a * a * a,
      z = 0.36,
      size = ult ? 1.14 : 1
    const reach = e.distance
    const x = e.x + f * 0.09 * k,
      y = e.height
    if (!e.power) {
      const sweep = y - Y < 0.72
      const r = max(0.36, reach * 0.85)
      if (e.move === 'kick' || e.move === 'heavy') {
        const dir = e.move === 'kick' && !sweep ? 1 : -1
        // At tick zero the crest crosses the strike point. Dissipate
        // along the tangent instead of starting a second, delayed attack.
        slash(x - f * r, y, z, f, r, dir * (-1.06 + 0.76 * k), dir * 1.19, c, edge, a, 0.14)
        if (sweep) blade(X, y + 0.41, z, reach * f, -0.41, 0.044, c, a, edge)
      } else {
        const length = max(0.16, min(0.84, reach * 0.88))
        for (let i = -1; i <= 1; i++) {
          const dy = sweep ? -0.42 : -0.14
          blade(x - length * f, y - dy + i * 0.081, z, length * f, dy, 0.023, c, a, edge)
        }
      }
      return
    }
    if (ult) {
      // The final pulse throws a prismatic fan and a ground shockwave.
      const r = 0.31 + k * 0.79,
        h = id === 'cinder' ? 0.56 : y
      const dir = pulse % 2 ? -1 : 1
      for (let i = 0; i < 3; i++) {
        arc(x, h, 0.12, 0.48 * r * f, r, dir * (k + (i * tau) / 3), dir * 1.85, 0.083, c, a * 0.77, 0.41 * r)
      }
      glow(x, h, z, 1.17, 0.43, c, a * 0.42)
      if (pulse === 2) {
        floor(x, 0, 1.86 * k, 0.11, c, a)
        for (let i = -4; i <= 4; i++) {
          const dx = cos(0.26 * i) * f,
            dy = sin(0.26 * i)
          blade(x + dx * 0.45 * k, h + dy * 0.45 * k, z, dx * 1.1, dy * 1.1, 0.04 * a, c, a, edge, 0.19)
        }
      }
    }
    if (e.ranged) {
      const h = y
      arc(x, h, z, 0.16 + 0.11 * k, 0.24 + 0.17 * k, 0, tau, 0.051, c, a * 0.79, 0.2, false)
      star(x, h, z, 0.47 * a, edge, a)
      return
    }
    switch (id) {
      case 'ronin': {
        const dir = pulse % 2 ? -1 : 1
        const r = max(0.69, min(1.08, reach * 0.87))
        slash(x - f * r, y, z, f, r, dir * (1.29 - 0.93 * k), -dir * (1.47 + 0.55 * k), c, edge, a, 0.26)
        glow(x, y + 0.14 * dir, z, 0.57, 0.75, c, a * 0.48)
        arc(x - f * r, y, z, f * (r + 0.085), 1.05 * r, dir * 1.23, -dir * (1.3 + 0.98 * k), 0.023, edge, a * 0.91)
        for (let i = 0; i < 4; i++) {
          const tail = 0.51 + i * 0.15
          blade(X - f * tail, y - 0.38 + i * 0.15, 0.17, f * (tail + reach * 0.91), -0.13, 0.021, c, a * 0.69, edge)
        }
        break
      }
      case 'jade': {
        const dir = pulse % 2 ? -1 : 1,
          r = max(0.62, min(1.02, 0.87 * reach))
        slash(x - f * r, y, z, f, r, dir * (-1.21 + 1.12 * k), dir * (1.32 + 0.5 * k), c, edge, a, 0.22)
        slash(x - f * (r + 0.14), y, z - 0.08, f, r, dir * (-1.38 + 1.04 * k), dir * 1.66, c, edge, a * 0.62, 0.11)
        break
      }
      case 'brass':
        for (let i = 0; i < 3; i++) {
          const r = (0.34 + 0.32 * k - 0.072 * i) * size
          arc(x - f * i * 0.31, y + 0.09, z, 0.51 * r, r, 0, tau, 0.114, c, a, r * 0.53, false, 16)
        }
        for (let i = -3; i <= 3; i++) {
          blade(X - 0.16 * f, y + 0.03 + i * 0.09, z, (reach + 0.24) * f, i * 0.068, 0.04, c, a, edge)
        }
        glow(x, y + 0.09, z, 0.72, 0.39, c, a * 0.84)
        break
      case 'specter':
        for (let i = 0; i < 8; i++) {
          const d = sin(i * 59) * 0.24
          blade(
            X - f * (0.91 + d),
            y - 0.52 + i * 0.13,
            z,
            f * (reach + 1.04 + d),
            0.22 - i * 0.06,
            0.042 + abs(d) * 0.13,
            c,
            a * 0.51,
            white,
          )
        }
        for (let i = 0; i < 3; i++) {
          const r = (0.55 + 0.18 * i) * size
          arc(x - 0.43 * f * i, y, 0.12, r * 0.59 * f, r, 1.57, tau, 0.081, c, a * 0.67, 0.26, false, 4)
        }
        break
      case 'cinder':
        floor(x, 0, 1.49 * k, 0.22, c, a)
        blade(X, 0.035, 0.27, reach * f, 0.036, 0.046, edge, a, white)
        glow(X + reach * f * 0.5, 0.045, 0.28, reach, 0.23, c, a)
        for (let i = -3; i <= 3; i++) {
          const dx = i * 0.18,
            h = (1.74 - abs(dx) * 2.1) * (0.85 + 0.15 * sin(i * 7)) * (0.35 + 0.65 * k) * size
          const l = x + dx * f
          blade(l, 0.02, z, dx * f, h, 0.18, c, a, edge, 0.22, a * 0.79)
          blade(l, 0.02, z + 0.02, dx * f, h * 0.82, 0.11, dark, 0.94 * a, c, 0.23, a)
          blade(l, 0.02, z + 0.03, dx * f + 0.04, h * 0.86, 0.034, edge, a, white, 0.19)
        }
        glow(x, 0.13, z + 0.09, 1.64, 0.87, c, a * 1.75)
        break
      case 'regent': {
        const r = (0.38 + 0.59 * k) * size
        blade(X, y, 0.18, reach * f, 0, 0.061, c, a, edge)
        ring(x, y, z, r, 0.097, c, a)
        ring(x, y, z, 0.88 * r, 0.031, edge, a)
        for (let i = 0; i < 16; i++) {
          const b = (tau * i) / 16 + p,
            l = cos(b) * r,
            h = sin(b) * r,
            d = i % 2 ? 0.24 : 0.54
          blade(x + l * 0.86, y + h * 0.86, z, l * d, h * d, 0.047, c, a, white, 0.26)
        }
        star(x, y, z, r * 0.95, edge, a)
        break
      }
    }
  }

  // Secondary casts use the same particle and triangle pools. The release
  // follows the simulation's swing event, even if the windup was interrupted.
  function skillTell(e, actor, t) {
    const { id, f, c, edge } = e
    if (actor.action !== 'skill') {
      e.life = 0
      return
    }
    const w = min(1, (actor.actionTick ?? (actor.progress || 0) * 40) / 12)
    const x = actor.x,
      y = skillLane[id] + (actor.y || 0)
    const z = 0.43,
      r = 0.19 + 0.17 * w
    if (id === 'brass' || id === 'zero' || id === 'volt') {
      // Leading edge glints and slipstream against the direction of travel.
      const h = id === 'zero' ? 0.16 : y
      const tip = x + f * (0.29 + 0.22 * w)
      for (let i = 0; i < 5; i++) {
        const k = (i * 0.22 + 3 * t) % 1
        blade(x - f * (0.37 + k), h + (i - 2) * 0.11, z, f * (0.46 + 0.42 * k), 0.033, 0.021, c, w * (1 - k), edge)
      }
      if (id === 'volt') bolt(x - 0.34 * f, h - 0.4, z, 0.83 * f, 0.5, 0.026, c, w, t * 61)
      else if (id === 'brass') arc(tip, h, z, 0.19 * f, 0.41, -1.4, 2.8, 0.078, c, w)
      else blade(x - 0.95 * f, 0.045, z, 1.44 * f, 0, 0.047, c, w, ice)
      glow(tip, h, z, 0.48, 0.41, c, 0.56 * w)
      return
    }
    if (id === 'orchid') {
      floor(x + f * 0.42, 0, 0.26 + 0.49 * w, 0.041, c, w)
      for (let i = 0; i < 6; i++) {
        const b = (i * tau) / 6 + t * 3
        blade(x + f * 0.38 + 0.39 * cos(b), 0.05, z + 0.32 * sin(b), 0.08 * cos(b), 0.25 * w, 0.046, c, w, edge, 0.4)
      }
      return
    }
    const X = x + f * (0.26 + (id === 'vanta' ? 0.56 : 0.28) * w)
    const Y = id === 'vanta' ? y + .31 : id === 'regent' ? 2.21 - 1.03 * w * w : id === 'cinder' ? 0.64 + 0.36 * w : y
    glow(X, Y, z, 0.49, 0.43, c, w * 0.51)
    for (let i = 0; i < 3; i++) {
      const b = (i * tau) / 3 + t * (id === 'vanta' ? -10 : 10)
      arc(X, Y, z, r * f, r, b, 1.6, 0.041, c, w, 0.08, true, 10)
      blade(X + r * cos(b), Y + r * sin(b), z, -0.14 * cos(b), -0.14 * sin(b), 0.016, edge, w, white)
    }
    if (id === 'gale') floor(x, 0, 0.71 - 0.22 * w, 0.061, c, 0.68 * w)
    if (id === 'vanta') ring(X, Y, z, 0.17 * w, 0.061, edge, w)
    if (id === 'tide') blade(x - 0.31 * f, y, z, f * 0.94, 0, 0.045, c, w, edge)
  }

  function releaseSkill(e, players) {
    const { id, f, player } = e
    const reach = skillRange[id]
    e.ranged = !reach
    e.life = e.ranged ? 0.16 : id === 'orchid' || id === 'vanta' ? 0.42 : 0.31
    if (reach) {
      const dx = (players[1 - player].x - e.baseX) * f
      const d = dx >= 0 ? min(reach, dx) : reach
      e.x = e.baseX + f * max(0.44, d - 0.28)
    }
    if (id === 'orchid') {
      e.y = 0.12
      scatter(e, 21, 2.36, 2.95, tau, 10, 1)
    } else if (id === 'zero') {
      scatter(e, 15, 3.7, 1.56, 1.23, 11, 1)
    } else if (id === 'brass') {
      scatter(e, 15, 4.8, 0.33, 2.82, 8)
      scatter(e, 7, 2, 0.14, tau, 2, 2)
    } else if (id !== 'vanta') {
      scatter(e, 9, 2.52, id === 'gale' ? 3 : 0.41, 2.31, 6)
    }
  }

  // The filament follows the moving victim only after an unblocked pull.
  function reel(e, players, t, a) {
    const src = players[e.player],
      dst = players[1 - e.player]
    if (!dst) return
    const x = src.x + 0.42 * e.f,
      y = (src.y || 0) + 1.12,
      dx = dst.x - 0.2 * e.f - x
    if (dx * e.f < 0.05) return
    for (let j = -1; j <= 1; j++) {
      let X = x,
        Y = y
      for (let i = 1; i <= 14; i++) {
        const u = i / 14,
          h = sin(PI * u)
        const l = x + dx * u,
          m = y + ((dst.y || 0) - (src.y || 0)) * u + j * h * (0.13 + 0.06 * cos(t * 29 + u * 7)) * a
        blade(X, Y, 0.38, l - X, m - Y, j ? 0.018 : 0.033, e.c, a * 0.81, e.edge, 0.53)
        X = l
        Y = m
      }
    }
    for (let i = 1; i < 6; i++) {
      const u = (i * 0.2 + t * 3) % 1
      blade(x + dx * (1 - u), y + 0.048 * sin(i + t * 7), 0.39, -dx * 0.16, 0, 0.024, e.edge, a, white)
    }
  }

  function skillBurst(e, p, a, t) {
    const { id, f, c, edge, x, y, baseX: X } = e
    const k = 1 - a * a,
      z = 0.39
    if (e.ranged) {
      if (id === 'ronin') slash(x - 0.47 * f, y, z, f, 0.57, -1.57 + 1.12 * k, 1.74, c, edge, a, 0.14)
      else if (id === 'specter') floor(x, 0, 0.31 + 0.52 * k, 0.085, c, a)
      else if (id === 'tide') {
        for (let j = -1; j <= 1; j++) blade(x - 0.24 * f, y, z, 0.87 * f, j * 0.17, 0.031, c, a, edge)
      } else {
        arc(x, y, z, 0.15 + 0.19 * k, 0.19 + 0.24 * k, 0, tau, 0.061, c, a, 0.19, false)
      }
      glow(x, y, z, 0.48, 0.44, c, 0.54 * a)
      return
    }
    switch (id) {
      case 'vanta': {
        const r = 0.13 + 0.41 * a
        const focus = X + 0.46 * f
        // Accretion bands collapse from the far end of the affected area.
        for (let i = 0; i < 4; i++) {
          const u = (p * 1.65 + i / 4) % 1
          const h = (0.31 + 0.5 * u) * a
          arc(focus + (x - focus) * u, y, z, 0.47 * h * f, h, t * 8 + i * 2, 5.9, 0.062, c, (0.32 + 0.6 * u) * a, 0.22)
        }
        for (let i = 0; i < 9; i++) {
          const u = (i * 0.193 + 1 - p) % 1
          const dy = sin(i * 7 + t * 4) * u * 0.54
          blade(focus + (x - focus) * u, y + dy, z, (focus - x) * 0.21, -dy * 0.61, 0.022, edge, a, white)
        }
        for (let i = 0; i < 3; i++) {
          const b = t * 10 + (i * tau) / 3
          arc(focus, y, z, r * 0.78, r * 0.79, b, 1.67, 0.1, edge, a, 0.07, true, 12)
          star(focus + cos(b) * r, y + sin(b) * r, z, 0.068, c, a)
        }
        ring(focus, y, z, r, 0.056, c, .48 * a * a)
        star(focus, y, z, r * 0.43, edge, a * .56)
        break
      }
      case 'brass':
        // Segmented pressure plate, twin hydraulic exhausts and piston rails.
        for (let i = -1; i <= 1; i += 2) {
          glow(X - 0.49 * f, y + i * 0.21, z, 0.91, 0.16, c, a * 0.57)
          blade(X - f * (1.16 + k), y + i * 0.31, z, f * (1.19 + k), -i * 0.12, 0.087, c, a, edge)
        }
        for (let i = 0; i < 6; i++) {
          const b = (i * tau) / 6 + 0.12
          arc(x + f * 0.21 * k, y, z, f * (0.15 + 0.17 * k), 0.4 + 0.39 * k, b, 0.83, 0.07, c, a * .78, 0.27, false, 3)
        }
        for (let i = -2; i <= 2; i++)
          blade(x - 0.61 * f, y + i * 0.095, z, 0.75 * f, 0, 0.024, c, a * 0.54, edge, 0.83)
        floor(x, 0, 0.21 + 1.06 * k, 0.074, c, 0.69 * a)
        break
      case 'volt':
        for (let i = -1; i <= 1; i++)
          bolt(
            X - f * (1.42 - i * 0.18),
            y - 0.57 + i * 0.23,
            z,
            x - X + f * (1.42 - i * 0.18),
            0.57 - i * 0.23,
            0.034,
            c,
            a,
            Math.floor(t * 40) + i,
          )
        for (let i = 0; i < 3; i++)
          arc(x, y, z, 0.27 + 0.23 * k, 0.27 + 0.23 * k, (i * tau) / 3 + 7 * p, 1.45, 0.063, edge, a)
        glow(x, y, z, 0.71, 0.44, c, a * 0.8)
        break
      case 'orchid': {
        floor(x, 0, 0.32 + k * 0.62, 0.073, c, a)
        blade(X + f * 0.31, 0.037, z, x - X - 0.31 * f, 0, 0.047, c, a, edge)
        const h = 0.44 + 0.91 * sin(PI * p)
        for (let i = -2; i <= 2; i++) {
          const b = i * 0.17
          const l = h * (1 - abs(b) * 1.24)
          blade(x + b, 0.026, z, b * 0.89, l, 0.103, c, a, edge, 0.32, 0.48 * a)
          blade(x + b, 0.026, z, b * 0.89, l, 0.023, edge, a, white, 0.63)
          for (let j = 1; j <= 3; j++) {
            const u = 0.19 * j
            blade(x + b * (1 + 0.89 * u), 0.02 + l * u, z, (j % 2 ? 1 : -1) * 0.19, 0.16, 0.042, c, a, edge, 0.29)
          }
        }
        glow(x, 0.17, z, 1.03, 0.42, c, a)
        break
      }
      case 'gale':
        for (let i = 0; i < 6; i++) {
          const u = (i / 6 + p) % 1
          const h = 0.36 + u * (1.19 + 1.08 * k),
            r = 0.16 + u * 0.49
          arc(x - f * 0.16, h, z, r * f, 0.24, 15 * p + 2 * i, 4.86, 0.093, c, a, r)
          arc(x - f * 0.16, h + 0.044, z, r * f, 0.24, 15 * p + 2 * i, 4.86, 0.023, white, a * 0.84, r)
        }
        blade(x - 0.3 * f, 0.31, z, 0.47 * f, 1.56 + k, 0.11, c, 0.72 * a, white)
        break
      case 'zero':
        blade(X - 1.41 * f, 0.052, z, x - X + 1.66 * f, 0, 0.056, c, a, ice)
        glow(x, 0.11, z, 1.35, 0.41, c, a * 0.91)
        for (let i = 0; i < 11; i++) {
          const u = i / 11,
            h = (0.11 + 0.45 * u) * (0.69 + 0.25 * cos(i * 4.6)) * (1 + 0.61 * k)
          const l = X - f * 1.32 + u * (x - X + 1.49 * f)
          blade(l, 0.023, z, h * 0.77 * f, h, 0.076, c, a, ice, 0.23, 0.56 * a)
          blade(l, 0.023, z, h * 0.77 * f, h, 0.018, ice, a, white, 0.43)
        }
        slash(x - 0.53 * f, 0.17, z, f, 0.62, -0.29, 1.34, c, ice, a, 0.14)
    }
  }

  function skillShot(proj, actor, t, f, c, edge) {
    const { x, y } = proj,
      z = 0.21,
      spin = t * 18
    const tail = max(0.15, min(1.38, (x - actor.x) * f - 0.28))
    glow(x, y, z, 0.63, 0.47, c, 0.62)
    switch (actor.id) {
      case 'ronin': {
        const r = 0.5 + 0.03 * sin(t * 22)
        // Rising crescent with a white cutting edge and separate ember wake.
        slash(x - f * 0.34, y, z, f, r, -1.58, 2.88, c, edge, 1, 0.185)
        arc(x - f * 0.34, y, z, f * r, r * 0.92, -1.32, 2.31, 0.029, white, 1)
        for (let i = 0; i < 8; i++) {
          const u = (i * 0.37 + t * 2.2) % 1
          blade(x - f * tail * u, y + 0.38 * sin(i * 5) - u * 0.17, z, -f * 0.19, -0.051, 0.024, c, 1 - u, edge)
        }
        break
      }
      case 'jade':
        // Three hooked mantis vanes, seen edge-on at the tips of the orbit.
        for (let i = 0; i < 3; i++) {
          const b = spin + (i * tau) / 3,
            r = b + 1.16
          arc(x, y, z, 0.35 * f, 0.26, b, 1.75, 0.13, c, 1, 0.17, true, 13)
          arc(x, y, z, 0.36 * f, 0.27, b, 1.68, 0.028, edge, 1, 0.17, true, 13)
          blade(x, y, z, 0.34 * f * cos(r), 0.26 * sin(r), 0.052, c, 0.85, edge, 0.73, 0.44)
        }
        ring(x, y, z, 0.099, 0.044, edge, 1)
        star(x, y, z, 0.12, white, 0.96)
        break
      case 'specter':
        for (let j = -1; j <= 1; j += 2)
          arc(x, y, z, 0.29, 0.29, j * 0.72 + spin * 0.39, 1.97, 0.041, c, 0.9, 0.13, true, 9)
        // Low fissure with a dark central shard and alternating silver splinters.
        blade(x - f * tail, 0.08, z, f * (tail + 0.19), 0, 0.031, c, 0.78, white)
        for (let i = 0; i < 6; i++) {
          const u = (i * 0.29 + t * 3.7) % 1,
            h = 0.39 * (1 - u)
          blade(x - f * tail * u, y - 0.22, z, f * 0.24, h, 0.032, c, 1 - u, white)
        }
        blade(x - 0.44 * f, y, z, 0.69 * f, 0.036, 0.139, c, 0.96, white, 0.66)
        blade(x - 0.38 * f, y, z, 0.54 * f, 0.025, 0.088, dark, 0.71, c, 0.67, 0.96)
        arc(x, y, z, 0.19, 0.3, 0, tau, 0.038, edge, 0.89, 0.04, false, 4)
        break
      case 'tide':
        blade(x - tail * f, y, z, (tail + 0.24) * f, 0, 0.062, c, 1, white, 0.78)
        for (let i = -1; i <= 1; i += 2) {
          blade(x + 0.25 * f, y, z, -0.42 * f, i * 0.19, 0.061, edge, 1, white, 0.53)
          blade(x - 0.17 * f, y + i * 0.19, z, -0.16 * f, -i * 0.14, 0.046, c, 0.94, edge)
          for (let j = 0; j < 5; j++) {
            const u = (j * 0.2 + t * 2.9) % 1
            blade(x - f * u * tail, y + i * (0.11 + 0.09 * sin(6 * u)), z, -0.15 * f, i * 0.07, 0.023, c, 1 - u, edge)
          }
        }
        star(x + 0.13 * f, y, z, 0.14, edge, 1)
        break
      case 'cinder': {
        // A tumbling broken crust. Gaps between the facets expose molten seams.
        const r = 0.265 + 0.009 * sin(21 * t)
        glow(x, y, z, 0.52, 0.52, edge, 1.39)
        for (let i = 0; i < 10; i++) {
          const b = (i * tau) / 10 + spin * 0.37,
            d = b + 0.57
          const seam = 0.064 + 0.045 * sin(i * 2.9)
          const hx = x + f * seam * cos(b + 1.12),
            hy = y + seam * sin(b + 1.12)
          const R = r * (1 + 0.11 * cos(i * 7)),
            U = r * (1 + 0.11 * cos((i + 1) * 7))
          v(hx, hy, z, c, 0.72, 0.95)
          v(x + f * R * cos(b), y + R * sin(b), z, dark, 0.89, 0.92)
          v(x + f * U * cos(d), y + U * sin(d), z, dark, 1, 0.96)
          const u = (i * 0.1 + t * 2.9) % 1
          blade(
            x - f * (0.15 + tail * u),
            y + 0.2 * sin(i * 6.9) + u * 0.09,
            z,
            -0.31 * f,
            0.09,
            0.054,
            c,
            1 - u,
            edge,
          )
          if (i % 2 === 0)
            blade(
              x + f * R * cos(b),
              y + R * sin(b),
              z,
              0.08 * f * cos(d),
              0.08 * sin(d),
              0.046,
              dark,
              1,
              c,
              0.35,
              0.9,
            )
        }
        arc(x, y, z, r + 0.02, r + 0.02, spin * 0.37, 4.55, 0.052, c, 0.86)
        arc(x, y, z, r + 0.05, r + 0.05, spin * 0.37 + PI, 2.1, 0.036, c, 0.82)
        break
      }
      case 'regent':
        // Gilded thin blade with a foreshortened toothed rim.
        for (let i = 0; i < 12; i++) {
          const b = (i * tau) / 12 + spin * 1.48
          blade(
            x + 0.25 * f * cos(b),
            y + 0.075 * sin(b),
            z + 0.13 * sin(b),
            0.21 * f * cos(b + 0.47),
            0.067 * sin(b + 0.47),
            0.033,
            c,
            0.9,
            white,
            0.24,
          )
        }
        arc(x, y, z, 0.42, 0.109, 0, tau, 0.08, edge, 1, 0.17, false)
        blade(x - tail * f, y, z, f * (tail + 0.47), 0, 0.044, white, 0.91, edge)
        star(x, y, z, 0.21, c, 0.89)
    }
  }

  function projectile(proj, actor, t) {
    const id = actor.id,
      colors = palette[id] || palette.ronin,
      c = colors[0],
      edge = colors[1]
    const x = proj.x,
      y = proj.y,
      z = 0.13,
      f = Math.sign(proj.vx) || actor.facing || 1
    if (proj.move === 'skill') return skillShot(proj, actor, t, f, c, edge)
    const s = proj.move === 'super' ? 1.22 : 1,
      phase = t * 13 + (proj.pulse || 0) * 2.4
    const r = s * (1 + 0.046 * sin(phase))
    const trail = min(1, max(0.12, ((x - actor.x) * f - 0.39) / 1.31))
    glow(x, y, z, 0.7 * r, 0.57 * r, c, 0.78)
    switch (id) {
      case 'vanta':
        for (let i = 0; i < 3; i++) {
          const q = phase + (i * tau) / 3
          arc(x, y, z, 0.37 * r, 0.36 * r, q, 1.78, 0.078, c, 0.94, 0.15)
          star(x + 0.38 * r * cos(q), y + 0.36 * r * sin(q), z, 0.097, edge, 0.87)
        }
        for (let i = 0; i < 24; i++) {
          const b = (tau * i) / 24,
            d = (tau * (i + 1)) / 24
          v(x, y, z, dark, 1, 1)
          v(x + cos(b) * r * 0.224, y + sin(b) * r * 0.224, z, dark, 1, 1)
          v(x + cos(d) * r * 0.224, y + sin(d) * r * 0.224, z, dark, 1, 1)
        }
        ring(x, y, z, 0.249 * r, 0.044, edge, 1.17)
        arc(x, y, z, 0.39 * r, 0.098 * r, phase, tau, 0.048, c, 0.82, 0.16, false)
        star(x, y, z, 0.092 * s, white, 0.85)
        break
      case 'volt':
        for (let i = 0; i < 3; i++) {
          bolt(
            x - f * trail * (1.46 - i * 0.25),
            y + 0.23 * (i - 1),
            z,
            f * trail * (1.47 - i * 0.24),
            -0.23 * (i - 1),
            0.054 - i * 0.009,
            c,
            0.96,
            Math.floor(t * 32) + i * 4,
          )
        }
        blade(x - 0.86 * f * trail, y, z, f * (0.33 + 0.86 * trail), 0.034, 0.095, c, 1.13, white, 0.65)
        star(x, y, z, 0.3 * r, edge, 1)
        break
      case 'tide':
        for (let i = 0; i < 3; i++) {
          const h = 0.52 * r - 0.11 * i
          arc(x - f * (0.31 + i * 0.18), y - 0.066, z, f * h, h, -1.17, 3.72, 0.22, c, 0.87, 0.12)
          arc(x - f * (0.31 + i * 0.18), y - 0.066, z + 0.01, f * h, h, -1.17, 3.72, 0.041, edge, 1, 0.12)
        }
        for (let i = 0; i < 9; i++) {
          const p = (i * 0.38 + t * 2.3) % 1
          blade(
            x - f * p,
            y + 0.46 + 0.21 * sin(i * 4) * sin(p * PI) - p * 0.36,
            z,
            -0.064 * f,
            -p * 0.11,
            0.029,
            edge,
            1 - p,
            white,
          )
        }
        glow(x, y - 0.29, z, 1.18, 0.39, c, 0.73)
        break
      case 'orchid':
        blade(x - 0.89 * f, y, z, 1.17 * f, 0, 0.075 * s, c, 1.04, white, 0.69)
        for (let i = 0; i < 7; i++) {
          const u = i * 0.143,
            b = phase + u * 7
          blade(
            x - f * u,
            y + sin(b) * 0.163,
            z + cos(b) * 0.14,
            f * 0.15,
            0.115 * cos(b),
            0.042 * r,
            c,
            1 - u * 0.61,
            edge,
            0.41,
            0.36,
          )
        }
        star(x, y, z, 0.19 * s, edge, 1)
        break
      case 'gale':
        for (let i = -2; i <= 2; i++) {
          const h = (0.36 + i * 0.055) * r
          arc(x + i * 0.042 * f, y + 0.153 * i, z, h * f, 0.16, phase + i * 1.27, 4.87, 0.081, c, 0.94, h)
          arc(x + i * 0.042 * f, y + 0.163 * i, z, h * f, 0.17, phase + i * 1.27, 4.87, 0.029, white, 0.78, h)
        }
        blade(x - f * 0.29, y - 0.46, z, 0.49 * f, 0.9, 0.106, c, 0.74, white)
        break
      default: {
        // Zero's lance has a dark blue spine and counter-rotating ice fins.
        const dy = (proj.vy || 0) / max(0.001, abs(proj.vx || 0.1))
        blade(
          x - f * 1.36 * trail,
          y - 1.36 * trail * dy,
          z,
          f * (0.35 + 1.36 * trail),
          (0.35 + 1.36 * trail) * dy,
          0.147 * r,
          c,
          1,
          ice,
          0.73,
          0.72,
        )
        blade(
          x - f * 0.84 * trail,
          y - 0.84 * trail * dy,
          z,
          f * (0.35 + 0.84 * trail),
          (0.35 + 0.84 * trail) * dy,
          0.039 * s,
          edge,
          1.2,
          white,
        )
        for (let i = 0; i < 6; i++) {
          const b = phase + (tau * i) / 6,
            h = 0.29 * sin(b) * r,
            d = 0.41 + i * 0.072
          blade(
            x - f * d,
            y + h - d * dy,
            z + 0.22 * cos(b),
            0.6 * f,
            0.6 * dy - h,
            0.052 * r,
            c,
            0.86,
            edge,
            0.42,
            0.38,
          )
        }
        star(x + 0.12 * f, y, z, 0.23, ice, 0.96)
      }
    }
  }

  function draw(e, t, players) {
    const p = e.age / e.life,
      a = 1 - p
    switch (e.type) {
      case 'skill':
        skillTell(e, players[e.player], t)
        break
      case 'hit':
      case 'block':
      case 'ko':
        if (e.type === 'hit' && e.move === 'skill' && (e.id === 'tide' || e.id === 'vanta')) reel(e, players, t, a)
        impact(e, a)
        break
      case 'special':
      case 'super': {
        const actor = players[e.player]
        if (actor.action === e.type) charge(e, p, a, actor, t)
        break
      }
      case 'swing':
        if (e.move === 'skill') skillBurst(e, p, a, t)
        else swing(e, p, a)
        break
      case 'jump':
      case 'dash':
        floor(e.x, 0, 0.31 + 0.59 * p, 0.093, e.c, a * 0.79)
        if (e.type === 'dash') {
          for (let i = 0; i < 5; i++) {
            blade(
              e.x + e.f * 0.85,
              e.y + 0.28 + i * 0.19,
              0.16,
              -e.f * (1.55 + p),
              -0.06,
              0.035,
              e.c,
              a * 0.84,
              e.edge,
            )
          }
        }
    }
  }

  function update(match, events, t, dt) {
    const { players, projectiles } = match
    const delta = max(0, dt || 0)
    for (const e of bursts)
      if (e.life) {
        e.age += delta
        if (e.age >= e.life) e.life = 0
      }
    for (const s of sparks)
      if (s.life) {
        s.age += delta
        if (s.age >= s.life) s.life = 0
      }
    for (const event of events) spawn(event, players)
    if (projectiles) for (const proj of projectiles) projectile(proj, players[proj.player], t)
    for (const e of bursts) if (e.life) draw(e, t, players)
    for (const s of sparks) if (s.life) particle(s)
    flush()
  }
  return { update, dispose }
}
