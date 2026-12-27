import test from 'node:test'
import assert from 'node:assert/strict'
import {Layers,blends,maxLayers} from './layers.js'
import {W,H,blank,validate} from './cells.js'

function change(doc,action,value){
  assert.equal(doc.layerAction(action,value),undefined)
}
function mark(doc,cell,at=0){
  doc.commit(doc.cells.with(at,cell))
}

test('legacy import and version 2 preserve hidden, transparent and locked cells independently',()=>{
  const flat=Array(W*H).fill(blank)
  flat[0]='11X'
  const doc=new Layers().load(flat)
  flat[0]=blank
  assert.equal(doc.cells[0],'11X')
  change(doc,'add')
  mark(doc,'37 ')
  change(doc,'rename','Sign')
  change(doc,'blend','add')
  change(doc,'opacity',57)
  change(doc,'visible')
  change(doc,'lock')
  const project=doc.project()
  const copy=new Layers().load(JSON.parse(JSON.stringify(project)))
  assert.equal(project.version,2)
  assert.equal(copy.active,1)
  assert.deepEqual(copy.layers,doc.layers)
  assert.equal(copy.cells[0],'37 ')
  assert.equal(copy.cells[1],null)
  assert.equal(copy.flatten()[0],'11X')
  assert.deepEqual(copy.undo,[])
  project.layers[0].cells[0]='23Y'
  assert.equal(doc.layers[0].cells[0],'11X')
  doc.load(project)
  project.layers[0].cells[0]=blank
  assert.equal(doc.layers[0].cells[0],'23Y')
  assert.deepEqual(doc.undo,[])
})

test('malformed documents are rejected before replacing the current stack or history',()=>{
  const doc=new Layers()
  mark(doc,'53+')
  const saved=doc.layers
  const invalid=[
    undefined,null,{},[],Array(W*H).fill(null),Array(W*H).fill('70\x1b'),
    {...doc.project(),version:1},{...doc.project(),layers:[]},
    {...doc.project(),layers:Array(maxLayers+1).fill(doc.layer)},
    {...doc.project(),active:-1},{...doc.project(),active:1},
    {...doc.project(),active:'0'},{...doc.project(),extra:true},
    {...doc.project(),layers:new Array(1)}
  ]
  for(const item of invalid)assert.throws(()=>doc.load(item))
  for(const fields of [{name:'\n'},{name:' '},{name:'a'.repeat(19)},{name:0},{visible:0},{locked:'false'},
      {opacity:-1},{opacity:101},{opacity:0.5},{opacity:NaN},{opacity:'100'},
      {blend:'hue'},{cells:[]},{cells:new Array(W*H)},{cells:doc.cells.with(2,'78 ')},
      {cells:doc.cells.with(0,'70\x1b')},{extra:1}]){
    const data=doc.project()
    Object.assign(data.layers[0],fields)
    assert.throws(()=>doc.load(data))
  }
  assert.equal(doc.layers,saved)
  assert.equal(doc.undo.length,1)
})

test('reorder and delete change the composite, selection alone is not an edit',()=>{
  const doc=new Layers()
  mark(doc,'a0A')
  change(doc,'add')
  assert.ok(doc.cells.every(c=>c===null))
  mark(doc,'b0B')
  mark(doc,'23 ',1)
  const saved=doc.layers
  const undo=doc.undo.length
  change(doc,'select',0)
  assert.equal(doc.layers,saved)
  assert.equal(doc.undo.length,undo)
  assert.deepEqual(doc.flatten().slice(0,2),['b0B','23 '])
  change(doc,'up')
  assert.equal(doc.active,1)
  assert.deepEqual(doc.flatten().slice(0,2),['a0A',blank])
  change(doc,'down')
  assert.equal(doc.active,0)
  change(doc,'delete')
  assert.equal(doc.active,0)
  assert.equal(doc.layers.length,1)
  assert.deepEqual(doc.flatten().slice(0,2),['b0B','23 '])
  for(let i=0;i<3;i++)doc.history(true)
  assert.equal(doc.layers,saved)
  assert.equal(doc.active,0)
  change(doc,'select',1)
  assert.equal(doc.redo.length,3)
  change(doc,'duplicate')
  assert.equal(doc.active,2)
  assert.equal(doc.redo.length,0)
  mark(doc,'d0D')
  assert.equal(doc.layers[1].cells[0],'b0B')
})

test('layer limits, lock protection and same-value commands preserve history on refusal',()=>{
  const doc=new Layers()
  assert.ok(doc.layerAction('delete'))
  assert.ok(doc.layerAction('down'))
  while(doc.layers.length<maxLayers)change(doc,'add')
  change(doc,'lock')
  const saved=doc.layers
  const count=doc.undo.length
  for(const [action,value] of [['add'],['duplicate'],['up'],['delete'],['flatten'],['select',maxLayers],
      ['rename','    '],['opacity',-1],['blend','bogus']]){
    assert.equal(typeof doc.layerAction(action,value),'string')
  }
  mark(doc,'64X')
  change(doc,'opacity',100)
  change(doc,'blend','normal')
  change(doc,'rename',doc.layer.name)
  assert.equal(doc.layers,saved)
  assert.equal(doc.undo.length,count)
})

test('all four TAF blend modes project the finished foreground and background to ANSI',()=>{
  const doc=new Layers()
  mark(doc,'22x')
  change(doc,'add')
  mark(doc,'33y')
  const expected={normal:'33y',screen:'a3y',multiply:'00y',add:'a2y'}
  for(const mode of blends){
    change(doc,'blend',mode)
    const image=doc.flatten()
    assert.equal(image[0],expected[mode])
    assert.equal(image[1],blank)
    assert.deepEqual(doc.flatten(),image)
    validate(image)
  }
  change(doc,'opacity',49)
  assert.equal(doc.flatten()[0][2],'x')
  change(doc,'opacity',50)
  assert.equal(doc.flatten()[0][2],'y')
  change(doc,'opacity',0)
  assert.equal(doc.flatten()[0],'22x')
})

test('overlapping tints use full RGB precision until the final projection',()=>{
  const doc=new Layers()
  mark(doc,'00x')
  change(doc,'add')
  mark(doc,'11y')
  change(doc,'opacity',30)
  // The first tint rounds to black. Two full-precision tints reach red.
  assert.equal(doc.flatten()[0],'00x')
  change(doc,'duplicate')
  assert.equal(doc.flatten()[0],'11x')
  change(doc,'visible')
  assert.equal(doc.flatten()[0],'00x')
})

test('flatten keeps only visible artwork and can be undone and redone as one edit',()=>{
  const doc=new Layers()
  mark(doc,'a0A')
  change(doc,'add')
  mark(doc,'22+')
  change(doc,'blend','multiply')
  change(doc,'add')
  mark(doc,'47X')
  change(doc,'visible')
  const before=doc.layers,image=doc.flatten()
  change(doc,'flatten')
  const after=doc.layers
  assert.equal(doc.layers.length,1)
  assert.equal(doc.active,0)
  assert.deepEqual(doc.cells,image)
  assert.deepEqual(doc.flatten(),image)
  change(doc,'flatten')
  assert.equal(doc.layers,after)
  doc.history(true)
  assert.equal(doc.layers,before)
  assert.equal(doc.active,2)
  assert.equal(doc.cells[0],'47X')
  doc.history(false)
  assert.equal(doc.layers,after)
  assert.equal(doc.active,0)
})
