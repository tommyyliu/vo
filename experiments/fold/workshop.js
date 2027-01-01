import {loadRules,emptyPosition} from '../../client/src/lib/board/rules.ts'
import {draw,eventFor,scenes} from './cases.js'
function output(ctx, mode, gain) {
  const bus=ctx.createGain()
  if(mode!=='stereo'){
    bus.channelCountMode='explicit'
    bus.channelCount=1
  }
  let out=bus
  if(mode==='phone'){
    for(const [type,hz] of [['highpass',450],['lowpass',4200]]){
      const f=ctx.createBiquadFilter()
      f.type=type; f.frequency.value=hz; f.Q.value=-3.0103
      out=out.connect(f)
    }
  }
  out.connect(gain)
  return bus
}

const $=id=>document.getElementById(id)
const surfaces=[
 ['Fold','The original rounded tap. Its short, pitched centre is what gives Fold its hollow sound.'],
 ['Velvet','A padded edge and a low, lingering body. The softest contact in the set.'],
 ['Shell','A trace of ceramic at the rim. Listen for the bright fleck on the very first instant.'],
 ['Honed','A small mineral tick over a warmer body. Four slightly different touches keep the grain moving.'],
 ['Flint','Exposed stone grain with a short, hard edge. Useful for testing how sharp a tap can get.']
]
const bends=[
 ['Fold','The original clean pitch slide. It gives the stone a little bounce as it disappears.'],
 ['Seal','A darker, broader curve with a little friction, like a thumb pressing the stone flat.'],
 ['Pinch','The quickest turn. The resonance closes almost as soon as the stone lands.'],
 ['Press','A shallow scoop with a little grain in the decay. The stone seems to settle under the hand.'],
 ['Brush','More friction and a longer release, with less of a pitched note.']
]
const sets=[
 {name:'Original',desc:'Hollow & round',f:0,b:0,g:100},
 {name:'Velvet',desc:'Damped & soft',f:1,b:1,g:94},
 {name:'Shell',desc:'Light & crisp',f:2,b:2,g:100},
 {name:'Honed',desc:'Warm & tactile',f:3,b:3,g:92}
]
let state={...sets[3]},idx=0
const which=(s=state)=>sets.find(v=>s.f===v.f&&s.b===v.b&&s.g===v.g)
const label=(s=state)=>which(s)?.name||'Custom'
const voices=s=>s.f===0&&(s.b===0||s.g===0)?2:4
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
const clips={}
for(const [key,str] of Object.entries(bank.data)){
  const v=new DataView(bytes(str).buffer)
  clips[key]=Int16Array.from({length:(v.byteLength-44)/2},(_,i)=>v.getInt16(44+2*i,true))
}
function components(s,i){
  const tone=clips[bank.faces[s.f]+'-p'+i]
  const bend=clips[bank.tails[s.b]+'-b'+i]
  return [tone,bend]
}
function pcm(s,i,capture){
  const [face,tail]=components(s,i)
  if(!capture)return face
  return Int16Array.from(tail,(v,n)=>Math.round((face[n]||0)+v*s.g/100))
}
function wave(s,i){
  const [face,tail]=components(s,i)
  let shape=''
  for(let j=0;j<=4;j++)shape+='<path stroke="#ffffff19" stroke-dasharray="3 4" d="M'+(j*600*40/165)+' 0v154"/>'
  shape+='<path stroke="#ffffff33" d="M0 77h600"/>'
  for(const [sample,weight,colour] of [[tail,s.g/100,'#efbd82'],[face,1,'#95bfec']]){
    let path=''
    for(let k=0;k<sample.length;k+=22){
      let peak=0
      for(let j=k;j<Math.min(sample.length,k+22);j++)peak=Math.max(peak,Math.abs(sample[j]))
      let h=72*Math.pow(weight*peak/24576,.6)
      if(h>.28)path+='M'+(k/6.6+1.5).toFixed(1)+' '+(77-h).toFixed(2)+'v'+(2*h).toFixed(2)
    }
    shape+='<path stroke="'+colour+'" stroke-width="2.25" stroke-linecap="round" d="'+path+'"/>'
  }
  $('wave').innerHTML=shape
}
let context,gain,bus,runMode=false,job=0,step=0
const sources=new Set()
function prepare(){
  if(!context){
    context=new AudioContext({latencyHint:'interactive'})
    gain=context.createGain()
    gain.gain.value=Number($('level').value)/100
    gain.connect(context.destination)
    bus=output(context,$('phone').checked?'phone':'stereo',gain)
  }
  if(context.state!=='running')context.resume().catch(()=>$('msg').textContent='Allow audio playback to listen here.')
}
function stop(){
  window.clearTimeout(job)
  runMode=false
  for(const src of sources)src.stop()
  sources.clear()
  $('now').textContent='Ready'
  $('run').textContent=$('record').textContent='Play 8 moves'
  $('name').textContent=label()
  wave(state,idx)
}
function hit(s,i,c,pan=0){
  const a=pcm(s,i,c),buf=context.createBuffer(1,a.length,24000)
  buf.copyToChannel(Float32Array.from(a,x=>x/32768),0)
  const src=context.createBufferSource()
  src.buffer=buf;src.playbackRate.value=$('slow').checked?.5:1
  if(context.createStereoPanner){
    const p=context.createStereoPanner()
    p.pan.value=pan;src.connect(p).connect(bus)
  }else src.connect(bus)
  sources.add(src)
  src.onended=()=>sources.delete(src)
  src.start()
  $('name').textContent=label(s)
  $('now').textContent=c?'Capture':'Place'
  wave(s,i)
}
function nextSample(){
  const sequence=[0,1,2,3,1,0,3,2,1,0,2,3,0,1,3,2]
  idx=sequence[step++%sequence.length]
  return idx
}
function audition(mode,fixed=false){
  stop();prepare()
  let slot=fixed?(idx=0):nextSample()
  const compare=mode==='compare'
  const ref=which()===sets[0]?sets[3]:sets[0]
  const events=compare?[[ref,false],[ref,true],[state,false],[state,true]]:
    mode==='pair'?[[state,false],[state,true]]:[[state,mode==='wet']]
  let i=0
  function play(){
    if(i>=events.length){stop();return}
    const [s,c]=events[i++]
    hit(s,slot,c)
    job=setTimeout(play,(i===2&&compare?950:565)*($('slow').checked?1.4:1))
  }
  play()
}
$('level').oninput=()=>{if(gain)gain.gain.setTargetAtTime(+$('level').value/100,context.currentTime,.015)}
$('phone').onchange=()=>{stop();if(bus){bus.disconnect();bus=output(context,$('phone').checked?'phone':'stereo',gain)}audition('pair',true)}
$('slow').onchange=()=>audition('pair',true)
for(const id of ['dry','wet','pair','compare'])$(id).onclick=()=>audition(id)
function update(){
  const preset=which()
  for(const [k,n] of [['presets',sets.indexOf(preset)],['faces',state.f],['tails',state.b]]){
    Array.from($(k).children).forEach((b,i)=>b.setAttribute('aria-pressed',String(n===i)))
  }
  $('faceText').textContent=surfaces[state.f][1]
  $('tailText').textContent=bends[state.b][1]
  $('value').textContent=state.g+'%'
  $('strength').value=state.g
  $('name').textContent=label()
  $('compare').textContent=preset===sets[0]?'Compare with Honed':'Compare with original'
  wave(state,idx)
}
function choose(key,i){
  if(key==='set')state={...sets[i]}
  else state[key]=i
  update()
  if(!runMode)audition(key==='b'?'wet':'pair',true)
}
sets.forEach((v,i)=>{
  const b=document.createElement('button')
  b.className='preset'
  b.innerHTML='<span class="num">0'+(i+1)+'</span><b>'+v.name+'</b><small>'+v.desc+'</small>'
  b.onclick=()=>choose('set',i)
  $('presets').append(b)
})
for(const [id,k,items] of [['faces','f',surfaces],['tails','b',bends]]){
  items.forEach(([title],i)=>{
    const b=document.createElement('button')
    b.textContent=title;b.onclick=()=>choose(k,i);$(id).append(b)
  })
}
$('strength').oninput=()=>{state.g=Number($('strength').value);update()}
$('strength').onchange=()=>{if(!runMode)audition('wet',true)}
$('compare').onclick=()=>audition('compare',true)
document.addEventListener('keydown',e=>{
  if(e.metaKey||e.ctrlKey||e.altKey||e.repeat||e.target.tagName==='INPUT')return
  if(/^[1-4]$/.test(e.key))choose('set',+e.key-1)
  if(e.key==='Escape')stop()
})
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()})
update()

