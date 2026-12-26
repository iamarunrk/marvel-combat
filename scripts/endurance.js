// Local real-time multiplayer endurance run. Pass a UTC stop timestamp or let
// all 144 ordered matchups finish once. No traffic goes to the preview.
import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { WebSocket } from 'ws'
import { attachRooms } from '../server/rooms.js'
import { IDS, INPUT as B } from '../src/shared/combat.js'

const server=createServer()
const stop=attachRooms(server)
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const readyAt=Date.now()
const until=process.argv[2]?Date.parse(process.argv[2]):Infinity
const totals={matches:0,snapshots:0,hits:0,supers:0,rounds:0,bytes:0}
function plan(m,i,seed) {
  const p=m.players[i], other=m.players[1-i]
  if(m.phase!=='fight') return 0
  const dir=p.x<other.x?B.right:B.left
  const distance=Math.abs(p.x-other.x)
  const strategy=(Math.floor(m.tick/14)+i*5+seed)%13
  if(strategy===2) return B.guard
  if(strategy===5) return dir|B.up|B.kick
  if(p.energy>=100) return B.super
  if(!p.cooldown && strategy<10) return B.special|(strategy%2?B.down:0)
  if(distance>1.42) return dir|(strategy===0?B.dash:0)
  return [B.light,B.heavy,B.kick,B.kick|B.down][strategy%4]
}
function duel(seed){
  const ids=[IDS[seed%12],IDS[(Math.floor(seed/12)+seed*5)%12]]
  const stage=(seed+Math.floor(seed/12))%4
  return new Promise((resolve,reject)=>{
    let done=false
    const waiting=new Map()
    const clients=[]
    const last=[0,0]
    const watchdog=setTimeout(()=>end(Error('Match timed out')),370000)
    const deadline=Number.isFinite(until)?setTimeout(()=>end(),Math.max(0,until-Date.now())):null
    function end(err){
      if(done) return
      done=true
      clearTimeout(watchdog)
      clearTimeout(deadline)
      clients.forEach(c=>c.close())
      if(err) reject(err)
      else resolve()
    }
    function client(i,code){
      const ws=new WebSocket('ws://127.0.0.1:'+server.address().port+'/ws')
      clients.push(ws)
      const send=msg=>ws.send(JSON.stringify(msg))
      ws.on('error',end)
      ws.on('close',()=>end(Error('Unexpected disconnect')))
      ws.on('open',()=>send({type:i?'join':'host',code,id:ids[i],stage}))
      ws.on('message',data=>{
        if(done)return
        const packet=JSON.parse(data)
        if(packet.type==='waiting') return client(1,packet.code)
        if(packet.type==='start'){
          assert.equal(packet.stage,stage)
          assert.deepEqual(packet.match.players.map(p=>p.id),ids)
          return send({type:'ready'})
        }
        assert.equal(packet.type,'state')
        const m=packet.match
        assert.ok(m.tick===last[i]+2||(m.phase==='over'&&m.tick===last[i]+1))
        last[i]=m.tick
        for(const p of m.players) assert.ok(Number.isFinite(p.x)&&Math.abs(p.x)<=5 && p.hp>=0 && p.hp<=100)
        if(m.phase!=='over') send({type:'input',mask:plan(m,i,seed)})
        if(!waiting.has(m.tick)){waiting.set(m.tick,data);return}
        assert.ok(data.equals(waiting.get(m.tick)),'Different snapshots on the two clients')
        waiting.delete(m.tick)
        totals.snapshots++
        totals.bytes+=data.length
        for (const e of m.events) {
          if(e.type==='hit') totals.hits++
          if(e.type==='super') totals.supers++
        }
        if(m.phase==='over'){
          assert.equal(waiting.size,0)
          totals.matches++
          totals.rounds+=m.round
          console.log(new Date().toISOString(),ids.join('/'),m.wins.join('-'),JSON.stringify(totals))
          end()
        }
      })
    }
    client(0)
  })
}
try {
  while(Date.now()<until && (Number.isFinite(until)||totals.matches<144)) await duel(totals.matches)
  console.log('Complete',JSON.stringify(totals),totals.snapshots*1000/(Date.now()-readyAt),'Hz')
}finally{
  stop()
  server.close()
}
