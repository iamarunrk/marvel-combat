import { createAshfall, clipSet } from './ashfall.js'
import * as T from 'three'
import {noiseField, paintSky, seed} from './skies.js'

const pi=Math.PI, turn=pi*2, {sin,cos}=Math
const color=c=>c.isColor?c:new T.Color(c)
const shade=(c,s)=>color(c).clone().multiplyScalar(s)
const mix=(a,b,t)=>color(a).clone().lerp(color(b),t)
const V=(x,y,z)=>new T.Vector3(x,y,z)
const sides=[-1,1]

// Bake small parts directly into indexed, flat-shaded surfaces with atmospheric perspective.
// The distant sets use authored sRGB values to keep their contrast independent of the IBL.
function batch(root,stage){
  const pos=[], rgb=[], idx=[], uv=[]
  const haze=color([0xe9705a,0x4155aa,0xab77ed][stage])
  function quad(a,b,c,d,tint,light=1){
    const i=pos.length/3, z=(a[2]+c[2])*.5
    const f=Math.max(0,-z-4)*.031
    const col=shade(tint,light).lerp(haze,Math.min(.58,f*f))
    pos.push(...a,...b,...c,...d)
    for(let j=0;j<4;j++)rgb.push(col.r,col.g,col.b)
    idx.push(i,i+1,i+2)
    if(c!==d)idx.push(i,i+2,i+3)
  }
  function panel(x,y,z,w,h,c){
    quad([x-w/2,y-h/2,z],[x+w/2,y-h/2,z],[x+w/2,y+h/2,z],[x-w/2,y+h/2,z],c)
  }
  function box(x,y,z,w,h,d,col){
    const l=x-w/2,r=x+w/2,f=z+d/2,b=z-d/2,t=y+h/2,u=y-h/2
    panel(x,y,f,w,h,col)
    quad([l,t,f],[r,t,f],[r,t,b],[l,t,b],col,1.75)
    quad([l,u,f],[r,u,f],[r,u,b],[l,u,b],col,.32)
    for(const a of [l,r])quad([a,t,f],[a,u,f],[a,u,b],[a,t,b],col,a*x>0?.45:1.32)
  }
  function beam(a,b,r,col,s=r,slices=7){
    const dir=V(...b).sub(V(...a)).normalize()
    const u=V(0,0,1).cross(dir)
    if(u.lengthSq()<.001)u.set(1,0,0)
    u.normalize()
    const v=dir.clone().cross(u)
    let prevA,prevB
    for(let j=0;j<=slices;j++){
      const theta=turn*j/slices
      const q=u.clone().multiplyScalar(cos(theta)).addScaledVector(v,sin(theta))
      const A=V(...a).addScaledVector(q,r).toArray(), B=V(...b).addScaledVector(q,s).toArray()
      if(j)quad(prevA,A,B,prevB,col,.81+.43*cos(theta-.4)+.27*cos(2*theta))
      prevA=A;prevB=B
    }
  }
  function pole(x,y,z,r,h,col,s=r,slices=10){
    beam([x,y,z],[x,y+h,z],r,col,s,slices)
  }
  function halo(x,y,z,w,h,col){
    panel(x,y,z,w,h,col);uv.push(0,0,1,0,1,1,0,1)
  }
  function finish(tex){
    if(!pos.length)return
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
    g.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
    g.setIndex(idx)
    if(tex)g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
    const m=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,fog:false,toneMapped:false,
      ...(tex&&{map:tex,transparent:true,depthWrite:false,blending:T.AdditiveBlending,forceSinglePass:true})})
    const mesh=new T.Mesh(g,m)
    if(!tex)mesh.renderOrder=2
    root.add(mesh)
    return mesh
  }
  return {quad,panel,box,beam,pole,halo,finish}
}

function glowMap(){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=128
  const c=canvas.getContext('2d',{willReadFrequently:true}),g=c.createRadialGradient(64,64,0,64,64,64)
  for(const [f,a] of [[0,1],[.08,.83],[.2,.46],[.42,.16],[.68,.044],[1,0]])g.addColorStop(f,'rgba(255,255,255,'+a+')')
  c.fillStyle=g;c.fillRect(0,0,128,128)
  return new T.CanvasTexture(canvas)
}

// Only CPU pixels are reused. Each scene still owns/disposes its GPU textures.
// Keep at most one sky for rematches, never one per stage and quality level.
let lastSky
const floorPixels=[]
function surfaceMap({n},low){
  const size=low?256:512
  let data=floorPixels[+low]
  if(!data){
    const random=seed(80),weights=[]
    for(let m=4;m<=256;m*=2)weights.push([(4/m)**.65,(m/256)**.25,(4/m)**.43])
    data=floorPixels[+low]=new Uint8Array(size*size*4)
    for(let i=0,p=0;i<size;i++)for(let j=0;j<size;j++){
      let x=j/size*4,y=i/size*4
      let sum=0,grain=0,crag=0
      for(let m=4,l=0;m<=256;m*=2,x*=2,y*=2,l++){
        const a=n(x,y,m-1)-.5,w=weights[l]
        sum+=a*w[0];grain+=a*w[1];crag+=Math.abs(a)*w[2]
      }
      data[p++]=Math.max(0,Math.min(255,127+sum*196))
      data[p++]=Math.max(0,Math.min(255,127+grain*135))
      data[p++]=Math.min(255,crag*178)
      data[p++]=random()*256
    }
  }
  const map=new T.DataTexture(data,size,size)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter
  map.generateMipmaps=true;map.needsUpdate=true
  return map
}

