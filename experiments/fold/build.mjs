import {rolldown} from '../../client/node_modules/rolldown/dist/index.mjs'
import {readFileSync as read,writeFileSync as write} from 'node:fs'
const str=f=>read(f,'utf8'),b64=f=>read(f).toString('base64')
const faces=['fold','velvet','china','fired','flint'], tails=['fold','seal','curl','tuck','suede']
let data={}
for (const [names,type] of [[faces,'p'],[tails,'b']]) for (const id of names) for(let i=0;i<4;i++){
 const k=id+'-'+type+i
 data[k]=b64('assets/'+k+'.wav')
}
const client='../../client/'
const config={data,faces,tails,wasm:b64(client+'src/lib/board/wasm/rules_wasm_bg.wasm'),sgf:str(client+'src/lib/analysis/fixtures/vgo-self-play.sgf')}
const bundle=await rolldown({input:'workshop.js',onLog:(level,log,def)=>{if(log.code!=='EMPTY_IMPORT_META')def(level,log)}})
const {output:[{code}]}=await bundle.generate({format:'iife',minify:true})
await bundle.close()
let html=str('workshop.html')
for(const [font,name] of [['figtree','FIG'],['space-grotesk','GRO']]){
 const path=client+'node_modules/@fontsource-variable/'+font+'/'
 html=html.replace(name+'_FONT',b64(path+'files/'+font+'-latin-wght-normal.woff2')).replace(name+'_LICENSE',()=>str(path+'LICENSE').replaceAll('--','—'))
}
html=html.replace('VO_ICON',()=>str(client+'static/favicon.svg')).replace('/* SCRIPT */',()=>('const bank='+JSON.stringify(config)+';'+code).replace(/<\/script/gi,'<\\/script'))
write('Fold.html',html)
