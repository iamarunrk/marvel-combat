import {
  Volume2, VolumeX, Settings, Maximize, Minimize, Gamepad2, Cpu, Users, Globe,
  X, ChevronLeft, ChevronRight, ChevronsRight, Shuffle, Check, Send, Copy,
  ArrowLeftRight, Pause, Play, RotateCcw, DoorOpen, Swords, Keyboard, Zap,
  Gauge, Monitor, Wifi, Link2, CircleHelp, Eye, Shield, Sparkles, Move, HandFist,
} from 'lucide'
import { roster, fighters, stages, modes, difficulty, thumbnail, portrait, stageThumb } from './catalog.js'
import { sound } from './audio.js'

export const $ = selector => document.querySelector(selector)
export const symbols = {
  volume:Volume2, mute:VolumeX, settings:Settings, fullscreen:Maximize, exit:Minimize,
  controls:Gamepad2, cpu:Cpu, local:Users, online:Globe, close:X, prev:ChevronLeft,
  next:ChevronRight, go:ChevronsRight, shuffle:Shuffle, check:Check, send:Send, copy:Copy,
  switch:ArrowLeftRight, pause:Pause, play:Play, retry:RotateCcw, leave:DoorOpen,
  swords:Swords, keyboard:Keyboard, zap:Zap, gauge:Gauge, display:Monitor, wifi:Wifi, link:Link2,
  help:CircleHelp, eye:Eye, shield:Shield, fx:Sparkles, move:Move, punch:HandFist,
}
export function icon(shape, size=22) {
  const data = typeof shape === 'string' ? symbols[shape] : shape
  const parts = data.map(([tag,attrs]) =>
    '<'+tag+' '+Object.entries(attrs).map(([k,v])=>k+'="'+v+'"').join(' ')+'/>'
  ).join('')
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" aria-hidden="true">${parts}</svg>`
}

export function tool(action, label, symbol=action, extra='') {
  return `<button type="button" class="tool ${extra}" data-do="${action}" title="${label}" aria-label="${label}">${icon(symbol)}</button>`
}

export function command(action, text, symbol, primary=false) {
  return `<button class="command ${primary?'primary':''}" data-do="${action}">${icon(symbol)} <span>${text}</span></button>`
}

