// Reuse the same 3D rig, matrices and effects on browsers with no hardware WebGL.
// Only the distant arena uses a pre-rendered plate on this path.
import { Matrix4, Vector3 } from 'three'
import wasmUrl from './raster.wasm?url'
import { stageArt } from '../catalog.js'

let compiled
async function compile() {
  const response=await fetch(wasmUrl)
  return WebAssembly.compile(await response.arrayBuffer())
}

export async function createSoftware(canvas,stage) {
  const back=new Image()
  back.src=stageArt(stage)
  compiled ??= compile()
  const [module]=await Promise.all([compiled,back.decode()])
  const {exports:wasm}=await WebAssembly.instantiate(module)
  const mem=wasm.memory.buffer
  // Two 1.5 MP buffers, streaming effects, 36k transformed vertices and
  // immutable geometry. All pointers passed to the kernel are byte offsets.
  const rgba=65536, depth=rgba+6000000, tmp=depth+6000000
  const stream=tmp+36000*36, matrix=stream+36000*40
  const floats=new Float32Array(mem)
  const indices=new Uint32Array(mem)
  const meshes=new Map()
  let top=matrix+64
  const layer=document.createElement('div')
  layer.className='cpu-stage'
  const surface=document.createElement('canvas')
  const ctx=surface.getContext('2d',{alpha:true})
  let pixels, width, height
  const shadows=[document.createElement('i'),document.createElement('i')]
  layer.append(back,...shadows,surface)
  canvas.after(layer)
  canvas.style.visibility='hidden'
  const mv=new Matrix4(),pos=new Vector3()
  const info={render:{calls:0,triangles:0},memory:{textures:1,geometries:0}}
  function install(obj) {
    const {attributes:{position,color,normal},index}=obj.geometry
    const count=position.count
    const data=top
    const start=top+count*36
    top=start+index.count*4
    if(top>mem.byteLength||count>36000) throw new RangeError('Software mesh budget exceeded')
    indices.set(index.array,start/4)
    let i=data/4
    for(let j=0;j<count;j++){
      floats[i++]=position.getX(j)
      floats[i++]=position.getY(j)
      floats[i++]=position.getZ(j)
      floats[i++]=color?.getX(j)??0
      floats[i++]=color?.getY(j)??0
      floats[i++]=color?.getZ(j)??0
      floats[i++]=normal?.getX(j)??0
      floats[i++]=normal?.getY(j)??0
      floats[i++]=normal?.getZ(j)??0
    }
    const metal=normal?(obj.material.roughness>.5?.15:1):-1
    const shape={data,count,start,n:index.count,metal}
    meshes.set(obj,shape)
    return shape
  }
  function setSize(w,h) {
    if(w*h>1500000) throw new RangeError('Software framebuffer budget exceeded')
    width=surface.width=w; height=surface.height=h
    pixels=new ImageData(new Uint8ClampedArray(mem,rgba,w*h*4),w,h)
  }
  // World-space weather crosses the fight plane. The depth test hides
  // distant particles behind armor and allows foreground sparks to pass.
  const rain=stage===1
  const rgb=[[1,.21,.04],[.42,.71,1],[1,.66,.25],[1,.29,.045]][stage]
  const flakes=Array.from({length:rain?164:83},()=>[
    Math.random()*18-9,Math.random()*6,Math.random()*7-5,Math.random()
  ])
  function weather(camera,focal,time) {
    floats.set(camera.matrixWorldInverse.elements,matrix/4)
    let start=stream/4
    function emit(x,y,z,a){
      floats[start++]=x;floats[start++]=y;floats[start++]=z
      floats[start++]=rgb[0];floats[start++]=rgb[1];floats[start++]=rgb[2]
      floats[start++]=a;floats[start++]=0;floats[start++]=0;floats[start++]=0
    }
    for (const [base,seed,z,w] of flakes){
      const t=time*(.7+w)
      const drift=rain?0:Math.sin(t+seed)*.34
      const x=base+drift
      const v=(seed+time*(rain?6+w:.19+w*.32))%6
      const y=stage<2?5-v:v-1
      const size=rain?.009:.008+.012*w
      const alpha=rain?.28:.34+.32*Math.sin(seed*3+t*3)
      emit(x-size,y,z,alpha)
      emit(x+size,y,z,alpha)
      emit(x+(rain?.055:drift*.1),y+(rain?.29:.05),z,.04)
    }
    wasm.mesh(matrix,stream,flakes.length*3,0,flakes.length*3,tmp,focal,0,true)
    info.render.calls++
    info.render.triangles+=flakes.length
  }
  function render(scene,camera) {
    scene.updateMatrixWorld()
    camera.updateMatrixWorld()
    const focal=camera.projectionMatrix.elements[5]*height*.5
    const ground=pos.set(0,0,0).project(camera).y
    const scale=1.13+Math.max(0,7-camera.position.z)*.037
    // Frame the floor behind the foot centers even as a narrow viewport
    // pulls the camera away. A static plate has its floor at about 70%.
    const groundY=.5-ground*.5
    const plateHeight=Math.min(1,groundY/(.55+.21*scale))
    const widthScale=Math.max(1,(16/9)*plateHeight/camera.aspect)
    back.style.transform='translate('+((1-widthScale*scale)*50-camera.position.x*1.3)+'%,'+((1-scale)*50*plateHeight)+'%) scale('+scale*widthScale+','+scale*plateHeight+')'
    let shadow=0
    info.render.calls=info.render.triangles=0
    wasm.clear(width,height,rgba,depth)
    function draw(obj){
      if(!obj.isMesh) return
      if(obj.material.map){
        const point=pos.setFromMatrixPosition(obj.matrixWorld).project(camera)
        const node=shadows[shadow++]
        node.style.left=(point.x*.5+.5)*100+'%'
        node.style.top=(.5-point.y*.5)*100+'%'
        node.style.width=195*focal/camera.position.z/width+'%'
        node.style.opacity=obj.material.opacity
        return
      }
      mv.multiplyMatrices(camera.matrixWorldInverse,obj.matrixWorld)
      floats.set(mv.elements,matrix/4)
      if(obj.geometry.attributes.tint){
        const count=obj.geometry.drawRange.count
        const values=obj.geometry.attributes.position.data.array
        floats.set(values.subarray(0,count*10),stream/4)
        wasm.mesh(matrix,stream,count,0,count,tmp,focal,0,true)
        info.render.triangles+=count/3
      }else{
        const {data,count,start,n,metal}=meshes.get(obj)??install(obj)
        wasm.mesh(matrix,data,count,start,n,tmp,focal,metal,false)
        info.render.triangles+=n/3
      }
      info.render.calls++
    }
    scene.traverseVisible(draw)
    weather(camera,focal,scene.userData.elapsed)
    info.memory.geometries=meshes.size
    ctx.putImageData(pixels,0,0)
  }
  function dispose() {
    layer.remove()
    canvas.style.visibility=''
    meshes.clear()
  }
  return {setSize,render,dispose,info}
}
