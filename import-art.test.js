import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync,spawn} from 'node:child_process'
import {once} from 'node:events'
import {ansi,Canvas,W,H,glyphs} from './art.js'
import {importAnsi,maxImportBytes} from './import-art.js'
import {makeSauce} from './vendor/src/term/ansi.js'

test('ANSI round trip preserves all cells including styled spaces and column 80',()=>{
  const chars=glyphs+Array.from({length:95},(_,i)=>String.fromCharCode(32+i)).join('')
  const cells=Array.from({length:W*H},(_,i)=>
    (i%16).toString(16)+(Math.floor(i/16)%8)+chars[i%chars.length])
  const source=ansi(cells,'Artwork','Artist')
  assert.deepEqual(importAnsi(source),cells)
  assert.deepEqual(importAnsi(Uint8Array.from(source)),cells)
  assert.deepEqual(importAnsi(source.subarray(0,-128)),cells)
  assert.deepEqual(importAnsi(source.subarray(0,-129)),cells)
})

test('bounded TAF painter handles cursor moves, clears, CP437, SAUCE and literal MCI text',()=>{
  const body=Buffer.from('clear me\x1b[2J|CL @X01\r\n\x1b[1;31;44m\xdb\x1b[s\x1b[25;80H!\x1b[u\x1b[2C\x1b[22mA\x1b[K','latin1')
  const source=Buffer.concat([body,makeSauce({fileSize:body.length,comments:['not drawn']})])
  const cells=importAnsi(source)
  assert.equal(cells.slice(0,8).map(c=>c[2]).join(''),'|CL @X01')
  assert.equal(cells[W],'94█')
  assert.equal(cells[W+3],'14A')
  assert.equal(cells[W+4],'74 ')
  assert.equal(cells.at(-1),'94!')
})

test('unsupported styles, glyphs, escape sequences and oversized artwork fail before editing',()=>{
  for(const invalid of ['\x1b[5mX','\x1b[101mX','\x1b[38;2;0;0;0mX','\x1b[?25l','\x1b[33',
      '\x1b]52;c;data\x07','\x1bPpayload\x1b\\','A\x1aB','\x07','\x7f','\x80','\x00']){
    assert.throws(()=>importAnsi(Buffer.from(invalid,'latin1')),/Unsupported/)
  }
  for(const invalid of ['\x1b[1000000;1H!','\x1b[81C!','X'.repeat(W*H+1),'\n'.repeat(H)+'!']){
    assert.throws(()=>importAnsi(Buffer.from(invalid)),/25/)
  }
  assert.throws(()=>importAnsi(Buffer.from('\x1b[2J'.repeat(33))),/operations/)
  assert.throws(()=>importAnsi(Buffer.alloc(maxImportBytes+1)),/512 KiB/)
  assert.throws(()=>importAnsi(Buffer.alloc(0)),/Empty/)
  const bad=Buffer.concat([Buffer.from('X'),makeSauce({width:301})])
  assert.throws(()=>importAnsi(bad),/Invalid size/)
})

function setup(t){
  const cwd=mkdtempSync(join(tmpdir(),'taf-paint-'))
  t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  const env={...process.env,TAF_ARTIST:'Test'}
  delete env.NIGHTLINE_UPLOAD_URL
  const script=fileURLToPath(new URL('./main.js',import.meta.url))
  const run=(args,input='qy')=>{
    const result=spawnSync(process.execPath,[script,'--ansi',...args],{input,env,cwd,timeout:10000})
    if(result.error)throw result.error
    return result
  }
  const read=name=>readFileSync(join(cwd,name))
  const write=(name,bytes)=>writeFileSync(join(cwd,name),bytes)
  return {cwd,run,read,write,script,env}
}

test('CLI import waits for Save, writes editable projects and leaves the source untouched',t=>{
  const {cwd,run,read,write}=setup(t)
  const cells=Array(W*H).fill('70 ')
  cells[0]='f5█'
  cells[W*H-1]='c0!'
  const original=ansi(cells,'Original')
  write('source.ANS',original)
  const args=['--import','source.ANS','copy']
  const discarded=run(args)
  assert.equal(discarded.status,0,discarded.stderr.toString())
  assert.deepEqual(readdirSync(cwd),['source.ANS'])
  const saved=run(args,'sq')
  assert.equal(saved.status,0,saved.stderr.toString())
  assert.deepEqual(importAnsi(read('copy.ans')),cells)
  assert.deepEqual(new Canvas().load(JSON.parse(read('copy.paint.json'))).flatten(),cells)
  assert.deepEqual(read('source.ANS'),original)
  const resumed=run(['copy'],'ana sq')
  assert.equal(resumed.status,0,resumed.stderr.toString())
  const project=JSON.parse(read('copy.paint.json'))
  assert.equal(project.version,2)
  assert.equal(project.layers.length,2)
  assert.deepEqual(project.layers[0].cells,cells)
  const edited=importAnsi(read('copy.ans'))
  assert.notEqual(edited[0],cells[0])
  assert.equal(edited.at(-1),cells.at(-1))
  assert.deepEqual(new Canvas().load(project).flatten(),edited)
})

