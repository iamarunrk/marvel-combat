import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createTimeline } from '../src/network.js'
import { createMatch, step, IDS, INPUT } from '../src/shared/combat.js'
import { fighters } from '../src/catalog.js'
import { createFighter } from '../src/actors/models.js'
import { poseFighter } from '../src/actors/motion.js'
import { Scene } from 'three'

test('every fighter can be selected and posed in either direction',()=>{
  assert.deepEqual(Object.keys(fighters),IDS)
  const scene=new Scene()
  for(const id of IDS){
    const actor=createFighter(id)
    scene.add(actor.root)
    for(const facing of [-1,1]) {
      for(const action of ['select','idle','light','guard','kick','special','skill','super','ko']){
        for(const progress of [0,.33,.6,1]){
          poseFighter(actor,{id,action,x:-facing,y:0,facing,progress,low:action==='guard'},progress,1/60)
          actor.root.updateMatrixWorld()
          for(const joint of Object.values(actor.joints))assert.ok(joint.matrixWorld.elements.every(Number.isFinite),id+' '+action)
        }
      }
    }
    actor.root.removeFromParent()
    actor.dispose()
  }
})
test('network interpolation keeps action changes and emits each event once',()=>{
  const timeline=createTimeline()
  const match=createMatch('brass','tide')
  for(let i=0;i<90;i++)step(match,[0,0])
  const start=structuredClone(match)
  timeline.push(start,100)
  step(match,[INPUT.right,0]); step(match,[INPUT.right,0])
  timeline.push(match,133)
  const midway=timeline.read(133+1000/60)
  assert.equal(midway.players[0].action,'walk')
  assert.ok(Math.abs(midway.players[0].x-(start.players[0].x+match.players[0].x)*.5)<.001)
  assert.equal(midway.events.filter(e=>e.type==='fight').length,1)
  assert.equal(timeline.read(140).events.length,0)
  assert.equal(timeline.read(200).players[0].x,match.players[0].x)
})
test('timeline never interpolates across rounds or replays an old burst after tab suspension',()=>{
  const timeline=createTimeline()
  const m=createMatch('volt','cinder')
  for(let i=0;i<100;i++){
    timeline.push({...m,tick:i*2,events:[{type:'hit',tick:i*2}]},i)
  }
  const view=timeline.read(100)
  assert.equal(view.events.length,48)
  assert.equal(view.events.at(-1).tick,198)
  const n=createMatch('volt','cinder')
  n.round=2; n.players[0].x=-3.5; n.tick=200
  timeline.push(n,105)
  assert.equal(timeline.read(106).players[0].x,-3.5)
})

test('releasing a key with a modifier clears held input and leaves shortcuts alone', async t=>{
  const {createInput}=await import('../src/input.js')
  const previous=globalThis.window
  globalThis.window=new EventTarget()
  const changes=[]
  const controls=createInput({local:true,touch:new EventTarget(),change:mask=>changes.push(mask)})
  t.after(()=>{controls.dispose(); if(previous)globalThis.window=previous; else delete globalThis.window})
  for(const key of ['metaKey','ctrlKey','altKey']){
    const fire=(type,modified)=>window.dispatchEvent(Object.assign(new Event(type),{code:'KeyF',[key]:modified}))
    fire('keydown',false)
    assert.equal(controls.sample()[0],INPUT.light)
    fire('keyup',true)
    assert.equal(controls.sample()[0],0)
    fire('keydown',true)
    assert.equal(controls.sample()[0],0)
  }
  assert.deepEqual(changes,[16,0,16,0,16,0])
})

test('a short sweep or dash retains the previously held direction until sampled', async t=>{
  const {createInput}=await import('../src/input.js')
  const previous=globalThis.window
  globalThis.window=new EventTarget()
  const controls=createInput({local:true,touch:new EventTarget()})
  t.after(()=>{controls.dispose(); if(previous)globalThis.window=previous; else delete globalThis.window})
  const fire=(type,code)=>window.dispatchEvent(Object.assign(new Event(type),{code}))
  for(const [modifier,move,expected] of [
    ['KeyA','Space',INPUT.left|INPUT.dash],
    ['KeyS','KeyH',INPUT.down|INPUT.kick],
    ['KeyS','KeyT',INPUT.down|INPUT.special]
  ]){
    fire('keydown',modifier)
    controls.sample()
    fire('keydown',move)
    fire('keyup',move)
    fire('keyup',modifier)
    assert.equal(controls.sample()[0],expected)
    assert.equal(controls.sample()[0],0)
  }
})
