// The server owns the clock, hit resolution and scores. Store only a few
// snapshots and interpolate movement by one packet, leaving discrete poses intact.
export function connect(params, receive) {
  const url = new URL('/ws',location.href)
  url.protocol = url.protocol==='https:' ? 'wss:' : 'ws:'
  const socket = new WebSocket(url)
  let closed = false
  const timeout = setTimeout(() => {
    if (!closed) receive({type:'error', reason:'Cannot reach the arena server.'})
    close()
  }, 12000)
  function send(data) {
    if (socket.readyState===WebSocket.OPEN) socket.send(JSON.stringify(data))
  }
  function close() {
    closed=true
    clearTimeout(timeout)
    send({type:'leave'})
    socket.close()
  }
  socket.onopen = () => send(params)
  socket.onmessage = e => {
    clearTimeout(timeout)
    if (!closed) receive(JSON.parse(e.data))
  }
  socket.onclose = () => {
    clearTimeout(timeout)
    if(!closed) receive({type:'error',reason:'Connection closed. Check your connection and try again.'})
    closed=true
  }
  return { send, close }
}

export function createTimeline() {
  let a,b,arrival
  const events=[]
  function push(snapshot, now) {
    a = b
    b = snapshot
    arrival = now
    events.push(...snapshot.events)
    if(events.length>48) events.splice(0, events.length-48)
  }
  function read(now) {
    const out={...b,events:events.splice(0)}
    if(!a || b.round!==a.round || b.tick-a.tick>6 || b.phase!==a.phase) return out
    const alpha=Math.min(1, Math.max(0,(now-arrival)*.03))
    const lerp=(x,y)=>x+(y-x)*alpha
    function mix(old,p){
      return {...p,x:lerp(old.x,p.x),y:lerp(old.y,p.y)}
    }
    out.players=b.players.map((p,i)=>{
      const old=a.players[i]
      const player=mix(old,p)
      if(p.connected && !old.connected) return p
      if(p.action===old.action && p.progress>=old.progress) player.progress=lerp(old.progress,p.progress)
      return player
    })
    out.projectiles=b.projectiles.map(p=>{
      const old=a.projectiles.find(v=>v.id===p.id)
      return old?mix(old,p):p
    })
    return out
  }
  return { push, read }
}
