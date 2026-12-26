import { Group, Mesh, BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute, Color, Vector3,
  DoubleSide, Float16BufferAttribute, Int16BufferAttribute, DataUtils, MeshStandardMaterial, MeshBasicMaterial } from 'three'

// Dimensions below are local millimetres. Only the baked vertices use these units.
const V = (x,y,z) => new Vector3(x,y,z)
const tau = Math.PI*2
const pow = (x,n) => Math.sign(x)*Math.abs(x)**n
const light = color => '#' + color.toString(16).padStart(6,'0')
const cloth = color => color + 0x1000000
const shade = (color,k) => new Color(color).multiplyScalar(k).getHex()
const ids = 'ronin vanta brass jade specter volt tide cinder orchid gale regent zero'.split(' ')
const palette = [
  // enamel, secondary, steel, trim, light, build, waist, limb
  [0xff4425,0x941920,0x242636,0xfdb060,0xff750a,1.04,.97,1.04],
  [0x9856ef,0x4d1e88,0x251939,0xcaa5ff,0xc289ff,.9,.77,.87],
  [0xffad21,0x955327,0x38343b,0xffdf92,0xff7414,1.22,1.24,1.29],
  [0x2cde91,0x077061,0x142e35,0xd0edab,0xacff58,.84,.74,.87],
  [0xbfd4d9,0x5f7785,0x232932,0xd6faff,0x74ffe8,.97,.83,.93],
  [0xffdf30,0xff8215,0x302638,0xfff9aa,0xffee35,.94,.87,.92],
  [0x12d5ce,0x127d90,0x122f4a,0xe2b476,0x56ffff,1.08,1,1.09],
  [0xff7025,0xa63113,0x372932,0xffaf31,0xff5a0a,1.24,1.22,1.31],
  [0xf45397,0x971850,0x381b37,0xffcda8,0xff6dba,.84,.7,.82],
  [0x76d5ff,0x296ebb,0x21324a,0xe9fcff,0xa4faff,.94,.84,.92],
  [0xf0cf84,0x996036,0x201f31,0xffe9ab,0xffcf56,1.14,1,1.13],
  [0x2475ff,0x143eaf,0x1d2c49,0xeffaff,0x0afbff,1,.93,.98]
]

// Keep only the last matchup's CPU data. No Three objects or mutable actor
// attributes escape into the templates (the renderer tints player two in place).
const templates=new Map()
export function createFighter(id, compact=false) {
  const index=ids.indexOf(id)
  if(index<0) throw new RangeError('Unknown fighter ' + id)
  const key=index*2+Number(!!compact)
  let parts=templates.get(key)
  if(parts) templates.delete(key)
  else {
    if(templates.size===2) templates.delete(templates.keys().next().value)
    parts=bake(index,compact)
  }
  templates.set(key,parts)

  const root=new Group(), joints={}, geometries=[]
  root.name=id
  const materials=[
    new MeshStandardMaterial({vertexColors:true,side:DoubleSide,roughness:.34,metalness:.42}),
    new MeshStandardMaterial({vertexColors:true,side:DoubleSide,roughness:.78,metalness:.07}),
    new MeshBasicMaterial({vertexColors:true,side:DoubleSide,toneMapped:false})
  ]
  materials[2].color.multiplyScalar(1.35)
  for(const {name,parent,x,y,z} of parts){
    const part=joints[name]=new Group()
    part.name=name
    part.position.set(x*.001,y*.001,z*.001)
    const container=parent?joints[parent]:root
    container.add(part)
  }
  for(const {name,sets} of parts) sets.forEach(({pos,col,idx,normal},i)=>{
    const g=new BufferGeometry()
    g.setAttribute('position',new Float32BufferAttribute(pos,3))
    g.setAttribute('color',new Float16BufferAttribute(col,3))
    g.setIndex(new Uint16BufferAttribute(idx,1))
    if(normal) g.setAttribute('normal',new Int16BufferAttribute(normal,3,true))
    const mesh=new Mesh(g,materials[i])
    mesh.castShadow=mesh.receiveShadow=i!==2
    joints[name].add(mesh)
    geometries.push(g)
  })
  function dispose() {
    geometries.forEach(g=>g.dispose())
    materials.forEach(m=>m.dispose())
  }
  return {root,joints,dispose}
}

// Area-weighted normals in index order. Preserve Three's float32 rounding
// before packing, including zero normals on the degenerate pole triangles.
function packedNormals(p,idx) {
  const sums=new Float32Array(p.length)
  for(let i=0;i<idx.length;i+=3){
    const a=idx[i]*3,b=idx[i+1]*3,c=idx[i+2]*3
    const x=p[c]-p[b],y=p[c+1]-p[b+1],z=p[c+2]-p[b+2]
    const u=p[a]-p[b],v=p[a+1]-p[b+1],w=p[a+2]-p[b+2]
    const nx=y*w-z*v, ny=z*u-x*w, nz=x*v-y*u
    sums[a]+=nx; sums[a+1]+=ny; sums[a+2]+=nz
    sums[b]+=nx; sums[b+1]+=ny; sums[b+2]+=nz
    sums[c]+=nx; sums[c+1]+=ny; sums[c+2]+=nz
  }
  const normal=new Int16Array(p.length)
  for(let i=0;i<p.length;i+=3){
    const x=sums[i],y=sums[i+1],z=sums[i+2]
    const k=1/(Math.sqrt(x*x+y*y+z*z)||1)
    normal[i]=Math.round(Math.fround(x*k)*32767)
    normal[i+1]=Math.round(Math.fround(y*k)*32767)
    normal[i+2]=Math.round(Math.fround(z*k)*32767)
  }
  return normal
}

function doubleSize(src){
  const dst=new src.constructor(src.length*2)
  dst.set(src)
  return dst
}

class Batch {
  constructor(size) {
    this.pos=new Float32Array(3*size)
    this.col=new Uint16Array(3*size)
    this.idx=new Uint16Array(4*size)
    this.count=this.used=0
  }
  grow(){
    if(this.count>=65535) throw new RangeError('Fighter part exceeds 16-bit index limit')
    this.pos=doubleSize(this.pos)
    this.col=doubleSize(this.col)
  }
  triangle(a,b,c){
    const i=this.used
    if(i+3>this.idx.length) this.idx=doubleSize(this.idx)
    this.idx[i]=a; this.idx[i+1]=b; this.idx[i+2]=c
    this.used=i+3
  }
  finish(lit){
    const pos=this.pos.slice(0,3*this.count), col=this.col.slice(0,3*this.count)
    const idx=this.idx.slice(0,this.used)
    return {pos,col,idx,normal:lit?packedNormals(pos,idx):null}
  }
}

