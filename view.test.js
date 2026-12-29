import test from 'node:test'
import assert from 'node:assert/strict'
import {Screen} from './vendor/src/term/screen.js'
import {Editor} from './paint.js'
import {draw,tools} from './view.js'
import {sample} from './web/sample.js'
import {Canvas} from './art.js'

test('minimum, classic and wide controls stay within the screen and resolve to the painted action',()=>{
  for(const [cols,rows] of [[32,12],[36,14],[40,12],[48,16],[80,25],[110,28],[120,30],[147,44]]){
    const e=new Editor({canvas:sample(),save(){},publish(){}})
    const s=new Screen(cols,rows),put=s.put.bind(s)
    s.put=(x,y,label,...rest)=>{
      assert.ok(x>=0&&y>=0&&x+label.length<=cols&&y<rows,[cols,rows,e.mode,x,y,label].join(' '))
      return put(x,y,label,...rest)
    }
    for(const mode of ['','layers','palette','tools','preview','rename','quit','publish','delete','flatten']){
      e.mode=mode
      const view=draw(s,e,{color:16})
      if(mode==='tools'||(!mode&&cols>=80)){
        const hits=new Set()
        for(let i=0;i<cols*rows;i++)hits.add(view.hit(i%cols,Math.floor(i/cols))?.key)
        for(const key of Object.keys(tools))assert.ok(hits.has(key),key)
      }
    }
  }
})

test('paste in text mode is one bounded edit and cannot execute shortcuts',async()=>{
  const e=new Editor({save(){throw Error('Unexpected save')}})
  const view=draw(new Screen(80,25),e)
  const paste={name:'paste',text:'qsy\r\nAB'}
  await e.key(paste,view)
  assert.equal(e.dirty,false)
  e.c.tool='text'
  await e.key(paste,view)
  assert.equal(e.c.cells[0][2],'q')
  assert.equal(e.c.cells[81][2],'B')
  assert.equal(e.c.undo.length,1)
  assert.equal(e.mode,'')
  e.c.history(true)
  assert.equal(e.dirty,false)
})

test('sample beam visibility changes output and undo restores exact original cells',()=>{
  const c=sample(),saved=c.flatten()
  c.layerAction('visible')
  assert.notDeepEqual(c.flatten(),saved)
  c.history(true)
  assert.deepEqual(new Canvas().load(c.project()).flatten(),saved)
})
