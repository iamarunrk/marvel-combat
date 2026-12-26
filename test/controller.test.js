import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readPad } from '../src/controller.js'

function controller() {
  const state={}
  return (now,down=[],axes=[0,0])=>readPad(state,{
    axes,buttons:Array.from({length:17},(_,i)=>({pressed:down.includes(i)}))
  },now)
}

test('directions step immediately, then repeat by elapsed time without catch-up bursts',()=>{
  const pad=controller()
  assert.equal(pad(0,[15]),'right')
  assert.equal(pad(379,[15]),'')
  assert.equal(pad(380,[15]),'right')
  assert.equal(pad(509,[15]),'')
  assert.equal(pad(510,[15]),'right')
  assert.equal(pad(1500,[15]),'right')
  assert.equal(pad(1516,[15]),'')
  assert.equal(pad(1532,[12]),'up')
  assert.equal(pad(1548), '')
  assert.equal(pad(1564,[12]),'up')
})

test('stick rejects drift, latches one diagonal axis and yields to the D-pad',()=>{
  const pad=controller()
  assert.equal(pad(0,[],[.31,-.4]),'')
  assert.equal(pad(16,[],[.72,-.67]),'right')
  assert.equal(pad(32,[],[.67,-.72]),'')
  assert.equal(pad(48,[],[.4,-.9]),'up')
  assert.equal(pad(64,[],[0,-.42]),'')
  assert.equal(pad(80,[],[0,-.7]),'')
  assert.equal(pad(96,[13],[0,-1]),'down')
  assert.equal(pad(112,[14,15]),'')
})

test('Start, back and confirm fire once and suppress held movement across menus',()=>{
  const pad=controller()
  assert.equal(pad(0,[13]),'down')
  assert.equal(pad(400,[13,0,1,9]),'start')
  assert.equal(pad(2400,[13,0,1,9]),'')
  assert.equal(pad(2500,[13,0]),'')
  assert.equal(pad(2600,[13]),'')
  assert.equal(pad(2700,[1]),'back')
  assert.equal(pad(5000,[1]),'')
  assert.equal(pad(5100,[0]),'accept')
  assert.equal(pad(9000,[0]),'')
})
