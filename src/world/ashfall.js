// Ashfall — ruptured orbital foundry. Three r181, Y up, camera facing -Z.
// Local CC0 maps: Poly Haven Rocks Ground 01 (GL), and The Sky Is On Fire
// tonemapped 8192x4096 JPG cropped to 3200x1080 at (3840,900), top-left origin.
import * as T from 'three'

const {sin, cos, abs, sqrt, PI, min, max, floor} = Math
const V = (x,y,z) => new T.Vector3(x,y,z)
const tau = 2*PI
const clamp = a => min(1,max(0,a))
const lerp = (a,b,t) => a+(b-a)*t
const smooth = t => t*t*(3-2*t)
function random(seed){
  return () => ((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
}

// Tileable turbulent density, billows, and fine grains shared by clouds, fire and surfaces.
// Deterministic lookup data is immutable across matches. Retain at most 1.6 MiB
// of CPU arrays for both quality tiers, never a renderer, material or GPU map.
const turbulentPixels=[],volumePixels=[]
function turbulencePixels(w){
  const r=random(78413), lut=Float32Array.from({length:65536},r)
  const n=(x,y,m)=>{
    const i=floor(x),j=floor(y),t=smooth(x-i),u=smooth(y-j)
    const a=i&m,b=(i+1)&m,c=(j&m)*256,d=((j+1)&m)*256
    return lerp(lerp(lut[c+a],lut[c+b],t),lerp(lut[d+a],lut[d+b],t),u)
  }
  const pixels=new Uint8ClampedArray(w*w*4)
  for(let i=0,p=0;i<w;i++)for(let j=0;j<w;j++){
    const u=i/w,v=j/w
    let f=0,h=0,amp=.58
    for(let k=4;k<=256;k*=2){
      const a=n(u*k,v*k,k-1)-.5
      f+=a*amp
      h+=abs(a)*amp
      amp*=.59
    }
    pixels[p++]=127+f*304
    pixels[p++]=h*364
    pixels[p++]=n(u*64,v*64,63)*255
    pixels[p++]=r()*255
  }
  return new Uint8Array(pixels.buffer)
}
function turbulence(low){
  const w=low?256:512
  const data=turbulentPixels[+low]??=turbulencePixels(w)
  const tex=new T.DataTexture(data,w,w)
  tex.wrapS=tex.wrapT=T.RepeatWrapping
  tex.magFilter=T.LinearFilter
  tex.minFilter=T.LinearMipmapLinearFilter
  tex.generateMipmaps=true
  tex.needsUpdate=true
  return tex
}

const common=`
  uniform sampler2D noiseMap,contactMap;
  uniform float sec;
  float sq(float a){return a*a;}
  float sat(float x){return clamp(x,0.,1.);}
  vec3 soot(vec2 p){return texture2D(noiseMap,p).rgb;}
  float eddy(vec2 p){
    vec2 v=soot(p*.71).rg;
    return dot(soot(p+.124*v).rg,vec2(.83,.17));
  }
`
const finish=`
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  }
`
const worldVertex=`
  varying vec3 loc;
  varying vec2 st;
  void main(){
    loc=(modelMatrix*vec4(position,1.)).xyz;
    st=uv;
    gl_Position=projectionMatrix*viewMatrix*vec4(loc,1.);
  }
`

function sunset({add,material}){
  const sky=material(worldVertex,`
    varying vec3 loc;
    uniform sampler2D sunset;
    void main(){
      vec2 p=(loc.xy-vec2(0.,1.4))/40.;
      vec2 q=vec2(.474+p.x*.58,.087+p.y*2.72);
      vec3 photo=texture2D(sunset,q).rgb;
      float l=dot(photo,vec3(.46,.44,.1));
      float center=length((p-vec2(-.032,.105))*vec2(1.,1.5));
      float glow=exp(-center*5.2);
      vec3 dusk=mix(vec3(.009,.024,.053),vec3(.166,.024,.012),smoothstep(.28,.65,l));
      dusk+=vec3(1.15,.27,.024)*smoothstep(.5,.96,l);
      dusk+=vec3(1.,.54,.24)*pow(l,5.);
      vec3 col=dusk*(.24+glow*1.58);
      col+=vec3(1.5,.32,.077)*glow*glow;
      vec2 uv=(p+vec2(.0016*sec,0.))*vec2(1.,1.64);
      float vapor=eddy(uv);
      float f=vapor+.35*(eddy(uv*2.83+.015*vapor)-.47);
      float canopy=smoothstep(.04,.34,p.y+.51*(f-.46)+abs(p.x)*.09);
      vec3 storm=vec3(.008,.013,.022)*(.6+f)+vec3(.089,.012,.006)*glow;
      col=mix(col,storm,.92*canopy);
      col+=vec3(.43,.062,.012)*glow*4.*canopy*(1.-canopy);
      float sun=exp(-center*48.);
      col+=vec3(8.,3.4,1.1)*sun;
      col=mix(col,vec3(.51,.123,.045),1.-smoothstep(-.15,.045,p.y));
      gl_FragColor=vec4(col,1.);
  `)
  const mesh=add(new T.PlaneGeometry(94,39),sky)
  mesh.position.set(0,1,-32)
  mesh.renderOrder=6
}

// Geometry batches hold independent triangles. Surface normals come from derivatives,
// so a sheared beam, ripped sheet or chipped slab needs no stored tangent frame.
function batch(){
  const positions=[], tint=[], types=[], indices=[]
  function vertex(p,color,kind){
    positions.push(p.x,p.y,p.z)
    tint.push(color[0],color[1],color[2])
    types.push(kind)
  }
  function tri(a,b,c,color,kind=0){
    const i=types.length
    vertex(a,color,kind);vertex(b,color,kind);vertex(c,color,kind)
    indices.push(i,i+1,i+2)
  }
  function quad(a,b,c,d,col,kind=0){
    const i=types.length
    vertex(a,col,kind);vertex(b,col,kind);vertex(c,col,kind);vertex(d,col,kind)
    indices.push(i,i+1,i+2,i,i+2,i+3)
  }
  function beam(a,b,w,h,col,kind=0,ref=V(0,0,1)){
    const axis=b.clone().sub(a).normalize()
    const u=axis.clone().cross(ref)
    if(u.lengthSq()<.001)u.crossVectors(axis,V(0,1,0))
    u.normalize().multiplyScalar(w*.5)
    const v=u.clone().cross(axis).normalize().multiplyScalar(h*.5)
    const pts=p=>[-1,1,1,-1].map((s,i)=>p.clone().addScaledVector(u,s).addScaledVector(v,i<2?1:-1))
    const l=pts(a),m=pts(b)
    // Face normals come from fragment derivatives, so all six faces can
    // share the eight beam corners (previously 36 independent vertices).
    const k=types.length
    for(const p of l)vertex(p,col,kind)
    for(const p of m)vertex(p,col,kind)
    for(const a of [k,k+4])indices.push(a,a+1,a+2,a,a+2,a+3)
    for(let i=0;i<4;i++){
      const a=k+i,b=k+((i+1)%4)
      indices.push(a,b,b+4,a,b+4,a+4)
    }
  }
  function finish(add,mat){
    const g=new T.BufferGeometry()
    for(const [name,attr,size] of [['position',positions,3],['pigment',tint,3],['kind',types,1]])
      g.setAttribute(name,new T.Float32BufferAttribute(attr,size))
    g.setIndex(indices)
    return add(g,mat)
  }
  return {tri,quad,beam,finish}
}
const basalt=[.051,.047,.049],steel=[.084,.088,.104],iron=[.027,.028,.036],rust=[.149,.064,.034]
const hot=[3.1,.19,.008],gold=[.49,.205,.056],glass=[.027,.054,.065]
const shade=(c,v)=>c.map(x=>x*v)

function alloy({material}){
  return material(`
    varying vec3 loc,paint;
    varying float surface;
    attribute vec3 pigment;
    attribute float kind;
    void main(){
      loc=(modelMatrix*vec4(position,1.)).xyz;
      paint=pigment;surface=kind;
      gl_Position=projectionMatrix*viewMatrix*vec4(loc,1.);
    }`,`
    varying vec3 loc,paint;
    varying float surface;
    uniform sampler2D stone;
    void main(){
      vec3 n=normalize(cross(dFdx(loc),dFdy(loc)));
      vec3 eye=normalize(cameraPosition-loc);
      vec3 sun=normalize(vec3(-.31,.38,-.97));
      vec2 p=loc.xy+loc.z*vec2(.67,.5);
      vec3 grit=soot(p*.49);
      vec3 wear=soot(p*vec2(.271,.063));
      vec3 plane=abs(n);
      vec2 projection=plane.y>max(plane.x,plane.z)?loc.xz:(plane.x>plane.z?loc.zy:loc.xy);
      // No anisotropic PBR lookup on steel, glass, cables or emissive cells.
      vec2 uv=projection*.56;
      vec2 dx=dFdx(uv),dy=dFdy(uv);
      vec3 strata=vec3(0.);
      if(surface>.5&&surface<1.5) strata=textureGrad(stone,uv,dx,dy).rgb;
      vec3 chip=soot(projection*1.74);
      n=normalize(n+.32*(chip-.5));
      float top=max(0.,n.y);
      float ao=.42+.58*smoothstep(-.21,.42,loc.y);
      float light=sat(dot(n,sun));
      float spec=pow(sat(dot(n,normalize(sun+eye))),14.);
      float fres=pow(1.-abs(dot(n,eye)),3.);
      float rock=step(.5,surface)*(1.-step(1.5,surface));
      vec3 patina=mix(vec3(max(.17,.35+grit.g*.82+.64*(wear.r-.35))),
                      vec3(.22)+strata*4.4,rock);
      vec3 col=paint*patina*ao*(vec3(.21,.28,.44)*(.59+top*.86)+vec3(2.4,.91,.32)*light);
      col+=vec3(1.,.45,.18)*(spec*.45+fres*.059)*(.34+grit.r)*mix(1.,.14,rock);
      col+=vec3(.089,.007,.001)*exp(-3.*abs(loc.y+.21))*(.17+grit.g);
      if(surface>1.5 && surface<2.5){
        // Facade mullions, floor divisions and a handful of live power cells.
        vec2 g=p*vec2(8.,12.);
        vec2 f=fract(g);
        float pane=smoothstep(0.,.09,min(f.x,f.y))*(1.-smoothstep(.72,.81,f.y));
        float lit=texture2D(noiseMap,(floor(g)+.5)/256.).b;
        col*=.42+pane*(.5+lit*.73);
        col+=pane*vec3(1.4,.27,.028)*smoothstep(.845,.96,lit);
        col+=vec3(.55,.156,.045)*pane*pow(grit.r,4.)*.4;
      }
      if(surface>2.5)col=paint*(.83+.12*sin(sec*6.7+loc.x*8.)+.19*grit.g);
      vec2 grime=texture2D(contactMap,vec2(.5)+loc.xz*vec2(.05,-.1)).rg;
      col+=vec3(.46,.054,.002)*sq(grime.g)*(.26+chip.g)*(.52+.58*n.y)*exp(-abs(loc.y-.33)*1.26);
      col*=mix(1.,.57+.52*chip.g,rock);
      float dist=max(0.,-loc.z-3.);
      float fog=1.-exp(-dist*(.021+.036*exp(-.45*max(0.,loc.y))));
      vec3 air=mix(vec3(.139,.071,.062),vec3(.028,.031,.044),smoothstep(-.6,6.3,loc.y));
      float scatter=exp(-length((loc.xy-vec2(-.04,.105)*(6.-loc.z)-vec2(0.,1.45))/(6.-loc.z))*5.);
      air+=vec3(.81,.19,.052)*scatter;
      col=mix(col,air,fog);
      gl_FragColor=vec4(col,1.);
    `,{side:T.DoubleSide})
}

function ranges({r,set,low}){
  // Three offset folded ridges. Their spurs run toward the basin below the skyline.
  for(let j=0;j<3;j++){
    const h=[],count=low?256:512
    h[0]=h[count]=2
    for(let stride=count;stride>=2;stride/=2){
      for(let k=0;k<count;k+=stride)
        h[k+stride/2]=(h[k]+h[k+stride])*.5+(r()-.51)*6*(stride/count)**.61
    }
    let last
    for(let i=0;i<=count;i++){
      const x=i/count*62-31
      const height=.92-j*.51+abs(x)*.192+1.04*sin(x*.65+j)+.39*h[i]
      const z=-30+j*3.41
      const slice=[]
      for(let k=0;k<5;k++){
        const p=V(x+k*.47*sin(.67*x)+k*.107*r(),height-k*1.9,z+k*.53+k*.24*r())
        slice.push(p)
        if(last&&k)set.quad(last[k-1],last[k],p,slice[k-1],shade(basalt,.6+r()),1)
      }
      last=slice
    }
  }
}

// Clip a jittered cell against its neighbours to get a continuously connected fault network.
function cells(r){
  const seeds=[],out=[]
  for(let x=-17;x<=17;x++)for(let z=-8;z<=12;z++)
    seeds.push([x*.82+(r()-.5)*.79,z*.72+(r()-.5)*.67])
  for(const [x,z] of seeds){
    if(abs(x)>max(8,11.7-z*.53)||z>7.41||z< -3.88)continue
    let poly=[[-2,-2],[2,-2],[2,2],[-2,2]]
    for(const [u,v] of seeds){
      const a=u-x,b=v-z,d=(a*a+b*b)*.5
      if(!d||d>2.8)continue
      const clip=[]
      for(let i=0;i<poly.length;i++){
        const p=poly[i],q=poly[(i+1)%poly.length]
        const f=p[0]*a+p[1]*b-d,g=q[0]*a+q[1]*b-d
        if(f<=0)clip.push(p)
        if((f<=0)!==(g<=0))clip.push([lerp(p[0],q[0],f/(f-g)),lerp(p[1],q[1],f/(f-g))])
      }
      poly=clip
    }
    out.push({x,z,poly})
  }
  return out
}

function crust({add,contact,stone,normal,rough,noise,r,time,material,low}){
  const pos=[],data=[],uv=[],slabs=[]
  const put=([x,y,z,ao,heat,base])=>{
    pos.push(x,y,z);data.push(ao,heat,base);uv.push(x*.41,-z*.41)
  }
  const tri=(a,b,c)=>{put(a);put(b);put(c)}
  for(const {x,z,poly} of cells(r)){
    slabs.push({x,start:pos.length/3})
    const edge=clamp((abs(z)-.45)*.53)
    const height=(r()-.55)*(.006+edge**2*.049)-max(0,-z-2.7)*.12
    const tilt=(r()-.5)*edge*.083
    const base=.6+r()*.5
    const center=[x,height,z,1,0,base]
    let previous,start
    for(let i=0;i<=poly.length;i++){
      const [ax,az]=poly[i%poly.length],[bx,bz]=poly[(i+1)%poly.length]
      const steps=low?2:1+floor(Math.hypot(ax-bx,az-bz)*(z>3||abs(x)>8?2:5))
      const heat=clamp(.34+.41*sin(x*2.15+z*1.77)+.23*cos(z*5.+x)+.37*r())
      for(let j=0;j<(i===poly.length?1:steps);j++){
        const l=lerp(ax,bx,j/steps),m=lerp(az,bz,j/steps)
        const a=l+.021*sin(24*(z+m)+4*sin((x+l)*5)),b=m+.024*sin(35*(x+l)+13*(z+m))
        const drop=.004+.021*r()
        const y=height+a*tilt+.005*sin(a*42+b*8)+.004*sin(b*35)
        const pt=(scale,h,ao,t)=>[x+a*scale,y+h,z+b*scale,ao,t,base]
        const ring=[pt(.87+r()*.067,0,.94,0),pt(.969+.027*r(),-drop,.43,heat*.018),pt(.982,-.22,.16,heat)]
        if(i===0&&j===0)start=ring
        if(i===poly.length)ring.splice(0,3,...start)
        if(previous){
          tri(center,ring[0],previous[0])
          for(let k=0;k<2;k++){
            tri(previous[k],ring[k],previous[k+1]);tri(previous[k+1],ring[k],ring[k+1])
          }
        }
        previous=ring
      }
    }
  }
  const geometry=new T.BufferGeometry()
  for(const [name,array,size] of [['position',pos,3],['color',data,3],['uv',uv,2]])
    geometry.setAttribute(name,new T.Float32BufferAttribute(array,size))
  geometry.computeVertexNormals()
  const m=new T.MeshStandardMaterial({map:stone,normalMap:normal,normalScale:new T.Vector2(.83,.83),
    roughnessMap:rough,roughness:.97,metalness:.18,color:0x978e89,side:T.DoubleSide,vertexColors:true})
  m.onBeforeCompile=s=>{
    Object.assign(s.uniforms,{noiseMap:{value:noise},contactMap:{value:contact.map},sec:time})
    const lights=T.ShaderChunk.lights_fragment_begin.replaceAll('directLight.color *= ( directLight.visible && receiveShadow )','visibility *= ( directLight.visible && receiveShadow )')
    s.fragmentShader=common+s.fragmentShader.replace('#include <color_fragment>',`
      vec3 a=soot(vMapUv*.57);
      vec3 b=soot(vMapUv*2.2);
      float fault=vColor.g*pow(.64+b.g,2.);
      vec2 dirt=texture2D(contactMap,.5+vMapUv*vec2(.05,.1)/.41).rg;
      float heat=smoothstep(.39,.68,a.r+.22*b.r);
      diffuseColor.rgb*=vColor.b*vColor.r*(.39+a.g*.77);`)
      .replace('#include <lights_fragment_begin>','float visibility=1.;\n'+lights)
      .replace('#include <opaque_fragment>',`
        outgoingLight*=mix(.22,1.,visibility)*vColor.r*vec3(.103,.17,.28);
        outgoingLight+=vec3(.009,.013,.022)*vColor.r*pow(a.g+.14,2.)*visibility;
        outgoingLight+=vec3(.49,.031,.002)*sq(dirt.g)*a.g;
        outgoingLight*=1.-.92*dirt.r;
        float pulse=.82+.16*sin(sec*1.77+vMapUv.x*8.+5.*b.r);
        outgoingLight+=vec3(4.9,.44,.012)*fault*(.22+heat*1.6)*smoothstep(.13,.68,b.r+.23*b.g)*pulse;
        outgoingLight+=vec3(.17,.031,.002)*heat*sq(1.-vColor.r);
        #include <opaque_fragment>`)
  }
  const floorMesh=add(geometry,m)
  floorMesh.receiveShadow=true
  floorMesh.renderOrder=1
  const bands=[]
  for(let i=0;i<slabs.length;i++){
    const slab=slabs[i],end=slabs[i+1]?.start??pos.length/3
    const column=floor(slab.x)
    let last=bands.at(-1)
    if(last?.column!==column){
      last={column,start:slab.start,box:new T.Box3()}
      bands.push(last)
    }
    last.end=end
    const bounds=last.box
    for(let k=slab.start*3;k<end*3;k+=3){
      bounds.min.x=min(bounds.min.x,pos[k]);bounds.max.x=max(bounds.max.x,pos[k])
      bounds.min.y=min(bounds.min.y,pos[k+1]);bounds.max.y=max(bounds.max.y,pos[k+1])
      bounds.min.z=min(bounds.min.z,pos[k+2]);bounds.max.z=max(bounds.max.z,pos[k+2])
    }
  }
  trimRange(floorMesh,bands)
  const lava=add(new T.PlaneGeometry(27,12),material(worldVertex,`
    varying vec3 loc;
    void main(){
      float f=eddy(loc.xz*.43+vec2(.0,sec*.025));
      gl_FragColor=vec4(vec3(.41,.021,.001)*smoothstep(.23,.72,f),1.);
    `))
  lava.renderOrder=2
  lava.rotation.x=-PI/2
  lava.position.set(0,-.154,2)
}

export function createAshfall(scene,quality='high'){
  const low=quality==='low'
  const root=new T.Group(),time={value:0},motion=[]
  root.name='Ashfall'
  const contact=contactMap()
  const loader=new T.TextureLoader(),pending=[]
  function load(name,srgb=false){
    let t
    pending.push(new Promise((resolve,reject)=>{
      t=loader.load('/textures/'+name+'.webp',()=>resolve(),undefined,()=>reject(new Error('Ashfall texture unavailable: '+name)))
    }))
    if(srgb)t.colorSpace=T.SRGBColorSpace
    if(name!=='ash-sky'){
      t.wrapS=t.wrapT=T.RepeatWrapping
      t.anisotropy=low?1:4
    }
    return t
  }
  const stone=load('rock-color',true),rough=load('rock-rough'),normal=load('rock-normal')
  const sky=load('ash-sky',true),noise=turbulence(low)
  function material(vertexShader,fragmentShader,extra={}){
    return new T.ShaderMaterial({uniforms:{sec:time,contactMap:{value:contact.map},noiseMap:{value:noise},stone:{value:stone},sunset:{value:sky}},
      vertexShader,fragmentShader:common+fragmentShader+finish,...extra})
  }
  function add(g,m){
    const mesh=new T.Mesh(g,m)
    root.add(mesh)
    return mesh
  }
  function sun(c,i,x,y,z){
    const l=new T.DirectionalLight(c,i)
    l.position.set(x,y,z)
    root.add(l)
    return l
  }
  root.add(new T.HemisphereLight(0xffe1d3,0x813d35,.82))
  const key=sun(0xffe1ce,2.07,-3,6,4)
  key.castShadow=!low
  key.shadow.mapSize.set(2048,1024)
  Object.assign(key.shadow.camera,{left:-7,right:7,top:4.4,bottom:-4.4,near:.1,far:22})
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.bias=-.00019;key.shadow.normalBias=.012;key.shadow.radius=2.4;key.shadow.intensity=.68
  sun(0xff6b24,5.4,.46,1.74,-5)
  sun(0xaacaff,2.42,5,2,-2.7)
  const ctx={add,material,contact,root,time,motion,stone,normal,rough,noise,low,r:random(9001),set:batch()}
  const metal=alloy(ctx)
  sunset(ctx)
  const horizon=batch()
  ranges({...ctx,set:horizon})
  clipSet(horizon.finish(add,metal)).renderOrder=5
  crust({...ctx,r:random(4109)})
  ctx.fires=[];ctx.smoke=[]
  skyline(ctx)
  orbital(ctx)
  clipSet(ctx.set.finish(add,metal)).renderOrder=4
  ctx.set=batch()
  foundry(ctx)
  wreck(ctx)
  clipSet(ctx.set.finish(add,metal)).renderOrder=3
  delete ctx.set
  ctx.volume=volumeField(low)
  haze(ctx)
  suspension({...ctx,r:random(521)},metal)
  cinders(ctx)
  const oldFog=scene.fog,oldBG=scene.background
  const fog=new T.FogExp2(0x994f3e,.009)
  scene.fog=fog;scene.background=fog.color
  scene.add(root)
  const ready=Promise.all(pending).then(()=>undefined)
  // Readiness is optional. Keep the rejection available to callers awaiting it.
  ready.catch(()=>{})
  return {
    ready,
    update(t,dt){time.value=t;for(const fn of motion)fn(t,dt)},
    dispose(){
      scene.remove(root)
      if(scene.fog===fog)scene.fog=oldFog
      if(scene.background===fog.color)scene.background=oldBG
      key.shadow.dispose()
      const mats=new Set()
      root.traverse(o=>{if(o.isMesh){o.geometry.dispose();mats.add(o.material)}})
      for(const m of mats)m.dispose()
      for(const t of [stone,normal,rough,sky,noise,ctx.volume,contact.map])t.dispose()
    }
  }
}

// The broken skyline: individual service cores, ripped open floor decks and hanging cladding.
function skyline({r,set,low,fires,smoke}){
  const {beam,quad,tri}=set
  function block(x,z,top,w,shear,detail){
    const y0=-3.7, front=z+w*.42
    const P=(u,y,d=0)=>V(x+u*w+shear*(y-y0),y,front+w*(d+u*.24))
    const steps=detail?10:4
    const heights=[]
    for(let i=0;i<=steps;i++){
      const u=i/steps-.5
      heights.push(top+(r()-.51)*w*.39-u*w*.51)
    }
    const wall=shade(glass,.33+r())
    for(let j=0;j<steps;j++){
      const u=j/steps-.5,v=(j+1)/steps-.5,a=heights[j],b=heights[j+1]
      const split=detail&&r()<.42
      const k=split?1:0
      quad(P(u,y0),P(v,y0),P(v,b-w*k*.78),P(u,a-w*k*.78),wall,2)
      quad(P(u,y0,-.71),P(v,y0,-.71),P(v,b,-.71),P(u,a,-.71),iron)
      if(split)quad(P(u,a,-.72),P(v,b,-.72),P(v,b-.77*w,-.36),P(u,a-.77*w,-.36),iron)
      if(detail){
        beam(P(u,y0,.008),P(u,a+r()*.36,.008),w*.012,w*.034,steel)
        if(split)tri(P(u,a-w*.87),P(v,b-w*.76),P(u+.12,a-w*.27,.09),steel)
        if(r()<.51){
          const A=P(u,a-.45,-r()*.22),B=A.clone().add(V(.12*r(),r()*1.21+.5,.11))
          beam(A,B,.032,.034,steel)
          if(r()<.32)beam(B,B.clone().add(V(0,.04,0)),.035,.036,hot,3)
        }
      }
    }
    for(const u of [-.5,.5]){
      const y=heights[u<0?0:steps]
      quad(P(u,y0),P(u,y0,-.71),P(u,y,-.71),P(u,y),steel,2)
    }
    if(!detail)return
    for(let y=y0;y<top-.22;y+=.195){
      const torn=y>top-w*.92
      if(!torn&&r()<.58)continue
      const d=torn?r()*.11:0
      quad(P(-.55,y,-.68),P(.54,y,-.68),P(.53,y+d,.04),P(-.52,y-d,.04),iron)
      quad(P(-.52,y-d,.04),P(.53,y+d,.04),P(.53,y+d-.037,.04),P(-.52,y-d-.037,.04),steel)
      if(torn&&r()<.58){
        const t=r()*.62-.47
        quad(P(t,y,.044),P(t+.14,y,.044),P(t+.16,y+.045,.044),P(t,y+.04,.044),hot,3)
      }
    }
    for(const u of [-.44,.35]){
      const y=top-.16+r()*.62
      beam(P(u,y0,.014),P(u,y,.014),.073*w,.123*w,steel)
      beam(P(u,y0,.081),P(u,y-.13,.081),.017*w,.024*w,r()<.5?iron:rust)
    }
    const a=P(-.2,top-.31,.112)
    fires.push([a.x,a.y,a.z,w*.38,w*.37])
    smoke.push([a.x,a.y,a.z-.31,w*2.14,1.25+w*1.43,.72])
  }
  for(let row=0;row<3;row++){
    let x=-19
    while(x<19){
      const w=.28+r()*.98,z=-22+row*2.78+r()
      const h=-.72+1.51*r()+.093*abs(x)+.94*sin(x*1.52+row)+r()**4*1.98
      block(x,z,h,w,(r()-.54)*.36,false)
      x+=w*(low?1.54:1.12)
    }
  }
  for(const b of [[-7,-11.74,4.83,1.67,.184],[-7.49,-12.4,6.06,1.31,.105],[-10,-13,4.15,2.46,.27],
      [-2.68,-13,2.42,.69,.075],[.54,-15,1.2,.84,.023],[6.66,-12.2,3.55,1.31,-.24],
      [7.8,-13.9,5.21,2.05,.03],[10.63,-12.26,4.33,1.34,-.16],[13.7,-15,3.76,2.2,-.35]])
    block(...b,true)
}

// A ruptured, inclined mass-driver ring with exposed twin rails, ribs and missing shields.
function orbital({set,r,low,fires,smoke}){
  const {beam,quad,tri}=set
  const point=(a,b,d)=>V(4.63+b*cos(a)*.78+.39*d,1.09+b*sin(a)+cos(a)*.35,-11.86-b*cos(a)*.58+d)
  const n=low?62:94
  for(let i=0;i<n;i++){
    const a=i*tau/n,b=(i+.984)*tau/n
    if(a>1.54&&a<1.87||a>3.08&&a<3.34)continue
    const broken=(a>1.27&&a<2.14||a>2.83&&a<3.49)
    for(const rad of [3.41,3.61,3.94,4.12]){
      if(broken&&r()<.29&&rad!==3.61)continue
      const w=rad===3.41||rad===4.12?.085:.046
      beam(point(a,rad,.07),point(b,rad,.07),w,.16,rad===3.61?rust:steel)
      if(rad===3.41&&r()<.75)quad(point(a,rad,.16),point(b,rad,.16),point(b,rad+.018,.16),point(a,rad+.018,.16),hot,3)
    }
    if(broken&&r()<.58){beam(point(a,3.46,0),point(a,4.17,.09),.04,.097,iron);continue}
    beam(point(a,3.42,.065),point(a,4.12,.065),.042,.19,steel)
    beam(point(a,3.63,0),point(b,3.92,0),.029,.051,rust)
    if(i%3!==1&&!broken){
      const col=shade(steel,.6+r()*.97)
      for(const [u,v,d] of [[3.48,3.6,.136],[3.65,3.89,.21],[3.96,4.09,.139]]){
        quad(point(a,u,d),point(b,u,d),point(b,v,d),point(a,v,d),col)
        quad(point(a,u,d),point(b,u,d),point(b,u,-.21),point(a,u,-.21),iron)
        if(i%4===0)beam(point(a,u,d+.03),point(b,u,d+.03),.026,.021,gold)
      }
    }else if(broken){
      const p=point(a,3.99,0)
      tri(p,point(b,3.53,.06),point(b+.13*r(),4.21+r()*.51,.36),steel)
      if(r()<.6)fires.push([p.x,p.y,p.z+.29,.29,.41])
    }
    if(i%7===0){
      beam(point(a,3.32,.23),point(a,4.28,.23),.186,.175,iron)
      beam(point(a,3.4,.321),point(a,4.15,.321),.085,.039,steel)
    }
  }
  for(const s of [-1,1]){
    const bottom=V(4.26+s*2,-1.71,-10.8),top=point(s===-1?3.68:5.76,3.8,.25)
    beam(bottom,top,.55,.75,steel)
    for(let i=0;i<4;i++){
      const a=point(s===-1?2.89+i*.044:1.39+i*.032,3.49,.18)
      let start=a
      for(let j=1;j<=8;j++){
        const q=j/8
        const end=a.clone().add(V(q*q*(.3+.12*i),-q*(.69+.24*i),q*.24))
        beam(start,end,.015,.014,iron)
        start=end
      }
    }
  }
  const p=point(1.98,3.76,.24)
  smoke.push([p.x,p.y,p.z,1.71,3.25,.76])
}

// Convect a periodic 3D density field through each local plume. The same field
// sampled toward the sun estimates how much of the rim light reaches a parcel.
function volumeData(w){
  const r=random(922)
  const data=new Uint8Array(w*w*w),f=new Float32Array(data.length)
  let gain=147
  for(let k=4;k<=w;k*=2){
    const a=new Float32Array(k*k*k)
    for(let j=0;j<a.length;j++)a[j]=r()-.5
    // All three axes use the same lattice. Precompute wrapped neighbours
    // and cubic weights once per coordinate, instead of per voxel corner.
    const lo=[],hi=[],frac=[]
    for(let j=0;j<w;j++){
      const u=j*k/w,l=floor(u)
      lo.push(l);hi.push((l+1)&(k-1));frac.push(smooth(u-l))
    }
    for(let z=0,i=0;z<w;z++)for(let y=0;y<w;y++){
      const u=(lo[z]*k+lo[y])*k,v=(lo[z]*k+hi[y])*k
      const h=(hi[z]*k+lo[y])*k,j=(hi[z]*k+hi[y])*k
      for(let x=0;x<w;x++,i++){
        const l=lo[x],m=hi[x],t=frac[x]
        const b=lerp(lerp(a[u+l],a[u+m],t),lerp(a[v+l],a[v+m],t),frac[y])
        const c=lerp(lerp(a[h+l],a[h+m],t),lerp(a[j+l],a[j+m],t),frac[y])
        f[i]+=lerp(b,c,frac[z])*gain
      }
    }
    gain*=.58
  }
  for(let i=0;i<data.length;i++)data[i]=255*clamp(.5+f[i]/222)
  return data
}
function volumeField(low){
  const w=low?32:64
  const data=volumePixels[+low]??=volumeData(w)
  const tex=new T.Data3DTexture(data,w,w,w)
  tex.format=T.RedFormat
  tex.wrapR=tex.wrapT=tex.wrapS=T.RepeatWrapping
  tex.magFilter=tex.minFilter=T.LinearFilter
  tex.needsUpdate=true
  return tex
}

function haze(ctx){
  const {add,low,material,smoke,fires,r}=ctx
  // Depth sorted, fixed-facing proxy bounds for a side-on camera.
  const vertex=`
    attribute vec2 control;
    varying vec2 st,info;
    void main(){
      st=uv;
      info=control;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`
  function sheets(list,shader,mode,order,vs=vertex){
    const pos=[],uv=[],attr=[],idx=[]
    list.sort((a,b)=>a[2]-b[2])
    for(const [x,y,z,w,h,v=1] of list){
      const i=pos.length/3,u=r()*17
      pos.push(x-w/2,y,z, x+w/2,y,z, x+w/2,y+h,z, x-w/2,y+h,z)
      uv.push(0,0,1,0,1,1,0,1)
      idx.push(i,i+1,i+2,i,i+2,i+3)
      for(let k=0;k<4;k++)attr.push(u,v)
    }
    const g=new T.BufferGeometry()
    for(const [key,arr,size] of [['position',pos,3],['uv',uv,2],['control',attr,2]])
      g.setAttribute(key,new T.Float32BufferAttribute(arr,size))
    g.setIndex(idx)
    const m=material(vs,'varying vec2 st,info;\n'+shader,{transparent:true,depthWrite:false,blending:mode})
    add(g,m).renderOrder=order
    return m
  }
  const under=low?9:17
  for(let i=0;i<under;i++){
    const x=r()*29-14.5,y=r()*.5-1.02,z=-15+r()*3
    smoke.push([x,y,z,1.7+r()*2.9,2.5+r()*3,.47+r()*.29])
    fires.push([x,y,z+.13,1.29,1.18])
  }
  smoke.push([-6.7,2.89,-11,7.8,7.73,1], [6.85,1.88,-10.4,5.67,7.43,1],[-3.23,.68,-8.31,2.93,4.91,.76])
  // The basic branch takes a single advected slice on mobile.
  for(const p of smoke){
    if(p[2]<-8&&abs(p[0])<2.7)p[5]*=.41
  }
  const volume=sheets(smoke,`
    uniform highp sampler3D density;
    void main(){
      float y=st.y;
      vec2 p=vec2((st.x-.39)*2.,y);
      p.x-=.39*y+.091*y*sin(13.*y-sec*.84+info.x);
      float width=.18+.51*sqrt(y);
      if(abs(p.x)>width+.16)discard;
      vec3 wind=vec3(info.x*.42-sec*.014,info.x-sec*.088,info.x*.7+sec*.016);
      vec3 v=vec3(p.x*.63,p.y*1.24,.0)+wind;
      float fine=eddy(v.xy*2.+vec2(0.,-.042*sec));
      float edge=smoothstep(0.,.145,y)*(1.-smoothstep(.37,.98,y))*smoothstep(.0,.21,min(st.x,1.-st.x));
      float opacity=0.;
      vec3 sum=vec3(0.);
      const int N=${low?1:8};

      for(int i=0;i<N;i++){
        float z=(float(i)+.5)/float(N)*2.-1.;
        vec3 uv=v+vec3(.08*fine,.13*fine,z*.294);
        float a=texture(density,uv).r;
        float b=texture(density,uv*2.86+.08*a+sec*.02).r;
        float d=a+.43*(b-.5)+.34*(fine-.5);
        float profile=1.-(sq(p.x/width)+z*z);
        float rho=sat((d-.59)*2.48+profile*.76)*edge;
        if(rho<=0.)continue;
        float light=textureLod(density,uv+vec3(-.071,.07,-.14),0.).r;
        float shadow=exp(-max(0.,light-.31)*5.-1.5*rho);
        float extinction=1.-exp(-5.3*rho/float(N));
        vec3 col=vec3(.005,.008,.016)*(.54+a)+vec3(.17,.068,.034)*shadow*(.47+fine);
        col+=vec3(.62,.065,.004)*exp(-y*12.)*pow(b+.32,3.);
        float alpha=(1.-opacity)*extinction;
        sum+=col*alpha;
        opacity+=alpha;
      }
      gl_FragColor=vec4(sum/max(.001,opacity),opacity*info.y);
    `,T.NormalBlending,3)
  volume.uniforms.density={value:ctx.volume}
  const glow=[]
  for(const [x,y,z,w,h] of fires){
    glow.push([x,y-h*.57,z+.048,w*2.61,h*1.85,.34])
    glow.push([x,y-h*.22,z+.023,w*1.41,h*.71,.56])
  }
  for(const fire of fires) fire[5]=.49+.51*smooth(clamp((abs(fire[0])-1.8)/2.8))
  sheets(fires,`
    void main(){
      vec2 p=st-vec2(.5,0.);
      float s=info.x+sec*(.32+fract(info.x)*.41);
      p.x-=.115*p.y+.09*sin(11.*p.y-s*6.)*p.y;
      vec2 a=vec2(p.x*.94+info.x,p.y*.73-s);
      vec3 noise=soot(a);
      float flame=eddy(a*vec2(2.85,1.27)+noise.rg*.27);
      float f=(noise.r*.46+flame*.73-.32)*1.54-p.y-1.34*abs(p.x);
      float base=1.-smoothstep(.0,.44,abs(p.x));
      float intensity=smoothstep(-.115,.12,f)*base*(1.-smoothstep(.51,.96,p.y));
      vec3 light=mix(vec3(1.61,.066,.002),vec3(4.7,.66,.027),smoothstep(-.08,.41,f));
      gl_FragColor=vec4(light,info.y*intensity*smoothstep(0.,.188,p.y+.14*(flame-.5)));
    `,T.AdditiveBlending,5)
  sheets(glow,`
    void main(){
      float d=length(st-.5);
      float pulse=.83+.088*sin(info.x+sec*9.)+.089*sin(info.x*3.+sec*16.);
      gl_FragColor=vec4(1.,.084,.001,info.y*pulse*exp(-7.*d)*(1.-smoothstep(.29,.5,d)));
    `,T.AdditiveBlending,6)
  // Dust pools and sunlight channeled through the gap above the basin.
  const mist=[]
  for(let j=0;j<3;j++)mist.push([0,-1.72,-12+j*4,31,3.68-j*.16,.49-j*.063])
  sheets(mist,`
    void main(){
      vec2 uv=vec2(st.x*3.3-.022*sec,st.y*.68)+info.x;
      float billow=eddy(uv)+.28*(eddy(uv*3.62)-.5);
      float depth=smoothstep(.07,.41,st.y)*(1.-smoothstep(.41,.97,st.y));
      gl_FragColor=vec4(.39,.157,.078,info.y*depth*billow);
    `,T.NormalBlending,4)
  // Reproject the shaft origin onto the solar opening for each camera position.
  const flareVertex=vertex.replace('vec4(position,1.)',`vec4(
    mix(cameraPosition,vec3(-1.28,5.6,-32.),(cameraPosition.z+10.)/(cameraPosition.z+32.))
    +vec3(position.xy,0.),1.)`)
  sheets([[0,-5.51,-10,13,5.81,.81]],`
    void main(){
      vec2 q=vec2((st.x-.5)*2.41,st.y-.94836);
      float angle=atan(q.x,-q.y);
      float mask=smoothstep(-.78,-.61,angle)*(1.-smoothstep(.88,1.01,angle));
      float shafts=soot(vec2(angle*1.34+.27,sec*.014)).x;
      float dust=eddy(vec2(st.x*1.54-.009*sec,st.y));
      float fade=smoothstep(0.,.19,st.y)*(1.-smoothstep(.79,.94,st.y));
      float streak=.24*exp(-6.*length(q*vec2(1.,21.)));
      gl_FragColor=vec4(.89,.282,.072,mask*fade*dust*shafts*shafts*.56+streak);
    `,T.AdditiveBlending,4,flareVertex)
}

// Contact darkening and spill from burning pockets, projected onto the broken deck.
function contactMap(){
  const canvas=document.createElement('canvas')
  canvas.width=1024;canvas.height=512
  const c=canvas.getContext('2d',{willReadFrequently:true})
  c.fillStyle='#000';c.fillRect(0,0,1024,512);c.scale(51.2,51.2)
  c.globalCompositeOperation='lighter'
  function mark(x,z,w,heat=false){
    if(Math.abs(z)>5+w)return
    const g=c.createRadialGradient(10+x,5+z,0,10+x,5+z,w)
    g.addColorStop(0,heat?'#00df00':'#ff0000')
    g.addColorStop(.43,heat?'#006800':'#970000')
    g.addColorStop(1,'#000000')
    c.fillStyle=g;c.fillRect(10+x-w,5+z-w,w*2,w*2)
  }
  return {mark,map:new T.CanvasTexture(canvas)}
}

// Fan-cut fracture planes and a displaced cap give each block a fresh break face.
function shard(g,r,origin,w,h,d,n=6,tone=basalt){
  const lean=(r()-.5)*w*.69,tilt=(r()-.5)*h*.68
  const high=origin.clone().add(V(lean*.7,h,d*.07))
  const bottom=origin.clone().add(V(0,-h*.47,0))
  let first,prev
  for(let j=0;j<=n;j++){
    const a=(j+r()*.53)*tau/n,b=.65+.46*r(),x=w*cos(a)*b,z=d*sin(a)*b
    const m=origin.clone().add(V(x,0,z))
    const t=origin.clone().add(V(x*(.43+.54*r())+lean,h*(.54+.41*r())+cos(a)*tilt,z*.73))
    if(j===0)first=[m,t]
    const [l,u]=j<n?[m,t]:first
    if(j){
      const [q,v]=prev
      const color=shade(tone,.58+.58*r())
      g.tri(q,l,bottom,shade(color,.39),1)
      g.quad(q,l,u,v,color,1)
      g.tri(u,v,high,shade(color,1.42),1)
    }
    prev=[l,u]
  }
}

function foundry({set,r,low,fires,smoke,contact}){
  const {beam,quad,tri}=set
  const rock=(x,y,z,w,h,d,n=6,col)=>{
    shard(set,r,V(x,y,z),w,h,d,n,col)
    if(y<.13)contact.mark(x,z,w*1.84)
  }
  // A continuous sloping bed under the debris berm.
  let last
  for(let i=0;i<=132;i++){
    const x=i*.19-12.5
    const base=.23+.16*sin(3*x)+.09*sin(7*x)+.49*r()-.22*cos(x*1.77)
    const row=[V(x,-.17,-2.83),V(x,base*.42,-3.61),V(x,base,-4.61),V(x,-.34,-6.2),V(x,-.69,-10.51)]
    if(last)for(let j=0;j<4;j++)quad(last[j],row[j],row[j+1],last[j+1],iron,1)
    last=row
  }
  for(let i=0;i<(low?320:680);i++){
    const x=r()*22-11,z=-3.04-r()*4.91
    const w=.027+.62*r()**2
    const h=w*(.29+r()**1.8*.92)
    const y=-.06+(.21+sin(x*3)*.094)*clamp(-z-3.46)
    rock(x,y-.071,z,w,h,w*(.47+r()*.72),5)
  }
  for(let i=0;i<(low?300:1100);i++){
    const x=r()*16-8,z=r()*7.22-3.4
    const f=clamp((abs(z)-.46)/2.43)
    if(r()>.16+f)continue
    const w=.007+r()**4*(.034+f*f*.182)
    rock(x,-.005,z,w,w*(.24+.56*r()),w*.73,4,r()<.14?rust:basalt)
  }
  // Jagged retaining walls rising at both flanks.
  for(const d of [-1,1]){
    for(let i=0;i<47;i++){
      const x=(r()*7.45+3.18)*d,z=-3.7-r()*2.64
      const h=.2+r()**3*.95
      rock(x,-.16,z,.44+r()*.69,h,.79)
    }
    for(let i=0;i<(low?36:84);i++){
      const x=d*(2.24+r()*8.42),z=-3.35-r()*2.63,y=.19+.39*r()
      const a=V(x,y,z),b=a.clone().add(V((r()-.5)*2.24,.39*r()**2-.26,r()-.61))
      beam(a,b,.063+r()*.215,.029+r()*.091,r()<.81?iron:rust)
      if(r()<.25)beam(a,b.clone().add(V(.07,.53*r(),.11)),.015,.019,steel)
    }
  }
  // Hot spots are buried in the pile. Flames, indirect light and smoke share an origin.
  for(const [x,y,z,w,h] of [[-3.47,.29,-3.53,1.24,1.09],[3.32,.34,-3.56,.83,.87],
      [-1.41,.19,-3.72,.56,.54],[1.81,.156,-3.47,.52,.64],[-5.99,.47,-4.3,1.34,.91],
      [7.18,.42,-3.56,1.58,1.35],[.46,.27,-5.51,.89,.84],[-8,.26,-4.1,.93,1.21]]){
    fires.push([x,y,z,w,h])
    contact.mark(x,z,w*1.89,true)
    if(w>.7)smoke.push([x,y,z-.37,w*2.19,h*2.72,.76])
    for(let i=0;i<22;i++){
      const a=V(x+(r()-.5)*w,y+r()*.13-.06,z+r()*.25)
      beam(a,a.clone().add(V(.041*r(),.022*r(),.017)),.007,.009,hot,3)
    }
  }

  function cable(a,b,sag,thick){
    let prev=a
    const count=low?8:16
    for(let j=1;j<=count;j++){
      const t=j/count,pt=a.clone().lerp(b,t)
      pt.y-=4*sag*t*(1-t)
      beam(prev,pt,thick,thick,iron)
      prev=pt
    }
  }

  // Sheared elevated freight line. Its paired beams expose hollow trusses and conduits.
  function span(start,end,width){
    const axis=end.clone().sub(start),N=Math.ceil(axis.length()/.49)
    const P=(t,y,z)=>start.clone().addScaledVector(axis,t).add(V(0,y,z))
    for(const d of [-1,1]){
      for(const [y,w,h,col] of [[0,.082,.094,steel],[.49,.099,.14,steel],[.54,.023,.174,rust],[.65,.065,.083,iron],[.78,.016,.031,steel]]){
        beam(P(0,y,d*width),P(1+.025*r(),y,d*width),w,h,col)
      }
      for(let i=0;i<N;i++){
        const a=i/N,b=(i+1)/N
        beam(P(a,0,d*width),P(b,.49,d*width),.043,.056,steel)
        beam(P(a,0,d*width),P(a,.78,d*width),.028,.076,iron)
        if(r()<.36)beam(P(a,.42,d*width),P(b,.42,d*width),.016,.112,gold)
        if(d<0)continue
        beam(P(a,.05,-width),P(a,.05,width),.073,.12,steel)
        quad(P(a,.47,width),P(b,.47,width),P(b,.47,-width),P(a,.47,-width),iron)
        if(r()<.37){
          const u=P(a,.26,width)
          cable(u,P(b+.07,.26,width),.21+.41*r(),.011)
        }
      }
    }
    for(let i=0;i<10;i++){
      const a=P(.94+r()*.06,.23+r()*.24,width*(r()*2-1))
      beam(a,a.clone().addScaledVector(axis,r()*.13).add(V(0,r()*.76-.32,.16)),.026,.035,r()<.45?iron:rust)
    }
    for(let i=0;i<3;i++){
      const a=P(1,.46,width*r())
      cable(a,a.clone().add(V(-.29+i*.21,-.81-r()*.76,.21)),.23,.014)
    }
  }
  span(V(-12.6,4.74,-7.81),V(-3.26,1.24,-5.3),.41)
  span(V(11.79,3.42,-7.43),V(5.37,.43,-6.1),.53)
  for(const d of [-1,1]){
    const a=V(5.55*d,-.24,-5.25),b=V(d*(d<0?4.32:6.38),d<0?2.45:3.14,-5.83)
    for(let i=0;i<4;i++){
      const s=i<2?-1:1,t=i%2?1:-1
      const offset=V(.3*s,0,t*.245)
      const l=a.clone().add(offset),u=b.clone().add(offset)
      beam(l,u,.124,.136,iron)
      beam(l.clone().add(V(.071,0,0)),u.clone().add(V(.071,.21*r(),0)),.025,.146,rust)
      for(let k=0;k<6;k++){
        const p=l.clone().lerp(u,k/6),q=l.clone().lerp(u,(k+1)/6)
        q.x-=s*.61
        beam(p,q,.044,.039,steel)
      }
    }
    for(let i=0;i<6;i++)cable(b.clone().add(V(r()*.28,r()*.36,0)),V(d*(8.8+.58*r()),3+r(),-7.21),.41+r(),.014)
  }
}

// Suspended pieces tilt about their own center of mass. Small fragments travel in clusters.
function suspension({add,motion,r,low},metal){
  const groups=[
    [-3.32,3.37,-6.63,.33],[2.47,2.47,-7.9,.21],
    [4.23,4.28,-7.1,.41],[-1.78,3.62,-10.8,.18],
    [-6.36,2.12,-5.06,.31],[6.8,3.34,-5.3,.4],
    [.98,4.52,-9.93,.19],[-9.2,3.51,-5.21,.42]
  ]
  for(const [x,y,z,w] of groups){
    const b=batch()
    shard(b,r,V(0,0,0),w,w*1.25,w*.74,7)
    if(w>.3){
      for(let j=0;j<4;j++){
        const a=V(w*(r()-.5),0,w*(r()-.5))
        b.beam(a,a.clone().add(V(-.16*r(),-w*r(),.16*r())),.021,.025,iron)
      }
    }
    for(let i=0;i<(low?7:25);i++){
      const angle=r()*tau,dist=.28+r()*1.09,s=.014+.128*r()**3
      const p=V(dist*cos(angle),dist*sin(angle),r()-.5)
      shard(b,r,p,s,s*(.6+r()),s*.79,4)
    }
    const mesh=b.finish(add,metal),seed=r()*8
    mesh.renderOrder=2
    motion.push(t=>{
      mesh.position.set(x+.119*sin(t*.52+seed),y+.225*cos(t*.69+seed),z+.21*sin(t*.42))
      mesh.rotation.set(.19*sin(t*.5+seed),seed+.22*t,.28*sin(t*.31+seed)+seed)
    })
  }
}

function cinders({add,r,material,low}){
  const g=new T.InstancedBufferGeometry()
  g.instanceCount=low?460:1660
  g.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3))
  g.setIndex([0,1,2,0,2,3])
  const seeds=new Float32Array(4*g.instanceCount)
  for(let i=0;i<seeds.length;i++)seeds[i]=r()
  g.setAttribute('seed',new T.InstancedBufferAttribute(seeds,4))
  const m=material(`
    attribute vec4 seed;
    uniform float sec;
    varying vec2 st;
    varying vec3 hue;
    varying float strength;
    void main(){
      float t=sec*(.61+.49*seed.z);
      float a=seed.x*36.+t*2.31;
      float speed=.36+.67*seed.w;
      float z=seed.z*11.-8.5;
      vec3 p=vec3(mod(seed.x*22.+t*(.97+seed.y),22.)-11.+.31*sin(a),
                  mod(seed.y*6.4+t*speed,6.4)+.17*cos(a*1.37),z);
      float bokeh=smoothstep(.3,2.5,z);
      float wide=.014+.025*pow(seed.w,6.)+.048*bokeh;
      vec2 dir=normalize(vec2(.93+.51*cos(a),speed-.32*sin(a*1.37)));
      p.xy+=mat2(dir,vec2(-dir.y,dir.x))*(position.xy*wide*vec2(1.87-.71*bokeh,1.));
      st=position.xy;
      strength=smoothstep(.0,.45,p.y)*(1.-smoothstep(4.9,6.25,p.y))*(.48+.43*sin(2.36*a))*(1.-.86*bokeh);
      hue=mix(vec3(1.,.041,.001),vec3(4.,1.32,.089),seed.w*seed.w);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
    }`,`
    varying vec2 st;
    varying vec3 hue;
    varying float strength;
    void main(){
      float d=dot(st,st);
      float alpha=exp(-21.*d)+.24*exp(-4.6*d);
      gl_FragColor=vec4(hue,strength*alpha);
    `,{transparent:true,depthWrite:false,blending:T.AdditiveBlending})
  const mesh=add(g,m)
  mesh.frustumCulled=false
  mesh.renderOrder=8
}

