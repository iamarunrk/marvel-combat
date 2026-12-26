// Distant atmospheric paintings. Logical image coordinates have their origin at the horizon.
const pi = Math.PI, tau = 2*pi
const clamp = x => Math.min(1,Math.max(0,x))
const mix = (a,b,f) => a+(b-a)*f
const smooth = f => f*f*(3-2*f)
export function seed(n){
  return () => ((n=Math.imul(n,1664525)+1013904223>>>0)/4294967296)
}

// Periodic value noise, also used to pack the floor's weathering maps.
// The permutation table is immutable, and the same for every stage.
let field
export function noiseField(){
  if(field)return field
  const random = seed(102)
  const a=new Float32Array(65536)
  for(let i=0;i<a.length;i++)a[i]=random()
  function n(x,y,mask=255){
    const i=Math.floor(x), j=Math.floor(y), f=smooth(x-i), g=smooth(y-j)
    const l=i&mask,r=(i+1)&mask,u=(j&mask)<<8,d=((j+1)&mask)<<8
    return mix(mix(a[l+u],a[r+u],f),mix(a[l+d],a[r+d],f),g)
  }
  function fb(x,y){
    return n(x,y)*.49+n(x*2,y*2)*.25+n(x*4,y*4)*.13+n(x*8,y*8)*.07+n(x*16,y*16)*.04+n(x*32,y*32)*.02
  }
  return field={n,fb}
}