function courtyard(root,stage,noise,sky,time){
  const m=new T.MeshStandardMaterial({color:[0x453436,0x25253d,0x807590][stage],roughness:.61,metalness:.15,envMapIntensity:.32})
  m.customProgramCacheKey=()=> 'rift-court-'+stage
  m.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{terrain:{value:noise},dome:{value:sky},clock:time})
    shader.vertexShader='varying vec3 wp;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      wp = (modelMatrix * vec4(position,1.)).xyz;`)
    // Apply the existing PCF lookup to the complete wet surface, including projected highlights.
    const lighting=T.ShaderChunk.lights_fragment_begin.replaceAll('directLight.color *= ( directLight.visible && receiveShadow )','visibility *= ( directLight.visible && receiveShadow )')
    shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_begin>','float visibility=1.;\n'+lighting)
    shader.fragmentShader=`
      #define STAGE ${stage}
      uniform sampler2D terrain,dome;
      uniform float clock;
      varying vec3 wp;
      float line(float d,float size){return 1.-smoothstep(size,size+max(fwidth(d),.0005),abs(d));}
    `+shader.fragmentShader.replace('#include <roughnessmap_fragment>',`
      vec2 p=wp.xz;
      vec4 a=texture2D(terrain,p*.29);
      vec4 b=texture2D(terrain,p*.87);
      vec4 grain=texture2D(terrain,p*vec2(.39,1.71));
      vec2 st=p/vec2(1.22,.69);
      #if STAGE==1
        st=p/vec2(1.8,.93);
      #else
        st.x+=.5*mod(floor(st.y),2.);
        st+=.009*(b.gb-.5);
      #endif
      vec2 q=abs(fract(st)-.5);
      float edge=min(.5-q.x,.5-q.y);
      float seam=line(edge,.004);
      float bevel=line(edge-.014,.002);
      float hash=fract(sin(dot(floor(st),vec2(12.32,63.54)))*354.58);
      float wet=smoothstep(.27,.68,a.r+.32*(b.g-.5));
      float paint=0.;
      vec3 inlay=vec3(.74,.34,.072);
      float radius=length(p);
      float theta=atan(p.y,p.x);
      #if STAGE==1
        float inset=min(.46-q.x,.43-q.y);
        paint=.39*line(inset,.002)+line(abs(p.y)-1.36,.009);
        paint+=step(.56,fract(p.x*4.+p.y*4.))*line(abs(p.y)-1.46,.042);
        paint+=line(abs(p.x)-5.,.017);
        inlay=vec3(.36,.58,.69);
        wet=.65+.35*wet;
      #else
        paint=line(radius-2.14,.012)+line(radius-2.22,.004);
        paint+=line(radius-2.07,.025)*step(.82,fract(theta*22.918));
        paint+=line(abs(p.y)-2.39,.009)+line(abs(p.x)-5.1,.012);
        #if STAGE==2
          paint+=line(radius-1.5,.017)+line(radius-1.44,.004)+line(radius-.59,.012);
          paint+=line(radius-1.75-.22*cos(12.*theta),.009);
          paint+=line(radius-.79-.49*cos(8.*theta),.008);
          float vein=abs(a.r-.47+.12*(b.r-.5)+.034*(grain.g-.5));
          diffuseColor.rgb*=.49+a.r*.79+.6*smoothstep(.003,.03,vein);
        #else
          paint*=.42;
        #endif
      #endif
      diffuseColor.rgb*=max(.08,.23+.38*hash+.64*b.g+.5*(a.b-.5)+.57*(grain.g-.5));
      diffuseColor.rgb=mix(diffuseColor.rgb,inlay,clamp(paint*(.33+b.g),0.,1.));
      diffuseColor.rgb*=1.-seam*.94;
      float roughnessFactor=.76-.44*wet+.1*(b.g-.5);
    `).replace('#include <opaque_fragment>',`
      // Project a reflected view onto the same sky plane. Separate lobes stand in for near lights.
      vec3 view=normalize(wp-cameraPosition);
      vec2 ray=view.xy*vec2(1.,-1.)/max(.06,-view.z);
      vec2 uv=.5+(wp.xy+ray*(wp.z+32.)-vec2(0.,1.35))/vec2(68.,34.);
      vec2 ripple=(grain.gb-.5)*vec2(.047,.16)+(a.gb-.5)*.026;
      vec3 refl=texture2D(dome,uv+ripple,2.5).rgb;
      float rx=ray.x+ripple.x*1.6;
      float shine=.18+.82*wet;
      #if STAGE==0
        refl*=vec3(.32,.19,.16);
        refl+=vec3(.95,.24,.065)*exp(-abs(rx)*18.);
        refl+=vec3(1.,.19,.026)*exp(-abs(abs(p.x+rx*(p.y+3.)) - 2.46)*5.);
      #elif STAGE==1
        float shift=p.x+rx*(p.y+7.);
        refl*=.68;
        refl+=vec3(.008,.59,1.)*exp(-abs(shift+4.15)*1.34);
        refl+=vec3(1.,.009,.28)*exp(-abs(shift-4.5)*1.15);
        refl+=vec3(.19,.024,.55)*exp(-abs(rx)*10.);
        vec2 cell=p*5.;
        vec3 seed=texture2D(terrain,floor(cell)*.021).rgb;
        float tick=fract(clock*.87+seed.g*29.)*3.;
        refl+=.09*line(length(fract(cell)-.25-.5*seed.rb)-tick*.29,.008)*max(0.,1.-tick);
      #else
        refl*=.47;
        refl+=vec3(.78,.32,.05)*exp(-abs(rx)*19.);
      #endif
      outgoingLight*=vec3(.21,.207,.24);
      outgoingLight+=shine*(.042+grain.g*.42)*refl*(1.-seam);
      outgoingLight+=bevel*vec3(.043,.033,.028)*(.2+b.g);
      outgoingLight*=mix(.27,1.,visibility);
      #include <opaque_fragment>
    `)
  }
  const floor=new T.Mesh(new T.PlaneGeometry(28,10),m)
  floor.rotation.x=-pi/2;floor.position.z=1.85;floor.receiveShadow=true
  floor.renderOrder=1
  root.add(floor)
}

function lighting(root,stage,low){
  root.add(new T.HemisphereLight([0xffeadf,0xb5d7ff,0xe6dbff][stage],[0x904354,0x734582,0x8e6fc7][stage],1.12))
  function sun(c,p,power){
    const light=new T.DirectionalLight(c,power)
    light.position.set(...p);root.add(light)
    return light
  }
  const key=sun([0xffe3c9,0xcbe9ff,0xffead6][stage],[-3,7,4],2.1)
  key.castShadow=!low
  key.shadow.mapSize.set(2048,1024)
  Object.assign(key.shadow.camera,{left:-7,right:7,bottom:-4.1,top:4.1,near:.1,far:20})
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.bias=-.00028;key.shadow.normalBias=.012;key.shadow.radius=2
  sun([0xff6224,0xff248b,0xc67cff][stage],[3,2.6,-5],4.15)
  sun([0xa2c5ff,0x22ddff,0xffca67][stage],[-5,1.8,-3],2.55)
  return key
}