// The eight-move audition uses the same highlights as the earlier Vo study.
let rules,passages,position
function initBoard(){
  if(rules)return
  rules=loadRules(bytes(bank.wasm))
  passages=scenes(rules,bank.sgf)
  position=passages.pair[0].before
}
function paint(ev=null){
  const [base,veil]=draw(rules,position,ev?.step||null,$('board').clientWidth)
  $('base').innerHTML=base
  $('veil').classList.remove('fade')
  $('veil').innerHTML=veil
  if(veil){$('veil').getBoundingClientRect();$('veil').classList.add('fade')}
  const side=position.toMove==='W'?'White':'Black'
  $('boardText').textContent=(ev?.removed.length?ev.removed.length+' removed · ':'')+side+' to play'
}
function move(ev,i){
  position=ev.step.after
  hit(state,i,!!ev.removed.length,.4*(ev.x-.5))
  if($('drawer').open)paint(ev)
}
function run(){
  if(runMode){stop();return}
  stop();prepare();initBoard()
  runMode=true
  $('run').textContent=$('record').textContent='Stop'
  let n=0
  function play(){
    if(n===passages.cut.length){stop();return}
    const i=[0,1,2,3,1,0,3,2][n]
    idx=i;move(passages.cut[n++],i)
    job=setTimeout(play,$('slow').checked?750:380)
  }
  play()
}
$('run').onclick=$('record').onclick=run
$('drawer').ontoggle=()=>{if($('drawer').open){initBoard();if(!runMode)position=passages.pair[0].before;paint()}}
$('lesson').onclick=()=>{stop();position=passages.pair[0].before;paint()}
$('blank').onclick=()=>{stop();position=emptyPosition(1/18,.09);paint()}
$('take').onclick=()=>{stop();prepare();move(passages.pair[0],nextSample())}
$('board').onclick=e=>{
  stop();prepare()
  const rect=$('board').getBoundingClientRect()
  const pt=e.detail?{x:(e.clientX-rect.left)/rect.width,y:(e.clientY-rect.top)/rect.height}:{x:.5,y:.5}
  const at=rules.snap(position,pt)
  if(!at){$('boardText').textContent='No space. Reset the board.';return}
  const ev=eventFor(rules,position,at,null)
  if(ev.pass){$('boardText').textContent='That stone would count as a pass.';return}
  move(ev,nextSample())
}

