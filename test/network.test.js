import test from 'node:test'
import assert from 'node:assert/strict'
import { connect, createTimeline } from '../src/network.js'

const packet=1000/30
function snapshot(tick,changes={}) {
  return {
    tick,round:1,phase:'fight',pause:0,events:[],
    players:[{x:tick,y:tick/2,action:'walk',progress:tick/1000,actionTick:tick,hp:100}],
    projectiles:[{id:1,x:tick*2,y:1}],
    ...changes
  }
}

test('ordered 30 Hz jitter stays smooth across display rates without predicting motion',()=>{
  // Constant speed, 70 ms one-way delay and deterministic +/-12 ms jitter.
  let seed=923
  const arrivals=Array.from({length:300},(_,i)=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return 70+i*packet+12*(2*seed/2**32-1)
  })
  for(const hz of [30,60,90,120,144,240]) {
    const timeline=createTimeline()
    let i=0, previous=0, squared=0, count=0
    for(let frame=0;i<arrivals.length;frame++) {
      const now=frame*1000/hz
      while(arrivals[i]<=now) {
        timeline.push(snapshot(i*2),arrivals[i])
        i++
      }
      if(!i) continue
      const view=timeline.read(now)
      const {x,actionTick}=view.players[0]
      assert.equal(view.tick,2*(i-1))
      assert.ok(previous<=x && x<=view.tick)
      assert.equal(actionTick,x)
      assert.equal(view.projectiles[0].x,2*x)
      if(now>2000) {
        squared+=((x-previous)*hz/60-1)**2
        count++
        assert.ok(now-70-x*1000/60<65,'Excessive buffering')
      }
      previous=x
    }
    assert.ok(Math.sqrt(squared/count)<.05,'Uneven movement at '+hz+' Hz')
  }
})

test('an early packet preserves the prior blend, with immediate action changes and shot removal',()=>{
  const line=createTimeline()
  line.push(snapshot(0),0)
  line.push(snapshot(2),packet)
  const mid=packet*1.5
  const x=line.read(mid).players[0].x
  const kick={x:4,y:1,action:'kick',progress:0,actionTick:0}
  line.push(snapshot(4,{players:[kick],projectiles:[{id:2,x:7,y:0}]}),mid)
  const view=line.read(mid)
  assert.deepEqual(view.players[0],{...kick,x,y:x/2})
  assert.deepEqual(view.projectiles,[{id:2,x:7,y:0}])
  assert.equal(line.read(200).players[0].x,4)
  assert.equal(line.stats(200).bufferMs,0)
})

test('contacts, hitstop, restarts, phase boundaries and the final odd tick are authoritative',()=>{
  const line=createTimeline()
  line.push(snapshot(20),0)
  const hit={type:'hit',tick:22}
  const contact=snapshot(22,{events:[hit],pause:2})
  contact.players[0].connected=true
  line.push(contact,packet)
  line.push(contact,packet+1)
  line.push(snapshot(20),packet+2)
  assert.deepEqual(line.read(packet+3),contact)
  assert.deepEqual(line.read(packet+4).events,[])
  const restarted=snapshot(24)
  restarted.players[0].actionTick=0
  restarted.players[0].progress=0
  line.push(restarted,2*packet)
  assert.equal(line.read(2*packet+3).players[0].actionTick,0)
  const over=snapshot(25,{phase:'over',winner:0,events:[{type:'over',tick:25}]})
  line.push(over,2.5*packet)
  assert.deepEqual(line.read(2.5*packet),over)
})

test('suspension with or without network traffic skips stale effects and rebases timing',()=>{
  const line=createTimeline()
  assert.equal(line.stats(0).ageMs,null)
  line.push(snapshot(0),0)
  line.read(1)
  for(let i=1;i<=60;i++) line.push(snapshot(i*2,{events:[{type:'swing',tick:i*2}]}),i*packet)
  const resumed=line.read(2010)
  assert.equal(resumed.players[0].x,120)
  assert.deepEqual(resumed.events.map(e=>e.tick),[114,116,118,120])
  assert.deepEqual(line.read(2020).events,[])
  assert.ok(Math.abs(line.stats(2020).ageMs-20)<1e-6)
  line.push(snapshot(122),5000)
  assert.equal(line.read(5000).players[0].x,122)
  assert.equal(line.stats(5000).jitterMs,0)
  line.push(snapshot(124),5000+packet)
  line.push(snapshot(126),5010+packet*2)
  const stats=line.stats(5010+packet*2)
  assert.ok(Math.abs(stats.jitterMs-10/16)<1e-6)
  assert.ok(stats.bufferMs>0 && stats.bufferMs<packet)
})

function fixture(t) {
  const saved=globalThis.WebSocket
  const sockets=[], messages=[]
  class Socket {
    static OPEN=1
    readyState=0
    sent=[]
    constructor(url) { this.url=url.href; sockets.push(this) }
    open() { this.readyState=1; this.onopen() }
    send(data) { this.sent.push(JSON.parse(data)) }
    close() { this.readyState=3 }
  }
  globalThis.WebSocket=Socket
  globalThis.location={href:'https://example.invalid/?room=ABC123'}
  globalThis.document=new EventTarget()
  const client=connect({type:'quick',id:'volt'},msg=>messages.push(msg))
  t.after(()=>{
    client.close()
    globalThis.WebSocket=saved
    delete globalThis.location
    delete globalThis.document
  })
  return {client,sockets,socket:sockets[0],messages}
}

test('a failed upgrade and subsequent close report once, without requeueing',t=>{
  const {socket,sockets,messages}=fixture(t)
  assert.equal(socket.url,'wss://example.invalid/ws')
  socket.onerror()
  socket.onclose()
  socket.open()
  assert.equal(messages.length,1)
  assert.equal(messages[0].type,'error')
  assert.match(messages[0].reason,/WebSocket/)
  assert.equal(sockets.length,1)
  assert.deepEqual(socket.sent,[])
})

test('cancellation silences late callbacks, including a blocked constructor',async t=>{
  const {client,socket,messages}=fixture(t)
  client.close()
  socket.onclose()
  socket.open()
  assert.deepEqual(socket.sent,[])
  globalThis.WebSocket=class {constructor(){throw Error('Unavailable')}}
  const cancel=connect({type:'host'},m=>messages.push(m))
  cancel.close()
  connect({type:'quick'},m=>messages.push(m))
  assert.deepEqual(messages,[])
  await Promise.resolve()
  assert.equal(messages.length,1)
  assert.equal(messages[0].type,'error')
})

test('visibility loss and freeze release held controls, and close leaves just once',t=>{
  const {client,socket,messages}=fixture(t)
  socket.open()
  socket.onmessage({data:'{"type":"waiting"}'})
  const press=()=>client.send({type:'input',mask:2})
  press()
  document.hidden=true
  document.dispatchEvent(new Event('visibilitychange'))
  press()
  document.hidden=false
  document.dispatchEvent(new Event('visibilitychange'))
  press()
  document.dispatchEvent(new Event('freeze'))
  client.close()
  client.close()
  socket.onclose()
  assert.deepEqual(messages,[{type:'waiting'}])
  assert.deepEqual(socket.sent.map(m=>m.mask??m.type),['quick',2,0,2,0,'leave'])
})