export function createArena(scene,index,quality='high'){
  if(index===3){lastSky=null;return createAshfall(scene,quality)}
  const low=quality==='low', root=new T.Group(), time={value:0}, animate=[]
  const oldFog=scene.fog, oldBG=scene.background
  const fog=new T.FogExp2([0xd05445,0x363368,0x9877ce][index],.012)
  root.name=['Ember Gate','Neon Heights','Starfall'][index]
  const field=noiseField(), glow=glowMap(), noise=surfaceMap(field,low)
  if(lastSky?.index!==index||lastSky.low!==low){
    lastSky=null
    lastSky={index,low,canvas:paintSky(index,low,field)}
  }
  const sky=new T.CanvasTexture(lastSky.canvas)
  sky.colorSpace=T.SRGBColorSpace
  const dome=new T.Mesh(new T.PlaneGeometry(68,34),new T.MeshBasicMaterial({map:sky,toneMapped:false,fog:false}))
  // Let the opaque actors, floor and set fill depth before sampling the sky.
  dome.renderOrder=4
  dome.position.set(0,1.35,-32);root.add(dome)
  const key=lighting(root,index,low)
  courtyard(root,index,noise,sky,time)
  const set=batch(root,index), lights=batch(root,index)
  const ctx={time,noise,...set,halo:lights.halo,root,animate,low,r:seed(727),glow,index}
  ;[ember,neon,starfall][index](ctx)
  distress(clipSet(set.finish()),index,noise);lights.finish(glow)
  weather(ctx)
  scene.fog=fog;scene.background=fog.color;scene.add(root)
  return {
    update(t,dt){time.value=t;for(const move of animate)move(t,dt)},
    dispose(){
      scene.remove(root)
      if(scene.fog===fog)scene.fog=oldFog
      if(scene.background===fog.color)scene.background=oldBG
      key.shadow.dispose()
      root.traverse(o=>{if(o.isMesh||o.isPoints){o.geometry.dispose();o.material.dispose()}})
      for(const map of [noise,sky,glow])map.dispose()
    }
  }
}

