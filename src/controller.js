// W3C standard button order. Only directions repeat.
const buttons = ['accept','back','random','stage','previous','next','decrease','increase','controls','start','swap','settings']

function direction(pad, previous) {
  const b=pad.buttons
  if(b[12]?.pressed) return b[13]?.pressed?'':'up'
  if(b[13]?.pressed) return 'down'
  if(b[14]?.pressed) return b[15]?.pressed?'':'left'
  if(b[15]?.pressed) return 'right'
  const x=pad.axes[0]||0, y=pad.axes[1]||0
  // Stick hysteresis avoids extra steps from drift and noisy diagonals.
  const horizontal=x<0?'left':'right', vertical=y<0?'up':'down'
  const ax=Math.abs(x), ay=Math.abs(y)
  if (previous===horizontal && ax>.34 && ay<ax+.16) return previous
  if (previous===vertical && ay>.34 && ax<ay+.16) return previous
  if (Math.max(ax,ay)<.56) return ''
  return ax>=ay?horizontal:vertical
}

export function readPad(state,pad,now) {
  let held=0
  for(let i=0;i<buttons.length;i++) if(pad.buttons[i]?.pressed) held |= 1<<i
  const edges=held & ~state.held
  state.held=held
  const dir=direction(pad,state.dir)
  const changed=state.dir!==dir
  state.dir=dir
  if(edges) {
    state.repeat=Infinity
    if(edges & (1<<9)) return 'start'
    if(edges & 2) return 'back'
    return buttons.find((_,i)=>edges & (1<<i))
  }
  if(!dir || (!changed && now<state.repeat)) return ''
  state.repeat=now+(changed?380:130)
  return dir
}

const offsets={up:-6,down:6,left:-1,right:1}
function moveFocus(modal,dir,focus) {
  const step=Math.sign(offsets[dir])
  const vertical=dir==='up'||dir==='down'
  if(vertical && modal.querySelector('.bindings') && modal.scrollHeight>modal.clientHeight) {
    modal.scrollTop+=step*modal.clientHeight*.65
    if(modal.scrollTop<=0) focus(modal.querySelector('header button'))
    if(modal.scrollTop+modal.clientHeight>=modal.scrollHeight-1) focus(modal.querySelector('.actions button'))
    return
  }

  // Read geometry only on a navigation step. Group arena cards, option rows
  // and the Join form by their rendered positions, including on narrow screens.
  const rows=[]
  for(const el of modal.querySelectorAll('button:enabled,input:enabled')) {
    if(el.closest('header,[inert]') || !el.getClientRects().length) continue
    const r=el.getBoundingClientRect()
    const item={el,x:r.left+r.width/2,y:r.top+r.height/2}
    if(!rows.length || Math.abs(rows.at(-1)[0].y-item.y)>5) rows.push([])
    rows.at(-1).push(item)
  }
  if(!rows.length) return
  const index=rows.findIndex(row=>row.some(i=>i.el===document.activeElement))
  if(index<0) return focus(rows[step>0?0:rows.length-1][0].el)
  const row=rows[index]
  const column=row.findIndex(i=>i.el===document.activeElement)
  if(!vertical && row.length>1) return focus(row[(column+step+row.length)%row.length].el)
  const next=rows[(index+step+rows.length)%rows.length]
  const distance=i=>Math.abs(i.x-row[column].x)
  focus(next.reduce((a,b)=>distance(a)<=distance(b)?a:b).el)
}

