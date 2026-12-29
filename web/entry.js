import {paintCells,encodeFrame} from 'taf-painter'
import {mount} from '@lowtolerance/taf/web'
import {presentation} from 'taf-page-presentation'
import {Buffer as PageBuffer} from 'taf-page-buffer'
import {Canvas,ansi} from '../art.js'
import {workspace} from '../view.js'
import {paint} from '../paint.js'
import {importAnsi,maxImportBytes} from '../import-art.js'
import {sample} from './sample.js'

// parseSauce needs three additional Buffer operations on the imported data.
// Keep this extension local to those bytes and their subarrays.
class ArtBytes extends PageBuffer {
  readUInt16LE(i){return new DataView(this.buffer,this.byteOffset,this.byteLength).getUint16(i,true)}
  readUInt32LE(i){return new DataView(this.buffer,this.byteOffset,this.byteLength).getUint32(i,true)}
  toString(encoding,start,end){
    return start===undefined?super.toString(encoding):this.subarray(start,end).toString(encoding)
  }
}

const el=id=>document.getElementById(id)
let app,canvas,name,saved,next,grid
const unsaved=()=>!!app&&canvas.layers!==saved
const map=el('map'),context=map.getContext('2d',{alpha:false})
let location
function overview(cells,view){
  if(!map.clientWidth)return
  const {width:W,height:H}=canvas
  if(map.width!==W*10)map.width=W*10
  if(map.height!==H*20)map.height=H*20
  map.style.aspectRatio=W+'/'+(2*H)
  const frame=encodeFrame({cols:W,rows:H,cursor:{visible:false},ch:cells.map(v=>v[2]),
    fg:cells.map(v=>parseInt(v[0],16)),bg:cells.map(v=>+v[1]),at:new Uint8Array(W*H)})
  paintCells(context,frame)
  context.strokeStyle='#61ebce'
  context.lineWidth=3
  context.strokeRect(view.left*10+1.5,view.top*20+1.5,view.width*10-3,view.height*20-3)
}
map.onclick=event=>{
  if(!app)return
  const rect=map.getBoundingClientRect()
  location={x:Math.floor(canvas.width*(event.clientX-rect.left)/rect.width),
    y:Math.floor(canvas.height*(event.clientY-rect.top)/rect.height)}
  app.focus()
  document.querySelector('[data-taf=screen]').dispatchEvent(new KeyboardEvent('keydown',{key:'F6'}))
}
function download(data,suffix){
  const href=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}))
  const link=document.createElement('a')
  link.href=href
  link.download=name+suffix
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(()=>URL.revokeObjectURL(href),30000)
  el('message').textContent='Requested download of '+link.download
}
function save(cells,project){
  download(JSON.stringify(project),'.paint.json')
  return 'Download requested. Check your saved copy before leaving.'
}
function ended(message){
  app=null
  el('save').disabled=el('export').disabled=true
  el('notice').hidden=false
  context.clearRect(0,0,map.width,map.height)
  el('notice').querySelector('p').textContent=message
}
function open(project,title,dirty=false){
  app?.close()
  location=null
  canvas=project;name=title;saved=dirty?null:canvas.layers
  el('name').textContent=title+'.paint.json'
  el('notice').hidden=true
  el('save').disabled=el('export').disabled=false
  // Keep the reader in the page host. Paint receives only a semantic callback.
  let reader
  const services={canvas,save,name,dirty,downloadOnly:true,describe:items=>reader?.(items),overview,
    locate(){const point=location;location=null;return point}}
  app=mount(ui=>{
    grid=ui.screen
    reader=presentation.get(ui).onSemantics
    return paint(ui)
  },{root:document.body,id:'taf-paint',minCols:32,minRows:12,cellWidth:10,services,
    onExit:()=>ended('Paint closed.'),onError:()=>ended('Paint stopped. Open a project or start again.')})
}
function replace(project,title,dirty){
  const start=()=>{
    open(project,title,dirty)
    el('message').textContent='A opens layers. G opens ink. K shows all tools.'
  }
  if(unsaved()){next=start;el('replace').showModal()}
  else start()
}
el('keep').onclick=()=>el('replace').close()
el('discard').onclick=()=>{const start=next;el('replace').close();start()}
el('replace').onclose=()=>{next=null;app?.focus()}
el('open').onclick=()=>el('file').click()
el('file').onchange=async event=>{
  const [file]=event.target.files
  event.target.value=''
  if(!file)return
  try{
    const isAnsi=/\.ans$/i.test(file.name)
    if(!isAnsi&&!/\.json$/i.test(file.name))throw Error('Choose a Paint project or ANSI file')
    if(file.size>(isAnsi?maxImportBytes:3145728))throw Error('File too large')
    const data=isAnsi?importAnsi(new ArtBytes(await file.arrayBuffer())):JSON.parse(await file.text())
    const title=file.name.replace(/(\.paint)?\.(json|ans)$/i,'').replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,35)
    replace(new Canvas().load(data),title||'untitled',isAnsi)
  }catch(err){
    el('message').textContent=err instanceof SyntaxError?'Invalid JSON project':err.message
    app?.focus()
  }
}
el('sample').onclick=()=>replace(sample(),'beacon')
el('new').onclick=el('restart').onclick=()=>{
  const {width,height}=workspace(grid)
  replace(new Canvas(width,height),'untitled')
}
el('custom').onclick=() => {
  const {width,height}=workspace(grid)
  const answer=window.prompt('New canvas in cells (width x height). Use 80x25 for classic ANSI.',width+'x'+height)
  if(answer===null)return
  const match=/^(\d{1,3})\s*x\s*(\d{1,3})$/i.exec(answer.trim())
  if(!match||+match[1]<1||+match[1]>300||+match[2]<1||+match[2]>120){
    el('message').textContent='Choose 1–300 columns and 1–120 rows.'
    return
  }
  replace(new Canvas(+match[1],+match[2]),'untitled')
}
el('export').onclick=()=>{download(ansi(canvas.flatten(),name,'',canvas),'.ans');app.focus()}
// Invoke the same command as the in-app Save button, preserving dirty history.
el('save').onclick=()=>{
  const target=document.querySelector('[data-taf=screen]')
  app.focus()
  target.dispatchEvent(new KeyboardEvent('keydown',{key:'s',ctrlKey:true}))
}
window.addEventListener('beforeunload',event=>{
  if(unsaved()){event.preventDefault();event.returnValue=true}
})
open(sample(),'beacon')