function ember({box,panel,quad,pole,beam,halo,r,low,root}){
  const wood=0x461520, vermilion=0xa12618, iron=0x1e1421, gold=0xc78445
  function pagoda(x,y,z,k,levels){
    const col=0x230f1c
    box(x,y+k*(levels-1)*.459,z,k*.76,k*(levels-1)*.93,k*.68,col)
    pole(x,y-k*9,z,k*.78,k*9,col,k*.62,8)
    for(let i=0;i<levels;i++,y+=k*.93){
      const w=k*(1.67-i*.113)
      box(x,y-.24*k,z,w*1.08,.57*k,w,col)
      box(x,y-.44*k,z,w*.75,.78*k,w*.72,col)
      for(let j=-4;j<=4;j++){
        if(r()>.37)panel(x+j*w*.11,y-.25*k,z+w*.51,w*.06,k*.17,r()>.4?0xffac44:0x983e2e)
        if(!low)box(x+j*w*.151,y-.109*k,z+w*.57,w*.038,.091*k,.15*k,0x371624)
      }
      if(!low)for(let j=-6;j<=6;j++)box(x+j*w*.108,y-.37*k,z+w*.605,w*.014,.125*k,.023*k,col)
      box(x,y-.316*k,z+w*.62,w*1.43,.023*k,.041*k,col)
      box(x,y-.43*k,z,w*1.44,k*.05,w*1.24,col)
      box(x,y-.036*k,z,w*1.6,k*.14,w*1.29,col)
      for(const s of sides){
        const steps=low?6:10
        for(let j=0;j<steps;j++){
          const u=j/steps,v=(j+1)/steps
          const curve=t=>y+k*(.58*(1-t)**3+.19*t**5)
          quad([x+s*w*u,curve(u),z+w*.7],[x+s*w*v,curve(v),z+w*.7],
            [x+s*w*v,y-k*.08+.22*k*v**5,z+w*.7],[x+s*w*u,y-k*.08+.22*k*u**5,z+w*.7],iron)
        }
        beam([x+s*w*.95,y+k*.12,z+w*.71],[x+s*w*1.05,y+k*.34,z+w*.71],.035*k,col,.001,4)
      }
    }
    const wTop=k*(1.67-(levels-1)*.113)*.7
    pole(x,y-k*.5,z+wTop,k*.052,k*1.51,iron,.002)
    for(let i=0;i<7;i++)pole(x,y+k*(i*.1-.28),z+wTop,k*(.19-i*.019),.04*k,iron)
  }
  pagoda(4.28,-1.56,-13.5,1.05,5)
  pagoda(-6.1,-1.64,-17,1.14,4)
  pagoda(13.5,-1.26,-17,1.51,4)
  pagoda(-13.7,-.8,-13,1.21,5)

  // Undulating tiled lintel and tied straw festoon.
  function gate(x,y,z,s){
    for(const dir of sides){
      const a=x+dir*3.39*s
      beam([a+dir*.16*s,y-2*s,z],[a,y+4.38*s,z],.218*s,vermilion,.177*s,14)
      for(const [u,w,h,col] of [[0,.31,.72,iron],[.71,.26,.06,gold],[.79,.25,.055,iron],[3.87,.199,.063,gold],[4,.24,.17,iron],[4.16,.29,.068,gold]]){
        pole(a+dir*(4.38-u)*.025*s,y+u*s,z,w*s,h*s,col)
      }
      box(a,y+4.26*s,z,.83*s,.135*s,.65*s,vermilion)
    }
    box(x,y+3.56*s,z,8.26*s,.185*s,.227*s,vermilion)
    box(x,y+3.65*s,z,8.33*s,.04*s,.26*s,gold)
    for(let j=-20;j<20;j++){
      const u=j/20,v=(j+1)/20
      const point=(t,h,d)=>[x+t*4.67*s,y+s*(4.29+.48*t**4+h),z+d*s]
      for(const [h,b,d,col] of [[0,.19,.22,wood],[.19,.25,.26,gold],[.24,.47,.39,iron],[.47,.50,.4,0x584041]]){
        quad(point(u,h,d),point(v,h,d),point(v,b,d),point(u,b,d),col)
      }
      quad(point(u,0,.22),point(v,0,.22),point(v,0,-.22),point(u,0,-.22),iron)
      const p=t=>[x+t*3.39*s,y+s*(3.14+.38*t*t),z+.17*s]
      beam(p(u),p(v),s*.036,j%2?0xb7743a:0x94502f,s*.037,5)
      if(j%5===0&&j>-20){
        const [a,b,c]=p(u)
        for(let q=0;q<3;q++){
          const t=b-q*s*.091
          quad([a,t,c],[a+s*.083,t-.03*s,c],[a+.04*s,t-.144*s,c],[a-s*.035,t-.092*s,c],0xf5ce9d)
        }
      }
    }
    box(x,y+3.99*s,z+.22*s,.51*s,.88*s,.12*s,gold)
    panel(x,y+3.99*s,z+.288*s,.439*s,.804*s,iron)
    for(const v of [-1,0,1]){
      const b=y+(3.98+v*.225)*s
      quad([x,b+s*.102,z+.29*s],[x-s*.098,b,z+.29*s],[x,b-s*.102,z+.29*s],[x+s*.098,b,z+.29*s],gold)
    }
  }
  gate(0,.21,-4.96,1)
  for(const d of sides)gate(d*9.7,-.29,-6.8,.82)

  function lantern(x,y,z,s){
    const stops=[[-.34,.071],[-.29,.157],[-.19,.209],[.15,.209],[.27,.163],[.32,.082]]
    for(let i=1;i<stops.length;i++){
      const [p,w]=stops[i-1],[q,v]=stops[i]
      pole(x,y+p*s,z,w*s,(q-p)*s,[0,0xb62610,0xff5416,0xff9a2d,0xff641a,0xe73608][i],v*s,12)
    }
    for(const d of sides)pole(x,y+d*.325*s-.036*s,z,.12*s,.069*s,iron)
    for(let i=-4;i<=4;i++){
      const w=(.211-.0036*i*i)*s
      pole(x,y+i*.063*s,z,w,.008*s,0xba3815,w,12)
    }
    beam([x,y-.37*s,z],[x+.043*s,y-.62*s,z],.017*s,vermilion,.045*s)
    halo(x,y,z+.218*s,s*1.95,s*1.95,0xff5816)
    halo(x,y,z+.218*s,s*.49,s*.79,0xffcc60)
  }
  for(const d of sides){
    for(const pos of [2.85,3.96,5.13,6.23,7.47]){
      const y=pos<3?2.71:2.51+r()*1.12
      pole(pos*d,y,-4.78,.009,4.43-y,iron)
      lantern(pos*d,y,-4.78,pos<3?.82:.95)
    }
  }
  // Cedar balustrade with copper finials and small votive lamps.
  for(const [y,h,w,col] of [[.031,.071,.4,iron],[.22,.06,.089,wood],[.412,.085,.127,wood],[.465,.027,.156,0x844030]])
    box(0,y,-2.99,25,h,w,col)
  for(let i=-10;i<=10;i++){
    const x=i*1.23
    box(x,.31,-2.98,.132,.62,.132,wood)
    box(x,.49,-2.98,.166,.044,.166,gold)
    pole(x,.58,-2.98,.087,.096,iron,.008)
    if(i%2===0&&i){
      box(x,.57,-2.95,.23,.049,.23,iron)
      box(x,.739,-2.95,.175,.289,.175,0xff9b38)
      for(const s of sides)box(x+s*.09,.74,-2.847,.019,.3,.02,iron)
      box(x,.89,-2.95,.31,.039,.31,wood)
      pole(x,.91,-2.95,.21,.105,iron,.04,4)
      halo(x,.737,-2.8,1.55,1.56,0xff651b)
    }
    for(let j=1;j<6;j++)box(x+j*.205,.244,-3,.028,.34,.05,wood)
  }

  const leaves=batch(root,0)
  function maple(x,y,z,size){
    const sign=x>0?-1:1
    function branch(p,angle,length,depth){
      const [a,b,d]=p
      const end=[a+sign*length*cos(angle),b+length*sin(angle),d+(r()-.5)*length*.55]
      beam(p,end,length*.091,0x24131d,length*.056,low?3:5)
      if(depth>0){
        branch(end,angle+.55*r()+.04,length*.76,depth-1)
        branch(end,angle-.88*r()-.12,length*.73,depth-1)
        if(depth===2)branch(end,angle+.85,length*.69,0)
      }
      if(depth<2){
        const col=[0xa6170c,0x72101b,0xd3340d,0xe3470a,0x590e1d][Math.floor(r()*5)]
        for(let j=0;j<3;j++){
          const w=(.55+r()*.47)*size
          leaves.halo(end[0]+(r()-.5)*size,end[1]+(r()-.5)*.7*size,end[2]+r()*.67,w,w*.78,shade(col,.72+r()*.58))
        }
      }
    }
    if(y>0)beam([x-sign*.71,-1,z],[x,y,z],.34,0x24131d,.18)
    branch([x,y,z],1.1,1.96*size,5)
  }
  for(const d of sides){
    maple(7.97*d,1.28,-3.86,1.01)
    maple(d*10.9,-1.3,-7.56,1.04)
    maple(d*9.27,-2.92,-9.18,.73)
  }
  const canopy=leaves.finish(mapleTexture())
  canopy.renderOrder=3
  Object.assign(canopy.material,{transparent:false,blending:T.NormalBlending,alphaTest:.37,alphaToCoverage:true,depthWrite:true})
  canopy.material.map.colorSpace=T.SRGBColorSpace
  canopy.material.addEventListener('dispose',()=>canopy.material.map.dispose())
  for(let i=0;i<(low?270:640);i++){
    const x=r()*20-10,z=r()*5.6-3.06
    if(Math.abs(x)<2.6&&z> -1.83&&r()<.83)continue
    const w=.013+r()*.043,t=r()*turn,y=.004+r()*.005
    const pt=(a,b)=>[x+w*(a*cos(t)-b*sin(t)),y+w*.13*b,z+w*(a*sin(t)+b*cos(t))]
    quad(pt(-1,0),pt(.3,.67),pt(.96,0),pt(.2,-.73),r()<.37?0xe04410:0x9b1c0c)
  }
}


