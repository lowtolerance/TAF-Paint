import {W,H,blank,validate,area} from './cells.js'
import {blendWriter} from './vendor/src/ui/blend.js'
import {nearest16,PALETTE16} from './vendor/src/term/caps.js'
import {Screen} from './vendor/src/term/screen.js'

export const blends=Object.freeze(['normal','screen','multiply','add'])
export const maxLayers=8
const validName=s=>typeof s==='string'&&/^[ -~]{1,18}$/.test(s)&&s.trim().length>0
const validOpacity=n=>Number.isInteger(n)&&n>=0&&n<=100
const validIndex=(i,layers)=>Number.isInteger(i)&&i>=0&&i<layers.length

function layer(name,cells){
  return {name,cells,visible:true,locked:false,opacity:100,blend:'normal'}
}

function fields(data,names){
  return data&&typeof data==='object'&&!Array.isArray(data)&&
    Object.keys(data).length===names.length&&names.every(k=>Object.hasOwn(data,k))
}

function readLayer(data,width,height){
  const count=area(width,height)
  if(!fields(data,['name','cells','visible','locked','opacity','blend'])||
    !validName(data.name)||typeof data.visible!=='boolean'||typeof data.locked!=='boolean'||
    !validOpacity(data.opacity)||!blends.includes(data.blend)||
    !Array.isArray(data.cells)||data.cells.length!==count)
    throw Error('Invalid layer')
  // null is a hole. A literal space is opaque and carries a background.
  validate(data.cells.map(c=>c===null?blank:c),width,height)
  return {...data,cells:data.cells.slice()}
}

// ANSI backgrounds have only eight colors. Match TAF's weighted nearest16
// metric across those eight entries instead of turning off the bright bit.
function nearest8(color){
  if(color<8)return color
  const r=color>>16&255,g=color>>8&255,b=color&255
  let best=Infinity,index=0
  for(let i=0;i<8;i++){
    const [red,green,blue]=PALETTE16[i]
    const distance=2*(red-r)**2+4*(green-g)**2+3*(blue-b)**2
    if(distance<best){best=distance;index=i}
  }
  return index
}

// Layer records and cell arrays are replaced on edit. Old records can be
// shared by the history, an in-progress stroke and the saved revision.
export class Layers {
  constructor(width=W,height=H){
    const count=area(width,height)
    this.width=width
    this.height=height
    this.layers=[layer('Layer 1',Array(count).fill(blank))]
  }
  active=0
  undo=[]
  redo=[]
  #surface

  get layer(){return this.layers[this.active]}
  get canDraw(){return this.layer.visible&&!this.layer.locked}
  get cells(){return this.layer.cells}
  set cells(cells){
    if(cells!==this.cells)this.layers=this.layers.with(this.active,{...this.layer,cells})
  }

  snapshot(){return {active:this.active,layers:this.layers}}
  restore(snapshot){
    this.active=snapshot.active
    this.layers=snapshot.layers
  }
  remember(snapshot){
    if(snapshot.layers===this.layers)return
    this.undo.push(snapshot)
    if(this.undo.length>100)this.undo.shift()
    this.redo=[]
  }
  commit(next){
    if(!this.canDraw||next===this.cells||next.every((v,i)=>v===this.cells[i]))return
    const before=this.snapshot()
    this.cells=next
    this.remember(before)
  }
  history(back){
    const src=back?this.undo:this.redo
    if(!src.length)return
    const target=back?this.redo:this.undo
    target.push(this.snapshot())
    this.restore(src.pop())
  }

  project(){
    const {width,height}=this
    const header=width===W&&height===H?{version:2}:{version:3,width,height}
    return {...header,active:this.active,layers:this.layers.map(l=>({...l,cells:l.cells.slice()}))}
  }
  load(data){
    let next,width=W,height=H
    if(Array.isArray(data)){
      next={active:0,layers:[layer('Layer 1',validate(data).slice())]}
    }else{
      const sized=data?.version===3
      if(sized){
        width=data.width; height=data.height
        area(width,height)
      }
      if(!fields(data,['version','active','layers',...(sized?['width','height']:[])])||(!sized&&data.version!==2)||
        !Array.isArray(data.layers)||data.layers.length>maxLayers||!validIndex(data.active,data.layers))
        throw Error('Invalid Paint project')
      next={active:data.active,layers:Array.from(data.layers,l=>readLayer(l,width,height))}
    }
    this.cancelStroke?.()
    this.width=width
    this.height=height
    this.#surface=undefined
    this.x=Math.min(this.x??0,width-1)
    this.y=Math.min(this.y??0,height-1)
    this.anchor=null
    this.restore(next)
    this.undo=[]
    this.redo=[]
    return this
  }

