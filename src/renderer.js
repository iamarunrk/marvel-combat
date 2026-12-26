import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { createFighter } from './actors/models.js'
import { poseFighter } from './actors/motion.js'
import { createFX } from './actors/fx.js'
import { createArena } from './world/arenas.js'
import { fighters } from './catalog.js'

const clamp=THREE.MathUtils.clamp
const fov=34
const tanHalf=Math.tan(fov*Math.PI/360)
let engine

function init(canvas,force) {
  const context=canvas.getContext('webgl2',{antialias:true,alpha:false,powerPreference:'high-performance'})
  if (!context) return {software:true}
  const debug=context.getExtension('WEBGL_debug_renderer_info')
  const software=debug && /SwiftShader|llvmpipe|Software/i.test(context.getParameter(debug.UNMASKED_RENDERER_WEBGL))
  if(software && !force) return {software:true}
  const renderer = new THREE.WebGLRenderer({canvas,context})
  renderer.toneMapping=THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure=1.1
  renderer.outputColorSpace=THREE.SRGBColorSpace
  renderer.shadowMap.type=THREE.PCFShadowMap
  const room=new RoomEnvironment()
  const pmrem=new THREE.PMREMGenerator(renderer)
  const env=pmrem.fromScene(room,.04)
  pmrem.dispose()
  room.dispose()
  return {renderer,env,software:false,emulated:software}
}

function contactShadow() {
  const image=document.createElement('canvas')
  image.width=image.height=128
  const pen=image.getContext('2d')
  const grad=pen.createRadialGradient(64,64,0,64,64,64)
  for (const [at,alpha] of [[0,.94],[.44,.68],[.78,.21],[1,0]]) grad.addColorStop(at,'rgba(0,0,0,'+alpha+')')
  pen.fillStyle=grad; pen.fillRect(0,0,128,128)
  const mat=new THREE.MeshBasicMaterial({transparent:true,depthWrite:false,map:new THREE.CanvasTexture(image),toneMapped:false})
  const plane=new THREE.Mesh(new THREE.PlaneGeometry(1.95,.92),mat)
  plane.rotation.x=-Math.PI/2
  plane.position.y=.012
  return plane
}

