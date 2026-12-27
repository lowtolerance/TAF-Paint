import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as settle} from 'node:timers/promises'
import {MemoryTransport} from './vendor/src/transport/memory.js'
import {Disconnected,TerminalSession} from './vendor/src/session/index.js'
import {runApp} from './vendor/src/runtime/index.js'
import {makeCaps} from './vendor/src/term/caps.js'
import {paint} from './paint.js'
import {Canvas,ansi,blank,W,H} from './art.js'
import {importAnsi} from './import-art.js'

// Drive the session's sole reader. Each send() is a burst, so TAF itself
// chooses which motion samples to coalesce and which revisions to reject.
function open(t,{canvas=new Canvas(),capacity=64,maxKeys=128,drag=true,
    profile='web',cols=80,rows=25,services={}}={}){
  const cells=profile==='web'
  const caps=makeCaps(profile,cells?{drag}:profile==='modern'?{mouse:'sgr'}:{})
  const wire=new MemoryTransport({cells,capacity,cols,rows,caps})
  const session=new TerminalSession(wire,{diagnostics:true,maxKeys,mouse:cells?true:caps.mouse})
  const task=runApp(session,paint,{canvas,...services})
  t.after(async()=>{
    session.close()
    try{await task}catch(error){if(!(error instanceof Disconnected))throw error}
  })
  async function send(...events){
    for(const event of events){
      if(!cells)wire.send(Buffer.from(event))
      else if(typeof event==='string')for(const ch of event)wire.send({name:'char',ch})
      else wire.send(event)
    }
    await settle()
  }
  async function exit(keys='q'){
    await send(keys)
    assert.equal(session.reading,false,'Paint did not exit')
    await task
    assert.equal(session.screen.cursor.visible,false)
  }
  return {canvas,wire,session,send,exit,task,frame:()=>wire.take().at(-1)}
}

function pointer(frame,action,col,row=3){
  return {kind:'pointer',revision:frame.pointerRevision,action,col,row,
    shift:false,ctrl:false,alt:false,button:0,deltaRows:0}
}

test('coalesced motion includes the release cell and consumes one undo slot',async t=>{
  const {canvas,frame,session,send,exit}=open(t,{maxKeys:5})
  const initial=frame()
  assert.equal(initial.pointerDrag,true)
  const motion=Array.from({length:W-2},(_,i)=>pointer(initial,'move',i+1))
  await send(pointer(initial,'press',0),...motion,pointer(initial,'release',W-1))
  assert.ok(session.diagnostics.queueHighWater<=4)
  assert.equal(session.diagnostics.overflows,0)
  assert.equal(canvas.undo.length,1)
  assert.equal(canvas.stroking,false)
  assert.deepEqual(canvas.cells.slice(0,W),Array(W).fill(canvas.ink))
  const last=frame()
  assert.equal(last.ch[4*W-1],canvas.char)
  await send('u')
  assert.ok(canvas.cells.every(c=>c===blank))
  await send('y')
  assert.equal(canvas.cells[W-1],canvas.ink)
  await exit('qy')
})

test('cancel, Escape and disconnect restore the captured pre-stroke revision',async t=>{
  const {canvas,frame,wire,task,send}=open(t)
  const original=canvas.layers
  const initial=frame()
  for(const stop of [pointer(initial,'cancel',9),{name:'escape'}]){
    await send(pointer(initial,'press',0),pointer(initial,'move',9))
    assert.equal(canvas.stroking,true)
    await send(stop,pointer(initial,'release',11))
    assert.equal(canvas.stroking,false)
    assert.equal(canvas.layers,original)
    assert.equal(canvas.undo.length,0)
  }
  await send(pointer(initial,'press',11))
  assert.equal(canvas.stroking,true)
  wire.close()
  await assert.rejects(task,Disconnected)
  assert.equal(canvas.layers,original)
  assert.equal(canvas.stroking,false)
  assert.equal(wire.listenerCount('pointer'),0)
})

test('resize cancels a stroke and rejects stale reports after the layout returns',async t=>{
  const {canvas,frame,wire,send,exit}=open(t)
  const first=frame(), saved=canvas.layers
  await send(pointer(first,'press',7))
  wire.resize(40,12)
  await settle()
  assert.equal(canvas.layers,saved)
  const narrow=frame()
  assert.notEqual(narrow.pointerRevision,first.pointerRevision)
  wire.resize(80,25)
  await settle()
  const restored=frame()
  assert.notEqual(restored.pointerRevision,first.pointerRevision)
  await send(pointer(first,'release',9),pointer(narrow,'press',3),pointer(first,'press',0))
  assert.equal(canvas.layers,saved)
  await send(pointer(restored,'press',1),pointer(restored,'release',1))
  assert.equal(canvas.cells[1],canvas.ink)
  assert.equal(canvas.undo.length,1)
  await exit('qy')
})

