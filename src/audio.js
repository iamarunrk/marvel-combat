// Short, original impact and UI sounds. Voices share the same noise sample.
let context, output, noise
let muted = false
function init() {
  if (muted || !window.AudioContext) return
  if (context) {
    if (context.state === 'suspended') context.resume()
    return
  }
  context = new AudioContext()
  output = context.createGain()
  output.gain.value = .6
  const limiter = context.createDynamicsCompressor()
  output.connect(limiter).connect(context.destination)
  noise = context.createBuffer(1, context.sampleRate, context.sampleRate)
  const data = noise.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
}
export function setMute(value) {
  muted = value
  if (context) output.gain.setTargetAtTime(value ? 0 : .6, context.currentTime, .01)
}
for (const name of ['keydown', 'pointerdown']) window.addEventListener(name, init, {capture:true})

function voice(kind, from, to, volume, span, delay=0, pan=0) {
  const t = context.currentTime + delay
  const gain = context.createGain()
  gain.gain.setValueAtTime(.0001, t)
  gain.gain.exponentialRampToValueAtTime(volume, t+.005)
  gain.gain.exponentialRampToValueAtTime(.0001, t+span)
  const stereo = context.createStereoPanner()
  stereo.pan.value = pan
  gain.connect(stereo).connect(output)
  let src, freq
  if (kind === 'noise') {
    src = context.createBufferSource()
    src.buffer = noise
    const filter = context.createBiquadFilter()
    filter.type = 'bandpass'
    filter.Q.value = .7
    freq = filter.frequency
    src.connect(filter).connect(gain)
  } else {
    src = context.createOscillator()
    src.type = kind
    freq = src.frequency
    src.connect(gain)
  }
  freq.setValueAtTime(from, t)
  freq.exponentialRampToValueAtTime(to, t+span*.85)
  src.start(t); src.stop(t+span)
}
export function sound(key, x=0) {
  if (muted || !context) return
  const play = (...args) => voice(...args.slice(0,5), args[5]||0, Math.min(.75,Math.max(-.75,x/6)))
  const thud = (v=1) => {
    play('sine', 160, 36, .66*v, .23)
    play('noise', 950, 75, .73*v, .27)
    play('noise', 6300, 1600, .46*v, .07)
  }
  if (key==='hover') play('noise',2600,1200,.07,.06)
  if (key==='select') {
    play('triangle',540,180,.2,.13)
    play('noise',5700,1200,.26,.11)
    play('sine',120,80,.32,.18)
  }
  if (key==='start' || key==='fight' || key==='ko') {
    thud()
    play('noise',4500,50,.5,.95,.03)
    play('sine',90,28,.78,.94,.025)
    play('triangle',key==='ko'?180:340,40,.12,.77)
  }
  if (key==='jump' || key==='dash' || key==='swing') play('noise',key==='jump'?240:2400,310,.32,.28)
  if (key==='hit') thud(.94)
  if (key==='block') {
    thud(.37)
    play('triangle',1320,640,.14,.17)
  }
  if (key==='skill') {
    play('noise',4500,120,.55,.46)
    play('triangle',110,860,.16,.26)
  }
  if (key==='special' || key==='super') {
    play('noise',260,6700,.53,.65)
    play('sine',132,650,.19,.4)
    if (key==='super') {
      play('sawtooth',170,35,.24,.89,.13)
      play('sine',80,27,.63,.92,.19)
    }
  }
  if (key==='round') play('noise',130,1900,.25,.4)
}
