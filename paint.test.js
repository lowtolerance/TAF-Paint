import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {TerminalSession} from './vendor/src/session/index.js'
import {MemoryTransport} from './vendor/src/transport/memory.js'
import {runApp} from './vendor/src/runtime/index.js'
import {makeCaps} from './vendor/src/term/caps.js'
import {paint} from './paint.js'
import {Canvas,ansi} from './art.js'
import {galleryServices} from './nightline.js'

test('rectangle bounds fill, history and line endpoints',()=>{
  const c=new Canvas()
  c.tool='rect';c.stamp();c.x=c.y=4;c.stamp()
  c.tool='fill';c.x=c.y=2;c.fg=3;c.stamp()
  assert.equal(c.cells.filter(x=>x===c.ink).length,9)
  c.history(true);assert.equal(c.cells[c.pos],'70 ')
  c.history(false);assert.equal(c.cells[c.pos],c.ink)
  c.tool='line';c.stamp();c.x=79;c.y=24;c.stamp()
  assert.equal(c.cells[1999],c.ink)
})
test('ANSI has CP437 blocks and a bounded SAUCE record',()=>{
  const c=new Canvas();c.stamp()
  const b=ansi(c.cells,'Sky','Artist')
  assert.ok(b.includes(219))
  assert.equal(b.subarray(-128,-121).toString(),'SAUCE00')
  assert.equal(b.readUInt32LE(b.length-38),b.length-129)
  c.cells[1]='70\x1b'
  assert.throws(()=>ansi(c.cells,'bad'))
})
async function drive(input,services={}){
  const canvas=new Canvas()
  const transport=new MemoryTransport({caps:makeCaps('modern',{mouse:'sgr'}),capacity:100})
  const session=new TerminalSession(transport)
  try{
    const task=runApp(session,paint,{canvas,...services})
    for(const s of input){
      transport.send(Buffer.from(s))
      await new Promise(resolve=>setImmediate(resolve))
    }
    await task
    return canvas
  }finally{session.close()}
}
test('TAF keyboard and save',async()=>{
  let data
  const c=await drive(['\x1b[C',' ','s','q'],{save:v=>data=v})
  assert.equal(data[1],c.ink)
})
test('TAF SGR click uses zero based canvas cells',async()=>{
  const c=await drive(['\x1b[<0;5;6M','\x1b[<0;5;6m','q','y'])
  assert.equal(c.cells[164],c.ink)
  assert.equal(c.cells.filter(x=>x===c.ink).length,1)
})
for(const live of [true,false])test('gallery '+(live?'live':'moderated'),async t=>{
  const dir=mkdtempSync(join(tmpdir(),'paint-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const a={id:7,gallery:1}
  let permitted=true,notifications=0,calls=0
  const session={user:{id:2,level:10,handle:'artist'},hub:{online:()=>[],changed(){}},str:()=>''}
  const ctx={files:{areas:()=>[a],area:()=>a},users:{sysopIds:()=>[1]},msg:{notify(){notifications++}},
    transfers:{tempPath:()=>join(dir,'upload'),async ingestUpload(id,tmp,name,user,level){
      assert.deepEqual([id,user,level],[7,2,10])
      assert.match(name,/^PA[A-F0-9]{6}\.ANS$/)
      const data=readFileSync(tmp)
      assert.equal(data.subarray(-121,-118).toString(),'Sky')
      assert.equal(data.subarray(-86,-80).toString(),'artist')
      calls++
      return {live,file:{name}}
    }}}
  const services=galleryServices(session,ctx,()=>true,()=>permitted)
  await drive([' ','p','Sky','\r','q'],{publish:services.publish})
  assert.equal(calls,1)
  assert.equal(notifications,live?0:1)
  permitted=false
  await assert.rejects(services.publish(new Canvas().cells,'Sky'))
  assert.equal(calls,1)
})

import {uploadLink} from './upload.js'
test('one-use Nightline upload link posts raw ANSI and refuses redirects',async()=>{
  const link='https://nightlinebbs.com/ul/'+'a'.repeat(24)
  assert.throws(()=>uploadLink(link.replace('https','http')))
  assert.throws(()=>uploadLink(link.replace('.com','.com.example.org')))
  const post=uploadLink(link,'Guest',async(url,r)=>{
    assert.equal(url,link)
    assert.equal(r.redirect,'error')
    assert.equal(r.method,'POST')
    assert.match(r.headers['x-filename'],/\.ANS$/)
    assert.equal(r.body.subarray(-128,-121).toString(),'SAUCE00')
    return Response.json({ok:true})
  })
  assert.match(await post(new Canvas().cells,'Sky'),/Submitted/)
  await assert.rejects(post(new Canvas().cells,'Sky'))
})
test('80-column immediate wrap preserves the last row',()=>{
  const c=new Canvas()
  c.x=79;c.y=24;c.stamp()
  const b=ansi(c.cells,'edge')
  const raster=b.subarray(0,-129).toString('latin1').replace(/\x1b\[[0-9;]+m/g,'')
  assert.equal(raster.length,2000)
  assert.equal(raster.charCodeAt(1999),219)
})

test('negotiated SGR brush fills gaps and undoes the entire drag once',async()=>{
  const c=await drive(['\x1b[<0;5;6M','\x1b[<32;9;6M','\x1b[<0;10;6m','q','y'])
  assert.deepEqual(c.cells.slice(164,170),Array(6).fill(c.ink))
  assert.equal(c.undo.length,1)
  c.history(true)
  assert.ok(c.cells.every(v=>v==='70 '))
  c.history(false)
  assert.deepEqual(c.cells.slice(164,170),Array(6).fill(c.ink))
})
test('leaving the canvas cancels motion and keyboard edits remain independent',async()=>{
  const c=await drive(['\x1b[<0;5;6M','\x1b[<32;9;1M','\x1b[<32;9;6M','\x1b[C',' ','q','y'])
  assert.equal(c.cells.filter(v=>v===c.ink).length,2)
  assert.equal(c.undo.length,2)
})