test('a modal invalidates queued canvas clicks and prevents drawing around it',async t=>{
  const {canvas,send,frame,exit}=open(t)
  const original=canvas.layers,first=frame()
  await send('a',pointer(first,'press',1))
  const panel=frame()
  assert.notEqual(panel.pointerRevision,first.pointerRevision)
  await send(pointer(panel,'press',1),{name:'escape'})
  assert.equal(canvas.layers,original)
  assert.equal(canvas.stroking,false)
  await send(pointer(first,'press',4))
  assert.equal(canvas.layers,original)
  await exit()
})

test('a blocked writer drains the latest complete stroke without losing the endpoint',async t=>{
  const {canvas,send,frame,session,exit}=open(t,{capacity:1})
  const initial=frame()
  await send(pointer(initial,'press',2),pointer(initial,'move',6),pointer(initial,'release',10))
  assert.ok(session.diagnostics.blockedWrites>0)
  assert.ok(session.diagnostics.deferredFlushes>0)
  const first=frame(),latest=frame()
  assert.equal(first.ch[3*W+10],' ')
  assert.equal(latest.ch[3*W+10],canvas.char)
  assert.equal(canvas.undo.length,1)
  assert.equal(canvas.stroking,false)
  assert.equal(session.closed,false)
  await exit('qy')
})

test('click-only cells ignore motion, accept two-click shapes and keep keyboard undo',async t=>{
  const {canvas,send,frame,exit}=open(t,{drag:false})
  const first=frame()
  assert.equal(first.pointerDrag,undefined)
  await send(pointer(first,'press',1),pointer(first,'move',6),pointer(first,'release',7))
  assert.equal(canvas.cells.filter(c=>c!==blank).length,1)
  assert.equal(canvas.stroking,false)
  await send('l')
  const line=frame()
  await send(pointer(line,'press',2),pointer(line,'release',2))
  assert.deepEqual(canvas.anchor,[2,0])
  await send(pointer(line,'press',6),pointer(line,'release',6))
  assert.equal(canvas.cells.filter(c=>c!==blank).length,6)
  assert.equal(canvas.anchor,null)
  await send('uu')
  assert.ok(canvas.cells.every(c=>c===blank))
  await exit()
})

test('SGR shape drags commit only on canvas releases, never on the toolbar',async t=>{
  const {canvas,send,exit}=open(t,{profile:'modern'})
  const original=canvas.layers
  await send('r\x1b[<0;1;4M\x1b[<32;3;6M')
  assert.deepEqual(canvas.anchor,[0,0])
  assert.equal(canvas.layers,original)
  await send('\x1b[<0;3;2m')
  assert.equal(canvas.anchor,null)
  assert.equal(canvas.layers,original)
  await send('\x1b[<0;1;4M\x1b[<0;3;6m')
  assert.equal(canvas.undo.length,1)
  assert.equal(canvas.cells.filter(c=>c!==blank).length,8)
  assert.equal(canvas.cells[W+1],blank)
  await exit('qy')
})