// Serrated maple sprays cut out in a single opaque draw.
function mapleTexture(){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=512
  const c=canvas.getContext('2d',{willReadFrequently:true}),r=seed(149)
  for(let j=0;j<42;j++){
    const t=turn*r(),rad=176*Math.sqrt(r())
    const x=256+rad*cos(t),y=255+rad*sin(t)
    for(let i=0;i<21;i++){
      const a=turn*r(),d=68*Math.sqrt(r())
      c.save()
      c.translate(x+cos(a)*d,y+sin(a)*d)
      c.rotate(r()*turn)
      const size=9+r()*15
      c.scale(size,size*(.3+.7*r()))
      const v=80+Math.floor(175*r())
      c.fillStyle='rgb('+v+','+v+','+v+')'
      c.beginPath()
      for(let k=-2;k<=2;k++){
        const off=k*.83
        c.lineTo(.34*sin(off-.39),-.34*cos(off-.39))
        c.lineTo(sin(off),-cos(off))
        c.lineTo(.65*sin(off+.12),-.65*cos(off+.12))
        c.lineTo(.76*sin(off+.27),-.76*cos(off+.27))
      }
      c.lineTo(0,0);c.fill()
      c.restore()
    }
  }
  return new T.CanvasTexture(canvas)
}

function neon({box,quad,panel,beam,pole,halo,r,low,root,animate,glow}){
  const dark=0x090c1b, steel=0x222441, cyan=0x18eaff, pink=0xff167a, amber=0xff7722
  function tower(x,y,z,w,d,accent){
    const f=z+d/2,side=x<0?1:-1
    const trim=x+side*w*.44, y0=-6
    box(x,(y+y0)*.5,z,w,y-y0,d,dark)
    box(x-w*.13,y+.16,z,w*.52,.32,d*.88,steel)
    for(let j=0;j<7;j++){
      const u=x+w*(r()-.5)*.72,h=.6+r()*2.1
      pole(u,y,z,.019,h,steel,.007,4)
      panel(u,y+h,z,.046,.048,0xff354c)
      halo(u,y+h,z+.05,.61,.58,0xff1247)
    }
    const cols=Math.floor(w/.155)
    for(let i=0;i<cols;i++){
      const u=x+w*((i+.5)/cols-.5)
      if(i%6===0)box(u,(y+y0)*.5,f+.029,.062,y-y0,.084,steel)
      for(let j=0;j<(y-y0)/.206;j++){
        if(r()<(low?.69:.46))continue
        panel(u,y-.17-j*.206,f+.01,.093,.084,shade(i%3?accent:0xd3e8ff,r()**4*.57+.022))
      }
    }
    for(let j=0;j<(y-y0)/1.65;j++){
      const v=y-.1-j*1.65
      box(x,v,z,w+.06,.081,d+.14,steel)
      if(j%2)panel(x,v,f+.08,w*.97,.024,accent)
    }
    box(trim,(y+y0)*.5,f+.09,.185,y-y0,.13,steel)
    panel(trim,y-3.38,f+.17,.056,6.49,accent)
    panel(trim-side*.113,y-3.08,f+.17,.014,5.83,accent)
    halo(trim,y-3.23,f+.2,1.21,10,shade(accent,.45))
    halo(x,y+.1,z+.25,w*3.2,w*2,shade(accent,.28))
    for(let j=0;j<4;j++)
      box(x-w*.22,y-.19-.084*j,f+.1,w*.28,.027,.023,accent)
  }
  for(const d of sides){
    const accent=d<0?cyan:pink
    tower(13*d,7.8-d*1.6,-15,4,3,accent)
    tower(7.43*d,5.53+d*.8,-11.9,3.56,3,accent)
    tower(5.77*d,5.9-d*1.56,-6.63,2.27,1.77,accent)
    tower(3.34*d,1.87-d*.91,-15.7,2.36,2.3,d===1?0x7962ff:0x489aff)
  }

  // Vertical neon tube signs with custom stroke lettering.
  const glyphs=[
    [[1,1,7,2],[1.5,4,6.5,5],[.5,7,7.5,8.5]], // ミ
    [[1.4,1,6.5,1],[.6,3.6,7.4,3.6],[7.4,3.6,6.4,6.6],[6.4,6.6,2,8.5]], // ラ
    [[7,.7,4,3.8],[4,3.8,.5,5.5],[4,3.8,4,8.7]], // イ
    [[3,.6,4.4,1.6],[.5,2.9,7.3,2.9],[7.3,2.9,4.1,5.7],[4.1,5.7,4.1,8.8],[4.1,5.7,.3,7],[5.7,5.5,7.7,7]], // ネ
    [[.5,2.9,7.7,2.9],[5,.3,5,8.5],[5,8.5,3.5,8.1],[4.8,3.2,.3,7.9]], // オ
    [[.7,1.1,3.1,2.6],[.9,8.2,4.9,6.5],[4.9,6.5,7.4,2.2]] // ン
  ]
  function sign(x,y,z,w,start,accent){
    box(x,y,z,w,3.76*w,.18,dark)
    panel(x,y,z+.093,w*.91,w*3.69,shade(accent,.061))
    for(const d of sides){
      panel(x+d*w*.424,y,z+.104,.019,w*3.52,accent)
      panel(x,y+d*w*1.76,z+.104,w*.87,.019,accent)
      for(let j=0;j<9;j++)panel(x+(j-4)*w*.077,y+d*w*1.56,z+.104,.027,.054,accent)
    }
    for(let i=0;i<3;i++){
      const center=y+(1-i)*w*.94
      const pt=(u,v)=>[x+w*(u-4)*.086,center+w*(4.5-v)*.086,z+.134]
      for(const [u,v,a,b] of glyphs[start+i])
        beam(pt(u,v),pt(a,b),.029*w,mix(accent,0xffffff,.28),.029*w,6)
      halo(x,center,z+.22,1.67*w,1.65*w,shade(accent,.6))
    }
    halo(x,y,z+.16,5*w,8*w,shade(accent,.27))
  }
  sign(-4.43,2.54,-5.31,.909,0,cyan)
  sign(4.55,2.24,-5.36,.97,3,pink)
  sign(9.3,2.82,-7.12,1.12,0,cyan)
  sign(-9.39,1.93,-7.12,.92,3,pink)

  // Elevated expressway. Conduits, warning strobes and suspension stays.
  for(let i=0;i<50;i++){
    const pt=(j,h)=>[j*.56-14,-.43+.003*(j-22)**2+h,-8.39]
    for(const [h,k,c] of [[0,.21,dark],[.21,.24,0x4a5573],[.25,.29,0x23689b],[.38,.396,steel]]){
      quad(pt(i,h),pt(i+1,h),pt(i+1,k),pt(i,k),c)
    }
    beam(pt(i,.21),pt(i,.39),.014,steel,.014,4)
    if(i%3===0){
      const [x,y,z]=pt(i,.33)
      panel(x,y,z+.01,.098,.052,amber)
      halo(x,y,z+.02,1,.44,amber)
    }
  }
  for(const d of sides){
    const x=d*4.26
    box(x,1,-8.32,.196,5.81,.44,steel)
    for(let j=0;j<7;j++){
      const end=x-d*(3.22-j*.39)
      beam([x,3.86-j*.34,-8.34],[end,-.19+.003*(end/.56+3)**2,-8.35],.012,steel,.012,4)
    }
    for(let i=0;i<3;i++){
      let prev
      for(let j=0;j<=21;j++){
        const t=j/21,q=[d*(4.6+4.31*t),3.86+i*.19-3.21*t*(1-t),-4.53]
        if(prev)beam(prev,q,.014,dark,.014,4)
        prev=q
      }
    }
  }
  for(let j=-12;j<=12;j++){
    const x=j*.95
    const accent=j<0?cyan:pink
    box(x,.063,-2.9,.94,.126,.344,steel)
    box(x,.069,-2.702,.88,.076,.052,dark)
    panel(x,.08,-2.672,.61,.019,accent)
    if(j%3===0){
      box(x,.24,-2.965,.06,.47,.106,steel)
      box(x,.478,-2.965,.104,.038,.126,amber)
      halo(x,.49,-2.87,.7,.59,0xff4921)
    }
    if(j%2)halo(x,.078,-2.65,1.5,.45,shade(accent,.59))
  }
  for(const y of [.28,.42])box(0,y,-2.93,24,.026,.046,steel)

  const aircraft=batch(root,1), flare=batch(root,1)
  for(const d of sides){
    const x0=d*5.4,y0=4.04-d*.55,z=-9.23+d*2.45, dir=1
    aircraft.beam([x0-dir*.74,y0,z],[x0+dir*.59,y0,z],.086,steel,.15,6)
    aircraft.beam([x0+dir*.59,y0,z],[x0+dir*.93,y0-.08,z],.15,dark,.022,6)
    aircraft.beam([x0-dir*.58,y0,z],[x0-dir*.96,y0+.38,z],.14,steel,.037,4)
    aircraft.box(x0,y0-.17,z+.33,.7,.16,.21,dark)
    aircraft.panel(x0+.39,y0+.036,z+.16,.31,.038,cyan)
    aircraft.panel(x0-.34,y0-.17,z+.45,.152,.057,pink)
    for(let i=0;i<5;i++){
      aircraft.panel(x0-.24+i*.082,y0-.005,z+.168,.041,.029,0xffb057)
      aircraft.panel(x0+.038*i,y0-.173,z+.445,.015,.097,steel)
    }
    aircraft.beam([x0-.37,y0,z],[x0-.52,y0+.26,z+.7],.172,dark,.029,4)
    aircraft.panel(x0-.52,y0+.26,z+.731,.054,.013,pink)
    flare.halo(x0-.52,y0+.26,z+.745,.41,.26,pink)
    flare.halo(x0-.4,y0-.16,z+.46,1.59,.47,pink)
    flare.halo(x0+.71,y0-.015,z+.3,1.56,.22,cyan)
  }
  const hull=aircraft.finish(), jet=flare.finish(glow)
  animate.push(t=>{
    hull.position.set((t*1.21+14)%44-22,.134*sin(t*1.81),0)
    jet.position.copy(hull.position)
  })
}


