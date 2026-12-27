import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import {PassThrough,Writable} from 'node:stream'
import {launch,options} from './local-host.js'
import {paint} from './paint.js'
import {MemoryTransport} from './vendor/src/transport/memory.js'
import {TerminalSession} from './vendor/src/session/index.js'
import {makeCaps} from './vendor/src/term/caps.js'
import {runApp} from './vendor/src/runtime/index.js'

// Keep the simulated terminal independent of an enclosing screen/tmux.
function xterm(t){
  for(const key of ['TERM','TERM_PROGRAM','TMUX','STY']){
    const value=process.env[key]
    t.after(()=>{if(value===undefined)delete process.env[key];else process.env[key]=value})
    delete process.env[key]
  }
  process.env.TERM='xterm-256color'
}

test('W10.9 local launcher preserves positional arguments and explicit modes',()=>{
  assert.deepEqual(options(['one','--detect','two','--','--ansi']).args,['one','two','--ansi'])
  assert.throws(()=>options(['--detect','--ansi']))
})
test('import takes exactly one path and respects literal project names',()=>{
  const settings=options(['--import','My Art.ans','--ansi','--','--import'])
  assert.equal(settings.importPath,'My Art.ans')
  assert.equal(settings.ansi,true)
  assert.deepEqual(settings.args,['--import'])
  assert.equal(options(['--','--import']).importPath,undefined)
  for(const args of [[],[''],['--'],['--ansi'],['one','--import','two']])
    assert.throws(()=>options(['--import',...args]),/import/)
})

test('plain mode describes layers over the single keyboard reader and keeps field input private',async t=>{
  assert.throws(()=>options(['--detect','--plain']))
  const input=Object.assign(new PassThrough(),{isTTY:true,setRawMode(on){this.isRaw=on}})
  t.after(()=>input.destroy())
  let bytes='',report,title
  const output=Object.assign(new Writable({write(chunk,enc,done){
    bytes+=chunk.toString()
    done()
  }}),{isTTY:true,columns:80,rows:25})
  const services={name:'internal-project',publish(cells,name){title=name;return 'Submitted'}}
  await launch(async ui=>{
    assert.equal(input.listenerCount('data'),1)
    input.write('anb-\rpprivate-title\rqy')
    await paint(ui)
  },services,options(['--plain','--client-report']),{input,output,log:s=>{report=JSON.parse(s)}})
  assert.equal(title,'private-title')
  assert.match(bytes,/Layer 2 of 2.*screen 90%/)
  assert.doesNotMatch(bytes,/\x1b|private-title|internal-project|No text description/)
  assert.equal(report.effective.plain,true)
  assert.equal(report.effective.pointer,false)
  assert.equal(report.negotiation.queryBytes,0)
  assert.equal(input.listenerCount('data'),0)
  assert.equal(input.isRaw,false)
})
for(const mode of ['ansi','passive','detect'])test('W10.9 local '+mode+' single reader and cleanup',async t=>{
  xterm(t)
  const input=Object.assign(new PassThrough(),{isTTY:true,setRawMode(on){this.isRaw=on}})
  let bytes='',queries=0,report
  const da='\x1b[?62;4c'
  const output=Object.assign(new Writable({write(chunk,enc,done){
    const packet=chunk.toString('latin1')
    bytes+=packet
    if(packet.includes('\x1b[c')){
      queries++
      const reply=queries===1?'x'+da:'\x1b[6;16;8t\x1b[?1006;2$y'+da
      queueMicrotask(()=>input.write(reply))
    }
    done()
  }}),{isTTY:true,columns:80,rows:25})
  const flags=options(['--keyboard-only','--client-report',...(mode==='passive'?[]:['--'+mode])])
  await launch(async ui=>{
    const caps=ui.capabilities
    assert.equal(caps.pointer,false)
    assert.equal(caps.drag,false)
    assert.equal(caps.audio.supported,false)
    assert.equal(caps.client,undefined)
    if(mode==='ansi')assert.equal(caps.encoding,'cp437')
    assert.equal(input.listenerCount('data'),1)
    if(mode!=='detect')input.write('x')
    assert.equal((await ui.key(2000))?.ch,'x')
    ui.screen.put(0,0,'private-test-content')
    ui.flush()
  },{},flags,{input,output,log:s=>{report=JSON.parse(s)}})
  assert.equal(input.listenerCount('data'),0)
  assert.equal(input.isRaw,false)
  assert.equal(queries,mode==='detect'?2:0)
  assert.doesNotMatch(JSON.stringify(report),/private-test-content|u001b/)
  assert.equal(report.state,'open')
  assert.ok(report.effective.maxFPS>0)
  assert.equal(report.effective.pointerMode,'none')
  assert.equal(report.negotiation.status,mode==='detect'?'complete':'passive')
  assert.doesNotMatch(bytes,/\x1b\[\?100[02]h|\x1b\]52;|SyncTERM:/)
  input.destroy()
})

