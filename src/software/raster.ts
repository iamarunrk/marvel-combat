// CPU fallback, AssemblyScript. The caller reserves frame, depth, mesh and
// scratch buffers in one WebAssembly memory and never grows it during a match.
let width:i32, height:i32, frame:usize, depth:usize
export function clear(w:i32,h:i32,rgba:usize,z:usize):void {
  width=w; height=h; frame=rgba; depth=z
  memory.fill(frame,0,w*h*4)
  memory.fill(depth,0,w*h*4)
}

// Finite scene data allows ordered comparisons without NaN propagation.
@inline function smaller(a:f32,b:f32):f32 { return select<f32>(a,b,a<b) }
@inline function larger(a:f32,b:f32):f32 { return select<f32>(a,b,a>b) }
@inline function channel(v:f32):u32 {
  return u32(min(255,i32(v)))
}
@inline function rgb(r:f32,g:f32,b:f32):u32 {
  return 0xff000000 | channel(r) | channel(g)<<8 | channel(b)<<16
}
@inline function tone(c:f32):f32 {
  return smaller(255,Mathf.sqrt(c/(c+.7))*330)
}

// Each local vertex includes position, linear RGB and a surface normal.
// Column-major model-view and perspective are equivalent to the WebGL camera.
export function mesh(m:usize, data:usize, count:i32, indices:usize, n:i32, tmp:usize,
                     focal:f32, metal:f32, effects:bool):void {
  const xx=load<f32>(m), xy=load<f32>(m,4), xz=load<f32>(m,8)
  const yx=load<f32>(m,16), yy=load<f32>(m,20), yz=load<f32>(m,24)
  const zx=load<f32>(m,32), zy=load<f32>(m,36), zz=load<f32>(m,40)
  const dx=load<f32>(m,48), dy=load<f32>(m,52), dz=load<f32>(m,56)
  for(let i=0;i<count;i++){
    const q=data+i*(effects?40:36), p=tmp+i*36
    const x=load<f32>(q), y=load<f32>(q,4), z=load<f32>(q,8)
    const iz:f32=-1/(xz*x+yz*y+zz*z+dz)
    store<f32>(p,(xx*x+yx*y+zx*z+dx)*focal*iz+f32(width)*.5)
    store<f32>(p,f32(height)*.5-(xy*x+yy*y+zy*z+dy)*focal*iz,4)
    store<f32>(p,iz,8)
    const r=load<f32>(q,12), g=load<f32>(q,16), b=load<f32>(q,20)
    if(effects){
      const strength=load<f32>(q,24)*255
      store<f32>(p,Mathf.sqrt(r)*strength,12)
      store<f32>(p,Mathf.sqrt(g)*strength,16)
      store<f32>(p,Mathf.sqrt(b)*strength,20)
      store<f32>(p,load<f32>(q,28),24)
      store<f32>(p,load<f32>(q,32),28)
      store<f32>(p,load<f32>(q,36),32)
    }else{
      const a=load<f32>(q,24), c=load<f32>(q,28), d=load<f32>(q,32)
      const nx=xx*a+yx*c+zx*d, ny=xy*a+yy*c+zy*d, nz=xz*a+yz*c+zz*d
      // Two-sided armor. A warm key, blue rim and narrow reflected light strip.
      const side:f32=nz<0?-1:1
      const key=larger(0,(ny*.81+nx*.46+nz*.36)*side)
      const rim=larger(0,(-nx*.91+ny*.35-nz*.17)*side)
      let spec=larger(0,(ny*.47+nx*.31+nz*.827)*side)
      spec*=spec;spec*=spec;spec*=spec;spec*=spec
      let edge:f32=1-smaller(1,Mathf.abs(nz))
      edge*=edge; edge*=edge
      const shine:f32=metal*(.48*spec*spec+.085*edge)
      const light:f32=metal<0?3:.39+key*.93+rim*.56
      store<f32>(p,tone(r*light+shine),12)
      store<f32>(p,tone(g*light+shine+rim*rim*.02),16)
      store<f32>(p,tone(b*light+shine+rim*rim*.09),20)
    }
  }
  // Inline separate loops so indexed triangles never run the FX path.
  if(effects){
    for(let i=0;i<n;i+=3){
      const a=tmp+i*36
      raster(a,a+36,a+72,true)
    }
    return
  }
  for(let i=0;i<n;i+=3){
    const t=indices+i*4
    const a=tmp+load<i32>(t)*36
    const b=tmp+load<i32>(t,4)*36
    const c=tmp+load<i32>(t,8)*36
    raster(a,b,c,false)
  }
}
@inline function lerp3(a:usize,b:usize,c:usize,u:f32,v:f32,w:f32):f32 {
  return load<f32>(a)*u+load<f32>(b)*v+load<f32>(c)*w
}
@inline function raster(a:usize,b:usize,c:usize,fx:bool):void {
  const ax=load<f32>(a), ay=load<f32>(a,4), bx=load<f32>(b), by=load<f32>(b,4), cx=load<f32>(c), cy=load<f32>(c,4)
  const det=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy)
  if(Mathf.abs(det)<.12) return
  const x0=max(0,i32(Mathf.ceil(smaller(ax,smaller(bx,cx))))), x1=min(width-1,i32(larger(ax,larger(bx,cx))))
  const y0=max(0,i32(Mathf.ceil(smaller(ay,smaller(by,cy))))), y1=min(height-1,i32(larger(ay,larger(by,cy))))
  if(x0>x1 || y0>y1) return
  const ux=(by-cy)/det, vx=(cy-ay)/det
  const uy=(cx-bx)/det, vy=(ax-cx)/det
  const u0=ux*(f32(x0)-cx), v0=vx*(f32(x0)-cx)
  // Only glow quads have nonzero disc coordinates. Most streaks and sparks
  // are also purely additive, with no occluding coverage to interpolate.
  const radial=fx && (load<f32>(a,28)!=0 || load<f32>(b,28)!=0 || load<f32>(c,28)!=0 ||
                      load<f32>(a,32)!=0 || load<f32>(b,32)!=0 || load<f32>(c,32)!=0)
  const mask=fx && (load<f32>(a,24)!=0 || load<f32>(b,24)!=0 || load<f32>(c,24)!=0)
  const za=load<f32>(a,8), zb=load<f32>(b,8), zc=load<f32>(c,8)
  for(let y=y0;y<=y1;y++){
    let u=u0+uy*(f32(y)-cy)
    let v=v0+vy*(f32(y)-cy)
    let off=(y*width+x0)*4
    const end=off+((x1-x0+1)<<2)
    for(;off<end;u+=ux,v+=vx,off+=4){
      const w:f32=1-u-v
      if(u<0||v<0||w<0) continue
      const iz=za*u+zb*v+zc*w
      if(iz<=load<f32>(depth+off)) continue
      let k:f32=1, cover:f32=0, prev:u32=0
      if(fx){
        prev=load<u32>(frame+off)
        if(radial){
          const s=lerp3(a+28,b+28,c+28,u,v,w), t=lerp3(a+32,b+32,c+32,u,v,w)
          const falloff=larger(0,1-Mathf.sqrt(s*s+t*t))
          k=falloff*falloff*falloff
          // Preserve the original rounding of partially transparent pixels.
          if(k==0 && (prev==0 || prev>=0xff000000)) continue
        }
        if(mask) cover=lerp3(a+24,b+24,c+24,u,v,w)*k
      }
      let r=lerp3(a+12,b+12,c+12,u,v,w)
      let g=lerp3(a+16,b+16,c+16,u,v,w)
      let blue=lerp3(a+20,b+20,c+20,u,v,w)
      if(fx){
        let base:f32=0
        if(prev==0){
          r*=k;g*=k;blue*=k
        }else{
          base=f32(i32(prev>>24))/255*(1-cover)
          r=r*k+f32(i32(prev&255))*base
          g=g*k+f32(i32((prev>>8)&255))*base
          blue=blue*k+f32(i32((prev>>16)&255))*base
        }
        const peak=larger(r,larger(g,blue))
        // Linear colors, intensities and coverage are nonnegative. When
        // alpha saturates there is no need to divide RGB back by alpha.
        if(base+cover>=1 || peak>=255){
          store<u32>(frame+off,rgb(r,g,blue))
          continue
        }
        const alpha=larger(base+cover,peak/255)
        if(alpha<.003) continue
        // Here peak <= 255*alpha, so each normalized channel fits a byte.
        store<u32>(frame+off,i32(r/alpha) | i32(g/alpha)<<8 | i32(blue/alpha)<<16 | i32(alpha*255)<<24)
      }else{
        store<f32>(depth+off,iz)
        // Opaque vertex tones are in [0,255] and the three weights are
        // nonnegative and sum to one. Float rounding cannot reach 256.
        store<u32>(frame+off,0xff000000 | i32(r) | (i32(g)<<8) | (i32(blue)<<16))
      }
    }
  }
}