// Install once after menuShell(). Use the returned function for startMatch's
// onPause only. input.js still owns combat, including Start in a running match.
export function installController({selection,pick,dismiss,togglePause,sound}) {
  if(!navigator.getGamepads) return togglePause
  const menu=document.querySelector('#menu'), modal=document.querySelector('#modal')
  const states=new Map()
  let active=false, blocked=false, frame=0, pending, focused
  const style=document.createElement('style')
  style.textContent='.pad-focus:focus{outline:3px solid var(--gold);outline-offset:3px}.pad-help{margin-bottom:12px}'
  document.head.append(style)
  // The roster changes in place. Announce picks without moving keyboard focus.
  const status=document.createElement('span')
  status.setAttribute('role','status')
  status.style.cssText='position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)'
  menu.append(status)

  function focus(el) {
    focused?.classList.remove('pad-focus')
    focused=el
    if(!el) return
    el.classList.add('pad-focus')
    el.focus({preventScroll:true})
    el.scrollIntoView({block:'nearest',inline:'nearest'})
  }
  function handOff() {
    active=false
    pending=null
    focus(null)
    for(const state of states.values()) state.repeat=Infinity
  }
  function enterDialog() {
    const find=selector=>modal.querySelector(selector)
    const bindings=find('.bindings')
    if(bindings && !find('.pad-help')) {
      const hint=document.createElement('p')
      hint.className='pad-help'
      hint.textContent='Fighter select · D-pad or left stick to choose, A/B to switch sides, X to shuffle, Y for arenas, LB/RB for mode, LT/RT for difficulty, L3 to swap in Local, R3 for settings, View for controls, Start to play.'
      bindings.before(hint)
    }
    // Options and online votes replace the panel without closing the dialog.
    let target
    if(focused?.dataset.do==='option') {
      target=find('[data-key="'+focused.dataset.key+'"][aria-pressed=true]')
    }
    if(find('#join-code')?.value) target=find('button[type=submit]')
    if(find('.pending') || (find('.score') && !find('[data-do=rematch]'))) {
      // A second confirm must not cancel loading or leave after voting.
      target=find('.stack p') || find('#modal-title')
      if(target) target.tabIndex=-1
    }
    focus(target || find('[aria-pressed=true]') || (bindings && find('header button')) ||
      find('.primary') || find('button:enabled'))
  }
  new MutationObserver(()=>{
    pending=null
    for(const state of states.values()) state.repeat=Infinity
    if(active && modal.open) enterDialog()
    else focus(null)
  }).observe(modal,{childList:true,attributes:true,attributeFilter:['open']})

  function dialogAction(action,state) {
    if(action in offsets) return moveFocus(modal,action,focus)
    if(action==='start') return modal.querySelector('[data-do=rematch]')?.click()
    const target=document.activeElement
    if(action==='back') {
      if(modal.querySelector('[data-do=resume]')) pending={state,button:2,run:dismiss}
      else dismiss()
    } else if(action==='accept' && modal.contains(target)) {
      if(target.matches('input')) target.form?.requestSubmit()
      else if(target.dataset.do==='resume') pending={state,button:1,run:()=>target.click()}
      else target.click()
    }
  }
  function menuAction(action,slot,dual) {
    const {mode,active:side,picks}=selection
    const owner=dual && mode===1?slot:side
    const click=name=>menu.querySelector('[data-do="'+name+'"]')?.click()
    if(action in offsets || action==='random') {
      const cells=menu.querySelectorAll('[data-do=pick]')
      const current=Array.from(cells).findIndex(el=>el.dataset.id===picks[owner])
      const offset=offsets[action] ?? 1+Math.floor(Math.random()*(cells.length-1))
      const next=(current+offset+cells.length)%cells.length
      pick(cells[next].dataset.id,owner,false)
      status.textContent=(owner?mode===0?'CPU':'P2':'P1')+' · '+cells[next].title
      sound?.('hover')
    } else if(action==='accept'||action==='back') {
      if(mode!==2) menu.querySelector('[data-do=focus][data-i="'+(1-side)+'"]')?.click()
      else if(action==='accept') click('fight')
    } else if(action==='next'||action==='previous') {
      const modes=menu.querySelectorAll('[data-do=mode]')
      const target=modes[(mode+(action==='next'?1:-1)+modes.length)%modes.length]
      target.click()
      status.textContent=target.textContent
    } else click(action==='start'?'fight':action)
  }

  function poll(now) {
    frame=0
    let list
    try { list=navigator.getGamepads() } catch { return } // Permissions Policy
    let count=0, start=false
    for(const pad of list) {
      if(!pad || pad.connected===false) continue
      start ||= !!pad.buttons[9]?.pressed
      if(++count===2) break
    }
    for(const index of states.keys()) if(!list[index] || list[index].connected===false) states.delete(index)
    if(!count) {
      blocked=false
      handOff()
      return
    }
    frame=requestAnimationFrame(poll)
    if(!start) blocked=false
    else if(!menu.hidden || (modal.open && modal.querySelector('.pending,.score'))) blocked=true
    const inGame=menu.hidden && !modal.open
    const available=document.hasFocus() && !document.hidden
    let slot=0, handled=false
    for(const pad of list) {
      if(!pad || pad.connected===false) continue
      if(slot===2) break
      const player=slot++
      if(pad.mapping!=='standard') continue
      let state=states.get(pad.index)
      if(!state) states.set(pad.index,state={})
      const action=readPad(state,pad,now)
      if(!available || inGame) {
        state.repeat=Infinity
        if(available && action) active=true
        continue
      }
      // Resume on release so A/B cannot become an immediate kick/guard.
      if(pending?.state===state && !(state.held & pending.button)) {
        const {run}=pending
        pending=null
        run()
        handled=true
      }
      if(!action || handled) continue
      // Both Local players can move their own selections in the same frame.
      handled=modal.open || selection.mode!==1 || !(action in offsets || action==='random')
      pending=null
      if(!active && modal.open && !modal.querySelector('input:focus')) enterDialog()
      active=true
      if(modal.open) dialogAction(action,state)
      else menuAction(action,player,count===2)
    }
    if(pending && ![...states.values()].includes(pending.state)) pending=null
  }
  function wake() {
    if(!frame) frame=requestAnimationFrame(poll)
  }
  window.addEventListener('gamepadconnected',wake)
  window.addEventListener('gamepaddisconnected',event=>states.delete(event.gamepad.index))
  window.addEventListener('blur',handOff)
  for(const type of ['keydown','pointerdown']) window.addEventListener(type,handOff,true)
  wake()
  return ()=>{
    if(blocked || !document.hasFocus()) return
    active=true
    togglePause()
  }
}