// Wind-blown leaves, rain or sparks. Motion is time-based in the vertex shader.
function weather({root,index,low,time,r}){
  const geom=new T.InstancedBufferGeometry()
  const count=(low?[48,720,140]:[115,2200,380])[index]
  const seeds=new Float32Array(4*count)
  for(let i=0;i<seeds.length;i++)seeds[i]=r()
  geom.setAttribute('seed',new T.InstancedBufferAttribute(seeds,4))
  geom.instanceCount=count
  const pos=[],idx=[]
  if(!index){
    pos.push(0,0,0)
    const outline=[0,1,.21,.51,.55,.77,.48,.32,.94,.27,.54,-.06,.65,-.34,.066,-.24,0,-.88,-.066,-.24,-.65,-.34,-.54,-.06,-.94,.27,-.48,.32,-.55,.77,-.21,.51]
    for(let i=0;i<16;i++){
      pos.push(outline[2*i],outline[2*i+1],0)
      idx.push(0,i+1,(i+1)%16+1)
    }
  }else{
    pos.push(-1,-1,0,1,-1,0,1,1,0,-1,1,0)
    idx.push(0,1,2,0,2,3)
  }
  geom.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geom.setIndex(idx)
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
    blending:index?T.AdditiveBlending:T.NormalBlending,uniforms:{clock:time},
    defines:{STAGE:index},
    vertexShader:`
      attribute vec4 seed;
      uniform float clock;
      varying vec2 v;
      varying vec4 tint;
      void main(){
        v=position.xy;
        float phase=clock+seed.x*39.;
        vec3 p;
        #if STAGE==0
          p=vec3(mod(seed.x*20.+clock*(.65+seed.w*.87),20.)-10.+sin(phase*2.)*.24,
                 mod(seed.y*6.-clock*(.23+.43*seed.x),6.)+.14*sin(phase*2.),seed.z*7.-5.3);
          float a=phase*3.;
          p.xy+=mat2(cos(a),-sin(a),sin(a),cos(a))*(v*vec2(1.,sin(phase*4.)))*(.024+seed.w*.047);
          tint=vec4(mix(vec3(.53,.035,.025),vec3(1.,.32,.026),seed.y),smoothstep(0.,.41,p.y)*.94);
        #elif STAGE==1
          p=vec3(mod(seed.x*20.-clock*1.54,20.)-10.,
                 mod(seed.y*7.-clock*(7.+seed.x*3.),7.),seed.z*11.-8.4);
          p.xy+=vec2(v.x*.004+v.y*.023,v.y*.116)*(.45+seed.w);
          tint=vec4(mix(vec3(.3,.84,1.),vec3(1.,.38,.69),smoothstep(-3.,3.,p.x)),.14+seed.w*.19);
        #else
          p=vec3(seed.x*21.-10.5+sin(phase)*.34,mod(seed.y*6.+clock*(.11+seed.x*.22),6.),seed.z*8.-6.5);
          p.xy+=v*(.016+.046*seed.w);
          tint=vec4(1.,.78,.45,.46+.44*sin(phase*3.));
        #endif
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      varying vec4 tint;
      varying vec2 v;
      void main(){
        gl_FragColor=tint;
        #if STAGE==1
          gl_FragColor.a*=1.-abs(v.y);
        #elif STAGE==2
          gl_FragColor.a*=exp(-4.*length(v));
        #endif
      }`
  })
  const particles=new T.Mesh(geom,material)
  particles.frustumCulled=false;particles.renderOrder=3
  root.add(particles)
}