  flatten(cells=this.cells){
    const {width:W,height:H}=this,count=W*H
    const visible=this.layers.filter(l=>l.visible&&l.opacity>0)
    const source=l=>l===this.layer?cells:l.cells
    // Ordinary opaque edits need no per-cell color conversion.
    if(visible.every(l=>l.blend==='normal'&&l.opacity===100)){
      const image=Array(count).fill(blank)
      for(const l of visible){
        const values=source(l)
        for(let i=0;i<count;i++)if(values[i]!==null)image[i]=values[i]
      }
      return image
    }

    const surface=this.#surface??=new Screen(W,H)
    surface.clear({fg:7,bg:0})
    const put=surface.set.bind(surface)
    for(const l of visible){
      const values=source(l)
      const write=blendWriter(surface,put,{x:0,y:0},
        {frame:{cols:W},blend:l.blend,opacity:l.opacity/100},0,0)
      for(let i=0;i<count;i++){
        const cell=values[i]
        if(cell!==null)write(i%W,Math.floor(i/W),cell[2],parseInt(cell[0],16),+cell[1],0,1)
      }
    }
    // Keep full RGB precision through the stack. Preview and export use
    // exactly the same final projection to the CP437 project palette.
    return surface.ch.map((ch,i)=>{
      const fg=surface.fg[i]
      return (fg<16?fg:nearest16(fg)).toString(16)+nearest8(surface.bg[i])+ch
    })
  }

  layerAction(action,value){
    const {width:W,height:H}=this,count=W*H
    this.endStroke?.()
    const before=this.snapshot()
    const {layer:current,layers,active}=this
    const next=layers.slice()
    let index=active
    switch(action){
      case 'select':
        if(!validIndex(value,layers))return 'No such layer'
        this.anchor=null
        this.active=value
        return
      case 'add':
      case 'duplicate':{
        if(layers.length>=maxLayers)return 'Limit of '+maxLayers+' layers'
        let n=1
        while(layers.some(l=>l.name==='Layer '+n))n++
        const added=action==='add'?layer('Layer '+n,Array(count).fill(null)):
          {...current,name:current.name.slice(0,13)+' copy',locked:false,cells:current.cells.slice()}
        next.splice(++index,0,added)
        break
      }
      case 'delete':
        if(layers.length===1)return 'Keep at least one layer'
        if(current.locked)return 'Unlock this layer first'
        next.splice(index,1)
        index=Math.min(index,next.length-1)
        break
      case 'up':
      case 'down':
        index+=action==='up'?1:-1
        if(!validIndex(index,layers))return action==='up'?'Already at top':'Already at bottom'
        next[active]=layers[index]
        next[index]=current
        break
      case 'shift':{
        if(!this.canDraw)return 'Show and unlock the layer to move it'
        if(!['up','down','left','right'].includes(value))return 'Choose a direction'
        const dx=Number(value==='right')-Number(value==='left')
        const dy=Number(value==='down')-Number(value==='up')
        const moved=Array(count).fill(null)
        for(let y=Math.max(0,-dy);y<H-Math.max(0,dy);y++)
          for(let x=Math.max(0,-dx);x<W-Math.max(0,dx);x++)
            moved[(y+dy)*W+x+dx]=current.cells[y*W+x]
        this.commit(moved)
        this.anchor=null
        return
      }
      case 'flatten':
        if(layers.some(l=>l.locked))return 'Unlock all layers before flattening'
        if(layers.length===1&&current.visible&&current.opacity===100&&
           current.blend==='normal'&&!current.cells.includes(null))return
        next.splice(0,layers.length,layer('Layer 1',this.flatten()))
        index=0
        break
      case 'visible':
      case 'lock':
      case 'rename':
      case 'blend':
      case 'opacity':{
        const field=action==='rename'?'name':action==='lock'?'locked':action
        if(action==='visible'||action==='lock')value=!current[field]
        if(action==='rename'&&!validName(value))return 'Use 1-18 printable characters'
        if(action==='blend'&&!blends.includes(value))return 'Unknown blend mode'
        if(action==='opacity'&&!validOpacity(value))return 'Use a whole percentage from 0 to 100'
        if(value===current[field])return
        next[active]={...current,[field]:value}
        break
      }
      default:return 'Unknown layer action'
    }
    this.anchor=null
    this.layers=next
    this.active=index
    this.remember(before)
  }
}