// Uncompressed ZIP so all playback and saving works offline.
function wav(x){
  const a=new Uint8Array(44+2*x.length),v=new DataView(a.buffer)
  const u16=(offset,n)=>v.setUint16(offset,n,true)
  const u32=(offset,n)=>v.setUint32(offset,n,true)
  const tag=(offset,text)=>a.set(new TextEncoder().encode(text),offset)
  tag(0,'RIFF');u32(4,a.length-8);tag(8,'WAVEfmt ');u32(16,16)
  u16(20,1);u16(22,1);u32(24,24000);u32(28,48000);u16(32,2);u16(34,16)
  tag(36,'data');u32(40,a.length-44)
  x.forEach((v,i)=>u16(44+2*i,v))
  return a
}
function pack(files){
  const le16=x=>Uint8Array.of(x,x>>>8)
  const le32=x=>Uint8Array.of(x,x>>>8,x>>>16,x>>>24)
  const crc=data=>{
    let v=-1
    for(const x of data){
      v^=x
      for(let i=0;i<8;i++)v=v&1?(v>>>1)^0xedb88320:v>>>1
    }
    return ~v
  }
  const text=s=>new TextEncoder().encode(s)
  const entries=[],central=[]
  let start=0
  for(const [name,data] of files){
    const n=text(name)
    const meta=[le16(20),le16(0),le16(0),le16(0),le16(33),le32(crc(data)),le32(data.length),le32(data.length),le16(n.length),le16(0)]
    const entry=new Blob([le32(0x04034b50),...meta,n,data])
    entries.push(entry)
    central.push(new Blob([le32(0x02014b50),le16(20),...meta,le16(0),le16(0),le16(0),le32(0),le32(start),n]))
    start+=entry.size
  }
  const dir=new Blob(central),count=le16(files.length)
  return new Blob([...entries,dir,le32(0x06054b50),le32(0),count,count,le32(dir.size),le32(start),le16(0)],{type:'application/zip'})
}
$('export').onclick=()=>{
  const files=[]
  for(let i=0;i<voices(state);i++)for(const cap of [false,true])files.push([(cap?'capture-':'place-')+(i+1)+'.wav',wav(pcm(state,i,cap))])
  const title=surfaces[state.f][0]+'-'+bends[state.b][0]+'-'+state.g
  const note='Vo / Fold / '+label()+'\nContact '+surfaces[state.f][0]+'\nBend '+bends[state.b][0]+' at '+state.g+'%\n\nPlay one file per accepted placement. On a removal use the capture file alone. Rotate variations independently of colour.\n\nMono PCM16 at 24 kHz. All playback-only settings are excluded.\n'
  files.push(['Readme.txt',new TextEncoder().encode(note)])
  const a=document.createElement('a')
  const url=URL.createObjectURL(pack(files))
  a.href=url;a.download='Fold-'+title+'.zip';document.body.append(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
  $('msg').textContent='Prepared '+(files.length-1)+' WAV files. Every capture file includes the landing.'
}
