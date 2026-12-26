import { fighters, thumbnail } from './catalog.js'
import { icon, tool } from './ui.js'

const touchKeys={left:'◀',right:'▶',up:'▲',down:'▼',guard:'Guard',kick:'Kick',light:'Light',heavy:'Heavy',special:'Special',super:'Super',dash:'Dash'}
function touchSet(p) {
  return Object.entries(touchKeys).map(([action,label])=>
    `<button data-player="${p}" data-action="${action}" aria-label="Player ${p+1} ${action}">${label}</button>`
  ).join('')
}
export function createHUD(container, initial, mode, me, options) {
  const local=mode===1
  const showTouch=options.touch==='on' || (options.touch==='auto' && (navigator.maxTouchPoints||matchMedia('(pointer:coarse)').matches))
  container.innerHTML = `
    <div class="meters">
      ${initial.players.map(({id},i)=>{
        const role=mode===2 ? me===i?'You':'Rival' : i===1 ? local?'P2':'CPU' : 'P1'
        return `<section class="meter ${i===0?'left':'right'}">
          <img class="avatar" src="${thumbnail(id)}" alt="">
          <div class="meter-body">
            <div class="meter-name"><b>${role}</b><strong>${fighters[id].name}</strong><div class="wins"><i></i><i></i></div></div>
            <div class="health"><div class="damage"></div><div class="life"></div></div>
            <div class="power"><div class="charge"><div></div></div><span class="ability">${icon(fighters[id].icon,16)} ${fighters[id].power}</span></div>
          </div>
          <div class="combo"></div>
        </section>`
      }).join('')}
      <div class="time"><strong></strong><small></small></div>
    </div>
    ${initial.players[0].id===initial.players[1].id ? [0,1].map(i=>`<b class="tracker ${i?'right':'left'}">${mode===2 ? i===me?'You':'Rival' : !i?'P1':local?'P2':'CPU'}</b>`).join(''):''}
    <div class="banner" aria-live="polite"></div>
    ${tool('pause','Match menu (Esc)','pause','pause-btn')}
    <div class="performance" ${options.stats?'':'hidden'}></div>
    <div class="touch ${local?'dual':''}" ${showTouch?'':'hidden'}>
      <div>${touchSet(0)}</div>${local?'<div>'+touchSet(1)+'</div>':''}
    </div>
    ${!showTouch && options.showLegend ? `<div class="match-guide">${local?'P1 · WASD + FGH / RTY &nbsp; &nbsp; P2 · ARROWS + JKL / UIO':'WASD · Move &nbsp; F G H · Strike &nbsp; R · Guard &nbsp; T · Special &nbsp; S + T · Second special &nbsp; Y · Super &nbsp; Space · Dash'} </div>` :''}
  `
  const bar=initial.players.map((_,i)=>{
    const el=container.querySelectorAll('.meter')[i]
    return {
      life:el.querySelector('.life'), damage:el.querySelector('.damage'),
      charge:el.querySelector('.charge div'), ability:el.querySelector('.ability'),
      combo:el.querySelector('.combo'), rounds:el.querySelectorAll('.wins i'),
    }
  })
  const banner=container.querySelector('.banner'), timer=container.querySelector('.time strong')
  const roundLabel=container.querySelector('.time small'), fps=container.querySelector('.performance')
  const trackers=container.querySelectorAll('.tracker')
  const touch=container.querySelector('.touch')
  let lastPhase='', lastRound=0, announcementUntil=0
  function update(state, time) {
    const {phase,round,players,wins}=state
    const next=String(Math.max(0,Math.ceil(state.timer))).padStart(2,'0')
    if (timer.textContent!==next) timer.textContent=next
    if (round!==lastRound) {
      roundLabel.textContent='Round '+round
      lastRound=round
    }
    if(lastPhase!==phase) {
      let words=phase==='intro'?'Round '+round:phase==='ko'?(state.timer<=0?'Time up':'K.O.'):phase==='fight'?'Fight':''
      if(phase==='ko'&&players.every(p=>p.hp===0)) words='Double K.O.'
      banner.innerHTML=words ? `<span>${words}</span>`:''
      banner.classList.toggle('finish',phase==='ko')
      announcementUntil=phase==='fight'?time+540:Infinity
      lastPhase=phase
    } else if(time>announcementUntil && banner.firstChild) banner.replaceChildren()
    players.forEach((p,i)=>{
      const m=bar[i]
      if(m.hp!==p.hp){
        const x='scaleX('+Math.max(p.hp/100,0)+')'
        m.life.style.transform=x
        m.damage.style.transform=x
        m.hp=p.hp
      }
      if(m.energy!==p.energy){
        m.charge.style.transform='scaleX('+p.energy/100+')'
        m.charge.parentNode.classList.toggle('full',p.energy>=100)
        m.energy=p.energy
      }
      const power=p.action==='skill'?fighters[p.id].skill:p.energy===100?'Super ready':fighters[p.id].power
      if(m.power!==power){
        m.ability.lastChild.textContent=' '+power
        m.power=power
      }
      m.ability.classList.toggle('cooldown',p.cooldown>0 && p.energy<100 && p.action!=='skill')
      m.ability.classList.toggle('charged',p.energy===100)
      if(m.count!==wins[i]){
        m.rounds.forEach((node,j)=>node.classList.toggle('won',j<wins[i]))
        m.count=wins[i]
      }
      if(m.streak!==p.combo){
        m.combo.innerHTML=p.combo>=2 ? '<b>'+p.combo+'</b> Hits':''
        m.streak=p.combo
      }
    })
  }
  function track(project) {
    trackers.forEach((label,i)=>{
      const point=project(i)
      label.style.left=Math.max(4,Math.min(96,50+point.x*50))+'%'
      label.style.top=Math.max(23,Math.min(83,50-point.y*50))+'%'
    })
  }
  return {update, touch, track, perf(value){fps.textContent=value}}
}
