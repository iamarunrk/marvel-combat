import { INPUT } from './shared/combat.js'

// In a single-player viewport both key sets drive the same player.
const keyboard = [
  { KeyA:'left', KeyD:'right', KeyW:'up', KeyS:'down', KeyF:'light', KeyG:'heavy', KeyH:'kick', KeyR:'guard', KeyT:'special', KeyY:'super', Space:'dash' },
  { ArrowLeft:'left', ArrowRight:'right', ArrowUp:'up', ArrowDown:'down', KeyJ:'light', KeyK:'heavy', KeyL:'kick', KeyU:'guard', KeyI:'special', KeyO:'super', ShiftRight:'dash', ShiftLeft:'dash' }
]
const padBindings = ['kick','guard','light','heavy','dash','special',null,'super',null,null,null,null,'up','down','left','right']
export function createInput({ local, touch, change, pause }) {
  const keys = new Set(), touches = new Map(), pressed = [0,0], latched = [0,0]
  const pads = [0,0]
  const controller = new AbortController()
  const {signal} = controller
  let wasPaused = false, enabled = true
  function collect() {
    const mask = [...pads]
    for(const key of keys) {
      keyboard.forEach((map,i)=>{ if (map[key]) mask[i] |= INPUT[map[key]] })
    }
    for (const {index, action} of touches.values()) mask[index] |= INPUT[action]
    if(!local) mask[0] |= mask[1]
    for (let i=0;i<2;i++) {
      if(!enabled) mask[i]=0
      const edges=mask[i] & ~pressed[i]
      latched[i] |= edges
      if (edges & INPUT.dash) latched[i] |= mask[i] & (INPUT.left | INPUT.right)
      if (edges & INPUT.kick) latched[i] |= mask[i] & INPUT.down
      const chord=INPUT.down | INPUT.special
      if ((mask[i] & chord) === chord && (pressed[i] & chord) !== chord) latched[i] |= chord
      if (pressed[i] !== mask[i]) {
        pressed[i] = mask[i]
        if(i===0) change?.(mask[i])
      }
    }
  }
  function keyChange(event) {
    if(!enabled) return
    // A modifier can be pressed after a combat key. Never drop its release.
    if(event.type==='keydown' && (event.metaKey || event.ctrlKey || event.altKey)) return
    if (!keyboard.some(map=>map[event.code])) return
    event.preventDefault()
    if (event.repeat) return
    if(event.type==='keydown') keys.add(event.code)
    else keys.delete(event.code)
    collect()
  }
  function clear() {
    keys.clear(); touches.clear(); pads.fill(0); latched.fill(0)
    touch.querySelectorAll('.held').forEach(b=>b.classList.remove('held'))
    collect()
  }
  function onPoint(event) {
    const old=touches.get(event.pointerId)
    if (!old && event.type!=='pointerdown') return
    const target = event.type==='pointermove' ? document.elementFromPoint(event.clientX,event.clientY) : event.target
    const button = target?.closest('[data-action]')
    if(old?.button===button && event.type==='pointermove') return
    old?.button?.classList.remove('held')
    if((event.type==='pointerdown'||event.type==='pointermove') && enabled) {
      if(event.type==='pointerdown') {
        if(!button) return
        touch.setPointerCapture(event.pointerId)
      }
      button?.classList.add('held')
      touches.set(event.pointerId,{ button, index:Number(button?.dataset.player || 0), action:button?.dataset.action })
    } else touches.delete(event.pointerId)
    collect()
  }
  for (const type of ['keydown','keyup']) window.addEventListener(type,keyChange,{signal})
  for (const type of ['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture']) touch.addEventListener(type,onPoint,{signal})
  window.addEventListener('blur',clear,{signal})
  return {
    poll() {
      const list=Array.from(navigator.getGamepads?.() || []).filter(Boolean).slice(0,2)
      let start=false, dirty=false
      for (let p=0;p<2;p++) {
        const pad=list[p]
        let bits=0
        if(pad) {
          start ||= !!pad.buttons[9]?.pressed
          padBindings.forEach((action,i)=>{ if(action && pad.buttons[i]?.pressed) bits |= INPUT[action] })
          if(pad.axes[0] < -.42) bits |= INPUT.left
          if(pad.axes[0] > .42) bits |= INPUT.right
          if(pad.axes[1] < -.58) bits |= INPUT.up
          if(pad.axes[1] > .58) bits |= INPUT.down
        }
        if(pads[p]!==bits) { pads[p]=bits; dirty=true }
      }
      if(start&&!wasPaused) pause()
      wasPaused=start
      if(dirty) collect()
    },
    sample(){
      const frame=[pressed[0]|latched[0],pressed[1]|latched[1]]
      latched.fill(0)
      return frame
    },
    enable(value) { enabled=value; clear() },
    dispose() { controller.abort() }
  }
}