export function paintSky(stage,low,{n,fb}){
  const r=seed(257), canvas=document.createElement('canvas')
  const w=canvas.width=low?1792:3072, h=canvas.height=w/2, k=w/3072
  const c=canvas.getContext('2d',{alpha:false,willReadFrequently:true})
  c.scale(k,k); c.translate(1536,768)
  function rect(x,y,width,height,col){
    c.fillStyle=col; c.fillRect(x,y,width,height)
  }
  function disk(x,y,radius,col){
    c.beginPath();c.arc(x,y,radius,0,tau);c.fillStyle=col;c.fill()
  }
  function glow(x,y,size,col,stretch=1){
    c.save(); c.translate(x,y);c.scale(1,stretch)
    const g=c.createRadialGradient(0,0,0,0,0,size)
    g.addColorStop(0,col);g.addColorStop(1,'transparent')
    disk(0,0,size,g); c.restore()
  }
  function poly(pts,col){
    c.beginPath()
    for(const [x,y] of pts)c.lineTo(x,y)
    c.fillStyle=col;c.fill()
  }

  // Paint directly into an opaque sRGB canvas. Grain keeps the long gradients dithered.
  const cloud=document.createElement('canvas')
  const scale=low?2:3, W=cloud.width=w/scale,H=cloud.height=h/scale
  const im=c.createImageData(W,H), pixels=im.data
  // Keep both 2D surfaces CPU-backed. Mixing backends forces a GPU round trip
  // when the planet mask is read, or on the first upload of the finished sky.
  const cyanFalloff=new Float64Array(W),pinkFalloff=new Float64Array(W)
  if(stage===1)for(let i=0;i<W;i++){
    const x=(i-W/2)*scale/k
    cyanFalloff[i]=Math.exp(-Math.abs(x+420)*.0018)
    pinkFalloff[i]=Math.exp(-Math.abs(x-470)*.002)
  }
  for(let j=0,p=0;j<H;j++){
    const y=(j-H/2)*scale/k
    const horizon=Math.exp(-Math.abs(y+15)*.0039)
    const light=Math.exp(-Math.abs(y-92)*.004)
    for(let i=0;i<W;i++){
      const x=(i-W/2)*scale/k
      const grain=(r()-.5)*6
      let red,green,blue
      if(stage===0){
        const dist=Math.sqrt(x*x+(y+96)*(y+96))
        const haze=Math.exp(-dist*.00185)
        const clouds=fb(x*.002,y*.007+2*n(x*.001,y*.002))
        const wisps=fb(x*.003+14,y*.024+clouds*1.7)
        const vapor=smooth(clamp((clouds*.7+wisps*.3-.47)*5))
        const tint=wisps*wisps*horizon*42
        red=52+123*horizon+155*haze+tint
        green=19+68*horizon+15*haze+tint
        blue=48+55*horizon-39*haze+tint
        const veil=vapor*(.95-horizon*.57)
        red=mix(red,66+102*haze+76*horizon,veil)
        green=mix(green,19+44*haze+50*horizon,veil)
        blue=mix(blue,48+12*haze+49*horizon,veil)
        const aura=85*Math.exp(-Math.abs(dist-184)/55)
        red+=aura;green+=aura*.26;blue+=aura*.13
      }else if(stage===1){
        const cloud=fb(x*.003,y*.006)
        const band=Math.exp(-Math.abs(y+65+100*(cloud-.5))*.004)
        const cyan=cyanFalloff[i]*band,pink=pinkFalloff[i]*band
        red=10+38*band+101*pink
        green=13+42*band+117*cyan
        blue=42+87*band+56*(cyan+pink)
      }else{
        const v=(y+x*.31)*.004
        const warp=fb(x*.003,v)
        const gas=fb(x*.006+warp*3,v*2+warp*3)
        const band=Math.exp(-Math.abs(v+.48+1.6*(warp-.5))*2.8)
        const neb=(gas*gas*1.7+warp*.23)*band
        const dust=clamp((gas-.56)*5)*band
        red=12+94*light+203*neb
        green=10+43*light+63*neb+74*dust
        blue=38+119*light+245*neb
      }
      pixels[p++]=red+grain;pixels[p++]=green+grain;pixels[p++]=blue+grain;pixels[p++]=255
    }
  }
  cloud.getContext('2d',{willReadFrequently:true}).putImageData(im,0,0)
  c.drawImage(cloud,-1536,-768,3072,1536)
  if(stage===0){
    const fire=c.createLinearGradient(0,-272,0,80)
    fire.addColorStop(0,'#ffe292');fire.addColorStop(.25,'#ff8d33');fire.addColorStop(.57,'#ff331e');fire.addColorStop(1,'#e61531')
    disk(0,-96,184,fire)
    c.globalCompositeOperation='lighter'
    for(let i=0;i<9;i++)glow(211*Math.cos(i*3),-61+i*9,182+i*7,'#ff922615',.021+.006*i)
    c.globalCompositeOperation='source-over'
    // Alternating veils of mountains, scrub and ribbons of cloud.
    for(let s=0;s<6;s++){
      const col=['#d36b62','#b94e50','#9b404b','#6e3043','#45223b','#291830'][s]
      const base=58+s*58
      const ridge=x=>base+360*(fb(x*.0024,54+s*13)-.5)-Math.min(Math.abs(x)*.32,255)+n(x*.06,s)*9
      const a=[]
      for(let x=-1540;x<=1540;x+=2)a.push([x,ridge(x)])
      const g=c.createLinearGradient(0,base-135,0,base+65)
      g.addColorStop(0,col);g.addColorStop(1,s<4?'#fb997a':'#a7505a')
      poly([...a,[1540,768],[-1540,768]],g)
      for(const [x,y] of a){
        const height=(1+s*s*.9)*r()
        if(s>1)poly([[x-height*.32,y+6],[x,y-height],[x+height*.32,y+6]],col)
        const slope=40*(n(x*.016,s)-.5)
        poly([[x,y],[x+3,y],[x+slope*2,y+49*r()]],r()>.5?'#230f300a':'#ffbd7c0b')
      }
      c.globalCompositeOperation='lighter'
      for(let m=0;m<36;m++)glow(r()*3100-1550,base-90+r()*112,140+r()*300,'#ff85581a',.034+r()*.13)
      c.globalCompositeOperation='source-over'
    }
    c.globalCompositeOperation='lighter'
    glow(0,31,560,'#ff491c64',.41)
    for(let i=0;i<43;i++)glow(267*r()-125,36-r()*80,34+r()*171,'#ff714009',.021+r()*.045)
    c.globalCompositeOperation='source-over'
    for(let i=0;i<26;i++){
      const x=-530+i*14+r()*50,y=-239+Math.sin(i*.19)*27+r()*46,b=2+r()*9
      poly([[x-b,y-b*.36],[x-.2*b,y-.23*b],[x,y],[x+.43*b,y-.48*b],[x+b,y-.55*b],[x,y+.25*b]],'#542136')
    }
  }else if(stage===1){
    for(let layer=0;layer<4;layer++){
      let x=-1580
      while(x<1560){
        const bw=(25+r()*64)*(1+.19*layer), top=96*layer-210-r()*270+147*Math.cos(x*.003)+65*Math.sin(x*.017)
        const col=['#322a59','#201d41','#15162e','#0b0e21'][layer]
        const accent=x<0?'#68faff':'#ff5796'
        rect(x,top,bw,950,col)
        rect(x,top,bw*.27,950,'#040a205f')
        rect(x+bw*.15,top-12,bw*.65,16,col)
        for(let m=0;m<4;m++){
          const ax=x+bw*(.24+r()*.5), ah=80*r()
          rect(ax,top-ah,1.8,ah,col)
          rect(ax,top-ah,2.3,2,'#ff3455')
        }
        const pitch=4+layer*1.7, win=r()>.5?accent:'#a6dfff'
        const interval=1+Math.floor(r()*4)
        for(let y=top+5;y<430;y+=pitch){
          const f=r()*.7
          for(let u=x+4;u<x+bw-pitch*interval;u+=pitch*interval){
            c.globalAlpha=r()<.25?.04:f*r()
            rect(u,y,pitch*(interval-.39),pitch*.42,win)
          }
        }
        c.globalAlpha=1
        if(r()>.36){
          const neon=r()>.55?accent:'#878cff'
          rect(x+bw-4,top+2,2,bw*1.45,neon)
          rect(x,top,bw,2,neon)
          glow(x+bw,top,60,neon+'80')
        }
        x+=bw*(.86+r()*.32)
      }
      const mist=c.createLinearGradient(0,layer*83-460,0,80+layer*71)
      mist.addColorStop(0,'#3647d511');mist.addColorStop(1,layer<3?'#5865cadd':'#231846')
      rect(-1536,-768,3072,1536,mist)
      c.globalCompositeOperation='lighter'
      glow(-479,20+layer*62,570,'#00dfff42')
      glow(560,-110+layer*70,630,'#fc168742')
      c.globalCompositeOperation='source-over'
    }
  }else{
    c.globalCompositeOperation='lighter'
    for(let i=0;i<6300;i++){
      const x=r()*3072-1536,y=r()*1450-768,b=r()**8
      disk(x,y,.36+b*1.15,i%2?'#fff3ddab':'#b6daffab')
      if(b>.84)glow(x,y,9,'#8eb5ff77')
      if(b>.986){
        glow(x,y,34,'#ffbd6877');glow(x,y,18,'#ffe3bd',.055);glow(x,y,1.1,'#cecfff',19)
      }
    }
    c.globalCompositeOperation='source-over'
    function planet(x,y,radius,saturn){
      glow(x,y,radius*1.53,'#b86fff')
      function rings(front){
        c.save();c.translate(x,y);c.rotate(-.315);c.scale(1,.17)
        for(let a=1.31;a<2.47;a+=.004){
          if(a>1.8&&a<1.85 || a>2.04&&a<2.19)continue
          c.strokeStyle=a<1.8?'#ffe1ac':'#e4c6ff'
          c.globalAlpha=r()*(a<2?.78:.35)
          c.beginPath();c.arc(0,0,a*radius,front?0:pi,front?pi:tau);c.lineWidth=radius*.005;c.stroke()
        }
        c.restore()
      }
      if(saturn)rings(false)
      const size=Math.ceil(2*radius*k), ix=Math.round(w/2+(x-radius)*k), iy=Math.round(h/2+(y-radius)*k)
      const data=c.getImageData(ix,iy,size,size)
      for(let j=0,p=0;j<size;j++)for(let i=0;i<size;i++,p+=4){
        const u=i/size*2-1,v=j/size*2-1,d=u*u+v*v
        if(d>1)continue
        const z=Math.sqrt(1-d)
        // No cloud sample is needed where the planet is fully in shadow.
        const daylight=clamp(.76*u-.58*v-.46*z+.04)
        let illum=0
        if(daylight>0){
          const f=fb(u*3,v*3+z)
          const stripes=fb(u*4+f,v*16+5*u-z*2+2*f)
          illum=daylight*(.55+stripes**2+.22*f)
        }
        const rim=Math.pow(d,12)*(.3+illum*2)
        data.data[p]=36+illum*244+rim*191
        data.data[p+1]=21+illum*139+rim*176
        data.data[p+2]=68+illum*130+rim*212
      }
      c.putImageData(data,ix,iy)
      if(saturn)rings(true)
    }
    planet(-190,-151,268,true);planet(327,-249,55,false);planet(665,-360,17,false)
    c.globalCompositeOperation='lighter'
    glow(23,-303,127,'#ffc480');glow(23,-303,200,'#ffcf98',.022)
    glow(-50,144,1050,'#ee7658aa',.26)
  }
  return canvas
}
