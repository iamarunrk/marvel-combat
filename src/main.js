import './menu.css'
import './panels.css'
import './battle.css'
import { roster, fighters, stages, thumbnail } from './catalog.js'
import { sound, setMute } from './audio.js'
import { connect } from './network.js'
import {
  $, menuShell, renderMenu, displayOptions, settings, controls, setDialog,
  command, arenaDialog, tool, notice,
} from './ui.js'

const modal=$('#modal')
const selection={mode:0,picks:['ronin','zero'],active:0,stage:3,level:1}
const options={
  quality:'auto',motion:!matchMedia('(prefers-reduced-motion:reduce)').matches,
  stats:false,sound:true,touch:'auto',showLegend:true
}
try { Object.assign(options,JSON.parse(localStorage.getItem('rift.preferences'))) } catch {}
const params=new URLSearchParams(location.search)
let invite=params.get('room')?.toUpperCase() || ''
if (!/^[A-Z0-9]{6}$/.test(invite)) invite=''
if(invite) selection.mode=2
let panel='', game, network, result, generation=0, loading=false, hostCode=''
const wrap=(n,size)=>(n+size)%size
const draw=()=>renderMenu(selection)
function syncSettings() {
  try { localStorage.setItem('rift.preferences',JSON.stringify(options)) } catch {}
  setMute(!options.sound)
  displayOptions(options)
}
menuShell()
draw()
syncSettings()
document.addEventListener('fullscreenchange',()=>displayOptions(options))

function closePanel() {
  modal.close()
  panel=''
}
function disconnect() {
  network?.close()
  network=null
  hostCode=''
}
function leave() {
  generation++
  loading=false
  game?.stop()
  game=result=null
  disconnect()
  closePanel()
  $('#hud').replaceChildren()
  $('#battle').hidden=true
  $('#menu').hidden=false
  draw()
}
function showPause() {
  if(!game || result) return
  game.focus(false)
  panel='pause'
  setDialog(network?'Online match':'Paused',`
    ${network?'<p class="warning">The match continues while this menu is open.</p>':''}
    <div class="stack">
      ${command('resume','Resume','play',true)}
      ${command('controls','Controls','controls')}
      ${network?'':command('restart','Restart match','retry')}
      ${command('leave','Leave match','leave')}
    </div>`)
}
function dismiss() {
  if(panel==='loading'||panel==='waiting'||panel==='result') { leave(); return }
  if(game && panel==='controls') { showPause(); return }
  closePanel()
  game?.focus(true)
}
function togglePause() {
  if(!game||result) return
  if(panel) dismiss()
  else showPause()
}
function showResult(match,votes=[false,false]) {
  result=match
  panel='result'
  const ids=game.ids
  const title=match.winner===-1?'Draw':network||selection.mode===0 ?
    match.winner===game.me?'Victory':'Defeat':'P'+(match.winner+1)+' · '+fighters[ids[match.winner]].name+' wins'
  setDialog(title,`
    <div class="score"><img src="${thumbnail(ids[0])}" alt="${ids[0]}">${match.wins.join(' – ')}<img src="${thumbnail(ids[1])}" alt="${ids[1]}"></div>
    <div class="stack">
      ${votes[game.me]?'<p>Waiting for your opponent to accept the rematch…</p>':command('rematch',votes[1-game.me]?'Accept rematch':'Rematch','retry',true)}
      ${command('leave','Fighter select','leave')}
    </div>`,{close:false})
}

async function start(remote=null) {
  const token=++generation
  loading=true
  game?.stop()
  game=result=null
  panel='loading'
  sound('start')
  const stage=remote?.stage??selection.stage
  setDialog(stages[stage],'<p>Loading arena…</p><div class="pending"></div>')
  $('#battle').hidden=false
  $('#hud').replaceChildren()
  $('#menu').hidden=true
  try {
    const {startMatch}=await import('./match.js')
    if(token!==generation) return
    const instance=await startMatch({ selection, options, remote,
      send:packet=>network?.send(packet),
      onPause:togglePause,
      onFinish:showResult
    })
    if(token!==generation) { instance.stop(); return }
    game=instance
    loading=false
    closePanel()
    network?.send({type:'ready'})
  } catch (err) {
    if(token!==generation) return
    console.error(err)
    leave()
    notice(err.message.includes('WebGL')?err.message:'Could not load this arena. Reload and try again.')
  }
}

function onlineMenu(message='') {
  panel='online'
  setDialog('Online play',`
    <div class="stack">
      <p>${fighters[selection.picks[0]].name} · ${stages[selection.stage]}</p>
      ${command('quick','Quick match','online',true)}
      ${command('host','Create room','local')}
    </div>
    <form class="join-row">
      <input id="join-code" aria-label="Room code" placeholder="Room code" value="${invite}" maxlength="6" autocomplete="off" spellcheck="false" pattern="[a-zA-Z0-9]{6}" required>
      <button class="command" type="submit">Join</button>
    </form>
    <p class="hint" id="online-note" role="status"></p>`)
  $('#online-note').textContent=message||'Join a friend with a six-character code. The host chooses the arena.'
}
function launchOnline(type,code) {
  disconnect()
  panel='waiting'
  setDialog('Connecting','<div class="pending"></div>'+command('leave','Cancel','close'))
  network=connect({type,code,id:selection.picks[0],stage:selection.stage}, msg=>{
    switch(msg.type) {
      case 'waiting':
        hostCode=msg.code
        setDialog(hostCode?'Private room':'Finding opponent',hostCode?`
          <p>Send this code or invitation link to your opponent.</p>
          <div class="room-code">${hostCode}${tool('copy','Copy room code')}</div>
          <p id="copy-note" role="status">Waiting for a second fighter…</p>
          <div class="actions">
            ${command('leave','Cancel','close')}${command('invite','Copy link','link',true)}
          </div>
        `:`<p>Looking for another player in quick match…</p><div class="pending"></div><div class="actions">${command('leave','Cancel','close')}</div>`)
        break
      case 'start':
        invite=''
        if(params.has('room')) history.replaceState(null,'',location.pathname)
        start(msg)
        break
      case 'state': game?.push(msg.match); break
      case 'votes': if(result) showResult(result,msg.votes); break
      case 'left':
      case 'error': {
        const reasons={full:'That room is already full.',not_found:'Room not found. Check the code and try again.',
          ready_timeout:'A player took too long to load the arena.',opponent:'Your opponent disconnected.'}
        const error=reasons[msg.reason] || (msg.type==='left'?'The room closed.':msg.reason)
        const inMatch=loading||game
        leave()
        if(inMatch) notice(error)
        else onlineMenu(error)
      }
    }
  })
}