test('compact CP437 navigation reaches the final cell without granting a pointer',async t=>{
  const {canvas,send,wire,exit}=open(t,{profile:'ansi',cols:40,rows:12})
  await send('\x1b[K'+'\x1b[U'.repeat(4)+' ')
  assert.equal(canvas.cells[W*H-1],canvas.ink)
  const bytes=Buffer.concat(wire.take())
  assert.ok(bytes.includes(219))
  assert.doesNotMatch(bytes.toString('latin1'),/\x1b\[\?100[026]h/)
  await exit('qy')
})

test('layered save and reopen retain hidden work, gallery receives only the composite',async t=>{
  let snapshot,exported,published,title,reads=0
  const local=open(t,{profile:'ansi',services:{
    save(cells,project){snapshot=JSON.stringify(project);exported=ansi(cells,'Test')}
  }})
  // Draw on the base, add a renamed screen layer, then hide and lock a third.
  await local.send(' anrClouds\rb-\r.] an\r\x1b[C ahk2\rjs')
  await local.exit()
  const restored=new Canvas().load(JSON.parse(snapshot))
  assert.equal(restored.layers.length,3)
  assert.equal(restored.active,1)
  assert.equal(restored.layer.name,'Clouds')
  assert.equal(restored.layer.blend,'screen')
  assert.equal(restored.layer.opacity,90)
  assert.equal(restored.layers[2].locked,true)
  assert.equal(restored.layers[2].visible,false)
  assert.equal(restored.layers[2].cells[1],'f0▓')
  const image=restored.flatten()
  assert.equal(image[1],blank)
  assert.deepEqual(importAnsi(exported),image)
  const gallery=open(t,{canvas:restored,profile:'modern',services:{
    read(reader){reads++;return reader()},
    publish(cells,name){published=ansi(cells,name);title=name;return 'Published'}
  }})
  await gallery.send('pSky\r')
  await gallery.exit()
  assert.ok(reads>=6)
  assert.equal(title,'Sky')
  assert.deepEqual(importAnsi(published),image)
  assert.deepEqual(restored.project(),JSON.parse(snapshot))
  assert.doesNotMatch(Buffer.concat(gallery.wire.take()).toString('latin1'),/\x1b\[\?100[026]h/)
})

test('publishing only the visible mix keeps the layered draft protected on quit',async t=>{
  let submitted
  const {send,exit,session,canvas}=open(t,{services:{publish(cells){submitted=cells;return 'Posted'}}})
  await send('an',{name:'enter'},' ah',{name:'enter'},'pSky',{name:'enter'},'q')
  assert.equal(submitted[0],blank)
  assert.equal(canvas.cells[0],canvas.ink)
  assert.ok(session.reading)
  assert.match(session.screen.ch.join(''),/Discard unsaved/)
  await exit('y')
})

test('shifting art clips across rows, preserves the lower layer and respects locks',async t=>{
  const {send,canvas,exit}=open(t)
  const base=canvas.cells
  await send('an',{name:'enter'},' ',{name:'end'},' a',{name:'right',shift:true})
  assert.equal(canvas.cells[0],null)
  assert.equal(canvas.cells[1],canvas.ink)
  assert.equal(canvas.cells[W],null)
  assert.equal(canvas.layers[0].cells,base)
  await send('u')
  assert.equal(canvas.cells[W-1],canvas.ink)
  await send('k')
  const locked=canvas.layers
  await send({name:'down',shift:true})
  assert.equal(canvas.layers,locked)
  await send({name:'enter'})
  await exit('qy')
})

test('text at column 80, mirror-safe backspace and a menu selection from text',async t=>{
  const {send,canvas,frame,exit}=open(t)
  await send('m ',{name:'end'},'tZ',{name:'backspace'})
  assert.equal(canvas.cells[0],canvas.ink.slice(0,2)+'█')
  assert.equal(canvas.cells[W-1],null)
  assert.equal(canvas.cells[W-2],blank)
  await send('AZ')
  assert.equal(canvas.cells[W-1][2],'A')
  assert.equal(canvas.cells[W][2],'Z')
  const current=frame()
  const at=current.ch.join('').indexOf('? Tools')
  assert.ok(at>0)
  await send(pointer(current,'press',at,0))
  const before=canvas.layers
  await send('b')
  assert.equal(canvas.tool,'brush')
  assert.equal(canvas.layers,before)
  await exit('qy')
})

test('a linked project opens a private copy in both keyboard and web sessions',async t=>{
  for(const profile of ['ansi','web']){
    const source=new Canvas()
    source.cells=source.cells.with(0,'f0Z')
    const snapshot=source.project()
    let requested,overwrote=false
    const {frame,canvas,send,exit}=open(t,{profile,services:{
      destination:'/paint/project/42',
      readProject:id=>{requested=id;return snapshot},
      save:()=>{overwrote=true}
    }})
    await settle()
    assert.equal(requested,'42')
    const first=frame()
    if(profile==='web')assert.equal(first.ch[3*W],'Z')
    else assert.ok(first.toString().includes('Z'))
    await send('s')
    await exit('qy')
    assert.equal(snapshot.layers[0].cells[0],'f0Z')
    assert.equal(overwrote,false)
    assert.equal(canvas.cells[0],blank)
  }
})

test('unknown paths, stale grants and invalid project data fail before input',async()=>{
  const {linkedProject}=await import('./paint.js')
  for(const destination of ['/paint/project/../local','/paint/project/%2e','/paint/project/a?x','/paint/project/a/b',['/paint/project/1']]){
    let touched=false
    await assert.rejects(linkedProject({destination,readProject:()=>{touched=true}}),/project unavailable/)
    assert.equal(touched,false)
  }
  for(const readProject of [undefined,()=>({version:99}),()=>{throw Error('private detail')}]){
    await assert.rejects(linkedProject({destination:'/paint/project/poster',readProject}),/^Error: Paint project unavailable$/)
  }
})
