import { createWorld } from './renderer.js'
import { createMatch, step } from './shared/combat.js'
import { createTimeline } from './network.js'
import { sound } from './audio.js'
import { createHUD } from './hud.js'
import { createInput } from './input.js'

const stepMs=1000/60

export async function startMatch({ selection, options, remote, send, onPause, onFinish }) {
  const {mode,picks,level}=selection
  const me=remote?.player??0
  const stage=remote?.stage??selection.stage
  const online=Boolean(remote)
  const timeline=createTimeline()
  const local=remote?.match ?? createMatch(picks[0],picks[1],{cpu:mode===0?level+1:0,seed:Math.floor(Math.random()*4294967296)})
  const canvas=document.querySelector('#world')
  const world=await createWorld(canvas,local,stage,options)
  document.body.classList.toggle("mirror",local.players[0].id===local.players[1].id)
  const hud=createHUD(document.querySelector('#hud'),local,mode,me,options)
  let stopped=false,paused=false,over=false,frameId,previous=0,accumulator=0
  let fpsTime=0,frames=0,stats
  const input=createInput({
    local:mode===1,touch:hud.touch,pause:onPause,
    change:online?mask=>send({type:'input',mask}):undefined,
  })
  if (online) timeline.push(local,performance.now())
  hud.update(local,performance.now())

  function render(now) {
    if (stopped || over) return
    frameId=requestAnimationFrame(render)
    const elapsed=previous?Math.max(0,now-previous):0
    previous=now
    input.poll()
    if(paused) return
    let state=local, events=[]
    if (online) {
      state=timeline.read(now)
      events=state.events
    } else {
      accumulator=Math.min(accumulator+elapsed,250)
      while(accumulator>=stepMs && state.phase!=='over'){
        step(state,input.sample())
        events.push(...state.events)
        accumulator-=stepMs
      }
    }
    for (const e of events) sound(e.type,e.x)
    world.frame(state,events,elapsed/1000)
    hud.update(state,now)
    hud.track(world.project)
    if (options.stats) {
      fpsTime+=elapsed
      frames++
      if(fpsTime>=600) {
        stats=world.stats()
        hud.perf(Math.round(frames*1000/fpsTime)+' FPS  ·  '+stats.calls+' draws  ·  '+stats.ratio.toFixed(2)+'×')
        frames=fpsTime=0
      }
    }
    if(state.phase==='over') {
      over=true
      input.enable(false)
      onFinish(state)
    }
  }
  frameId=requestAnimationFrame(render)
  return {
    push(snapshot) { timeline.push(snapshot,performance.now()) },
    focus(value) {
      paused=!online && !value
      input.enable(value)
      previous=0
    },
    ids:local.players.map(p=>p.id),
    me,
    stop(){
      stopped=true
      cancelAnimationFrame(frameId)
      input.dispose()
      world.dispose()
    }
  }
}