function bake(index,compact) {
  const [primary,second,metal,accent,fire,w,waist,m] = palette[index]
  const [ronin,vanta,brass,jade,specter,volt,tide,cinder,orchid,gale,regent,zero] =
    ids.map((_,i)=>i===index)
  const black=0x10121d, dark=0x090911, white=0xf2ede0, steel=0x68748b
  const fabric=cloth(0x1c1d2a), glow=light(fire), hot=light(shade(fire,3))
  const joints={}, parts=[]
  // 0 faces forward, 1 faces out along the limb, 2 faces back.
  let view=0, bone, side=1, scale=1, sy=1, batch, rgb
  function joint(name,parent,x,y,z=0) {
    const g=joints[name]={name,parent:parent?.name,x,y,z,sets:[]}
    parts.push(g)
    use(g)
    return g
  }
  function use(g,s=1,height=1) {bone=g; scale=s; sy=height}
  function both(fn) {
    const prev=side
    for(side of [1,-1]) fn(side)
    side=prev
  }
  const colors=new Map()
  function paint(c) {
    const i=typeof c==='string'?2:c>=0x1000000?1:0
    batch=bone.sets[i]??=new Batch(i===0?1536:i===1?256:64)
    if(!colors.has(c)) colors.set(c,new Color(i===1?c-0x1000000:c))
    rgb=colors.get(c)
  }
  let lastColor,lastK,r16,g16,b16
  function vertex(px,py,pz,k=1) {
    if(rgb!==lastColor||k!==lastK){
      r16=DataUtils.toHalfFloat(rgb.r*k)
      g16=DataUtils.toHalfFloat(rgb.g*k)
      b16=DataUtils.toHalfFloat(rgb.b*k)
      lastColor=rgb; lastK=k
    }
    const j=batch.count*3
    if(j===batch.pos.length) batch.grow()
    batch.col[j]=r16; batch.col[j+1]=g16; batch.col[j+2]=b16
    const x=view===1?pz:px, z=view===1?-px:view===2?-pz:pz
    batch.pos[j]=x*scale*side*.001
    batch.pos[j+1]=py*sy*.001
    batch.pos[j+2]=z*scale*.001
    return batch.count++
  }
  function vert(p,k=1) {return vertex(p.x,p.y,p.z,k)}
  function quad(a,b,c,d) {batch.triangle(a,b,d); batch.triangle(b,c,d)}
  function bridge(A,B,wrap=true) {
    for(let i=0;i<A.length-(wrap?0:1);i++){
      const j=(i+1)%A.length
      quad(A[i],A[j],B[j],B[i])
    }
  }
  function lid(ring,center,k) {
    const h=vert(center,k), r=ring.map(p=>vert(p,k))
    r.forEach((v,i)=>batch.triangle(v,r[(i+1)%r.length],h))
  }
  // The same angular samples are used by every ring of a tube or shell.
  // Reuse two cross sections per build, including cap vertices with hard normals.
  const circles=[], sections=[[],[]], indices=[[],[]]
  function circle(n) {
    if(!circles[n]){
      const sin=new Float64Array(n), cos=new Float64Array(n)
      for(let j=0;j<n;j++){
        sin[j]=Math.sin(j*tau/n)
        cos[j]=Math.cos(j*tau/n)
        for(const row of sections) row[j]??=V(0,0,0)
      }
      circles[n]={sin,cos}
    }
    return circles[n]
  }
  function cap(row,n,x,y,z,k) {
    const center=vertex(x,y,z,k), first=center+1
    for(let j=0;j<n;j++){
      const v=vert(row[j],k)
      batch.triangle(v,j+1===n?first:v+1,center)
    }
  }
  // Sculpt a shell from successive cross sections [height, radii X/Z, offset Z/X, point drop].
  function shell(c,rows,n=20,exp=.85,flutes=0) {
    if(compact && n>14 && !flutes) n=12
    paint(c)
    const samples=circle(n)
    let profile=samples[exp]
    if(!profile){
      profile=samples[exp]=[]
      for(let j=0;j<n;j++){
        const t=samples.sin[j],f=samples.cos[j]
        profile.push({x:pow(t,exp),z:pow(f,exp),drop:Math.abs(f)**4,k:1-.15*Math.abs(t)})
      }
    }
    for(let i=0;i<rows.length;i++){
      const [y,xr,zr,z=0,x=0,drop=0]=rows[i]
      const r=sections[0],v=indices[i%2]
      const brightness=i===0?.62:i===1?1.07:1
      v.length=n
      for(let j=0;j<n;j++){
        const p=profile[j],d=1+(j%2)*flutes
        r[j].set(x+xr*p.x*d,y-drop*p.drop,z+zr*p.z*d)
        v[j]=vert(r[j],brightness*p.k)
      }
      if(i) bridge(indices[1-i%2],v)
      if(!i||i===rows.length-1) cap(r,n,x,y,z,.65)
    }
  }
  // Swept conduits, tusks, tension folds and optical filaments.
  const tangent=V(0,0,0),axisU=V(0,0,0),axisV=V(0,0,0)
  function path(c,points,n=8,faceted=false) {
    paint(c)
    if(compact && n>6) n=6
    const {cos,sin}=circle(n)
    for(let i=0;i<points.length;i++){
      const p=points[i],a=points[i?i-1:i],b=points[i+1]||p
      const t=tangent.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]).normalize()
      if(!i) {
        if(Math.abs(t.z)<.95) axisU.set(0,0,1)
        else axisU.set(1,0,0)
      }
      axisV.crossVectors(t,axisU).normalize()
      axisU.crossVectors(axisV,t)
      const radius=p[3]??points[0][3],height=p[4]??radius
      const ring=sections[i%2],row=indices[i%2]
      row.length=n
      for(let j=0;j<n;j++){
        const pt=ring[j].set(p[0],p[1],p[2])
          .addScaledVector(axisU,cos[j]*radius).addScaledVector(axisV,sin[j]*height)
        if(!faceted) row[j]=vert(pt)
      }
      if(i && faceted) {
        const prev=sections[1-i%2]
        for(let j=0;j<n;j++){
          const k=(j+1)%n
          quad(vert(prev[j]),vert(prev[k]),vert(ring[k]),vert(ring[j]))
        }
      } else if(i) bridge(indices[1-i%2],row)
      if(!i||i===points.length-1) cap(ring,n,p[0],p[1],p[2],1.1)
    }
  }
  function oval(c,x,y,z,a,b,d,tilt=0,n=16) {
    paint(c)
    const cos=Math.cos(tilt), sin=Math.sin(tilt)
    const rings=compact?3:5
    if(compact && n>10) n=10
    const samples=circle(n)
    for(let i=0;i<=2*rings;i++) {
      const k=(i-rings)*Math.PI/(rings*2), row=indices[i%2]
      const sk=Math.sin(k),ck=Math.cos(k),Y=b*sk
      row.length=n
      for(let j=0;j<n;j++){
        const X=a*samples.sin[j]*ck
        row[j]=vertex(x+X*cos-Y*sin,y+X*sin+Y*cos,z+d*samples.cos[j]*ck,.92+.2*sk)
      }
      if(i) bridge(indices[1-i%2],row)
    }
  }
  // A bevel, a cut edge, and a pitched crown. Corners are ordered around the perimeter.
  function plate(c,coords,rise=5,depth=8,bevel=.09) {
    paint(c)
    const p=coords.map(a=>V(...a)), center=V(0,0,0)
    p.forEach(v=>center.add(v))
    center.divideScalar(p.length)
    const inner=p.map(v=>v.clone().lerp(center,bevel).add(V(0,0,Math.min(3,depth*.38))))
    const back=p.map(v=>v.clone().add(V(0,0,-depth)))
    const tip=Array.isArray(rise)?V(...rise):center.clone().add(V(0,0,rise+Math.min(3,depth*.38)))
    p.forEach((v,i)=>{
      const j=(i+1)%p.length
      quad(vert(back[i],.28),vert(back[j],.28),vert(p[j],.7),vert(v,.7))
      quad(vert(v,.88),vert(p[j],.88),vert(inner[j],1.32),vert(inner[i],1.32))
      batch.triangle(vert(inner[i]),vert(inner[j]),vert(tip))
    })
    lid(back,center.add(V(0,0,-depth)),.45)
  }
  function bolt(x,y,z,r=5,c=accent) {
    path(black,[[x,y,z-3,r*1.32],[x,y,z+1]],10)
    path(c,[[x,y,z,r],[x,y,z+3]],6,true)
    path(dark,[[x,y,z+3,r*.45],[x,y,z+3.5]],6)
  }
  // Chisel-shaped blades have a strong central spine, including on their reverse.
  function blade(c,a,b,r,cut=.36) {
    const [x,y,z]=a, [X,Y,Z]=b
    const dx=X-x,dy=Y-y,dz=Z-z, l=Math.hypot(dx,dy)||1
    const h=x+dx*cut,k=y+dy*cut,t=z+dz*cut
    const left=[h-dy*r/l,k+dx*r/l,t],right=[h+dy*r/l,k-dx*r/l,t]
    paint(c)
    const ring=[left,[h,k,t+r*.77],right,[h,k,t-r*.77]]
    ring.forEach((pt,i)=>{
      const q=ring[(i+1)%4]
      batch.triangle(vert(V(...pt)),vert(V(...q)),vert(V(...a),.48))
      batch.triangle(vert(V(...q)),vert(V(...pt)),vert(V(...b),1.6))
    })
  }

  // Curved flight surfaces. Sections follow the sweep in Z, with a high
  // central ridge, recessed underside, and a thin rolled leading edge.
  function quill(c,rows,wing=false) {
    const rib=[], lip=[]
    let last
    for(const [x,y,z,w,h] of rows){
      const pt=(a,b)=>V(x+(wing?b*h:a*w),y+(wing?a*w:b*h),z)
      const r=[pt(-1,0),pt(-.85,.32),pt(0,1),pt(.85,.32),pt(1,0),pt(0,-.64)]
      if(last){
        paint(c)
        for(let i=0;i<6;i++){
          const j=(i+1)%6,k=i>3?.47:i===0||i===3?1.25:1
          quad(vert(last[i],k),vert(last[j],k),vert(r[j],k),vert(r[i],k))
        }
      } else {
        paint(c)
        lid(r,V(x,y,z),.65)
      }
      rib.push([...r[2].toArray(),Math.min(h*.18,3)])
      lip.push([...r[3].toArray(),Math.min(h*.14,2)])
      last=r
    }
    lid(last,V(...rows[rows.length-1]),.85)
    path(c===accent?primary:accent,rib,5)
    path(second,lip,5)
  }

  // Radial fin. The web bows inward between the gold spars. Crest and
  // membrane share the same anchors so the silhouette works edge-on too.
  function fin(rays) {
    const samples=6
    let prev
    for(let j=0;j<rays.length;j++){
      const [a,b,c]=rays[j].map(p=>V(...p))
      const ray=[],rim=[]
      for(let i=0;i<=samples;i++){
        const t=i/samples
        const p=a.clone().lerp(b,t).lerp(b.clone().lerp(c,t),t)
        ray.push(p)
        rim.push([...p.toArray(),1+5*(1-t)])
      }
      path(accent,rim,7)
      if(prev){
        const border=[[...prev[samples].toArray(),2]]
        let last
        for(let i=0;i<=samples;i++){
          const t=i/samples, k=Math.sin(t*Math.PI)
          const row=ray.map((p,m)=>{
            const q=m/samples, u=prev[m].clone().lerp(p,t)
            u.lerp(prev[0].clone().lerp(a,t),k*q*q*.28)
            u.x+=k*q*7
            return u
          })
          if(last){
            paint(j%2?0x119c9e:second)
            for(let n=0;n<samples;n++){
              const f=n/samples
              quad(vert(last[n],.34+f),vert(last[n+1],.58+f),
                vert(row[n+1],.58+f),vert(row[n],.34+f))
            }
            border.push([...row[samples].toArray(),2])
          }
          if(i===3)path(glow,row.map((p,n)=>[...p.toArray(),n===5?.3:1.6]).slice(1,6),5)
          last=row
        }
        path(primary,border,5)
      }
      prev=ray
    }
  }

  // Ice grows in uneven prisms. Each plane has a cobalt root and a
  // bright fractured termination, with opposing facets cut at different heights.
  function shard(c,base,tip,r) {
    const a=V(...base), b=V(...tip)
    const axis=b.clone().sub(a).normalize()
    const u=axis.clone().cross(V(0,0,1)).normalize(), v=u.clone().cross(axis)
    const ring=(t,w,cut)=>Array.from({length:5},(_,i)=>{
      const ang=tau*i/5+.31
      return a.clone().lerp(b,t+(i%2)*cut)
        .addScaledVector(u,Math.cos(ang)*r*w).addScaledVector(v,Math.sin(ang)*r*w*.82)
    })
    const baseRing=ring(0,.68,0), middle=ring(.26,1,.04), end=ring(.61,.58,.16)
    paint(second)
    lid(baseRing,a,.48)
    for(let i=0;i<5;i++){
      const j=(i+1)%5
      paint(i===3?0x5693fa:c)
      quad(vert(baseRing[i],.25),vert(baseRing[j],.25),vert(middle[j],.75),vert(middle[i],.75))
      quad(vert(middle[i],.75),vert(middle[j],.75),vert(end[j],1.25),vert(end[i],1.25))
      paint(i%2?0xc3faff:c)
      batch.triangle(vert(end[i]),vert(end[j]),vert(b,1.7))
    }
  }

  const hips=joint('hips',null,0,1000)
  const chest=joint('chest',hips,0,145)
  const head=joint('head',chest,0,565,12)
  const shoulder=310*w
  for(const s of [1,-1]){
    const f=s===1?'L':'R'
    const arm=joint('arm'+f,chest,s*shoulder,455)
    const fore=joint('fore'+f,arm,0,-360)
    joint('hand'+f,fore,0,-340)
    const leg=joint('thigh'+f,hips,s*117*waist,0)
    const shin=joint('shin'+f,leg,0,-460)
    joint('foot'+f,shin,0,-440)
  }

  use(head,brass?.95:jade||orchid?.94:1)
  shell(black,[[6,48,62,36],[26,72,91,22],[85,99,111,5],[146,111,121],
    [211,106,112,-8],[244,84,86,-9],[261,49,46,-12],[267,14,13,-12]],32,.83)
  function eyes(c=glow) {
    plate(dark,[[2,142,142],[98,176,99],[92,123,103],[60,104,129],[18,110,145]],2,17)
    plate(c,[[12,139,150],[84,160,122],[65,139,137],[35,129,148],[20,131,150]],1,3)
    path(hot,[[18,137,152,1],[49,142,145,3],[77,155,129,.5]])
  }
  function ear(c) {
    path(metal,[[90,121,-8,43],[113,121,-8],[124,121,-8,35]],12,true)
    path(c,[[124,121,-8,26],[129,121,-8]],12)
    path(black,[[129,121,-8,17],[131,121,-8]],8)
    path(glow,[[131,121,-8,10],[132,121,-8]],6)
  }
  if(ronin) {
    const boneWhite=0xe4d5b9
    // Lacquered kabuto, three articulated-looking lames at the nape.
    shell(metal,[[142,118,124,-6],[162,128,132,-8],[212,115,121,-13],
      [250,95,101,-14],[271,64,67,-12],[281,25,28,-9],[282,8,8,-9]],32,.83)
    both(()=>{
      for(let i=0;i<3;i++){
        const x=130+i*9,y=161-i*42
        path(i===0?second:metal,[[0,y,-143-i*8,23,38],[x*.73,y+4,-110-i*6,24,36],[x,y,-56,18,37],[x+7,y-7,21,10,29]],8,true)
        plate(i===0?primary:metal,[[x-21,y+31,42],[x+7,y+26,9],[x+24,y-36,-12],[x-21,y-17,49]],5,39)
        path(i===2?primary:steel,[[x-21,y-15,53,2.7],[x+22,y-34,-5,2]])
        bolt(x-9,y-2,47,4)
      }
      ear(primary)
      plate(second,[[0,269,51],[55,256,61],[105,216,58],[127,161,44],[91,150,111],[0,166,142]], [57,210,124],24)
      plate(metal,[[0,278,36],[49,264,62],[86,224,92],[98,183,108],[0,167,147]], [32,225,128],15)
      path(primary,[[5,271,62,3],[23,230,126,6],[60,192,134,7],[106,174,104,2]])
      for(let i=0;i<3;i++) path(black,[[44+i*9,248-i*10,91+i*2,2.8],[72+i*8,219-i*10,105-i*2,3]])
      // Sockets and swept horns with ferrules.
      path(black,[[87,187,46,46],[119,209,65,44],[142,225,76,36]],12,true)
      path(accent,[[119,210,66,45],[128,216,71,42]],12,true)
      path(primary,[[124,215,71,38],[151,234,85,35],[174,264,96,28],[188,294,104,21],[196,335,108,12],[194,382,113,.4]],14)
      path(second,[[149,219,109,4],[177,254,119,6],[193,296,121,4],[195,376,114,.2]])
      path(accent,[[139,226,78,38],[144,230,81,37]],14)
      eyes()
      // Heavy overhanging brows, cheekbone and nasolabial folds.
      plate(black,[[0,148,160],[24,169,154],[132,200,74],[99,153,115],[28,136,154]],5,15)
      plate(primary,[[0,146,163],[32,183,151],[63,172,146],[125,198,88],[93,163,121],[26,143,157]], [42,159,161],8)
      path(accent,[[7,145,165,1],[36,149,158,2.5],[92,166,126,1]])
      plate(boneWhite,[[18,119,150],[58,129,139],[107,153,93],[103,106,110],[65,99,143],[42,83,158]], [69,114,155],12)
      plate(white,[[89,109,129],[108,134,84],[106,68,86],[60,17,122],[60,57,140]], [91,77,128],17)
      plate(second,[[75,90,138],[103,108,111],[93,85,126],[61,49,143]],2,4)
      path(black,[[38,116,155,1],[63,111,155,2.5],[92,123,130,.4]])
      plate(black,[[96,151,104],[121,171,65],[137,90,55],[100,48,89]],6,16)
      bolt(115,118,91,6)
      for(let i=0;i<3;i++) path(primary,[[104,96-9*i,92,2],[128,112-9*i,73,2]])
    })
    blade(accent,[0,142,164],[0,251,110],17)
    blade(second,[0,160,178],[0,225,137],8)
    // A recessed smile with individually tapered incisors and four large tusks.
    oval(dark,0,65,132,77,43,22)
    plate(boneWhite,[[-74,60,141],[0,35,162],[74,60,141],[50,12,136],[0,-2,145],[-50,12,136]],[0,17,166],35)
    both(()=>{
      plate(dark,[[0,89,165],[48,87,159],[89,106,139],[67,53,149],[0,31,167]],3,12)
      plate(boneWhite,[[0,105,175],[28,121,153],[50,92,163],[80,102,147],[41,79,164],[0,80,170]], [25,92,174],7)
      for(let i=0;i<5;i++){
        const x=7+i*13,y=81+i*i*.75,z=170-i*i*1.16
        path(white,[[x,y,z,7,7],[x-1,y-9,z+2,6,5],[x-3,y-20+i%2*4,z,.4]],7)
        path(boneWhite,[[x,36+i*i*1.7,z-1,7],[x,44+i*i*1.7,z,6],[x+3,55+i*i*1.7,z+1,.6]],7)
      }
      path(white,[[43,88,163,10],[42,74,171,9],[39,59,175,6],[32,46,178,.2]],12)
      path(white,[[60,46,154,11],[68,58,161,10],[77,76,162,6],[81,99,157,.3]],12)
      plate(white,[[0,149,158],[19,124,156],[29,106,163],[0,96,182]], [8,113,178],9)
      plate(dark,[[6,99,180],[23,108,173],[33,98,173]],1,2)
      path(second,[[10,6,153,2],[29,18,157,4],[53,34,153,1]])
    })
  } else if(zero) {
    shell(second,[[136,117,121],[171,121,133,-7],[224,111,119,-11],
      [261,84,87,-15],[281,40,49,-14],[283,9,9]],24,.74)
    both(s=>{
      ear(accent)
      // Recessed continuous smoked lens.
      plate(dark,[[0,115,154],[0,177,151],[99,191,102],[112,132,87],[78,94,123]], [57,142,139],18)
      plate(glow,[[5,134,161],[108,168,116],[80,144,135],[28,126,157]],2,4)
      path(light(0xc4ffff),[[12,134,163,1],[58,146,149,2.4],[96,161,124,.5]])
      plate(primary,[[0,145,161],[0,250,109],[51,269,47],[106,230,63],[125,182,46],[87,170,127]], [53,216,141],18)
      plate(accent,[[0,146,163],[35,202,146],[57,239,111],[89,253,52],[68,206,129],[121,192,80]], [65,186,144],7)
      path(metal,[[5,145,166,4],[80,170,134,5],[122,185,77,5]])
      plate(s===1?primary:accent,[[99,176,109],[127,215,25],[133,116,18],[104,63,94],[81,102,130]], [116,145,97],17)
      plate(metal,[[106,154,111],[124,175,74],[122,112,75],[90,61,122]],3,6)
      for(let i=0;i<3;i++) path(i===0?glow:steel,[[107,131-i*9,112,2],[120,151-i*9,86,2]])
      bolt(113,163,104,5,accent)
      plate(second,[[0,128,165],[83,95,124],[68,28,117],[0,0,135]], [28,65,165],22)
      plate(metal,[[0,128,169],[63,94,145],[43,33,150],[0,11,149]], [19,77,173],10)
      plate(accent,[[0,121,171],[38,97,163],[94,129,125],[66,87,146],[24,77,170]], [24,98,175],6)
      for(let i=0;i<4;i++)
        path(i===1?glow:black,[[10,69-i*10,174-i*3,2.6],[49-i*3,86-i*10,158-i*1.8,3]])
      plate(primary,[[0,5,152],[39,36,155],[73,105,141],[86,114,124],[73,48,127],[30,11,145]],5,12)
      path(accent,[[6,10,156,1],[44,36,158,4],[78,102,138,1]])
      // Low, swept cheek lames below the upright crystal cluster.
      for(let i=0;i<3;i++){
        const y=130-i*30
        blade(i===0?accent:second,[102,y-41,72],[133,y+19,-118-i*12],26)
      }
      view=1
      plate(primary,[[-42,194,104],[21,242,81],[98,205,79],[132,126,57],
        [114,73,83],[40,66,116],[-12,91,123]], [47,169,127],19)
      plate(metal,[[16,155,129],[46,207,118],[109,183,93],[80,112,116]],5,11)
      path(accent,[[18,164,135,2],[48,212,122,4],[108,185,97,1]])
      for(let i=0;i<3;i++)path(i===0?glow:steel,[[34+i*13,151,138-i*2,2],[53+i*13,188,127-i*4,2]])
      bolt(88,163,118,5,accent)
      view=0
    })
    blade(accent,[0,149,168],[0,248,124],10)
    both(()=>{
      view=1
      plate(second,[[-71,212,96],[-14,269,71],[57,265,56],[112,209,78],[66,221,104]],
        [12,237,103],13)
      for(let i=0;i<3;i++)path(i===0?primary:metal,[[-21,216+i*9,116-i*5,2],
        [21,224+i*10,110-i*6,3],[84,202+i*10,98-i*5,1]])
      view=0
    })
    shard(0x77d7ff,[27,207,61],[28,369,53],36)
    shard(0xc6faff,[70,174,55],[112,395,-6],38)
    shard(primary,[83,172,-9],[156,332,-67],31)
    shard(0x6ecaff,[52,208,-50],[79,330,-132],35)
    shard(second,[-21,210,20],[-36,311,5],31)
    shard(primary,[-56,179,-41],[-80,335,-96],32)
    path(glow,[[0,123,174,1],[0,92,178,3],[0,84,176,1]])
  }

  const slim=orchid||jade||vanta
  const enamel=regent||cinder||specter?metal:primary
  const edge=ronin?accent:zero?0x7fcfff:accent
  // Layered compression suit and the floating abdominal segments.
  use(hips,waist)
  shell(fabric,[[-103,73,78],[-68,159,120],[-18,186,137],[44,186,141],
    [93,166,126],[161,152,117],[222,146,111]],28)
  shell(metal,[[5,194,146],[10,199,150],[17,201,151],[72,195,146],[78,186,137]],32,.76)
  shell(second,[[16,201,153],[20,203,154],[25,202,154]],32,.76)
  both(()=>{
    plate(metal,[[0,12,165],[121,33,135],[89,-53,128],[0,-110,98]],13,30)
    plate(black,[[0,18,165],[59,58,163],[125,57,131],[146,16,116],[72,-8,163]],5,14)
    for(let i=0;i<3;i++) {
      const a=.56+i*.33
      path(i===0?second:metal,[[198*Math.sin(a),23,156*Math.cos(a),14],[192*Math.sin(a),69,152*Math.cos(a),14]],6,true)
    }
    if(ronin||zero||regent||tide){
      for(let i=0;i<3;i++){
        const x=129+i*9,y=30-i*48
        plate(i===0?enamel:metal,[[x,y,143],[x+70,y+34,63],[x+123,y-31,15],
          [x+71,y-63,101],[x+21,y-66,149]], [x+48,y-23,136],63)
        path(i===2?enamel:edge,[[x+23,y-58,154,3],[x+72,y-54,106,3],[x+116,y-28,25,2]])
        bolt(x+37,y-35,148,5)
      }
    }
  })
  plate(black,[[-74,69,159],[0,95,165],[74,69,159],[62,11,174],[0,-17,177],[-62,11,174]],8,40)
  blade(edge,[0,-13,183],[0,88,182],55,.55)
  blade(second,[0,0,202],[0,79,195],40,.54)
  blade(glow,[0,16,222],[0,66,218],19,.55)

  for(let i=0;i<4;i++)band(i===2?second:black,92+i*20,176-i*4,133-i*3,14,6)
  use(chest,w)
  const ratio=waist/w
  shell(fabric,[[-64,137*ratio,110],[20,153*ratio,117],[114,165*ratio,121],[211,191,137],
    [295,232,150],[374,259,157],[440,245,134],[487,168,115],[521,91,84]],32)
  shell(black,[[465,100,89],[501,86,82],[588,80,76,9],[632,71,65,14]],20)
  for(let i=0;i<6;i++)
    shell(i%3===0?steel:metal,[[498+17*i,86,83,7],[503+17*i,88,85,7],[511+17*i,86,82,7]],20)
  both(s=>{
    const abdominal=zero?second:metal
    plate(black,[[0,275,174],[143,270,141],[92,216,149],[0,195,169]],9,32)
    path(second,[[0,214,177,4],[85,231,161,4],[158,258,134,1]])
    for(let i=0;i<3;i++){
      const y=i*73+7,x=(131+i*15)*ratio,z=127+9*i
      plate(black,[[x*.53,y+60,z],[x+21,y+85,54],[x+4,y+23,71],[x*.43,y-8,z]],6,28)
      plate(abdominal,[[3,y+63,z+7],[x*.55,y+72,z+3],[x*.91,y+52,z-14],
        [x*.76,y+6,z],[14,y-13,z+9],[3,y-9,z+9]], [x*.36,y+36,z+25],28)
      path(i===2?second:steel,[[12,y-3,z+16,2],[x*.7,y+13,z+7,2],[x*.84,y+34,z,1]])
      path(second,[[x*.84,y+18,z-6,4],[x+9,y+35,84,6],[x+26,y+71,-9,2]])
    }
    // Serratus, clavicle and scapulae.
    oval(metal,152,302,-79,98,163,79,-.31)
    path(second,[[61,488,-57,32],[161,456,-86,42],[244,411,-63,37]],10)
    for(let i=0;i<3;i++){
      const y=155+i*56, x=175+18*i
      plate(i===2?second:metal,[[55,y+59,147],[x+35,y+109,56],[x+16,y+28,88],
        [x-38,y-16,129],[72,y-29,148]], [x-40,y+25,143],50)
      path(black,[[x-72,y-17,154,5],[x-31,y,134,7],[x+4,y+30,108,4]])
    }
    if(slim) oval(second,100,340,88,113,95,73,.26)
    // Pitched cuirass with a recessed lower rail and a raised rim.
    const c=ronin||regent||specter||vanta||gale?metal:zero?(s===1?accent:primary):enamel
    const p=[[7,408,155],[82,468,129],[194,454,106],[255,403,78],
      [234,308,123],[122,264,174],[25,275,182],[6,308,183]]
    plate(black,p.map(([x,y,z])=>[x*1.05,y-16,z-14]),[124,342,180],74)
    plate(c,p,[119,371,slim?211:193],38,.07)
    path(ronin?primary:second,[[16,304,191,4],[41,280,188,6],[121,272,182,6],[225,312,135,4]])
    plate(metal,[[21,433,153],[87,483,121],[198,469,97],[242,422,101],[154,439,148],[69,418,170]],10,35)
    path(edge,[[47,430,170,2],[94,452,155,3],[157,451,139,2],[211,433,126,1]])
    if(ronin){
      plate(second,[[49,301,202],[95,379,209],[219,428,139],[187,375,185],[130,329,204]],[115,364,211],10)
      plate(primary,[[31,308,200],[92,401,198],[228,439,123],[159,399,181],[97,371,216]], [98,391,220],6)
      path(accent,[[46,321,204,1],[95,389,223,3],[192,422,154,1]])
      for(let i=0;i<4;i++)
        path(i===0?glow:black,[[128+i*20,301+i*10,196-i*9,3],[157+i*19,337+i*10,191-i*11,4]])
      bolt(202,332,160,6)
    } else if(zero) {
      plate(s===1?primary:accent,[[24,278,196],[58,371,203],[213,443,127],[145,368,203]], [110,364,218],9)
      plate(metal,[[26,295,205],[78,388,203],[240,449,114],[112,383,206]], [81,377,217],12)
      path(glow,[[35,309,210,1],[86,384,219,4],[212,433,144,1]])
      for(let i=0;i<3;i++)
        blade(s===1?second:accent,[97+i*31,302+i*11,199-i*14],[157+i*30,369+i*10,198-i*16],9)
    }
  })
  function gem(y,z,r,c=primary) {
    blade(black,[0,y-r*1.3,z-14],[0,y+r*1.35,z-18],r)
    blade(edge,[0,y-r,z+15],[0,y+r,z+14],r*.8)
    blade(c,[0,y-r*.85,z+30],[0,y+r*.8,z+31],r*.63)
    blade(glow,[0,y-r*.6,z+49],[0,y+r*.52,z+46],r*.31)
  }
  if(ronin||zero) gem(350,185,48,metal)
  // A strip with an undulating centreline, uneven torn ends and sewn-in folds.
  function drape(c,rows,horizontal=false,trim=false) {
    paint(c)
    let last
    const a=[],b=[]
    rows.forEach(([x,y,z,r,angle=0],i)=>{
      const v=[]
      for(let j=0;j<=18;j++){
        const u=(j-9)/9, dx=horizontal?0:r*u,dy=horizontal?r*u:0
        const tear=i===rows.length-1?(j%3===1?37:j%3===2?19:0)+25*Math.sin(j*2.1):0
        const p=V(x+dx+(horizontal?tear:0),y+dy+(horizontal?0:tear),
          z+angle*u+r*(Math.cos(6*u+i*.42)*.14+Math.sin(11*u-i*.6)*.09))
        v.push(vert(p,.77+.2*Math.sin(13*u+i)))
        if(j===1)a.push([...p.toArray(),2])
        if(j===17)b.push([...p.toArray(),2])
      }
      if(last)bridge(last,v,false)
      last=v
    })
    if(trim){path(edge,a);path(edge,b)}
  }
  if(ronin){
    // A knot, overlapping folds and two wind-torn pennants.
    const silk=cloth(0xec1821)
    joint('scarf',chest,-114,521,-91)
    drape(silk,[[0,0,0,55],[-103,16,-108,60,23],[-212,69,-202,68,51],
      [-394,79,-260,69,-12],[-516,25,-376,54,-32],[-681,64,-443,26,31]],true)
    drape(cloth(second),[[0,0,0,36],[-152,-30,-136,63],[-323,-81,-307,42,-45],
      [-489,-56,-421,57,42],[-552,-102,-481,20]],true)
    use(chest,w)
    oval(silk,-122,526,-92,83,63,58,-.5)
    paint(silk)
    let last
    for(let i=0;i<=45;i++){
      const u=i/45, row=[]
      for(let j=0;j<56;j++){
        const a=j*tau/56, v=Math.cos(a), f=Math.sin(a)
        const k=u*23-2.7*f+Math.sin(a*4+u*5)*.9
        const d=Math.sin(k)*9+Math.sin(k*2)*3+Math.sin(a*5+u*8)*4
        const r=127+28*Math.sin(3.6*u)+d
        row.push(vert(V(f*r,464+112*u-(1-u)*49*v**3+11*Math.sin(a*3+u*4),v*(r+12)+16),
          .67+.3*Math.sin(k)+.1*Math.sin(a*6+u*7)))
      }
      if(last)bridge(last,row)
      last=row
    }
    path(cloth(0xcf0c18),[[-126,551,0,13],[-133,518,93,16],[-87,473,154,17],[9,432,171,13],[95,463,124,1]],12)
  } else if(zero) {
    both(s=>{
      plate(metal,[[10,418,166],[140,562,64],[181,581,-25],[168,455,65],[70,402,174]],12,32)
      plate(s===1?accent:second,[[19,420,179],[139,545,89],[158,552,45],[113,464,130]],7,14)
      path(glow,[[42,437,177,2],[121,500,122,3],[150,545,70,1]])
    })
    shell(second,[[440,109,99,9,0,35],[473,120,115,8,0,37],[517,108,109,8,0,32]],24)
    for(let i=0;i<3;i++)shard(i===1?primary:0xa1e9ff,[122+i*31,438,-84],
      [173+i*54,687-i*26,-148-i*56],34)
    // A compact rear battery stays vertical when the forward arm guards.
    shard(0x5c9dff,[-160,421,-93],[-219,609,-206],29)
    shard(second,[-188,422,-106],[-259,568,-243],31)
  }

  // A bevelled band normal to the limb, with a double lip.
  function band(c,y,r,d,h,drop=0,x=0,z=0,n=20) {
    shell(c,[[y,r-6,d-6,z,x,drop],[y+4,r,d,z,x,drop],
      [y+h-5,r,d,z,x,drop],[y+h,r-6,d-6,z,x,drop]],n,.81)
  }
  both(s=>{
    const f=s===1?'L':'R'
    use(joints['arm'+f],m)
    oval(fabric,1,-60,1,110,123,110)
    // Split biceps, triceps, elbow tendon.
    oval(metal,16,-198,-38,78,148,77,.08)
    oval(fabric,-9,-197,36,80,134,75,-.09)
    shell(black,[[-399,54,56],[-352,77,81],[-291,75,88],[-243,89,94]],18)
    path(steel,[[62,-340,0,34],[83,-340,0,34]],12)
    path(second,[[83,-340,0,22],[87,-340,0,22]],8)
    for(let i=0;i<3;i++)band(i===1?second:black,-281+i*22,89+i,104,15,8)
    plate(metal,[[32,-121,93],[99,-102,43],[102,-198,32],[68,-252,78],[37,-215,100]],8,44)
    path(enamel,[[50,-219,100,2],[76,-192,83,4],[80,-131,77,3]])
    // Pauldrons
    const armor=zero&&s===1?accent:enamel
    if(ronin||zero||tide){
      for(let i=2;i>=0;i--){
        const y=57-i*57, x=151-i*4
        shell(i===0?armor:metal,[[y-84,123,146,0,18,26],[y-76,129,148,0,18,26],
          [y-61,128,150,0,18,23],[y-19,120,131,0,11,17],[y+12,78,96,0,5,6],
          [y+25,51,66],[y+28,26,35]],24,.82)
        plate(i===0?armor:i===1?second:metal,[[-93,y-15,102],[-16,y+16,118],[96,y+6,92],
          [x+23,y-57,49],[53,y-96,149],[-32,y-102,148],[-81,y-71,120]], [43,y-42,169],46)
        path(i===0?edge:armor,[[-76,y-65,127,3],[-32,y-96,155,4],[54,y-89,157,5],[x+21,y-53,58,3]])
        if(!tide)for(let j=0;j<3;j++)bolt(33+j*32,y-67+j*10,165-j*17,5,edge)
      }
      if(zero){
        view=2
        for(let i=0;i<3;i++){
          const y=36-i*51
          plate(i===0?armor:metal,[[-85,y-32,117],[-25,y+23,127],[67,y+6,129],[131,y-25,95],
            [48,y-61,155],[-38,y-68,151]], [16,y-21,168],24)
          path(i===0?primary:steel,[[-76,y-33,131,1],[5,y-55,165,4],[115,y-26,124,1]])
        }
        view=0
      }
      if(ronin){
        blade(black,[-45,-31,177],[121,90,34],38)
        blade(accent,[-28,-24,189],[125,97,40],28)
        blade(primary,[-10,-12,206],[122,95,55],18)
        path(metal,[[32,32,-131,12],[119,23,-92,14],[144,1,-17,16],[133,-17,76,15],[92,-31,131,11]],8,true)
        for(let i=0;i<3;i++)blade(i===0?primary:metal,[111,11-i*49,3],[220-i*14,74-i*68,-28],32)
      } else if(zero){
        if(s===1){
          shard(0x9fefff,[6,22,48],[42,198,49],33)
          shard(primary,[37,21,-5],[93,226,-17],42)
          shard(0x87d9ff,[70,9,-53],[145,174,-98],39)
          shard(second,[102,-34,-71],[202,88,-156],35)
          shard(0xceeaff,[116,-45,45],[210,83,22],27)
        } else {
          shard(primary,[32,27,-43],[55,102,-82],33)
          shard(second,[76,16,-51],[135,87,-121],34)
        }
        // A stepped expansion seam follows the overlapping white enamel.
        path(metal,[[-49,20,137,2],[16,44,146,4],[96,32,108,3],[147,1,76,1]])
        path(glow,[[-52,17,139,1],[18,38,144,4],[97,26,107,1]])
        for(let i=0;i<3;i++){
          const x=16+15*i
          path(s===1?second:edge,[[x,4,173-4*i,1],[x+13,22,166-6*i,2]])
        }
      } else {
        // Fluted carapace. The upper edge stays below the ear fins.
        for(let i=0;i<3;i++){
          const y=22-i*54
          plate(i===0?primary:second,[[-78,y+11,134],[-11,y+48,131],[87,y+26,118],
            [178,y-20,76],[89,y-16,139],[18,y-35,178]], [31,y+4,181],22)
          path(accent,[[-72,y+9,146,3],[17,y-33,183,4],[89,y-14,145,3],[175,y-19,81,.5]])
          path(metal,[[-35,y+7,167,1],[20,y-18,184,3],[118,y-8,129,1]])
          bolt(37,y-9,180,4)
          path(accent,[[46,y+8,178,1],[65,y+14,163,2],[100,y+12,136,1]])
        }
        view=1
        for(const [r,z,c] of [[90,136,metal],[81,153,accent],[74,159,second],[55,162,metal],[43,166,primary]]){
          path(c,[[0,-32,z-25,r],[0,-32,z,r]],24)
        }
        const scroll=[]
        for(let i=0;i<=30;i++){
          const t=i/30, a=9*t, d=5+55*t
          scroll.push([Math.cos(a)*d,Math.sin(a)*d-32,170,2+3*t])
        }
        path(accent,scroll,6)
        for(let i=0;i<7;i++){
          const t=.39+i*.083, a=9*t, d=5+55*t
          path(second,[[Math.cos(a)*d,Math.sin(a)*d-32,167,2],
            [Math.cos(a+.31)*(d-14),Math.sin(a+.31)*(d-14)-32,168,1]],5)
        }
        for(let i=0;i<12;i++){
          const a=i*tau/12
          path(i%3?metal:glow,[[Math.cos(a)*60,Math.sin(a)*60-32,164,2],
            [Math.cos(a+.09)*72,Math.sin(a+.09)*72-32,163,2]],5)
        }
        view=0
      }
    } else {
      shell(armor,[[-133,119,128],[-118,134,135],[-76,143,142],[5,136,137],
        [52,103,112],[76,71,76],[84,32,42]],brass?12:24,brass?.39:.88)
      band(metal,-130,142,147,34,14)
      band(second,-105,144,148,14,17)
      if(!brass&&!orchid) {
        const shellColor=vanta||specter||regent||cinder?metal:second
        plate(shellColor,[[-109,-9,90],[-49,61,108],[38,68,99],[112,34,63],
          [141,-67,55],[56,-121,133],[-41,-109,150]], [21,-19,164],36)
        path(cinder?0x9a4229:edge,[[-97,-6,109,2],[-39,-94,159,4],[56,-104,147,4],[133,-63,80,2]])
        if(!cinder){
          for(let i=0;i<3;i++) {
            const y=32-i*35
            blade(i===1?enamel:edge,[-67,y-33,148],[105,y+19,115],14)
          }
          bolt(77,-61,145,6)
        }
      }
      if(brass){
        plate(second,[[-92,49,123],[78,49,127],[122,3,106],[119,-88,108],[-84,-94,134]],13,44)
        for(let i=0;i<3;i++)path(black,[[-59+i*55,-66,149,13],[-18+i*55,21,145,13]],6,true)
        for(let x of [-77,102])bolt(x,19,140,8)
        path(steel,[[101,-24,0,81],[163,-24,0,81]],12,true)
        path(black,[[162,-24,0,61],[172,-24,0,61]],10)
        path(glow,[[172,-24,0,42],[174,-24,0,42]],10)
      } else if(cinder) {
        for(let i=0;i<6;i++){
          const x=i*33-35
          blade(i%2?0x503638:metal,[x,-102,81-i*13],[x*1.73,133-i*16,-68],56)
          path(glow,[[x,-95,158-i*8,3],[x+18,-54+i*6,171-i*10,6],[x+2,38-i*6,145-i*9,1]])
        }
      } else if(orchid) {
        for(let i=0;i<5;i++)
          oval(i%2?second:primary,42+i*12,i*27-82,125-i*30,114,67,54,i*.29-.27)
        blade(accent,[35,-100,128],[158,91,70],18)
      } else if(gale){
        for(let i=0;i<3;i++){
          const y=33-i*44
          quill(i===1?primary:accent,[[3,y,152,12,6],[74,y+5,121,40,23],
            [133,y-1,30,43,21],[150,y+3,-117,31,16],[211-i*12,y-41,-249+i*27,1,1]],true)
        }
      } else {
        const len=slim?119:170
        for(let i=0;i<4;i++){
          const x=len+26*i
          blade(i%2?second:regent?primary:edge,[-34+i*19,-93-i*13,144-i*17],
            [x,len-37-i*54,-85-i*25],38)
        }
        if(regent||vanta) gem(-35,147,59,second)
      }
    }

    use(joints['fore'+f],m)
    oval(black,0,0,0,75,83,74)
    shell(metal,[[-356,56,54],[-310,65,64],[-257,70,76],[-178,84,87],
      [-98,98,99,-6],[-56,93,88,-7],[-25,69,68]],20)
    const r=brass?149:cinder?118:slim?84:99
    const bracer=ronin?metal:armor
    shell(bracer,[[-300,63,62],[-278,72,75],[-180,r-8,r-5],[-98,r+4,r+6],
      [-63,r+3,r],[-45,r-10,r-8]],20,.68)
    band(black,-80,r+9,r+10,36,19)
    band(second,-61,r+11,r+12,14,19)
    band(black,-327,77,77,45,8)
    band(edge,-305,79,79,13,8)
    plate(black,[[-56,-104,r],[18,-53,r+18],[r,-92,58],[r-16,-211,51],[16,-317,74],[-47,-253,72]], [24,-146,r+24],44)
    plate(bracer,[[-51,-131,r+9],[22,-65,r+25],[r-3,-106,66],[r-24,-205,65],[18,-297,85],[-41,-242,79]],[28,-158,r+38],12)
    blade(second,[9,-281,96],[31,-88,r+37],29)
    blade(glow,[11,-253,110],[26,-126,r+57],7)
    for(let i=0;i<3;i++){
      const y=-213+i*34
      path(i===2?edge:metal,[[48,y-33,96+i*8,5],[r-11,y,68,5],[r+6,y+18,-10,5]])
    }
    if(brass){
      for(let x of [-78,0,78]){
        path(steel,[[x,-310,117,21],[x,-32,128,21]],12)
        for(let y of [-279,-114])path(black,[[x,y,123,31],[x,y+62,128,31]],12)
        for(let y of [-291,-133])path(primary,[[x,y,123,35],[x,y+25,127,35]],12)
      }
      band(primary,-337,142,147,64)
    } else if(jade||orchid) {
      blade(armor,[61,-299,18],[159,139,-128],38)
      blade(edge,[106,-132,-31],[176,60,-105],23)
    } else if(!vanta) {
      for(let i=0;i<3;i++)blade(i===1?armor:zero?0xb7faff:metal,
        [58,-165-i*52,-19],[159-i*13,61-i*81,-114],29)
    }
    // Metacarpals, four curled fingers, folded thumb.
    use(joints['hand'+f],m*(brass?1.53:cinder?1.2:1),brass?1.23:1)
    oval(fabric,0,-84,4,68,88,82)
    for(let i=0;i<4;i++){
      const z=65-i*42,y=-111+(i===3?16:0)
      path(black,[[39,-64,z,23],[42,y,z,24],[24,y-35,z,24],[-15,y-38,z,22],[-33,y-12,z,19],[-23,y+10,z,15]],10)
      path(brass?primary:metal,[[47,y+31,z,25],[51,y,z,26],[33,y-29,z,23]],8,true)
      path(second,[[29,y-27,z,24],[21,y-34,z,23]],10)
      path(steel,[[67,y+14,z,4],[73,y-3,z,5]],6)
    }
    path(black,[[-24,-41,51,32],[-51,-73,69,30],[-56,-116,34,26],[-49,-128,-8,20]],12)
    path(bracer,[[-29,-47,66,32],[-57,-77,71,28],[-61,-98,55,24]],10)
    path(bracer,[[53,-57,-62,29],[59,-57,61,30]],8,true)
    path(edge,[[77,-60,-54,4],[80,-60,55,4]])
    bolt(1,-93,87,6)

    use(joints['thigh'+f],m)
    shell(fabric,[[-489,62,62],[-436,78,81],[-368,80,93],[-291,97,107],
      [-175,110,121],[-76,116,122],[-32,102,104],[26,83,79],[51,58,58]],24)
    oval(metal,39,-221,31,76,166,94,.13)
    oval(fabric,-42,-262,54,57,126,68,-.15)
    band(black,-351,98,110,37,11)
    band(second,-333,99,112,13,9)
    plate(black,[[-46,-87,124],[83,-48,95],[122,-138,46],[93,-313,79],[17,-369,116],[-34,-248,123]],14,62)
    plate(zero&&s===-1?accent:metal,[[-37,-112,134],[76,-81,110],[114,-157,67],[87,-295,95],[24,-349,121],[-18,-238,136]],
      [41,-195,156],16)
    plate(armor,[[62,-101,125],[113,-147,78],[86,-293,102],[39,-322,125],[77,-222,131]],6,19)
    path(edge,[[37,-314,133,1],[76,-217,140,3],[68,-143,144,1]])
    for(let i=0;i<3;i++)path(black,[[-18,-146-i*20,145,4],[31,-157-i*20,158,4]])
    bolt(39,-258,152,5)
    use(joints['shin'+f],m)
    oval(black,0,0,0,82,82,85)
    shell(metal,[[-473,57,58],[-414,63,65],[-290,72,79,-4],[-135,95,113,-23,8],
      [-65,89,101,-21],[-29,77,78]],20)
    for(let i=0;i<3;i++)band(i===2?armor:black,-387+i*37,79+i*2,83+i*4,25,9)
    plate(metal,[[-81,-71,65],[0,-33,119],[89,-76,69],[98,-179,19],[66,-358,51],[0,-412,84],[-64,-305,59]], [11,-184,135],51)
    plate(armor,[[-61,-102,96],[6,-79,133],[78,-103,98],[48,-290,90],[5,-381,101]], [12,-201,139],17)
    path(second,[[6,-352,109,3],[12,-201,144,6],[9,-112,143,6]])
    path(glow,[[47,-131,126,3],[19,-274,126,1]])
    for(let i=0;i<3;i++)path(black,[[46,-245+i*31,107+i*5,4],[83,-218+i*32,67,7],[95,-194+i*31,-18,7]])
    plate(black,[[-89,17,80],[-32,75,119],[49,67,117],[95,7,79],[61,-79,112],[0,-128,148],[-68,-78,108]],12,54)
    plate(metal,[[-77,16,97],[0,68,136],[85,16,95],[57,-55,128],[0,-109,159],[-59,-58,125]], [3,-13,169],22)
    blade(armor,[0,-84,167],[0,59,144],38)
    bolt(62,-7,129)
    if(jade||gale||volt)blade(edge,[59,-198,-60],[120,3,-185],31)
    use(joints['foot'+f],m)
    shell(black,[[-100,78,157,69],[-94,89,164,69],[-70,90,165,69],[-58,85,155,68],
      [-35,82,145,63],[-3,71,91,9],[39,64,72]],24,.61)
    band(second,-88,92,166,13,0,0,69,24)
    shell(metal,[[-66,87,79,155],[-52,90,82,155],[-22,84,74,145],
      [-9,63,59,139],[-5,41,38,128]],16,.6)
    for(let i=0;i<3;i++)path(i===2?armor:metal,[[-74,-35,143-i*33,12],[-55,-7+i*12,146-i*33,15],
      [0,1+i*12,151-i*33,17],[59,-7+i*12,146-i*33,15],[78,-37,143-i*33,12]],8,true)
    bolt(58,-39,230,6)
  })

  // Individual masks and regalia.
  use(head,brass?.95:jade||orchid?.94:1)
  function helm(c) {
    shell(c,[[146,117,128,-5],[183,119,129,-8],[217,111,119,-8],
      [257,83,92,-9],[273,53,63,-9],[281,13,16,-9]],24,.83)
  }
  function guard(c) {
    plate(c,[[0,120,157],[78,111,124],[94,72,99],[53,14,124],[0,0,138]], [28,67,158],28)
    path(metal,[[47,12,133,5],[77,51,128,7],[103,100,78,9]])
    plate(second,[[75,46,126],[81,105,123],[119,177,50],[112,86,54]],7,16)
  }
  function diadem(c) {
    plate(c,[[0,142,159],[0,251,97],[64,253,61],[116,191,65],[83,167,122]], [41,204,142],23)
  }
  if(vanta) {
    // Open cowl. The hem rolls inwards around a deep starfield.
    paint(cloth(0x442363))
    let last
    const seam=[]
    for(let i=0;i<=24;i++){
      const u=i/24, a=u*tau
      const x=158*Math.sin(a), y=138+179*Math.cos(a)+23*Math.cos(3*a)
      const row=[]
      for(let j=0;j<=18;j++){
        const f=j/18, k=Math.sin(f*Math.PI)*.33+1-f**5, fold=1+.035*Math.sin(5*a+4*f)
        const p=V(x*k*fold,y*k+118*(1-k)-f*82,143+26*Math.cos(a)-366*f)
        row.push(vert(p,.87+.12*Math.cos(a*9+f*2)))
        if(!j)seam.push([...p.toArray(),8])
      }
      if(last)bridge(last,row,false)
      last=row
    }
    path(primary,seam,10)
    path(accent,seam.map(([x,y,z])=>[x,y,z+7,2.5]))
    oval(cloth(0x060215),0,140,76,137,176,74,0,28)
    for(let i=1;i<66;i++){
      const a=i*2.4,r=Math.sqrt(i/68)
      const x=123*r*Math.cos(a),y=140+157*r*Math.sin(a),z=78+74*Math.sqrt(1-.68*r*r)
      path(i%3?glow:light(white),[[x,y,z-6,1+i%4*.5],[x,y,z+2]],5)
      if(i%11===0)blade(light(accent),[x,y-12,z+3],[x,y+12,z+3],2)
    }
    both(()=>{
      plate(light(0xffedff),[[13,137,155],[73,169,148],[54,138,153],[28,127,156]],1,5)
      path(glow,[[39,131,156,3],[40,92,152,1],[34,76,149,.2]])
      path(primary,[[0,326,176,5],[64,243,164,3],[145,171,149,3]])
    })
    blade(accent,[0,189,161],[0,328,174],27)
    blade(glow,[0,203,183],[0,272,194],12)
  } else if(brass) {
    shell(second,[[8,89,101,26],[41,117,131,19],[186,129,135,3],[241,123,129,-3],
      [262,103,117,-6],[273,81,94]],12,.4)
    band(primary,178,139,146,75,0,0,0,12)
    plate(black,[[-127,201,141],[127,201,141],[125,116,145],[84,96,152],[-84,96,152],[-125,116,145]],7,44)
    plate(primary,[[-142,222,122],[-80,261,145],[80,261,145],[142,222,122],[138,194,154],[0,169,183],[-138,194,154]],10,32)
    plate(metal,[[-124,76,149],[-86,119,164],[86,119,164],[124,76,149],[89,8,146],[-89,8,146]],6,29)
    both(()=>{
      ear(steel)
      path(black,[[114,136,0,67],[152,136,0,66]],10,true)
      path(primary,[[149,136,0,50],[161,136,0,50]],10,true)
      path(glow,[[7,150,170,7],[92,165,162,10],[119,177,154,4]])
      for(let i=0;i<4;i++)path(black,[[11+i*21,33,163,7],[11+i*21,92,176,7]],6,true)
      plate(primary,[[80,113,167],[139,133,109],[141,51,92],[91,19,149]],9,32)
      bolt(100,68,172,9,steel)
      bolt(109,222,162,7,steel)
      path(black,[[14,222,165,5],[46,246,162,5]])
    })
    path(glow,[[0,154,171,15],[0,154,178]],8)
  } else if(jade) {
    helm(second)
    both(()=>{
      guard(metal)
      diadem(primary)
      // Compound eye with an inset luminous pupil.
      oval(black,67,144,118,66,42,22,.51)
      oval(glow,66,146,134,56,32,13,.51)
      oval(0x147153,65,148,143,46,25,8,.51)
      path(hot,[[36,125,148,1],[60,143,152,5],[95,170,141,2]])
      path(accent,[[2,142,157,2],[48,199,147,6],[119,223,67,3]])
      blade(primary,[36,34,149],[148,135,83],29)
      blade(edge,[48,38,163],[127,120,114],11)
      path(second,[[51,218,103,16],[89,261,88,11],[121,320,66,6],[138,367,45,2]],10)
      path(glow,[[125,332,61,5],[138,368,45,2]])
    })
    blade(edge,[0,65,171],[0,283,72],22)
    blade(second,[0,79,184],[0,224,127],15)
    path(second,[[0,209,-61,59],[0,149,-180,64],[0,18,-214,48],[0,-138,-270,29],[0,-235,-335,1]],14)
  } else if(specter) {
    helm(metal)
    both(()=>{
      ear(steel)
      diadem(primary)
      plate(primary,[[0,130,158],[19,162,160],[54,176,149],[111,193,75],[87,143,117],[34,128,153]],7,16)
      oval(dark,54,124,129,47,36,22,.29)
      path(glow,[[16,118,156,2],[54,125,155,8],[83,142,143,1]])
      path(light(white),[[50,116,164,2],[50,138,161,1]])
      plate(primary,[[15,104,152],[86,103,137],[109,146,84],[98,70,99],[47,56,148]], [69,82,155],20)
      plate(second,[[81,73,121],[91,75,99],[78,20,98],[28,3,138],[46,25,143]],6,20)
      for(let i=0;i<4;i++){
        const x=i*14+7
        path(primary,[[x,78-i*3,159-i*2,6],[x,36+i*3,164-i*2,6],[x-1,19+i*4,152-i*2,3]],6,true)
      }
      for(let i=0;i<4;i++)path(i===2?glow:metal,[[78,208,-31,13],[116,175,-143,10],[129,36,-188,8],[154,-76-i*33,-226-i*22,2]])
    })
    plate(black,[[0,130,159],[23,78,167],[0,69,161],[-23,78,167]],3,8)
    blade(glow,[0,152,171],[0,246,123],4)
  } else if(volt) {
    helm(primary)
    both(()=>{
      ear(primary)
      guard(metal)
      diadem(primary)
      plate(black,[[0,178,156],[113,202,76],[89,102,123],[28,86,155],[0,109,163]], [46,130,165],19)
      plate(glow,[[0,140,174],[78,164,148],[60,134,163],[0,125,176]],3,3)
      path(accent,[[8,184,159,2],[80,212,115,6],[112,204,78,2]])
      for(let i=0;i<3;i++){
        const y=123-i*34
        plate(i%2?second:primary,[[86,y,97],[131,y+64,0],[183,y+116,-156],[145,y+48,-87],
          [202,y+164,-293],[136,y+13,-111],[109,y-19,21]],6,20)
        path(edge,[[126,y+52,37,3],[183,y+115,-153,2]])
      }
      blade(primary,[13,10,147],[124,91,76],18)
    })
    blade(second,[0,175,166],[0,302,-186],27)
  } else if(tide) {
    helm(second)
    both(()=>{
      guard(metal)
      diadem(second)
      eyes()
      // Gilded, scalloped gills form a low wide fan behind the ear.
      fin([
        [[89,179,77],[155,309,0],[247,368.08,-134]],
        [[99,151,67],[190,226,-19],[289,228,-208]],
        [[104,122,62],[206,149,-54],[263,112,-226]],
        [[101,87,62],[179,86,-67],[206,38,-154]],
        [[86,58,67],[127,27,15],[139,23,-77]]
      ])
      plate(primary,[[72,106,137],[98,170,105],[126,206,62],[158,171,21],
        [155,112,23],[132,61,61],[90,43,104]], [132,129,93],25)
      path(accent,[[78,108,140,4],[109,161,104,6],[150,200,35,1]])
      for(let i=0;i<3;i++){
        const y=99-i*17
        path(metal,[[91,y,127,4],[122,y+21,104,6],[155,y+46,53,1]])
        path(glow,[[94,y,130,1],[125,y+22,108,2],[154,y+46,55,.3]])
      }
      for(let i=0;i<4;i++)path(i===2?glow:black,[[8,36+i*15,158,4],[61,49+i*15,150,5]])
      path(edge,[[5,157,166,6],[81,195,136,7],[129,231,17,1]])
      for(let i=0;i<3;i++){
        const y=224+i*10
        path(0x0a5666,[[52,y,130-i*7,1],[81,y-2,110-i*7,1.8],[104,y-12,78-i*6,.4]])
      }
      path(primary,[[8,180,161,3],[59,211,138,7],[83,242,78,3],[77,248,-29,1]])
      path(accent,[[12,191,161,1],[39,218,144,2],[65,256,80,2],[55,261,-28,1]])
      bolt(62,180,146,4)
    })
    // Low pressure dome and central keel.
    path(primary,[[0,138,160,9],[0,178,156,27],[0,236,129,34],[0,260,103,34],[0,275,69,31],
      [0,287,-11,22],[0,261,-95,12],[0,217,-138,2]],12,true)
    path(accent,[[0,135,171,2],[0,181,183,7],[0,248,161,6],[0,298,82,6],[0,308,-15,4],[0,269,-88,1]])
    blade(glow,[0,151,184],[0,233,174],8)
  } else if(cinder) {
    helm(metal)
    both(()=>{
      guard(0x4e3737)
      diadem(metal)
      eyes()
      for(let i=0;i<4;i++){
        const x=i*32
        blade(i%2?0x573735:metal,[x,143-i*6,152-i*12],[x*1.63,297-i*8,-123+i*48],43)
        path(glow,[[x,151,161-i*12,2],[x+18,193,149-i*11,5],[x+6,227,131-i*10,1]])
      }
      plate(metal,[[0,149,177],[59,180,158],[127,178,78],[94,157,133]],9,16)
      path(glow,[[0,74,166,6],[28,67,171,4],[53,84,162,6],[88,92,132,2]])
      for(let i=0;i<3;i++)blade(metal,[32+i*25,1+i*9,138-i*11],[29+i*39,76+i*23,181-i*31],26)
      path(hot,[[11,68,170,2],[10,42,158,4],[34,17,150,1]])
    })
  } else if(orchid){
    helm(second)
    both(()=>{
      guard(0x5d2037)
      eyes()
      blade(accent,[2,126,156],[131,196,71],13)
      for(let i=0;i<4;i++)
        oval(i%2?second:primary,22+i*24,219-i*7,102-i*31,54,97,46,-.35-i*.27)
      plate(primary,[[0,143,167],[99,221,118],[143,240,36],[91,171,127]],6,16)
      blade(edge,[23,18,157],[123,146,101],14)
      path(accent,[[1,39,151,1],[35,71,161,3],[57,101,144,1]])
      blade(primary,[87,76,119],[149,-62,49],18)
    })
    gem(203,143,33,second)
    for(let i=0;i<5;i++)oval(i%2?second:primary,103+i*7,220+i*9,55-i*33,64,91,33,-.4-i*.61)
  } else if(gale) {
    helm(accent)
    both(()=>{
      eyes()
      diadem(accent)
      plate(second,[[17,126,158],[88,129,125],[117,158,72],[84,40,119],[22,27,146]],9,16)
      path(metal,[[4,153,162,7],[87,179,130,10],[143,238,26,1]])
      // A swept brow, a recessed temple and overlapping flight feathers.
      quill(primary,[[11,171,145,9,7],[55,199,123,29,21],[92,223,65,37,29],
        [113,244,-7,36,28],[138,253,-128,31,19],[178,287,-295,1,1]])
      quill(second,[[77,120,101,9,8],[110,146,48,22,40],[116,160,-39,24,42],
        [124,168,-129,19,28],[150,205,-238,1,1]])
      for(let i=0;i<3;i++){
        const y=99-i*24
        quill(i===1?primary:accent,[[65,y,142,6,4],[89,y+6,97,14,24],
          [117,y+18,24,19,22],[121,y+23,-54,16,15],[142,y+37,-214+i*32,1,1]])
      }
      path(accent,[[14,162,167,2],[80,187,140,4],[126,224,76,1]])
      path(second,[[26,181,160,2],[48,207,147,3],[66,221,121,1]])
      // Blue pinstripe just inside the edge of the white primary.
      path(0x4795c9,[[9,199,144,.4],[32,256,103,2],[51,299,42,2],
        [59,311,0,2],[60,312,-46,2],[53,313,-103,2],[49,308,-151,2],[31,300,-279,.5]])
      view=1
      plate(metal,[[-59,154,113],[-26,198,119],[75,195,126],[22,128,134]],5,12)
      for(let i=0;i<3;i++)path(i===1?glow:steel,[[-23+i*16,150,135,2],[3+i*16,185,132,2]])
      path(metal,[[-18,168,120,21],[-18,168,138,21]],12)
      path(0xc6914e,[[-18,168,138,16],[-18,168,141,16]],12)
      path(black,[[-18,168,141,11],[-18,168,143,11]],12)
      path(glow,[[-18,168,143,6],[-18,168,145,6]],8)
      view=0
    })
    // Curved continuous crest and hooked, two-part gold beak.
    quill(accent,[[0,174,154,12,12],[0,246,103,58,22],[0,279,42,82,35],
      [0,292,0,83,41],[0,294,-46,80,44],[0,292,-103,76,43],[0,288,-151,71,39],[0,287,-279,52,25],
      [0,297,-338,36,17],[0,309,-383,24,12],[0,327,-429,11,6],[0,346.84,-459,1,1]])
    quill(primary,[[0,185,-73,82,36],[0,232,-176,69,39],[0,251,-298,39,21],[0,247,-388,1,1]])
    path(0xbcefff,[[0,190,160,1],[0,266,109,3],[0,314,46,3],[0,333,0,4],[0,338,-46,3],
      [0,335,-103,2],[0,327,-151,.5]])
    plate(0xad7631,[[0,115,178],[40,91,153],[24,39,163],[0,13,175],[-24,39,163],[-40,91,153]],
      [0,53,199],17)
    both(()=>{
      plate(0xf6cf7c,[[0,162,169],[49,115,160],[42,85,174],[13,74,218],[0,46,227]],
        [0,107,223],11)
      path(metal,[[12,71,220,2],[29,78,198,4],[48,85,161,1]])
      path(0x6f472a,[[31,107,194,1],[24,113,202,4],[18,121,204,.5]])
    })
  } else if(regent) {
    helm(metal)
    both(()=>{
      guard(black)
      eyes()
      diadem(metal)
      plate(primary,[[0,151,169],[124,217,66],[121,172,77],[29,146,156]],6,12)
      path(primary,[[95,171,105,12],[89,83,122,10],[49,15,143,6],[0,-4,146,3]])
      for(let i=0;i<3;i++){
        const x=43+i*42
        blade(i===1?second:primary,[x,165,154-i*47],[x*1.3,336-i*29,93-i*61],26)
      }
      for(let i=0;i<4;i++)path(i%2?second:primary,[[2,26+i*16,155,2],[54,64+i*12,151,3]])
    })
    blade(primary,[0,126,174],[0,382,101],46)
    gem(221,161,28,black)
  }

  // Back and outside of the limbs are particularly visible in profile.
  view=2
  use(chest,w)
  for(let i=0;i<8;i++){
    const y=28+i*54,z=130+Math.sin(i*.36)*43
    plate(i===6?second:metal,[[-42,y+51,z],[42,y+51,z],[35,y+9,z+6],[0,y-13,z+5],[-35,y+9,z+6]],8,61)
    path(i%2?black:glow,[[-15,y+25,z+16,3],[15,y+25,z+16,3]])
  }
  both(()=>{
    plate(metal,[[31,438,163],[147,504,112],[240,425,89],[216,300,147],[67,198,162],[39,287,176]], [129,358,199],69)
    blade(enamel,[33,289,202],[221,465,117],44)
    for(let i=0;i<4;i++)path(i===2?second:black,[[73,260+i*21,184,6],[152,307+i*20,202,6],[217,349+i*19,158,6]])
    for(let i=0;i<3;i++)blade(metal,[32,31+i*58,125],[174+i*20,130+i*69,78],39)
  })
  view=1
  both(s=>{
    const f=s===1?'L':'R'
    use(chest,w)
    for(let i=0;i<4;i++){
      const x=(149+15*i)*ratio,y=34+i*57
      plate(metal,[[-95,y+7,x-8],[76,y+15,x-18],[121,y+91,x-32],[-17,y+68,x+24]],6,31)
      path(i===3?second:black,[[-83,y+22,x+5,3],[29,y+34,x+19,5],[102,y+76,x-13,3]])
    }
    use(joints['arm'+f],m)
    if(!brass&&!tide){
      const c=ronin||zero?metal:enamel
      plate(c,[[-112,10,87],[-31,72,103],[91,41,107],[138,-25,70],[114,-116,103],[11,-158,130],[-95,-120,115]], [13,-39,166],39)
      path(edge,[[-93,-98,122,2],[12,-146,139,4],[105,-102,118,3]])
      if(ronin||zero){
        for(let i=0;i<3;i++) {
          const y=8-i*37
          path(i===2?second:steel,[[-84,y+6,134,3],[0,y-29,169,5],[106,y+3,118,3]])
          bolt(-54,y-13,156,5,edge)
        }
      } else if(gale){
        for(let i=0;i<3;i++) {
          const y=10-36*i
          plate(i===1?primary:accent,[[-100,y,134],[-21,y+29,175],[101,y+9,157],
            [180,y-28,123],[34,y-18,169]],5,21)
          path(second,[[-75,y,148,2],[-17,y+16,181,3],[79,y+5,165,1]])
        }
      } else if(!cinder){
        blade(second,[0,-127,155],[0,52,134],68)
        blade(edge,[0,-99,183],[0,32,162],44)
        blade(metal,[0,-78,203],[0,19,185],30)
      }
    }
    path(black,[[0,-342,86,32],[0,-342,94,28]],10,true)
    bolt(0,-342,95,11,edge)
    use(joints['fore'+f],m)
    const r=brass?153:cinder?118:slim?84:99
    plate(metal,[[-53,-93,r-7],[49,-44,r],[96,-119,r-15],[53,-258,68],[0,-311,75],[-47,-244,68]], [13,-162,r+28],26)
    blade(enamel,[0,-287,94],[31,-75,r+19],32)
    path(edge,[[3,-252,109,1],[21,-155,r+43,4],[30,-105,r+29,1]])
    use(joints['thigh'+f],m)
    plate(metal,[[-83,-133,96],[0,-64,109],[111,-99,81],[134,-199,50],[52,-331,94],[-55,-321,98]], [8,-214,128],52)
    blade(second,[-51,-317,111],[86,-115,117],34)
    path(enamel,[[-40,-302,122,2],[2,-221,152,4],[71,-132,128,1]])
    bolt(66,-202,124,6,steel)
    use(joints['shin'+f],m)
    path(black,[[0,0,58,53],[0,0,90,48]],12,true)
    path(steel,[[0,0,90,32],[0,0,97,32]],12,true)
    bolt(0,0,99,15,second)
    plate(metal,[[-68,-103,79],[52,-43,93],[121,-123,68],[68,-258,68],[17,-337,78],[-29,-264,75]], [35,-145,113],37)
    for(let i=0;i<4;i++)path(i===0?second:black,[[-15,-151-i*29,102-i*3,5],[30,-137-i*29,118-i*5,5],[98,-124-i*29,96-i*5,4]])
    use(joints['foot'+f],m)
    path(black,[[-11,0,49,49],[-11,0,80,42]],12)
    bolt(-11,0,83,16,steel)
    plate(metal,[[-169,-62,90],[-36,-12,84],[64,-24,77],[78,-70,75]],7,30)
    path(enamel,[[-158,-58,94,2],[-50,-35,93,5],[21,-52,90,2]])
  })
  view=0
  use(chest,w)
  function mantle(c,h=540){
    shell(c,[[429,174,145,4,0,55],[446,188,152,8,0,55],[492,175,142,9,0,45],
      [h,143,125,5,0,29],[h+7,134,111,6,0,29]],32,.9)
    both(()=>{
      path(edge,[[0,382,179,4],[110,410,154,5],[161,430,106,5],[186,458,2,4],[99,454,-137,2]])
    })
  }
  function cape(c,width,length){
    const cloak=joint('cape',chest,0,480,-109)
    use(cloak,w)
    both(()=>{
      drape(c,[[82,0,0,97,16],[116,-134,-115,151,-34],[123,-334,-148,157,7],
        [155,-566,-161,173,-33],[width*.53,-length*.64-480,-257,width*.51,15],
        [width*.63,-length-480,-362,width*.55,-51]],false,true)
    })
    use(chest,w)
  }
  if(vanta) {
    mantle(cloth(second),551)
    cape(cloth(0x4e2385),401,951)
    both(()=>{
      for(let i=0;i<3;i++){
        const y=412-i*39
        path(i===1?primary:accent,[[0,y-74,218,4],[92,y-51,213,5],[179,y,178,5],[258,y+65,89,3]])
      }
      drape(cloth(metal),[[116,447,147,56,-22],[191,321,117,31,-32],[167,122,114,39,-32],
        [159,-96,148,59,-38],[197,-343,201,72,-38],[233,-649,253,45,-27]],false,true)
    })
    gem(336,209,74,second)
  } else if(brass) {
    band(black,466,162,135,53,12)
    band(steel,490,148,132,15,12)
    both(()=>{
      plate(primary,[[68,386,207],[93,464,144],[224,436,110],[249,317,143],[100,284,201]],8,30)
      for(let i=0;i<3;i++)path(black,[[123,314+i*31,208,8],[217,344+i*31,164,9]],6,true)
      for(let x of [106,184])bolt(x,422,214-(x-90)*.43,8,steel)
      path(black,[[17,302,188,19],[74,363,198,19],[100,455,142,19],[133,507,1,19],[122,453,-145,19]],12)
      path(steel,[[116,269,-155,37],[116,538,-156,37]],10,true)
      path(black,[[116,538,-156,26],[116,544,-156,26]],10)
    })
    for(let [r,z,c] of [[94,201,metal],[80,217,steel],[65,226,black],[48,232,glow],[39,235,second],[32,238,hot]])
      path(c,[[0,336,z-29,r],[0,336,z,r]],12,true)
    for(let i=0;i<8;i++)bolt(Math.sin(i*tau/8)*72,336+Math.cos(i*tau/8)*72,219,5,steel)
  } else if(jade){
    both(()=>{
      plate(second,[[0,224,183],[37,395,203],[208,490,93],[141,370,196]], [78,357,222],16)
      blade(edge,[9,292,222],[198,465,133],21)
      blade(metal,[40,337,241],[181,451,162],13)
      path(glow,[[42,315,229,1],[108,350,218,4],[202,427,165,1]])
      for(let i=0;i<3;i++)blade(i===1?accent:second,[128,270-i*35,-144],[346+i*39,709-i*118,-281],42)
      for(let i=0;i<3;i++)blade(i===1?primary:second,[29,54+i*58,162],[152,104+i*58,118],17)
    })
    gem(346,217,34,metal)
    band(second,490,118,109,58,15)
  } else if(specter){
    // Floating rib cage with a luminous core.
    for(let i=0;i<7;i++){
      const y=72+i*51,z=161+i*9
      both(()=>{
        const x=150+i*17
        path(i>3?primary:second,[[11,y,z,10],[67,y-15,z+6,17],[x*.73,y+6,z-6,16],[x,y+65,98,11],[x,y+68,0,4]],9,true)
        path(glow,[[3,y-7,z+4,4],[6,y+27,z+11,3]])
      })
    }
    gem(357,221,45,metal)
    cape(cloth(0x222834),301,836)
    both(()=>{
      for(let i=0;i<3;i++)path(i===0?steel:metal,[[43,417,197,9],[76,465,161,10],[116,516+i*16,79,11],[138,493,-118,10]])
    })
  } else if(volt) {
    both(()=>{
      plate(metal,[[4,335,213],[95,457,159],[226,441,116],[80,345,214]],5,16)
      path(glow,[[6,353,223,1],[91,422,201,5],[208,438,135,1]])
      for(let i=0;i<3;i++)blade(i===0?primary:second,[28,186-i*57,183],[193-i*11,326-i*66,164],15)
    })
    plate(second,[[-14,412,225],[80,480,151],[24,379,229],[72,390,223],[-86,227,181],[-24,328,227],[-70,308,226]],7,12)
    blade(hot,[-58,265,216],[52,421,224],16)
    band(metal,487,134,118,47,30)
    band(primary,518,124,113,20,30)
  } else if(tide){
    mantle(metal)
    both(()=>{
      for(let i=0;i<3;i++){
        const y=304+i*37
        blade(i===2?edge:second,[4,y-42,209],[227,y+58,127],34)
        path(primary,[[19,y-51,209,5],[121,y-18,214,7],[225,y+52,138,2]])
      }
      blade(accent,[15,292,226],[141,471,162],23)
      // Low dorsal plates. Forward rim and engraved diver's collar.
      for(let i=0;i<3;i++){
        const y=425-i*99
        quill(i===0?primary:second,[[30,y,-98,48,32],[62,y+7,-174,45,58],
          [81,y+2,-248,30,37],[99,y-44,-299+i*29,1,1]],true)
      }
      path(accent,[[0,510,144,3],[81,519,125,5],[133,535,63,4],[142,536,-21,2]])
      for(let i=0;i<3;i++){
        const x=23+i*33
        path(second,[[x,501,152-i*9,2],[x+8,472,162-i*8,3],[x+32,451,160-i*10,1]])
      }
    })
    gem(350,224,58,metal)
  } else if(cinder){
    both(()=>{
      for(let i=0;i<5;i++){
        const x=15+i*47
        const y=333+Math.sin(i*64+side)*32,z=201-i*i*3.3
        plate(i%2?0x583c41:0x382838,[[x-24,271,171-i*9],[x-36,377,z-9],
          [x+19,452,146-i*12],[x+41,355,z-20],[x+26,299,z-15]],[x,y,z+15],32)
        path(glow,[[x+32,442,154-i*11,1],[x-3,y+35,z+4,5],[x+17,y+12,z+14,7],[x-7,y,z+18,4],[x+8,279,z-19,1]],7,true)
        path(hot,[[x+15,y+13,z+22,1],[x-7,y,z+22,3],[x-2,y-13,z+14,1]])
        if(i%2)path(glow,[[x-6,y,z+19,4],[x-30,y+9,z+13,3],[x-49,y-11,z+14,1]])
        blade(metal,[x,374,116-i*8],[x*1.4,522+i*10,-96],47)
      }
      for(let i=0;i<3;i++){
        const y=19+68*i,x=(i%2?99:51)+side*16
        path(glow,[[133,y,124,1],[x,y+29,163+i*9,6],[x+24,y+49,156+i*8,4],[19,y+72,164+i*8,2]])
        blade(0x45353b,[86,y+12,141],[176,y+105,76],28)
      }
    })
    blade(second,[0,233,217],[0,466,153],56)
    blade(glow,[0,259,236],[0,414,207],31)
    blade(light(0xffea65),[0,295,255],[0,378,234],16)
  } else if(orchid){
    both(()=>{
      blade(second,[12,234,194],[189,510,93],64)
      blade(edge,[12,266,211],[194,451,136],17)
      path(primary,[[5,309,227,8],[115,342,219,13],[189,382,182,8],[252,465,96,2]])
      drape(cloth(second),[[135,0,-86,101,48],[195,-179,-146,124,51],
        [307,-336,-247,103,38],[417,-498,-339,36,-39]],false,true)
      drape(cloth(primary),[[112,7,-81,83],[142,-248,-250,101],[214,-658,-393,48,-54]],false)
    })
    for(let i=0;i<9;i++){
      const a=i*2.4
      oval(i%2?0xb62154:primary,Math.sin(a)*38,369+Math.cos(a)*38,223+i*3,49,24,21,a)
    }
    gem(366,268,21,second)
    band(second,478,105,113,66,13)
  } else if(gale) {
    both(()=>{
      for(let i=0;i<5;i++){
        const x=i*32,y=i*4
        blade(i%2?primary:accent,[7+x,243+y,194-i*5],[125+x,465-y,137-i*10],33)
        path(second,[[10+x,246+y,198-i*5,2],[51+x,334+y,204-i*6,5],[120+x,461-y,142-i*10,1]])
        // The shorter secondary feathers fall away from the long white one.
        const h=395-i*49
        quill([accent,primary,0x467dbc,primary,second][i],
          [[128+i*12,h,-111,36,28],[220+i*9,h+55-i*7,-215,72,34],
           [339+i*8,h+88-i*21,-299,63,27],[433-i*12,h+93-i*32,-386+i*9,41,20],
           [518-i*30,h+109-i*48,-437+i*13,26,14],
           [592-i*43,h+144-i*62,-478+i*19,15,7],
           [675-i*54,h+208-i*76,-518+i*25,1,1]],true)
      }
    })
    gem(346,204,48,second)
    mantle(second,523)
    both(()=>{
      for(let i=0;i<2;i++)path(i===1?primary:accent,[[4,464-i*19,163+i*2,2],[83,480-i*19,146+i*3,4],
        [142,505-i*19,89,3],[157,511-i*19,-32,1]])
    })
  } else if(regent){
    mantle(black)
    cape(cloth(0x461830),468,1032)
    both(()=>{
      for(let i=0;i<4;i++){
        const y=261+39*i
        path(i%2?second:primary,[[11,y,208,5],[104,y+22,209,6],[159,y+36,185,6],[222,y+82,132,3]])
      }
      for(let i=0;i<4;i++)blade(primary,[0,28+i*65,157+i*8],[147,101+i*65,119+i*6],12)
    })
    for(let i=0;i<16;i++){
      const a=i*tau/16
      blade(i%2?second:accent,[0,345,237],[156*Math.cos(a),345+156*Math.sin(a),195],14)
    }
    path(metal,[[0,345,213,76],[0,345,244,76]],24)
    gem(345,246,50,second)
  }

  // Details kept close to the eyeline for selection portraits.
  use(head)
  if(ronin){
    both(()=>{
      path(0xe04b1e,[[121,214,97,3],[145,239,119,4],[173,270,124,3],[189,308,122,2],[194,363,116,.2]])
      path(0x591723,[[114,217,89,3],[144,244,113,3],[165,275,118,2],[188,316,115,.2]])
      for(let i=0;i<3;i++){
        const y=212+i*11
        path(steel,[[11,y,143-i*6,1],[23+i*2,y+7,133-i*6,2],[33,y+14,124-i*6,1]])
      }
      path(0x872a1d,[[52,101,161,1],[69,105,155,1.6],[87,115,137,.2]])
      path(0x763329,[[72,55,148,1],[86,68,137,2.4],[98,100,120,.3]])
      path(light(0xffe354),[[27,138,153,1],[44,141,148,3],[63,150,137,.5]])
      bolt(83,146,136,3)
    })
  }
  if(zero){
    both(s=>{
      for(let i=0;i<3;i++){
        const x=14+i*9
        path(second,[[x,183+i*6,152-i*2,1],[x+16,224+i*5,134-i*3,2],[x+42,254,74,1]])
      }
      view=1
      plate(metal,[[-4,119,128],[35,168,132],[99,130,94],[80,96,108],[15,76,125]],
        [29,127,136],21)
      path(primary,[[4,138,135,1],[34,162,137,3],[86,132,113,1]])
      bolt(44,125,136,5,accent)
      view=0
      path(steel,[[92,161,-81,2],[114,165,-52,4],[122,179,7,1]])
      path(primary,[[83,133,-97,3],[112,139,-86,5],[126,147,-36,1]])
      path(glow,[[108,78,83,1],[128,117,48,3],[130,146,9,1]])
      path(accent,[[100,72,60,4],[127,59,-5,6],[141,86,-97,1]])
      if(s===1)shard(0x8adfff,[73,189,69],[131,312,63],17)
    })
  }

  for(const part of parts) part.sets=part.sets.map((b,i)=>b.finish(i!==2))
  return parts
}