function starfall({root,noise,animate,box,quad,pole,beam,halo,r,low}){
  const stone=0x9585ae, ivory=0xeaddd7, gold=0xffbb50, bronze=0x8f543d, violet=0x322443
  const floating=batch(root,2)
  function island(x,y,z,size,temple=false){
    const {quad,pole,box}=floating
    const n=temple?21:7, ring=[]
    for(let i=0;i<n;i++){
      const t=i*turn/n,w=size*(.8+.31*r())
      ring.push([x+cos(t)*w,y-.067*r(),z+sin(t)*w*.76])
    }
    for(let i=0;i<n;i++){
      const a=ring[i],b=ring[(i+1)%n]
      const pt=(p,h,k)=>[x+(p[0]-x)*k,y-size*h,z+(p[2]-z)*k]
      const al=pt(a,.39,.87),bl=pt(b,.39,.87)
      const tip=[x+size*.15,y-size*1.41,z]
      const color=shade(violet,.35+r()*.81)
      quad(a,b,bl,al,mix(color,stone,.07))
      quad(al,bl,tip,tip,color)
      quad(a,b,[x,y,z],[x,y,z],stone)
      const shift=size*r()*.32
      const v=pt(a,.05,.83)
      pole(v[0],y-.61*size-shift,v[2],.008*size,.61*size+shift,color,.19*size,5)
    }
    if(temple){
      for(let j=0;j<39;j++){
        const u=(r()-.5)*size*1.6,b=y-size*(.03+r()*.38)
        pole(x+u,b-size*.62,z+size*.43,.006,.63*size,shade(violet,.73+r()),(.04+r()*.095)*size,4)
      }
      box(x,y,z,size*1.41,.142*size,.76*size,stone)
      box(x,y+.091*size,z,1.28*size,.076*size,.69*size,bronze)
      for(let j=-2;j<=2;j++){
        const u=x+j*.26*size,b=y+.13*size,h=size*(j===-2?.38:.79)
        pole(u,b,z,.066*size,h,ivory,.049*size,7)
        box(u,b+h,z,.138*size,.083*size,.138*size,gold)
      }
      box(x+.13*size,y+.99*size,z,1.16*size,.105*size,.47*size,stone)
      box(x+.13*size,y+1.07*size,z,1.19*size,.035*size,.52*size,gold)
    }
  }
  island(6.82,1.08,-14,1.84,true)
  island(-4.15,.54,-14.4,1.29,true)
  island(-10.7,4.19,-17,2.37,true)
  island(12.6,2.31,-16,2.9,true)
  for(let i=0;i<(low?25:63);i++){
    const x=r()*27-13.5
    island(x,r()*8-2.4,-8-r()*12,.048+.27*r()**3)
  }
  const islands=floating.finish()
  distress(islands,2,noise)
  animate.push(t=>{islands.position.y=.173*sin(.762*t)})

  // Ruined fluted marble colonnade. Each broken shaft has an irregular crown.
  function column(x,y,z,s,height,broken){
    const n=low?12:20
    box(x,y+.13*s,z,1.155*s,.26*s,1.155*s,stone)
    box(x,y+.281*s,z,1.056*s,.07*s,1.056*s,ivory)
    for(const [h,w,b,col] of [[.31,.59,.076,bronze],[.386,.562,.045,gold],[.431,.479,.126,stone],[.557,.496,.059,ivory],[.616,.435,.067,gold]])
      pole(x,y+h*s,z,w*s,b*s,col,w*s,12)
    const bottom=y+.68*s,top=y+height*s
    const points=[]
    for(let i=0;i<n;i++){
      const a=i*turn/n, h=top-(broken?s*(.22+.19*cos(a)+r()*.2):0)
      const pt=(w,v)=>[x+cos(a)*s*w,v,z+sin(a)*s*w]
      points.push([pt(.413,bottom),pt(.336,h)])
    }
    for(let i=0;i<n;i++){
      const [a,b]=points[i],[c,d]=points[(i+1)%n]
      const col=mix(0x281950,ivory,.12+.65*((1-Math.sign(x)*cos(i*turn/n))*.5)**3)
      quad(a,b,d,c,col)
      beam(a,b,s*.033,shade(col,1.18),s*.029,4)
      quad(b,d,[x,top-.06*s,z],[x,top-.06*s,z],stone)
    }
    for(let j=1;j<height-1;j++){
      const w=s*(.444-.076*(j-.68)/(height-.68))
      pole(x,y+j*s,z,w,.014*s,0x625175,w,16)
    }
    if(broken)return
    for(const [u,w,h,col] of [[0,.4,.043,gold],[.038,.44,.096,bronze],[.13,.49,.057,gold],[.187,.55,.1,stone],[.287,.602,.12,ivory]])
      pole(x,top+u*s,z,w*s,h*s,col,w*s,16)
    box(x,top+.47*s,z,s*1.23,.133*s,1.23*s,gold)
    box(x,top+.603*s,z,s*1.36,.156*s,1.36*s,stone)
  }
  for(const d of sides){
    column(4.84*d,-.13,-4.04,.88,d===1?4.36:5.1,false)
    column(6.43*d,-.1,-4.89,1.03,d===1?2.72:3.23,true)
    column(8.71*d,-.13,-5.55,1.08,4.6,false)
    column(3.39*d,-.1,-5.46,.64,d===1?1.73:2.57,true)
    column(11.22*d,-.6,-7.7,1.17,2.8,true)
    for(const x of [3.39,4.84,6.43,8.71,11.22])
      box(x*d,-.44,-4.97,1.35,.74,3.76,violet)
    box(d*5.93,1.22,-6.24,.63,3.04,.56,stone)
    box(d*5.93,2.67,-6.24,.79,.081,.67,gold)
    // Gilded blocks of an incomplete vault.
    for(let i=0;i<(d===1?10:6);i++){
      const theta=i*.087
      const pt=(a,k,z)=>[d*k*cos(a),2.72+k*sin(a),z]
      const a=theta+.003,b=theta+.084
      for(const [inner,outer,col] of [[5.6,5.65,gold],[5.65,5.71,bronze],[5.71,6.13,stone],[6.13,6.19,gold],[6.19,6.27,ivory]]){
        quad(pt(a,inner,-6),pt(b,inner,-6),pt(b,outer,-6),pt(a,outer,-6),shade(col,.72+r()*.26))
      }
      quad(pt(a,5.6,-6),pt(b,5.6,-6),pt(b,5.6,-6.55),pt(a,5.6,-6.55),violet)
    }
    const x=3.42*d
    const top=d===1?1.42:1.91
    pole(x,top,-5.46,.097,.194,gold,.001,6)
    pole(x,top-.194,-5.46,.001,.194,bronze,.097,6)
    halo(x,top,-5.27,1.34,1.38,0xff9225)
    halo(x,top,-5.27,.91,.066,0xffcc75)
    for(let j=0;j<27;j++){
      const x=d*(2.2+r()*8),v=r()**2*.22
      pole(x,0,-2.73+r()*.41,.26*r(),v,stone,.019,5)
    }
  }

  // An orrery suspended above the chasm, its two intersecting orbits turning slowly.
  const device=batch(root,2)
  const cx=3.32,cy=4.22,cz=-9.67
  function orbit(w,t,tilt,col,width){
    const pt=a=>{
      const u=cos(a)*w,v=sin(a)*w
      return [cos(t)*u-sin(t)*v*tilt,sin(t)*u+cos(t)*v*tilt,v*Math.sqrt(1-tilt*tilt)]
    }
    for(let i=0;i<84;i++){
      const a=i*turn/84,b=(i+1)*turn/84
      device.beam(pt(a),pt(b),width,col,width,4)
      if(tilt===1&&i%3===0){
        const p=pt(a),q=V(...p).multiplyScalar(i%7===0?1.19:1.07).toArray()
        device.beam(p,q,.023,gold,.004,4)
      }
    }
  }
  orbit(1.08,0,1,gold,.019)
  orbit(.97,0,1,bronze,.027)
  orbit(1.3,1.24,.38,gold,.018)
  orbit(1.21,-.33,.48,ivory,.011)
  device.pole(0,-.4,0,.001,.4,bronze,.18,6)
  device.pole(0,0,0,.18,.4,gold,.001,6)
  const dial=device.finish()
  dial.position.set(cx,cy,cz)
  animate.push(t=>{dial.rotation.z=t*.137;dial.rotation.y=.38*sin(t*.28)})
  halo(cx,cy,cz+.4,1.8,1.8,0xd17d2a)
  halo(cx,cy,cz+.4,.77,.83,0xffe685)
  halo(cx,cy,cz+.4,2.6,.045,0xcf9745)

  for(let j=-12;j<=12;j++){
    const x=j*.918
    box(x,.051,-2.89,.904,.108,.48,stone)
    box(x,.129,-2.89,.904,.038,.49,gold)
    if(j%3===0){
      box(x,.209,-2.89,.31,.144,.34,bronze)
      pole(x,.276,-2.89,.17,.23,ivory,.001,5)
      halo(x,.456,-2.71,.97,.98,0xffb238)
    }
  }
}