// Freight line terminal pylons, cable risers and a severed compressor in the slag.
function wreck({set,low,smoke,fires}){
  const {beam,quad,tri}=set
  const r=random(272)
  for(const d of [-1,1]){
    const x=d*(d<0?12.18:11.49),h=d<0?5.26:3.98,z=d<0?-7.79:-7.42
    const P=(s,y,t=0)=>V(x+s+.024*y*d,y,z+t)
    for(const s of [-1,1]){
      for(const t of [-1,1]){
        const a=P(s*.71,-1,t*.63),b=P(s*.71,h+.62,t*.63)
        beam(a,b,.26,.26,steel)
        beam(P(s*.71,-1,t*.77),P(s*.71,h*.81,t*.77),.078,.05,rust)
        beam(b,b.clone().add(V(s*.28,.47+r()*.47,t*.24)),.19,.21,iron)
      }
    }
    for(let i=0;i<10;i++){
      const y=i*h/10
      beam(P(-.84,y,.63),P(.84,y,.63),.068,.129,steel)
      beam(P(-.71,y,.59),P(.71,y+h/10,.59),.05,.066,iron)
      beam(P(.71,y,.59),P(-.71,y+h/10,.59),.05,.066,iron)
      if(i%3===0)beam(P(-.61,y+.09,.66),P(.61,y+.09,.66),.04,.11,gold)
    }
    for(let i=0;i<4;i++){
      const a=P(-.31+i*.21,-.61,.8)
      beam(a,a.clone().add(V(.07,h*.83,.014)),.117,.12,iron)
      beam(a.clone().add(V(.07,h*.83,.014)),P(.84*d,h*.8,.81),.102,.102,steel)
    }
    beam(P(-1.24,h-.56),P(1.24,h-.56),.29,1.74,steel)
    for(let i=0;i<13;i++){
      const a=P(-.68+r()*1.46,h+.14,r()-.5)
      beam(a,a.clone().add(V(r()-.5,.2+r()*1.3,r()*.47)),.066,.059,iron)
    }
    fires.push([x,h-.29,z+.82,1.77,1.27])
    smoke.push([x,h-.31,z+.12,3.5,4.1,.89])
  }
  const point=(a,w,t)=>V(-4.38+cos(a)*w+t*.72,.46+w*sin(a)+.21*t,-3.43+t-.42*w*cos(a)-.16*w*sin(a))
  const n=low?24:48
  for(let i=0;i<n;i++){
    const a=i*tau/n,b=(i+.99)*tau/n
    if(i>n*.24&&i<n*.43)continue
    const tip=r()*.09
    for(const [w,t,c] of [[.672,.12,steel],[.643,.193,iron],[.551,.157,rust],[.49,.18,steel],[.14,-.018,iron]]){
      beam(point(a,w,t),point(b,w,t),.039,.065,c)
    }
    quad(point(a,.65,.13),point(b,.65,.13),point(b,.64,-.91),point(a,.64,-.91),shade(steel,.69+r()))
    quad(point(a,.55,.157),point(b,.55,.157),point(b,.49,.18),point(a,.49,.18),shade(iron,.73+r()))
    quad(point(a,.14,0),point(b,.14,0),point(b+.19,.47+tip,.067),point(a+.21,.48,.113),shade(steel,.4+r()))
    tri(point(a,.14,.032),point(b,.14,.032),point(0,0,.153),steel)
    if(i%2===0){
      beam(point(a,.637,.21),point(a,.56,.21),.024,.042,steel)
      beam(point(a,.672,-.84),point(a,.672,.14),.022,.035,iron)
    }
    if(i%3===1)beam(point(a,.464,-.061),point(b+.04,.464,-.061),.032,.036,hot,3)
  }
}