function pick(id,side=selection.active,cycle=true) {
  if (side===1&&selection.mode===2) return
  selection.picks[side]=id
  selection.active=cycle&&selection.mode!==2?1-side:side
  draw()
}
const arenaCount=stages.length
const actions={
  mode(btn) { selection.mode=Number(btn.dataset.i); selection.active=0; draw() },
  pick(btn) { pick(btn.dataset.id) },
  focus(btn){ selection.active=Number(btn.dataset.i); draw(); notice('Choose a fighter for '+(selection.active?selection.mode===0?'CPU':'P2':'P1')) },
  random() {
    const current=roster.findIndex(f=>f.id===selection.picks[selection.active])
    pick(roster[(current+1+Math.floor(Math.random()*(roster.length-1)))%roster.length].id)
  },
  swap(){ selection.picks.reverse(); draw() },
  increase(){ selection.level=wrap(selection.level+1,3); draw() },
  decrease(){ selection.level=wrap(selection.level-1,3); draw() },
  stage(){ panel='stage'; arenaDialog(selection.stage) },
  'pick-stage'(btn){ selection.stage=wrap(Number(btn.dataset.i),arenaCount); draw(); closePanel() },
  volume(){ options.sound=!options.sound; syncSettings() },
  async fullscreen(){
    try {
      if(document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {notice('Fullscreen is unavailable in this window.')}
  },
  controls(){ panel='controls'; controls(game?.ids||selection.picks,!game&&selection.mode===2) },
  settings(){ panel='settings'; settings(options) },
  option(btn){
    const {key,value}=btn.dataset
    options[key]=value==='true'?true:value==='false'?false:value
    syncSettings()
    settings(options)
  },
  fight(){ if(selection.mode===2) onlineMenu(); else start() },
  quick(){ launchOnline('quick') },
  host(){ launchOnline('host') },
  async copy(btn){
    const link=btn.dataset.do==='invite'
    const value=link?location.origin+location.pathname+'?room='+hostCode:hostCode
    try {
      await navigator.clipboard.writeText(value)
      if($('#copy-note')) $('#copy-note').textContent=link?'Invitation link copied.':'Room code copied.'
    } catch {
      if($('#copy-note')) $('#copy-note').textContent='Copy the room code above to invite a friend.'
    }
  },
  pause:togglePause, resume:dismiss, restart:()=>start(),
  rematch(){ if(network) network.send({type:'rematch'}); else start() },
  close:dismiss, leave
}
actions.invite=actions.copy
document.addEventListener('click',e=>{
  const button=e.target.closest('[data-do]')
  if(!button||button.disabled) return
  sound('select')
  actions[button.dataset.do]?.(button)
})
modal.addEventListener('cancel',e=>{e.preventDefault(); dismiss()})
modal.addEventListener('click',e=>{if(e.target===modal&&panel!=='result') dismiss()})
modal.addEventListener('submit',e=>{
  e.preventDefault()
  invite=$('#join-code').value.trim().toUpperCase()
  launchOnline('join',invite)
})
window.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.metaKey||e.altKey||e.ctrlKey||modal.open||loading) return
  if(game) {
    if((e.key==='Escape'||e.code==='KeyP')&&!e.repeat){e.preventDefault(); togglePause()}
    return
  }
  const moves={ArrowRight:1,ArrowLeft:-1,ArrowUp:-6,ArrowDown:6,KeyA:-1,KeyD:1,KeyW:-6,KeyS:6}
  if(e.code in moves){
    e.preventDefault()
    const side=selection.mode===1?(e.code.startsWith('Arrow')?1:0):selection.active
    const position=roster.findIndex(f=>f.id===selection.picks[side])
    pick(roster[wrap(position+moves[e.code],roster.length)].id,side,false)
    sound('hover')
  }
  if(e.repeat) return
  if(e.code==='KeyR') actions.random()
  if(e.code==='KeyC') actions.controls()
  if(e.code==='KeyQ'&&selection.mode!==2){ selection.active=1-selection.active; draw() }
  if(e.key==='Enter' && !e.target.matches('button:focus-visible')) {e.preventDefault();actions.fight()}
})
window.addEventListener('blur',()=>{ if(game&&!network&&!result&&!panel) showPause() })
window.addEventListener('pagehide',leave)
$('#world').addEventListener('webglcontextlost',e=>{
  e.preventDefault()
  leave()
  notice('Graphics context lost. Reload the page to reconnect.')
})
if (invite) onlineMenu()
