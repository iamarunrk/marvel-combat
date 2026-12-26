// Offline procedural sky for the select screen. Domain-warped value noise keeps
// the filaments in the mist continuous across the two lighting zones.
import sharp from 'sharp'
import { mkdir } from 'node:fs/promises'

let seed = 35273
const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
const table = Float32Array.from({ length: 65536 }, random)
function noise(x, y) {
  const u = Math.floor(x), v = Math.floor(y)
  x -= u; y -= v
  const i = u + v * 257
  const a = x * x * (3 - 2 * x), b = y * y * (3 - 2 * y)
  return (table[i & 65535] * (1 - a) + table[(i+1) & 65535] * a) * (1 - b)
       + (table[(i+257) & 65535] * (1 - a) + table[(i+258) & 65535] * a) * b
}
function flow(x, y, n) {
  let a = 0, s = .56
  for (let i=0; i<n; i++) {
    a += s * (noise(x,y) - .5)
    const tx = 1.73 * x + 1.21 * y
    y = 1.73 * y - 1.21 * x
    x = tx; s *= .51
  }
  return a
}
const clamp = x => Math.min(1, Math.max(0, x))
const W = 2400, H = 1440
const buf = Buffer.alloc(W*H*3)
for (let y=0; y<H; y++) for(let x=0; x<W; x++) {
  const u = x / W, v = y / H
  const d = u - .5 + (v - .38) * .128
  const p = Math.abs(d)
  const X = u * 8, Y = v * 5 + p*4
  const a = flow(X+3,Y-41,6), b = flow(X-17,Y+7,6)
  const f = flow(X + a * 1.8, Y + b * 1.8, 8)
  const wisps = flow(1.4*X+3*f,1.4*Y-2.8*f,7)
  const haze = clamp(.52 + .68*f + .62*b + .57*wisps + .33*a)
  const fog = haze**1.6
  const sky = clamp(1.12-((v-.42)*1.75)**2)
  const side = clamp(1-((p-.272)*3.5)**2)
  const light = sky * (.07 + .93*side) * (fog*1.42 + .34)
  const glow = sky * side * clamp((fog-.28)*1.69)
  const grain = random()*5-2.5
  const m = clamp(d*34+.5+f*.83)
  const blueCloud = 22*haze*sky
  const rgb = [
    6+blueCloud*.6 + grain + light*(197-191*m)+glow*(66-37*m),
    9+blueCloud*.72 + grain + light*(28+m*68)+glow*(34+m*24),
    17+blueCloud + grain + light*(8+m*206)+glow*(16+m*46)
  ]
  const k=(x+y*W)*3
  for (let j=0;j<3;j++) buf[k+j]=Math.max(0,Math.min(255,rgb[j]))
}
await mkdir('public', {recursive:true})
let lines=''
for (let i=0;i<920;i++) {
  const side=random()>.5?1:-1
  const x=(.5+side*(.025+.53*random()))*W
  const y=random()*H*.87
  const length = 2+Math.pow(random(),6)*78
  const opacity=random()**3 * .57
  const vx = -side*length
  const vy = length*(.18+random()*.77)
  const color=side===1 ? (random()>.73 ? '#ddfaff':'#339fff') : (random()>.73?'#ffb470':'#ff4324')
  lines+='<path fill="'+color+'" opacity="'+opacity+'" d="M'+x+' '+y+'l'+vx+' '+vy+' '+(-vx)+' '+(-vy+random()*3)+'z"/>'
}
const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'">'+lines+'</svg>')
await sharp(buf,{raw:{width:W,height:H,channels:3}}).composite([{input:svg,blend:'screen'}]).webp({quality:91}).toFile('public/atmosphere.webp')