for(const [kind,args,conflict] of [
  ['import',['--import','art.ans','copy'],'copy.ans'],
  ['new art',['copy'],'copy.ans'],
  ['new project',['copy'],'copy.paint.json'],
])test('first save refuses a late file collision for '+kind,async t=>{
  const {cwd,env,script,read,write}=setup(t)
  write('art.ans','source')
  const child=spawn(process.execPath,[script,'--ansi',...args],{cwd,env,timeout:10000})
  let output=''
  child.stdout.on('data',chunk=>{output+=chunk.toString('latin1')})
  child.stdout.once('data',()=>{
    write(conflict,'another project')
    child.stdin.end(' sqy')
  })
  const [status]=await once(child,'close')
  assert.equal(status,0)
  assert.match(output,/Name taken/)
  assert.equal(read(conflict).toString(),'another project')
  assert.deepEqual(readdirSync(cwd).sort(),['art.ans',conflict])
})

test('only an imported project starts with unsaved work',t=>{
  const {run,write}=setup(t)
  write('source.ans','source')
  const blank=run(['empty'])
  const imported=run(['--import','source.ans','copy'])
  assert.equal(blank.status,0)
  assert.equal(imported.status,0)
  assert.doesNotMatch(blank.stdout.toString('latin1'),/Discard.*unsaved/)
  assert.match(imported.stdout.toString('latin1'),/Discard.*unsaved/)
})

test('a short write during staging keeps both originals and cleans only the current attempt',t=>{
  const {cwd,env,script,write,read}=setup(t)
  const original=JSON.stringify(new Canvas().cells)
  write('copy.paint.json',original)
  write('copy.ans','original')
  write('copy.ans.old.tmp','unrelated')
  // Simulate a full disk after one byte of the second file. Restrict the
  // fault to this child so it behaves the same on Windows and Linux.
  const fault=`
    import fs from 'node:fs'
    import {syncBuiltinESMExports} from 'node:module'
    const write=fs.writeFileSync
    fs.writeFileSync=(file,bytes,options)=>{
      if(typeof bytes==='string')return write(file,bytes,options)
      write(file,bytes.subarray(0,1),options)
      throw Error('simulated storage limit')
    }
    syncBuiltinESMExports()
  `
  const preload='data:text/javascript,'+encodeURIComponent(fault)
  const result=spawnSync(process.execPath,['--import',preload,script,'--ansi','copy'],
    {cwd,env,input:' sqy',timeout:10000})
  assert.equal(result.status,0,result.stderr.toString())
  assert.match(result.stdout.toString('latin1'),/Save failed/)
  assert.equal(read('copy.paint.json').toString(),original)
  assert.equal(read('copy.ans').toString(),'original')
  assert.equal(read('copy.ans.old.tmp').toString(),'unrelated')
  assert.deepEqual(readdirSync(cwd).sort(),['copy.ans','copy.ans.old.tmp','copy.paint.json'])
})

test('a failed second rename reports partial save and can retry without restarting',async t=>{
  const {cwd,env,script,read,write}=setup(t)
  write('copy.paint.json',JSON.stringify(new Canvas().cells))
  const blocked=join(cwd,'copy.ans')
  mkdirSync(blocked)
  const child=spawn(process.execPath,[script,'--ansi','copy'],{cwd,env,timeout:10000})
  const closed=once(child,'close')
  let output='',started=false,retried=false
  for await(const chunk of child.stdout){
    output+=chunk.toString('latin1')
    if(!started){
      started=true
      child.stdin.write(' s')
    }else if(!retried&&output.includes('Project saved. ANSI export failed.')){
      retried=true
      assert.equal(JSON.parse(read('copy.paint.json')).layers[0].cells[0],'e0█')
      assert.deepEqual(readdirSync(cwd).sort(),['copy.ans','copy.paint.json'])
      rmSync(blocked,{recursive:true})
      child.stdin.end('sq')
    }
  }
  assert.equal((await closed)[0],0)
  assert.equal(retried,true)
  assert.deepEqual(importAnsi(read('copy.ans')),new Canvas().load(JSON.parse(read('copy.paint.json'))).flatten())
  assert.deepEqual(readdirSync(cwd).sort(),['copy.ans','copy.paint.json'])
})

test('CLI import refuses occupied destinations, unsafe names and invalid input',t=>{
  const {run,read,write}=setup(t)
  write('art.ans','source')
  write('taken.paint.json','existing')
  for(const name of ['art','taken','../elsewhere']){
    const result=run(['--import','art.ans',name],'sq')
    assert.notEqual(result.status,0)
    assert.match(result.stderr.toString(),/Choose a new name|short project name/)
  }
  assert.equal(read('art.ans').toString(),'source')
  assert.equal(read('taken.paint.json').toString(),'existing')
  assert.match(run(['--import','art.ans']).stderr.toString(),/NEWNAME/)
  write('oversize.ans',Buffer.alloc(maxImportBytes+1))
  assert.match(run(['--import','oversize.ans','copy']).stderr.toString(),/512 KiB/)
  write('huge.paint.json',Buffer.alloc(3*1024*1024+1))
  assert.match(run(['huge']).stderr.toString(),/3072 KiB/)
  write('bad.ans','\x1b]52;c;SYNTHETIC\x07')
  const failed=run(['--import','bad.ans','copy'])
  assert.match(failed.stderr.toString(),/Unsupported/)
  assert.doesNotMatch(failed.stderr.toString(),/SYNTHETIC/)
  assert.equal(failed.stdout.length,0)
})