test('W10.9 pointer mode is released before publishing the last active report',async t=>{
  xterm(t)
  const input=Object.assign(new PassThrough(),{isTTY:true,setRawMode(on){this.isRaw=on}})
  let bytes='',report
  const output=Object.assign(new Writable({write(chunk,enc,done){
    bytes+=chunk.toString('latin1')
    done()
  }}),{isTTY:true,columns:80,rows:25})
  await launch(async ui=>{
    assert.equal(ui.capabilities.pointer,true)
    const pointer=ui.openPointer()
    try{
      pointer.flush(1)
      input.write('\x1b[<0;4;3M')
      const click=await pointer.read(1000)
      assert.equal(click.action,'press')
      assert.equal(click.col,3)
      assert.equal(click.row,2)
    }finally{pointer.close()}
  },{},options(['--client-report']),{input,output,log:s=>{
    assert.equal(input.isRaw,false)
    assert.ok(bytes.includes('\x1b[?1000h'))
    assert.ok(bytes.lastIndexOf('\x1b[?1000l')>bytes.lastIndexOf('\x1b[?1000h'))
    report=JSON.parse(s)
  }})
  assert.equal(report.state,'open')
  assert.equal(report.effective.pointerMode,'sgr')
  assert.equal(input.listenerCount('data'),0)
  input.destroy()
})

test('detected pixel drags use cell coordinates and reset tracking on interrupt',async t=>{
  xterm(t)
  const input=Object.assign(new PassThrough(),{isTTY:true,setRawMode(on){this.isRaw=on}})
  t.after(()=>input.destroy())
  let bytes='',report
  const output=Object.assign(new Writable({write(chunk,enc,done){
    const packet=chunk.toString('latin1')
    bytes+=packet
    if(packet.includes('\x1b[c')){
      const modes=packet.includes('\x1b[16t')?'\x1b[6;16;8t\x1b[?1006;2$y\x1b[?1016;2$y':''
      queueMicrotask(()=>input.write(modes+'\x1b[?62;4c'))
    }
    done()
  }}),{isTTY:true,columns:80,rows:25})
  await launch(async ui=>{
    assert.equal(ui.capabilities.drag,true)
    const pointer=ui.openPointer({drag:true})
    try{
      pointer.flush(1)
      input.write('\x1b[<0;9;33M\x1b[<32;17;49M\x1b[<0;25;65m')
      for(const expected of [['press',1,2],['move',2,3],['release',3,4]]){
        const {action,col,row}=await pointer.read(1000)
        assert.deepEqual([action,col,row],expected)
      }
      const pending=pointer.read(1000)
      input.write('\x03')
      await pending
      assert.fail('Interrupt should close the reader')
    }finally{pointer.close()}
  },{},options(['--detect','--client-report']),{input,output,log:s=>{report=JSON.parse(s)}})
  assert.equal(report.effective.pointerMode,'pixel')
  assert.equal(report.state,'closed')
  assert.equal(input.listenerCount('data'),0)
  assert.equal(input.isRaw,false)
  for(const mode of [1002,1006,1016]){
    assert.ok(bytes.includes('\x1b[?'+mode+'h'))
    assert.ok(bytes.lastIndexOf('\x1b[?'+mode+'l')>bytes.lastIndexOf('\x1b[?'+mode+'h'))
  }
})

