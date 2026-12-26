// The server cannot resume a dropped session. Only an explicit user action
// should create a room, join one or re-enter matchmaking.
export function connect(params, receive) {
  const unavailable='Cannot reach the arena. Check your connection and try again. Online play requires WebSockets.'
  const lost='Connection lost. Open Online to play again.'
  let socket, timeout, closed=false, answered=false, held=0
  const doc=globalThis.document

  function send(data) {
    if(closed || !socket || socket.readyState!==WebSocket.OPEN) return
    if(data.type==='input') {
      if(doc?.hidden && data.mask) return
      held=data.mask
    }
    socket.send(JSON.stringify(data))
  }
  function release() {
    if(held) send({type:'input',mask:0})
  }
  function visibility() {
    if(doc.hidden) release()
  }
  function close() {
    if(closed) return
    send({type:'leave'})
    closed=true
    clearTimeout(timeout)
    doc?.removeEventListener('visibilitychange',visibility)
    doc?.removeEventListener('freeze',release)
    socket?.close()
  }
  function fail() {
    if(closed) return
    close()
    receive({type:'error',reason:answered?lost:unavailable})
  }

  const client={send,close}
  try {
    const url=new URL('/ws',location.href)
    url.protocol=url.protocol==='https:'?'wss:':'ws:'
    socket=new WebSocket(url)
  } catch {
    // Let the caller finish assigning the handle before the UI calls close().
    queueMicrotask(fail)
    return client
  }
  doc?.addEventListener('visibilitychange',visibility)
  doc?.addEventListener('freeze',release)
  timeout=setTimeout(fail,12000)
  socket.onopen=()=>send(params)
  socket.onerror=socket.onclose=fail
  socket.onmessage=e=>{
    if(closed) return
    let msg
    try { msg=JSON.parse(e.data) } catch { return fail() }
    if(typeof msg?.type!=='string') return fail()
    if(!answered) {
      if(!['waiting','start','error','left'].includes(msg?.type)) return fail()
      clearTimeout(timeout)
      answered=true
    }
    receive(msg)
  }
  return client
}

const tickMs=1000/60, packetMs=2*tickMs
const staleMs=250

// Schedule movement in server tick order. Each snapshot gets a fixed local
// presentation time, so neither an early packet nor a faster display can
// restart a blend. Discrete state and events always come from the server.
export function createTimeline() {
  const frames=[], events=[]
  let arrival, lastRead, jitter=0

  function push(snapshot, now) {
    const prev=frames.at(-1)
    const ticks=prev?snapshot.tick-prev.state.tick:0
    if(prev && ticks<=0) return

    let due=prev?now+packetMs:null
    if(prev) {
      const gap=now-arrival, elapsed=ticks*tickMs
      if(gap>staleMs || ticks>6) {
        frames.length=0
        due=null
        jitter=0
        if(gap>staleMs) events.length=0
      } else if(prev.due==null) {
        // The ready barrier can last seconds. Start the clock on live data.
        prev.due=now
      } else {
        // RFC 3550 interarrival jitter. Add at most 24 ms to one packet
        // of buffering and correct clock drift by at most 2 ms per update.
        jitter+=(Math.abs(gap-elapsed)-jitter)/16
        const expected=prev.due+elapsed
        const error=due+Math.min(24,jitter*1.5)-expected
        due=expected+Math.max(-2,Math.min(2,error/12))
        if(Math.abs(due-now)>3*packetMs) {
          frames.length=0
          due=now+packetMs
        }
      }
      // Snap both roots on contact so the effect, pose and hitstop agree.
      const old=prev.state
      if(snapshot.round!==old.round || snapshot.phase!==old.phase || snapshot.pause ||
         snapshot.events.some(e=>e.type==='hit' || e.type==='block') ||
         snapshot.players.some((p,i)=>p.connected && !old.players[i].connected)) frames.length=0
    }
    frames.push({state:snapshot,due})
    if(frames.length>5) frames.shift()
    arrival=now
    lastRead??=now
    events.push(...snapshot.events)
    if(events.length>48) events.splice(0,events.length-48)
  }

  function read(now) {
    const latest=frames.at(-1)
    if(!latest) return {events:[]}
    const state=latest.state
    const resumed=now-lastRead>staleMs
    lastRead=now
    if(resumed) {
      // A hidden tab may still receive snapshots without rendering. Don't
      // play seconds of old impact sounds or rewind after snapping forward.
      frames.splice(0,frames.length-1)
      while(events.length && (now-arrival>staleMs || state.tick-events[0].tick>6)) events.shift()
    }
    const out={...state,events:events.splice(0)}
    if(frames.length===1 || now>=latest.due) return out

    let end=frames.length-1
    while(end>1 && now<frames[end-1].due) end--
    const a=frames[end-1], b=frames[end]
    const alpha=Math.max(0,(now-a.due)/(b.due-a.due))
    const lerp=(x,y)=>x+(y-x)*alpha
    out.players=state.players.map((p,i)=>{
      const from=a.state.players[i], to=b.state.players[i]
      const player={...p,x:lerp(from.x,to.x),y:lerp(from.y,to.y)}
      // Never blend through an action change, restart or stance loop, even
      // when the movement buffer spans more than one packet.
      for(let j=frames.length-1;j>=end;j--) {
        const left=frames[j-1].state.players[i], right=frames[j].state.players[i]
        if(left.action!==right.action || left.progress>right.progress || left.actionTick>right.actionTick) {
          player.progress=right.progress
          player.actionTick=right.actionTick
          return player
        }
      }
      player.progress=lerp(from.progress,to.progress)
      if(p.actionTick!=null) player.actionTick=lerp(from.actionTick,to.actionTick)
      return player
    })
    out.projectiles=state.projectiles.map(p=>{
      const from=a.state.projectiles.find(s=>s.id===p.id)
      // A newly spawned shot starts at its first confirmed position.
      let to=p
      for(let j=end;j<frames.length-1;j++) {
        const shot=frames[j].state.projectiles.find(s=>s.id===p.id)
        if(shot) { to=shot; break }
      }
      if(!from) return {...p,x:to.x,y:to.y}
      return {...p,x:lerp(from.x,to.x),y:lerp(from.y,to.y)}
    })
    return out
  }

  // Client-observed timings in ms, not round-trip latency. Poll at HUD rate.
  function stats(now=performance.now()) {
    return {
      ageMs:arrival==null?null:Math.max(0,now-arrival),
      jitterMs:jitter,
      bufferMs:frames.length>1?Math.max(0,frames.at(-1).due-now):0
    }
  }
  return {push,read,stats}
}
