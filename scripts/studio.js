import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { fighters } from '../src/catalog.js'
import { createFighter } from '../src/actors/models.js'
import { poseFighter } from '../src/actors/motion.js'
import { createArena } from '../src/world/arenas.js'

const renderer = new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true})
document.body.appendChild(renderer.domElement)
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.shadowMap.enabled=true
renderer.shadowMap.type=THREE.PCFShadowMap
const room = new RoomEnvironment()
const pmrem = new THREE.PMREMGenerator(renderer)
const environment = pmrem.fromScene(room,.035).texture
room.dispose()
pmrem.dispose()

function light(scene, color, intensity, x, y, z, shadow=false) {
  const beam = new THREE.DirectionalLight(color,intensity)
  beam.target.position.set(0,1.6,0)
  beam.position.set(x,1.6+y,z)
  beam.castShadow=shadow
  if(shadow){
    beam.shadow.mapSize.set(2048,2048)
    Object.assign(beam.shadow.camera,{left:-1.3,right:1.3,bottom:-1.3,top:1.3,near:.1,far:12})
    beam.shadow.bias=-.00012
    beam.shadow.normalBias=.0014
    beam.shadow.radius=3
  }
  scene.add(beam,beam.target)
}
function fighterView(scene, id, small) {
  renderer.setSize(small?512:1700,small?512:1700)
  const actor=createFighter(id)
  scene.add(actor.root)
  poseFighter(actor,{id,action:'select',progress:.5,hp:100,energy:0,x:0,y:0,facing:1},.13,.016)
  actor.root.traverse(obj=>{
    if(obj.isMesh){
      obj.castShadow=!(obj.material.transparent && obj.material.opacity<.5)
      obj.receiveShadow=true
    }
  })
  const head=actor.joints.head.getWorldPosition(new THREE.Vector3())
  const center=head.clone()
  const span=small?.65:1.45
  center.y+=small?.12:-.19
  center.x+=small?.04:-.035
  const camera=new THREE.PerspectiveCamera(24,1,.1,25)
  camera.position.copy(center)
  camera.position.z+=span/(2*Math.tan(Math.PI/15))
  camera.position.y-=.16
  camera.lookAt(center)
  const tint=new THREE.Color(fighters[id].color)
  scene.environmentIntensity=.48
  renderer.toneMappingExposure=1.15
  light(scene,0xfff3dc,3.6, 3,4,2,true)
  light(scene,tint,8,-3,1.7,-1.6)
  light(scene,0xd6edff,5,1,2,-3)
  light(scene,0x748bce,.85,-2,.7,3)
  light(scene,tint,1.1,1,-2,1)
  renderer.render(scene,camera)
  actor.dispose()
  for(const obj of scene.children) obj.shadow?.dispose()
}

window.renderAsset = async (id,small)=>{
  const scene = new THREE.Scene()
  scene.environment=environment
  if(typeof id==='number') {
    renderer.setSize(1920,1080)
    renderer.toneMappingExposure=1.1
    const camera=new THREE.PerspectiveCamera(36,16/9,.06,300)
    camera.position.set(0,1.48,6.7)
    camera.lookAt(0,1.35,0)
    const arena=createArena(scene,id,'high')
    await arena.ready
    arena.update(1,.016)
    renderer.render(scene,camera)
    arena.dispose()
  } else fighterView(scene,id,small)
  return renderer.domElement.toDataURL()
}
