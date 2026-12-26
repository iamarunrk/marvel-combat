// Run against a private instance to avoid interfering with quick matchmaking.
import { chrome } from './browser.js'
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'

const port=process.env.TEST_PORT||'5271'
const address='http://127.0.0.1:'+port
const server=spawn(process.execPath,['server/index.js'],{env:{...process.env,HOST:'127.0.0.1',PORT:port},stdio:'inherit'})
const browser=await chrome()
const errors=[]
async function open(url=address,phone=false){
  const page=await browser.newPage({viewport:phone?{width:390,height:844}:{width:980,height:580},hasTouch:phone})
  page.setDefaultTimeout(20000)
  page.on('pageerror',err=>errors.push(err.message))
  page.on('response',r=>{if(!r.ok() && r.status()>=400)errors.push(r.url())})
  await page.goto(url)
  await page.waitForSelector('.rack')
  return page
}
const click=(p,k)=>p.locator('[data-do="'+k+'"]:visible').first().click()
const mode=(p,i)=>p.click('[data-do=mode][data-i="'+i+'"]')
const battle=p=>p.waitForSelector('body:not(:has(dialog[open])) .meters')
const menu=p=>p.waitForSelector('.rack')
const finish=p=>p.waitForSelector('.score',{timeout:55000})
async function leave(p){
  await p.keyboard.press('Escape')
  await click(p,'leave')
  await menu(p)
}
try{
  for(let i=0;i<40;i++){
    if(await fetch(address).then(r=>r.ok).catch(()=>false))break
    await wait(100)
  }
  const a=await open()
  for(const cell of await a.locator('.cell').all())await cell.click()
  await a.waitForFunction(()=>Array.from(document.images).every(el=>el.naturalWidth>0))
  await click(a,'stage')
  await a.click('[data-do=pick-stage][data-i="1"]')
  await click(a,'increase')
  await click(a,'fight')
  await battle(a)
  await a.keyboard.press('Escape')
  await click(a,'controls')
  await a.waitForSelector('table.bindings')
  await a.keyboard.press('Escape')
  await click(a,'restart')
  await battle(a)
  await leave(a)
  console.log('Passed roster, arena, CPU, pause, controls, restart')
  await mode(a,1)
  await click(a,'swap')
  await click(a,'fight')
  await battle(a)
  await a.keyboard.down('ArrowDown')
  await a.keyboard.down('KeyI')
  await a.waitForFunction(()=>document.querySelector('.right .ability').textContent.includes('Solar Disc'))
  await a.keyboard.up('ArrowDown')
  await a.keyboard.up('KeyI')
  await leave(a)
  console.log('Passed local versus')
  await mode(a,2)
  await click(a,'fight')
  await click(a,'host')
  const code=(await a.locator('.room-code').innerText()).trim()
  assert.match(code,/^[A-Z0-9]{6}$/)
  const b=await open(address+'/?room='+code,true)
  await b.locator('.join-row button').click()
  await Promise.all([battle(a),battle(b)])
  await b.waitForSelector('.touch [data-action=light]')
  await a.keyboard.down('KeyD')
  await a.keyboard.down('KeyG')
  await Promise.all([finish(a),finish(b)])
  await a.keyboard.up('KeyD')
  await a.keyboard.up('KeyG')
  assert.equal(await a.locator('.score').innerText(),await b.locator('.score').innerText())
  await click(a,'rematch')
  await click(b,'rematch')
  await Promise.all([battle(a),battle(b)])
  await leave(a)
  await menu(b)
  console.log('Passed friend room, full online fight, touch layout, rematch and disconnect')
  for(const user of [a,b]){await click(user,'fight');await click(user,'quick')}
  await Promise.all([battle(a),battle(b)])
  await b.close()
  await menu(a)
  console.log('Passed quick match and tab close')
  const phone=await open(address,true)
  await mode(phone,1)
  await click(phone,'fight')
  await battle(phone)
  const gap=await phone.locator('.touch button').evaluateAll(buttons=>{
    const rects=buttons.map(el=>el.getBoundingClientRect())
    const half=rects.length/2
    return Math.min(...rects.slice(0,half).flatMap(p1=>rects.slice(half).map(p2=>
      Math.hypot(p1.x-p2.x,p1.y-p2.y)-p1.width)))
  })
  assert.ok(gap>=4,'Players’ touch targets overlap')
  await phone.close()
  console.log('Passed portrait local controls')
  assert.deepEqual(errors,[])
}finally{
  await browser.close()
  server.kill()
}
