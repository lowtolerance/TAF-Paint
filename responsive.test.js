import test from 'node:test'
import assert from 'node:assert/strict'
import {Canvas,ansi} from './art.js'
import {Editor} from './paint.js'
import {draw,workspace} from './view.js'
import {Screen} from './vendor/src/term/screen.js'
import {importAnsi} from './import-art.js'

for(const [cols,rows] of [[32,12],[40,14],[80,25],[110,28],[132,43],[180,50],[300,120]]){
  test('new document and rotation at '+cols+'x'+rows,async()=>{
    const s=new Screen(cols,rows)
    const {width,height,dock}=workspace(s)
    assert.equal(width,cols-dock)
    assert.equal(height,rows-5)
    const c=new Canvas(width,height)
    const e=new Editor({canvas:c})
    const v=draw(s,e)
    assert.deepEqual(v.hit(width-1,height+2),{x:width-1,y:height-1})
    c.x=width-1;c.y=height-1;c.char='A';c.stamp()
    assert.equal(c.cells.at(-1),'e0A')
    c.layerAction('add')
    c.char='B';c.stamp()
    c.history(true)
    assert.equal(c.flatten().at(-1),'e0A')
    c.history(false)
    const doc=c.project()
    assert.deepEqual(new Canvas().load(doc).project(),doc)
    for(const [w,h] of [[40,14],[132,43],[cols,rows]]){
      const frame=draw(new Screen(w,h),e)
      assert.equal(frame.current,'e0B')
      assert.deepEqual(c.project(),doc)
      assert.ok(frame.left+frame.width>c.x&&frame.top+frame.height>c.y)
    }
    const bytes=ansi(c.flatten(),'Round trip','',c)
    assert.deepEqual(new Canvas().load(importAnsi(bytes)).flatten(),c.flatten())
  })
}
test('size validation precedes allocation and failed load keeps the document',()=>{
  const c=new Canvas(44,15),doc=c.project()
  for(const width of [0,-1,1.5,301,Infinity,'80']){
    assert.throws(()=>c.load({...doc,width}))
    assert.throws(()=>new Canvas(width,20))
  }
  assert.deepEqual(c.project(),doc)
  assert.equal(new Canvas().project().version,2)
})
