import test from 'node:test'
import assert from 'node:assert/strict'
import {Canvas,W,H,glyphs,validate,ansi} from './art.js'
import {decodeCP437} from './vendor/src/term/cp437.js'

function at(c,x,y){
  c.x=x;c.y=y
  return c
}

test('the glyph palette round-trips through the actual CP437 export',()=>{
  const c=new Canvas()
  for(const [i,glyph] of [...glyphs].entries()){
    c.char=glyph
    at(c,i,0).stamp()
  }
  const body=decodeCP437(ansi(c.cells,'palette').subarray(0,-129)).replace(/\x1b\[[0-9;]+m/g,'')
  assert.equal(body.length,W*H)
  assert.equal(body.slice(0,glyphs.length),glyphs)
  assert.equal(new Set(glyphs).size,glyphs.length)
})

test('SAUCE export sanitizes and bounds text and records the little-endian data size',()=>{
  const c=new Canvas()
  const bytes=ansi(c.flatten(),'\x1b'+'x'.repeat(40),'M\nE')
  assert.equal(bytes.at(-129),26)
  const meta=bytes.subarray(-128)
  assert.equal(meta.subarray(0,42).toString(),'SAUCE00?'+'x'.repeat(34))
  assert.equal(meta.subarray(42,62).toString(),'M?E'.padEnd(20))
  assert.match(meta.subarray(82,90).toString(),/^\d{8}$/)
  assert.equal(meta.readUInt32LE(90),bytes.length-129)
  assert.equal(meta.readUInt16LE(96),W)
  assert.equal(meta.readUInt16LE(98),H)
})

for(const [tool,count] of [['line',5],['rect',14],['solid',20],['ellipse',10]]){
  test(tool+' preview has no side effects and matches the final stamp',()=>{
    const c=new Canvas(),original=c.cells
    c.tool=tool
    at(c,79,24).stamp()
    const preview=at(c,75,21).preview()
    assert.equal(c.cells,original)
    assert.equal(c.undo.length,0)
    assert.deepEqual(c.anchor,[79,24])
    assert.equal(preview.filter(v=>v===c.ink).length,count)
    for(const [i,cell] of preview.entries())
      if(cell===c.ink)assert.ok(i%W>=75&&i>=21*W)
    c.stamp()
    assert.deepEqual(c.cells,preview)
    assert.equal(c.anchor,null)
    c.history(true)
    assert.equal(c.cells,original)
    at(c,75,21).stamp()
    assert.deepEqual(at(c,79,24).preview(),preview)
    c.history(false)
    assert.deepEqual(c.cells,preview)
    assert.equal(c.anchor,null)
  })
}

test('ellipse is symmetric at odd and even dimensions, including degenerate boxes',()=>{
  for(const [w,h] of [[1,1],[1,25],[80,1],[2,3],[7,16],[10,5],[80,25]]){
    const c=new Canvas()
    c.tool='ellipse';c.stamp()
    at(c,w-1,h-1).stamp()
    validate(c.cells)
    const hit=(x,y)=>c.cells[y*W+x]===c.ink
    for(let y=0;y<h;y++){
      let count=0
      for(let x=0;x<w;x++){
        if(hit(x,y))count++
        assert.equal(hit(x,y),hit(w-1-x,y))
        assert.equal(hit(x,y),hit(x,h-1-y))
      }
      assert.ok(count>0)
    }
    if(w===1||h===1)assert.equal(c.cells.filter(v=>v===c.ink).length,w*h)
    if(w>2&&h>2)assert.equal(hit(w>>1,h>>1),false)
  }
})

test('copy preserves styled blanks, repeats and clips instead of wrapping or smearing',()=>{
  const c=new Canvas(),source=['f3A','70 ','c1B','25 ']
  c.cells[0]=source[0];c.cells[W]=source[2];c.cells[W+1]=source[3]
  c.cells[2]='e0#'
  const original=c.cells
  c.tool='paste';c.stamp()
  assert.equal(c.cells,original)
  c.tool='copy';at(c,1,1).stamp();at(c,0,0).stamp()
  assert.deepEqual(c.clipboard,{width:2,height:2,cells:source})
  assert.equal(c.tool,'paste')
  assert.equal(c.pos,0)
  assert.deepEqual(c.preview(),original)
  assert.equal(c.undo.length,0)
  const preview=at(c,1,0).preview()
  assert.equal(c.cells,original)
  c.stamp()
  assert.deepEqual(c.cells,preview)
  assert.deepEqual([c.cells[1],c.cells[2],c.cells[W+1],c.cells[W+2]],source)
  at(c,W-1,0).stamp()
  assert.equal(c.cells[W-1],source[0])
  assert.equal(c.cells[W],source[2])
  assert.equal(c.cells[2*W-1],source[2])
  assert.equal(c.cells[2*W],'70 ')
  at(c,W-1,H-1).stamp()
  validate(c.cells)
  assert.equal(c.cells.at(-1),source[0])
  for(let i=0;i<3;i++)c.history(true)
  assert.equal(c.cells,original)
  assert.deepEqual(c.clipboard.cells,source)
})

test('mirrored brush and eraser interpolate sparse moves as one edit each',()=>{
  const c=new Canvas(),blank=c.cells
  c.mirror=true
  c.beginStroke()
  assert.ok(c.stroking)
  const first=c.cells
  at(c,12,0).extendStroke()
  at(c,12,24).extendStroke()
  at(c,0,12).extendStroke()
  c.endStroke()
  const drawn=c.cells
  assert.equal(first[1],'70 ')
  assert.equal(c.stroking,false)
  assert.equal(c.undo.length,1)
  for(let i=0;i<=12;i++){
    for(const x of [i,W-1-i]){
      assert.equal(drawn[x],c.ink)
      assert.equal(drawn[(i+12)*W+x],c.ink)
    }
  }
  for(let y=0;y<H;y++)assert.equal(drawn[y*W+12],c.ink)
  c.tool='erase'
  at(c,0,0).beginStroke()
  at(c,12,0).extendStroke()
  c.endStroke()
  assert.equal(c.cells[0],null)
  assert.deepEqual(c.flatten().slice(0,W),blank.slice(0,W))
  c.history(true);assert.equal(c.cells,drawn)
  c.history(true);assert.equal(c.cells,blank)
  c.history(false);assert.equal(c.cells,drawn)
})

test('copy keeps transparent cells distinct from opaque spaces on paste',()=>{
  const c=new Canvas()
  c.tool='erase';c.stamp()
  c.tool='brush'
  at(c,3,0).stamp();at(c,4,0).stamp()
  c.tool='copy'
  at(c,0,0).stamp();at(c,1,0).stamp()
  assert.deepEqual(c.clipboard.cells,[null,'70 '])
  const preview=at(c,3,0).preview()
  assert.deepEqual(preview.slice(3,5),[c.ink,'70 '])
  c.stamp()
  assert.deepEqual(c.cells,preview)
})

for(const action of ['visible','lock'])test(action+' prevents drawing but allows copy and composite pick',()=>{
  const c=new Canvas()
  c.char='A';c.stamp()
  c.layerAction('add')
  c.char='B';c.stamp()
  c.layerAction(action)
  const saved=c.layers,undo=c.undo.length
  c.char='C';c.beginStroke()
  assert.equal(c.stroking,false)
  for(const tool of ['brush','erase','line','solid','fill','text']){
    c.tool=tool;c.stamp()
    assert.equal(c.anchor,null)
    assert.equal(c.preview(),c.cells)
  }
  c.tool='pick';c.stamp()
  assert.equal(c.char,action==='visible'?'A':'B')
  c.tool='copy';c.stamp();c.stamp()
  assert.equal(c.clipboard.cells[0][2],'B')
  at(c,2,0).stamp()
  assert.equal(c.preview(),c.cells)
  assert.equal(c.layers,saved)
  assert.equal(c.undo.length,undo)
})

test('composited shape preview matches a blended commit and erasing reveals the layer below',()=>{
  const c=new Canvas()
  c.char='A';c.fg=1;c.stamp()
  c.layerAction('add')
  c.layerAction('blend','screen')
  c.char='B';c.fg=4;c.tool='line';c.stamp()
  const before=c.layers
  const display=at(c,3,0).flatten(c.preview())
  assert.equal(c.layers,before)
  c.stamp()
  assert.deepEqual(c.flatten(),display)
  at(c,0,0).tool='pick';c.stamp()
  assert.equal(c.ink,display[0])
  c.tool='erase';c.stamp()
  assert.equal(c.cells[0],null)
  assert.equal(c.flatten()[0],'10A')
  c.history(true)
  assert.deepEqual(c.flatten(),display)
  c.history(true)
  assert.equal(c.layers,before)
})

test('canceled and unchanged strokes preserve saved references and redo',()=>{
  const c=new Canvas()
  c.stamp()
  const saved=c.cells
  at(c,1,0).stamp()
  const second=c.cells
  c.history(true)
  c.beginStroke()
  at(c,W-1,H-1).extendStroke()
  c.cancelStroke()
  assert.equal(c.cells,saved)
  at(c,0,0).beginStroke()
  at(c,-1,0).extendStroke()
  c.endStroke()
  assert.equal(c.cells,saved)
  assert.equal(c.undo.length,1)
  c.history(false)
  assert.equal(c.cells,second)
})

test('100-entry history discards only the oldest edits and clears redo on a new edit',()=>{
  const c=new Canvas()
  c.stamp()
  const first=c.cells
  for(let i=1;i<=100;i++)at(c,i%W,Math.floor(i/W)).stamp()
  assert.equal(c.undo.length,100)
  for(let i=0;i<101;i++)c.history(true)
  assert.equal(c.cells,first)
  c.stamp()
  assert.equal(c.redo.length,0)
})