export async function createWorld(canvas, match, stage, options) {
  const force=options.quality==='high'
  if(!engine || (engine.software && force)) engine=init(canvas,force)
  const {env}=engine
  const software=engine.software || (engine.emulated && !force)
  const renderer=software
    ? await (await import('./software/index.js')).createSoftware(canvas,stage)
    : engine.renderer
  const auto=options.quality==='auto'
  const low=software || options.quality==='low' || (auto && navigator.hardwareConcurrency<=4)
  const maxRatio=low ? 1 : options.quality==='high' ? 2 : 1.5
  const pixels=(low ? (software ? 1.25 : .95) : auto?2.25:4.2)*1e6
  let scale=1, pixelRatio=0, width=0, height=0
  const scene=new THREE.Scene()
  scene.background=new THREE.Color(0x10111b)
  scene.environment=env?.texture ?? null
  scene.environmentIntensity=.68
  if(!software) renderer.shadowMap.enabled=!low
  const camera=new THREE.PerspectiveCamera(fov,1,.07,300)
  const arena=software?null:createArena(scene,stage,low?'low':'high')
  const actors=match.players.map(({id},i)=>{
    const actor=createFighter(id,low)
    // Give the second fighter a distinct palette in mirror matches.
    if(i===1 && match.players[0].id===id) {
      const tint=new THREE.Color()
      actor.root.traverse(obj=>{
        if(!obj.isMesh) return
        const colors=obj.geometry.attributes.color
        for(let j=0;j<colors.count;j++){
          tint.fromBufferAttribute(colors,j).offsetHSL(.45,.06,0)
          colors.setXYZ(j,tint.r,tint.g,tint.b)
        }
      })
    }
    // A narrow rim keeps dark silhouettes legible against the background.
    if(!software) actor.root.traverse(obj=>{
      if(!obj.material?.isMeshStandardMaterial) return
      obj.material.onBeforeCompile=shader=>{
        shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>', `
          float rim = 1.0 - abs(dot(normal,normalize(vViewPosition)));
          outgoingLight += vec3(.12,.18,.27) * pow(clamp(rim,0.,1.),3.);
          #include <opaque_fragment>
        `)
      }
    })
    actor.contact=contactShadow()
    scene.add(actor.root,actor.contact)
    return actor
  })
  const fx=createFX(scene)
  const flash=new THREE.PointLight(0xffffff,0,4.6,2)
  scene.add(flash)
  let t=0,shake=0,zoom=0,center=0,distance=0,aim=1.24,frames=0,perfTime=0,ignore=20
  const recoil=new THREE.Vector2()
  const noise=()=>Math.random()*2-1

  function resize() {
    width=canvas.clientWidth||window.innerWidth
    height=canvas.clientHeight||window.innerHeight
    pixelRatio=Math.min(devicePixelRatio,maxRatio, Math.sqrt(pixels/(width*height)))*scale
    renderer.setSize(Math.max(1,Math.round(width*pixelRatio)),Math.max(1,Math.round(height*pixelRatio)),false)
    camera.aspect=width/height
    camera.updateProjectionMatrix()
  }
  function adapt(delta) {
    if(!auto || ignore-->0 || delta>.5) return
    frames++
    perfTime+=delta
    if(perfTime<1.6) return
    const fps=frames/perfTime
    const target=clamp(scale+(fps<(software?32:46)?-.1:fps>57?.05:0),software?.75:.55,1)
    if(Math.abs(scale-target)>.005){
      scale=target
      resize()
      ignore=10
    }
    frames=perfTime=0
  }
  function eventImpact(ev,state) {
    if(ev.type==='hit' || ev.type==='block' || ev.type==='super'){
      const power=ev.type==='block'?.38:ev.type==='super'?1.6:ev.move==='light'?.67:1
      flash.position.set(ev.x,Math.max(.35,ev.y),.7)
      flash.color.set(ev.type==='block'?0x99ccff:ev.type==='super'?fighters[state.players[ev.player].id].color:0xffb767)
      flash.intensity=2.6*power
      shake=.065*power
      zoom=ev.type==='super'?.11:.028*power
    }
    if(ev.type==='ko'){ shake=.12; zoom=.15 }
  }
  function frame(state,events,delta,initial=false) {
    if(width!==canvas.clientWidth||height!==canvas.clientHeight) resize()
    if(!initial) adapt(delta)
    const dt=Math.min(.09,delta)
    t+=dt
    scene.userData.elapsed=t
    for(const e of events) eventImpact(e,state)
    arena?.update(t,dt)
    const [a,b]=state.players
    const air=Math.max(a.y,b.y)
    const requiredWidth=Math.abs(a.x-b.x)+2.95
    const requiredHeight=3.5 + air*.72
    const desired=Math.max(requiredHeight,requiredWidth/camera.aspect)/(2*tanHalf)
    const blend=initial?1:1-Math.exp(-dt*9)
    const horizontal=(a.x+b.x)/2
    center+=(horizontal-center)*blend
    distance+=(desired-distance)*(initial||desired>distance+.4?1:blend)
    aim+=(1.23+air*.42-aim)*blend
    const force=options.motion?shake:0
    recoil.set(noise(),noise()).multiplyScalar(force)
    const camDistance=distance*(1-(options.motion ? zoom : 0))
    camera.position.set(center+recoil.x,aim+.27+recoil.y,camDistance)
    camera.lookAt(center+recoil.x,aim+recoil.y,0)
    camera.far=Math.max(300,camDistance+200)
    actors.forEach((actor,i)=>{
      const fighter=state.players[i]
      poseFighter(actor,fighter,t,dt)
      actor.contact.position.x=fighter.x
      actor.contact.material.opacity=(stage===3?.63:.86)/(1+fighter.y*1.6)
    })
    fx.update(state,events,t,dt)
    renderer.render(scene,camera)
    flash.intensity*=Math.exp(-dt*19)
    shake*=Math.exp(-dt*16)
    zoom*=Math.exp(-dt*8)
  }
  function dispose(){
    fx.dispose()
    arena?.dispose()
    for (const actor of actors) {
      actor.dispose()
      actor.contact.geometry.dispose()
      actor.contact.material.map.dispose()
      actor.contact.material.dispose()
    }
    scene.clear()
    if(software) renderer.dispose()
    else renderer.renderLists.dispose()
  }
  try {
    await arena?.ready
    resize()
    frame(match,[],0,true)

  } catch(error) { dispose(); throw error }
  const projected=new THREE.Vector3()
  function project(i) {
    actors[i].joints.head.getWorldPosition(projected)
    projected.y+=.51
    return projected.project(camera)
  }
  return { frame, dispose, project, stats:()=>({
    ratio:pixelRatio, calls:renderer.info.render.calls, triangles:renderer.info.render.triangles,
    textures:renderer.info.memory.textures, geometries:renderer.info.memory.geometries,
  }) }
}
