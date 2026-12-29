import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,existsSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {spawnSync} from 'node:child_process'
import {TerminalSession} from './vendor/src/session/index.js'
import {MemoryTransport} from './vendor/src/transport/memory.js'
import {makeCaps} from './vendor/src/term/caps.js'
import {runApp} from './vendor/src/runtime/index.js'
import {importAnsi} from './import-art.js'

const fixture=`import { canReadArea } from './access.js'
export const actions=[['R', 'random']]
export async function gallery(session,ctx){
  const total=0, flash=(s,msg)=>s.notice=msg
  for(const lower of ['p']){
    if (lower === 'r' && total) break
  }
}`

function checkout(t){
  const root=mkdtempSync(join(tmpdir(),'taf-gallery-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const apps=join(root,'bbs','src','apps')
  const file=join(apps,'gallery.js'),target=join(apps,'taf-paint')
  mkdirSync(apps,{recursive:true})
  writeFileSync(join(root,'package.json'),'{"type":"module"}')
  writeFileSync(join(apps,'access.js'),'export const canReadArea=()=>true, canUploadArea=s=>s.allowed')
  writeFileSync(file,fixture)
  const script=fileURLToPath(new URL('./install.js',import.meta.url))
  const install=()=>spawnSync(process.execPath,[script,root],{encoding:'utf8',timeout:10000})
  return {root,file,target,install}
}

test('installed gallery uses the board keyboard and publishes only the flattened ANSI',async t=>{
  const {root,file,target,install}=checkout(t)
  const result=install()
  assert.equal(result.status,0,result.stderr)
  const {actions,gallery}=await import(pathToFileURL(file).href)
  assert.deepEqual(actions.at(-1),['P','paint'])
  for(const path of ['main.js','upload.js','import-art.js','local-host.js','vendor/src/session'])
    assert.equal(existsSync(join(target,path)),false)
  const wire=new MemoryTransport({caps:makeCaps('modern',{mouse:'sgr'}),capacity:64})
  const terminal=new TerminalSession(wire)
  t.after(()=>terminal.close())
  const keys=[...' anba','\x1b[C',...' .pSky\rqy']
  let bytes,changes=0
  const area={id:12,gallery:true}
  const tmp=join(root,'upload')
  const ctx={
    files:{areas:()=>[area],area:()=>area},
    transfers:{
      tempPath:()=>tmp,
      async ingestUpload(id,path,name){
        assert.equal(id,area.id)
        assert.match(name,/^PA[A-F0-9]{6}\.ANS$/)
        bytes=readFileSync(path)
        return {live:true}
      }
    }
  }
  const session={
    user:{id:5,level:20,handle:'Artist'},hub:{changed(){changes++}},
    key(reader){
      assert.ok(keys.length,'unexpected keyboard read')
      wire.send(Buffer.from(keys.shift()))
      return reader()
    },
    runApp:(app,services)=>runApp(terminal,app,services)
  }
  await gallery(session,ctx)
  assert.match(session.notice,/No gallery area/)
  assert.equal(wire.take().length,0)
  session.allowed=true
  await gallery(session,ctx)
  assert.equal(keys.length,0)
  assert.equal(changes,1)
  assert.equal(existsSync(tmp),false)
  assert.doesNotMatch(Buffer.concat(wire.take()).toString('latin1'),/\x1b\[\?100[02]h/)
  assert.equal(bytes.subarray(-121,-118).toString(),'Sky')
  assert.equal(bytes.subarray(-86,-80).toString(),'Artist')
  const imported=importAnsi(bytes)
  const cells=Array.isArray(imported)?imported:imported.layers[0].cells
  assert.equal(cells[0][2],'█')
  assert.equal(cells[1][2],'█')
  assert.equal(cells[2],'70 ')
})

test('installer refuses unsupported galleries and repeat installs without modifying files',t=>{
  const {file,target,install}=checkout(t)
  writeFileSync(file,'// unsupported')
  assert.match(install().stderr,/Unsupported gallery version/)
  assert.equal(readFileSync(file,'utf8'),'// unsupported')
  assert.equal(existsSync(target),false)
  writeFileSync(file,fixture)
  assert.equal(install().status,0)
  const first=readFileSync(file,'utf8')
  assert.match(install().stderr,/Already installed/)
  assert.equal(readFileSync(file,'utf8'),first)
})
