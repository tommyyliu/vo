import {boardOf,emptyPosition,isStep,countedAsPass} from '../../client/src/lib/board/rules.ts'
import {boardModel,boardScene} from '../../client/src/lib/board/model.ts'
import {paintBoard,paintLastMove,paintRemoved} from '../../client/src/lib/board/paint.ts'
import {slate} from '../../client/src/lib/board/looks.ts'
import {RULES_LESSON} from '../../client/src/lib/lessons/rulesLesson.ts'
export function eventFor(rules,before,point,number){
  const move=point?{kind:'place',x:point.x,y:point.y}:{kind:'pass'}
  const step=rules.play(before,move)
  if(!isStep(step))throw new Error(step.refused)
  const spacing=point?Math.min(...before.stones.map(s=>Math.hypot(s.x-point.x,s.y-point.y)))/(2*before.radius):0
  const pass=!point||countedAsPass(step)
  return {before,step,number,pass,space:spacing<1.15?0:spacing<1.85?1:2,x:point?.x??.5,removed:step.removed}
}
export function scenes(rules,sgf) {
  let p=emptyPosition(1/18, .08641975308641975)
  const game=[]
  for(const [,c,at] of sgf.matchAll(/;([BW])\[([^\]]*)\]/g)){
    const [x,y]=at.split(',').map(Number)
    if(c!==p.toMove)throw new Error('Record out of order')
    const ev=eventFor(rules,p,at?{x,y}:null,game.length+1)
    game.push(ev);p=ev.step.after
  }
  const pair=eventFor(rules,RULES_LESSON[3].start,{x:.5,y:.38+Math.sqrt(3)*1.25/18},'Lesson 4')
  // rules/src/game.rs, a_capture_that_also_costs_the_mover
  const trade=eventFor(rules,{radius:.12,toMove:'W',komi:0,passes:0,stones:[
    [.88,.12,'W'],[.17899673878581257,.879999,'B'],[.41899673878372923,.88,'W'],
    [.12,.647363265830379,'B'],[.12,.3600009999979167,'W'],[.88,.88,'B'],
    [.33385408652773085,.25106565368465705,'W'],[.35999999999791665,.6473642658303789,'B'],
    [.13280152804313414,.120001,'W'],[.88,.36,'B'],[.5909668250097583,.7125894583862411,'W'],
    [.5349058072968244,.12,'B']].map(([x,y,c])=>({x,y,c}))},{x:.5296197406710788,y:.3899047283676407},'Trade')
  if(game.length!==41||!game[39].pass||pair.removed.length!==2||new Set(trade.removed.map(s=>s.c)).size!==2)throw new Error('Fixture changed')
  return {
    cut:[14,15,16,17,21,22,38,39].map(n=>game[n-1]),
    record:game,opening:game.slice(0,12),pair:[pair],both:[trade],
    end:game.slice(36),own:game.slice(13,17),empty:[]
  }
}
export function draw(rules, pos, last, size){
  const view={id:'lab',px:size||400}
  const scene=boardScene(boardModel(boardOf(rules,pos,last)))
  return [paintBoard(scene,slate,view)+paintLastMove(scene,slate,view),paintRemoved(scene,slate,view)]
}