// The fighting camera sees a contiguous span of the set. Trim both ends of
// the index stream without allocating or uploading a new buffer on every pan.
// Bounds include *all* vertices, so long girders and arbitrary cameras are safe.
function trimRange(mesh,bands){
  const frustum=new T.Frustum(),vp=new T.Matrix4()
  mesh.onBeforeRender=(_,scene,camera)=>{
    vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld)
    frustum.setFromProjectionMatrix(vp)
    let left=0,right=bands.length-1
    while(left<=right&&!frustum.intersectsBox(bands[left].box))left++
    while(left<=right&&!frustum.intersectsBox(bands[right].box))right--
    const start=left<=right?bands[left].start:0
    mesh.geometry.setDrawRange(start,left<=right?bands[right].end-start:0)
  }
  return mesh
}

export function clipSet(mesh){
  const g=mesh.geometry,idx=g.index.array,pos=g.attributes.position.array
  const columns=new Map(),point=new T.Vector3()
  for(let i=0;i<idx.length;i+=3){
    const a=idx[i]*3,b=idx[i+1]*3,c=idx[i+2]*3
    const column=floor((pos[a]+pos[b]+pos[c])/3)
    let part=columns.get(column)
    if(!part){
      part={column,box:new T.Box3(),ids:[]}
      columns.set(column,part)
    }
    part.ids.push(idx[i],idx[i+1],idx[i+2])
    part.box.expandByPoint(point.fromArray(pos,a))
    part.box.expandByPoint(point.fromArray(pos,b))
    part.box.expandByPoint(point.fromArray(pos,c))
  }
  const bands=Array.from(columns.values()).sort((a,b)=>a.column-b.column)
  let k=0
  for(const part of bands){
    idx.set(part.ids,k)
    part.start=k
    part.end=k+=part.ids.length
    part.ids=null
  }
  return trimRange(mesh,bands)
}