// Material detail for the static sets, projected in local space so the islands can drift.
function distress(mesh,stage,noise){
  const m=mesh.material
  m.customProgramCacheKey=()=> 'rift-set-'+stage
  m.onBeforeCompile=shader=>{
    shader.uniforms.patina={value:noise}
    shader.vertexShader='varying vec3 place;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      place=position;`)
    shader.fragmentShader=`
      #define STAGE ${stage}
      varying vec3 place;
      uniform sampler2D patina;
    `+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec2 coord=place.xy+place.z*vec2(.51,.77);
      vec3 a=texture2D(patina,coord*.31).rgb;
      vec3 b=texture2D(patina,coord*vec2(1.31,.32)).rgb;
      vec3 n=normalize(cross(dFdx(place),dFdy(place)));
      float rim=pow(1.-abs(n.z),2.);
      float fade=smoothstep(-.55,2.2,place.y);
      float hot=smoothstep(.54,.99,max(outgoingLight.r,outgoingLight.b));
      #if STAGE==0
        float wear=.66+.57*(b.g-.5)+.43*(a.r-.5)+.39*(b.b-.5);
        outgoingLight*=mix(clamp(wear,.22,1.)*(.71+fade*.62),1.,hot);
        outgoingLight+=vec3(.138,.035,.004)*rim*fade*(.35+a.b);
        outgoingLight+=vec3(.109,.027,.008)*smoothstep(5.,15.,-place.z)*(.72-.69*fade);
      #elif STAGE==1
        vec3 spill=mix(vec3(0.,.57,.95),vec3(.81,.003,.31),step(0.,place.x));
        float reach=exp(-abs(abs(place.x)-4.5)-abs(place.y-2.6)*.42);
        outgoingLight+=spill*(rim*.13+.051)*reach*(.8+.39*b.g);
        outgoingLight+=vec3(.012,.02,.071)*smoothstep(4.,12.,-place.z)*(.7+.6*a.r);
      #else
        float veins=abs(a.r-.49+.12*(b.r-.5)+.04*(b.g-.5));
        vec3 light=mix(vec3(.24,.14,.35),vec3(.86,.65,.93),fade);
        light+=vec3(.94,.62,.33)*max(0.,dot(n,normalize(vec3(-.8,.6,-.18))));
        light*=clamp(.72+.43*a.g+.45*(b.g-.52)-.34*exp(-veins*93.),.27,1.36);
        outgoingLight*=mix(light,vec3(1.,.79,.53),hot*.56);
        outgoingLight+=vec3(.32,.11,.61)*rim*(.24+.64*b.g);
        outgoingLight+=vec3(.14,.052,.21)*smoothstep(4.,16.,-place.z)*(.87-.54*fade);
      #endif
      #include <opaque_fragment>`)
  }
}
