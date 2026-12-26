// Renders transparent selection portraits and stage previews from the actual game assets.
// Running this is optional. All output lives in public/ so the menu can skip WebGL.
import { createServer } from 'vite'
import sharp from 'sharp'
import { mkdir } from 'node:fs/promises'
import { chrome } from './browser.js'
import { roster, stages } from '../src/catalog.js'

const filter = process.argv.slice(2)
const selected = id => !filter.length || filter.includes(String(id))
const vite = await createServer({server: {port: 5187, host: '127.0.0.1', open:false, hmr:false}})
await vite.listen()
const browser = await chrome()
try {
  const page = await browser.newPage()
  page.on('console', msg => {
    if (msg.type() !== 'debug') console.log(msg.text().slice(0,300))
  })
  page.on('pageerror', e => console.error(e))
  await page.goto(vite.resolvedUrls.local[0] + 'scripts/studio.html')
  await page.waitForFunction(()=>!!window.renderAsset)
  async function render(id, small) {
    const uri=await page.evaluate(([id,small])=>window.renderAsset(id,small),[id,small])
    return sharp(Buffer.from(uri.split(',')[1],'base64'))
  }
  await mkdir('public/fighters',{recursive:true})
  await mkdir('public/stages',{recursive:true})
  for (const {id} of roster.filter(f=>selected(f.id))) {
    await (await render(id,false)).resize(1080).sharpen({sigma:.65}).webp({quality:91,alphaQuality:90,effort:5}).toFile('public/fighters/'+id+'.webp')
    await (await render(id,true)).resize(244).webp({quality:92}).toFile('public/fighters/'+id+'-sm.webp')
    console.log('Rendered',id)
  }
  for (const i of stages.keys()) if(selected(i)) {
    const plate=await render(i,false)
    await plate.clone().webp({quality:91}).toFile('public/stages/'+i+'.webp')
    await plate.resize(620).webp({quality:86}).toFile('public/stages/'+i+'-sm.webp')
    console.log('Rendered',stages[i])
  }
} finally {
  await browser.close()
  await vite.close()
}
