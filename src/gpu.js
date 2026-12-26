import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { createArena } from './world/arenas.js'

// Loaded only for hardware rendering or when High is explicitly requested.
export function createGPU(canvas, context, emulated) {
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
  return {renderer,env,software:false,emulated,createArena}
}