let noticeTimer
export function notice(text) {
  clearTimeout(noticeTimer)
  const box = $('#notice')
  box.textContent = text
  box.hidden = false
  noticeTimer = setTimeout(()=>box.hidden=true, 3000)
}
export function setDialog(title, body, {wide=false,close=true,extra=''}={}) {
  const modal = $('#modal')
  modal.className=(wide?'wide ':'')+extra
  modal.innerHTML = `<div class="panel">
    <header><h2 id="modal-title">${title}</h2>${close?tool('close','Close'):''}</header>
    ${body}
  </div>`
  modal.setAttribute('aria-labelledby','modal-title')
  if (!modal.open) modal.showModal()
}
export const key = s => `<kbd>${s}</kbd>`
export function settings(options) {
  function option(k,name,items) {
    return `<div class="setting-row"><h3>${name}</h3><div class="options">${items.map(([id,label])=>
      `<button data-do="option" data-key="${k}" data-value="${id}" aria-pressed="${options[k]===id}">${label}</button>`).join('')}</div></div>`
  }
  const toggle=[[true,'On'],[false,'Off']]
  setDialog('Settings', `<div class="settings">
    ${option('quality','Graphics',[['auto','Auto'],['low','Low'],['high','High']])}
    <p>Auto adjusts render resolution to keep combat smooth. Graphics changes take effect in the next match.</p>
    ${option('sound','Sound FX',toggle)}
    ${option('motion','Camera shake',toggle)}
    ${option('stats','Show FPS',toggle)}
    ${option('showLegend','Key hints',toggle)}
    ${option('touch','Touch controls',[['auto','Auto'],['on','On'],['off','Off']])}
  </div>
  <div class="actions">${command('close','Done','check',true)}</div>`)
}
const binds=[
  ['Move', 'A D', '← →', 'Left stick'], ['Jump / crouch','W S','↑ ↓','↑ ↓'],
  ['Light / heavy','F G','J K','X Y'], ['Kick','H','L','A'], ['Guard','R','U','B'],
  ['Dash','Space','Shift','LB'], ['Special','T','I','RB'], ['Second special','S + T','↓ + I','↓ + RB'], ['Super','Y','O','RT'],
  ['Pause / menu','Esc','Esc','Start'],
]
export function controls(picks, online) {
  const [a,b] = picks.map(id=>fighters[id])
  setDialog('Controls',`
    <table class="bindings">
      <thead><tr><th>Action</th><th>Player 1</th><th>Player 2</th><th>Gamepad</th></tr></thead>
      <tbody>${binds.map(([move,...keys])=>`<tr><td>${move}</td>${keys.map(s=>`<td>${s==='Left stick'?s:s.split(' ').map(k=>k==='+'?' + ':key(k)).join('')}</td>`).join('')}</tr>`).join('')}</tbody>
    </table>
    <p class="hint">Solo and online play can use either set of keys. Hold guard and crouch together to block low attacks. Both specials share a cooldown. A full meter unlocks your super.</p>
    <div class="tips">${(online?[a]:[a,b]).map(f=>`<div>${icon(f.icon)}<div><h3>${f.name} · ${f.power}</h3><p>${f.tip}</p><h3>↓ + Special · ${f.skill}</h3><p>${f.secondary}</p></div></div>`).join('')}</div>
    <div class="actions">${command('close','Got it','check',true)}</div>`, {wide:true})
}
export function arenaDialog(choice) {
  setDialog('Select arena',`
    <div class="stages">${stages.map((name,i)=>`<button class="stage" data-do="pick-stage" data-i="${i}" aria-pressed="${choice===i}">
      <img src="${stageThumb(i)}" alt=""><span>${name}${choice===i?icon('check'):''}</span>
    </button>`).join('')}</div>`, {wide:true})
}
export function menuShell() {
  $('#menu').innerHTML = `
    <div class="backdrop"></div>
    <header class="topbar">
      <div class="brand"><img src="/rift.svg" alt="Rift"></div>
      <nav aria-label="Game mode">${modes.map((m,i)=>`<button data-do="mode" data-i="${i}">${icon(['cpu','local','online'][i])}${m}</button>`).join('')}</nav>
      <div class="tools">
        <button data-do="controls" title="Controls" class="control-btn">${icon('controls')}<span>Controls</span></button>
        <i></i>
        ${tool('volume','Mute sound')}
        ${document.fullscreenEnabled?tool('fullscreen','Fullscreen'):''}
        ${tool('settings','Settings')}
      </div>
    </header>
    <main class="select">
      <div class="portraits"><div class="hero left"></div><div class="hero right"></div></div>
      <div class="particle-layer" aria-hidden="true">${particles()}</div>
      <div class="shade"></div>
      <div class="select-heading"><i></i><h1>Fighter select</h1><i></i></div>
      <div class="duel"><img src="/versus.svg" alt="versus"></div>
      <div class="choices">
        <div class="identity left"></div>
        <div class="rack" role="group" aria-label="Fighter roster">
          ${roster.map(f=>`<button class="cell" style="--tone:${f.color}" data-do="pick" data-id="${f.id}" aria-label="Select ${f.name}" title="${f.name}">
            <span class="tile"><img src="${thumbnail(f.id)}" draggable="false" alt=""></span><b class="flag left">P1</b><b class="flag right">CPU</b>
          </button>`).join('')}
        </div>
        <div class="identity right"></div>
      </div>
    </main>
    <footer class="bottom">
      <div class="footer-side stage-controls">
        <button data-do="stage" class="stage-thumb"><img alt=""><span><small>Arena</small><strong></strong></span>${icon('next',18)}</button>
      </div>
      <button data-do="fight" class="fight"></button>
      <div class="footer-side tuning"></div>
    </footer>`
  $('#menu').addEventListener('pointerover', e=>{
    if(e.target.closest('button') && !e.target.closest('button').contains(e.relatedTarget)) sound('hover')
  })
}
function particles() {
  return Array.from({length:64}, (_,i)=>{
    const x = 100*Math.random()
    return `<i class="${x<50?'left':'right'}" style="left:${x}%;top:${12+Math.random()*76}%;width:${1+Math.random()*4}px;--drift:${(x-50)*2}px;animation-duration:${3+Math.random()*7}s;animation-delay:-${i+3}s"></i>`
  }).join('')
}
export function displayOptions(options) {
  const volume = $('[data-do=volume]')
  volume.innerHTML=icon(options.sound?'volume':'mute')
  volume.title=options.sound?'Mute sound':'Unmute sound'
  volume.setAttribute('aria-label',volume.title)
  const full = $('[data-do=fullscreen]')
  if(full){
    full.innerHTML=icon(document.fullscreenElement?'exit':'fullscreen')
    full.title = document.fullscreenElement?'Exit fullscreen':'Fullscreen'
    full.setAttribute('aria-label', full.title)
  }
  document.body.classList.toggle('reduced', !options.motion)
}
export function renderMenu(state) {
  const { mode, picks, active, stage, level } = state
  const rival = mode===0?'CPU':'P2'
  document.body.classList.toggle("mirror",mode!==2 && picks[0]===picks[1])
  $('#menu').classList.toggle('online', mode===2)
  document.querySelectorAll('nav button').forEach((el,i)=>el.setAttribute('aria-pressed',mode===i))
  document.querySelectorAll('.hero').forEach((el,i)=>{
    const id = mode===2 && i===1 ? 'unknown' : picks[i]
    if (el.dataset.id === id) return
    el.dataset.id = id
    el.innerHTML = id==='unknown' ? '<b>?</b>' : `<img src="${portrait(id)}" alt="" draggable="false">`
  })
  document.querySelectorAll('.identity').forEach((el,i)=>{
    if (mode===2 && i===1) {
      el.innerHTML = '<div class="remote">'+icon('online')+'Opponent</div>'
      return
    }
    const f = fighters[picks[i]]
    const label = i===0?'P1':rival
    el.classList.toggle('active',active===i)
    el.innerHTML = `<button class="name-button" data-do="focus" data-i="${i}" aria-label="Choose ${label} fighter, currently ${f.name}" aria-pressed="${active===i}">
      <span class="player"><b>${label}</b><i></i></span>
      <strong>${f.name}</strong>
      <span class="signature">${icon(f.icon)} ${f.power}</span>
    </button>`
  })
  $('.rack').setAttribute('aria-label', 'Select fighter for '+(active===0?'P1':rival))
  document.querySelectorAll('.cell').forEach(cell=>{
    const picked1 = picks[0]===cell.dataset.id, picked2 = mode!==2 && picks[1]===cell.dataset.id
    cell.querySelector('.flag.right').textContent = rival
    cell.classList.toggle('p1',picked1)
    cell.classList.toggle('p2',picked2)
    cell.setAttribute('aria-pressed', active===0?picked1:picked2)
  })
  $('.stage-thumb img').src=stageThumb(stage)
  $('.stage-thumb strong').textContent=stages[stage]
  $('.fight').innerHTML=`<span>${mode===2?'Play online':'Fight'}</span>${icon('go',32)}`
  $('.tuning').innerHTML=`
    ${tool('random','Random fighter (R)','shuffle','random')}
    ${mode===0 ? `<div class="level">
      ${tool('decrease','Lower difficulty','prev')}
      <div><small>Difficulty</small><strong aria-live="polite">${difficulty[level]}</strong></div>
      ${tool('increase','Raise difficulty','next')}
    </div>` : mode===1 ? command('swap','Swap sides','switch') : command('controls','How to play','controls')}`
}