test('legacy mouse retains clicks without enabling drag reporting',async t=>{
  const wire=new MemoryTransport({caps:makeCaps('ansi',{mouse:'legacy'})})
  const session=new TerminalSession(wire)
  t.after(()=>session.close())
  await runApp(session,async ui=>{
    assert.equal(ui.capabilities.pointer,true)
    assert.equal(ui.capabilities.drag,false)
    const pointer=ui.openPointer({drag:true})
    try{
      pointer.flush(1)
      wire.send(Buffer.from([27,91,77,32,36,37]))
      const {action,col,row}=await pointer.read(1000)
      assert.deepEqual([action,col,row],['press',3,4])
    }finally{pointer.close()}
  })
  const bytes=Buffer.concat(wire.take()).toString('latin1')
  assert.match(bytes,/\x1b\[\?1000h/)
  assert.doesNotMatch(bytes,/\x1b\[\?100[26]h/)
})

test('classic link budget, reduced motion and split APC replies share one reader',async()=>{
  for(const value of ['','0','-1','0.5','9007199254740992','1e4'])
    assert.throws(()=>options(['--bytes-per-second='+value]))
  assert.throws(()=>options(['--bytes-per-second=6','--bytes-per-second=8']))
  assert.deepEqual(options(['--','--bytes-per-second=7']).args,['--bytes-per-second=7'])
  const input=new PassThrough(),output=new PassThrough()
  let bytes=''
  output.on('data',chunk=>{bytes+=chunk.toString('latin1')})
  await launch(async ui=>{
    assert.equal(ui.capabilities.reducedMotion,true)
    assert.equal(ui.capabilities.pointer,false)
    ui.screen.put(0,0,'Test on an explicitly constrained connection')
    ui.flush()
    assert.equal(ui.capabilities.maxFPS,1)
    input.write('\x1b_Sync')
    input.write('TERM:C;L;ignored\x1b')
    input.write('\\q')
    assert.equal((await ui.key(500))?.ch,'q')
    assert.equal(input.listenerCount('data'),1)
  },{},options(['--ansi','--bytes-per-second=1','--reduced-motion']),{input,output})
  assert.doesNotMatch(bytes,/SyncTERM:|\x1b\[c|\x1b\[\?100[02]h/)
  assert.equal(input.listenerCount('data'),0)
  input.destroy()
  output.destroy()
})

test('real CLI opens in 16-color CP437 and exits by keyboard under a one-fps budget',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'taf-standalone-'))
  t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:4}))
  const env={...process.env,HOME:dir,USERPROFILE:dir,TAF_READER_HOME:dir,
    TAF_TERMINAL_HOME:dir,TAF_PLAYER_HOME:dir}
  delete env.NIGHTLINE_UPLOAD_URL
  delete env.NIGHTLINE_FM_KEY
  const proc=spawn(process.execPath,[fileURLToPath(new URL('./main.js',import.meta.url)),
    '--ansi','--bytes-per-second=1','--client-report','--reduced-motion'],{cwd:dir,env,timeout:10000})
  let output='',diagnostics=''
  proc.stdout.on('data',chunk=>{
    if(!output)proc.stdin.write('q')
    output+=chunk.toString('latin1')
  })
  proc.stderr.on('data',chunk=>{diagnostics+=chunk})
  const [code]=await once(proc,'close')
  assert.equal(code,0,diagnostics)
  assert.ok(output.length>0)
  assert.doesNotMatch(output,/\x1b\[c|\x1b\[\?100[02]h|\x1b_|\x1b\]52;/)
  const report=JSON.parse(diagnostics.trim().split('\n').at(-1))
  assert.equal(report.negotiation.queryBytes,0)
  assert.equal(report.effective.encoding,'cp437')
  assert.equal(report.effective.color,16)
  assert.equal(report.effective.pointer,false)
  assert.equal(report.effective.reducedMotion,true)
  assert.equal(report.effective.maxFPS,1)
})
