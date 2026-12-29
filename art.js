import {encodeCP437} from './vendor/src/term/cp437.js'
import {W,H,validate} from './cells.js'
import {Layers} from './layers.js'

export {W,H,blank,glyphs,validate} from './cells.js'
export const shapeTools=Object.freeze(['line','rect','solid','ellipse','copy'])

function inside(x,y,{width:W,height:H}){
  return Number.isInteger(x)&&x>=0&&x<W&&Number.isInteger(y)&&y>=0&&y<H
}

// Interpolate in cell coordinates so a coalesced drag doesn't leave gaps.
function line(a,b,x,y,put){
  const n=Math.max(1,Math.abs(x-a),Math.abs(y-b))
  for(let i=0;i<=n;i++)
    put(Math.round(a+(x-a)*i/n),Math.round(b+(y-b)*i/n))
}

function bounds([a,b],x,y){
  return {left:Math.min(a,x),top:Math.min(b,y),right:Math.max(a,x),bottom:Math.max(b,y)}
}

function shape(next,tool,anchor,x,y,ink,W){
  const put=(u,v)=>{next[v*W+u]=ink}
  if(tool==='line'||anchor[0]===x||anchor[1]===y)return line(...anchor,x,y,put)
  const {left,top,right,bottom}=bounds(anchor,x,y)
  if(tool==='ellipse'){
    // Sample both axes. Mirroring the rounded inset keeps even boxes
    // symmetric and covers steep sides as well as shallow arcs.
    const dx=right-left,dy=bottom-top
    const inset=(i,d,h)=>Math.round(h/2*(1-Math.sqrt(1-((2*i-d)/d)**2)))
    for(let u=left;u<=right;u++){
      const offset=inset(u-left,dx,dy)
      put(u,top+offset);put(u,bottom-offset)
    }
    for(let v=top;v<=bottom;v++){
      const offset=inset(v-top,dy,dx)
      put(left+offset,v);put(right-offset,v)
    }
  }else{
    for(let v=top;v<=bottom;v++){
      if(tool==='solid'||v===top||v===bottom)next.fill(ink,v*W+left,v*W+right+1)
      else{put(left,v);put(right,v)}
    }
  }
}

export class Canvas extends Layers {
  x=0; y=0; fg=14; bg=0; char='█'; tool='brush'; anchor=null
  mirror=false; clipboard=null
  #stroke=null
  get ink(){return this.fg.toString(16)+this.bg+this.char}
  get pos(){return this.y*this.width+this.x}
  get stroking(){return this.#stroke!==null}

  history(back){
    this.endStroke()
    this.anchor=null
    return super.history(back)
  }

  beginStroke(){
    this.endStroke()
    const {tool,x,y,mirror}=this
    if(!this.canDraw||!inside(x,y,this)||(tool!=='brush'&&tool!=='erase'))return
    this.#stroke={before:this.snapshot(),x,y,mirror,ink:tool==='erase'?null:this.ink}
    this.extendStroke()
  }
  extendStroke(){
    const {width:W,height:H}=this
    const stroke=this.#stroke
    const {x,y}=this
    if(!stroke||!this.canDraw||!inside(x,y,this))return
    // Never mutate a snapshot already held by a save, undo or publish.
    let next=this.cells
    const set=i=>{
      if(next[i]===stroke.ink)return
      if(next===this.cells)next=this.cells.slice()
      next[i]=stroke.ink
    }
    line(stroke.x,stroke.y,x,y,(u,v)=>{
      set(v*W+u)
      if(stroke.mirror)set(v*W+W-1-u)
    })
    if(next!==this.cells)this.cells=next
    stroke.x=x;stroke.y=y
  }
  endStroke(){
    if(this.#stroke)this.remember(this.#stroke.before)
    this.#stroke=null
  }
  cancelStroke(){
    if(this.#stroke)this.restore(this.#stroke.before)
    this.#stroke=null
  }

  // The second stamp uses this same raster. A moving endpoint never dirties
  // a document or changes what a save or a gallery submission sees.
  preview(){
    const {width:W,height:H}=this
    const {x,y,tool,ink,cells,anchor,clipboard}=this
    if(!this.canDraw||!inside(x,y,this))return cells
    if(tool==='paste'&&clipboard){
      const next=cells.slice()
      const {width,height,cells:source}=clipboard
      for(let v=0;v<height&&v+y<H;v++)
        for(let u=0;u<width&&u+x<W;u++){
          const pixel=source[v*width+u]
          if(pixel!==null)next[(y+v)*W+x+u]=pixel
        }
      return next
    }
    if(!anchor||tool==='copy'||!shapeTools.includes(tool))return cells
    const next=cells.slice()
    shape(next,tool,anchor,x,y,ink,W)
    return next
  }

  stamp(){
    const {width:W,height:H}=this
    this.endStroke()
    const {x,y,pos,tool,ink,cells,anchor}=this
    if(!inside(x,y,this)||(!this.canDraw&&tool!=='pick'&&tool!=='copy'))return
    if(tool==='brush'||tool==='erase'){
      this.beginStroke()
      this.endStroke()
      return
    }
    if(tool==='pick'){
      const c=this.flatten()[pos]
      this.fg=parseInt(c[0],16); this.bg=+c[1]; this.char=c[2]; this.tool='brush'
      return
    }
    if(shapeTools.includes(tool)&&!anchor){this.anchor=[x,y];return}
    if(tool==='copy'){
      const {left,top,right,bottom}=bounds(anchor,x,y)
      const source=[]
      for(let v=top;v<=bottom;v++)source.push(...cells.slice(v*W+left,v*W+right+1))
      this.clipboard={width:right-left+1,height:bottom-top+1,cells:source}
      this.tool='paste'
      this.x=left;this.y=top
      this.anchor=null
      return
    }
    if(tool==='paste'||shapeTools.includes(tool)){
      this.commit(this.preview())
      this.anchor=null
      return
    }
    const next=cells.slice()
    if(tool==='fill'){
      const old=cells[pos], stack=[pos]
      if(old===ink)return
      while(stack.length){
        const p=stack.pop()
        if(next[p]!==old)continue
        next[p]=ink
        if(p%W)stack.push(p-1)
        if(p%W<W-1)stack.push(p+1)
        stack.push(p-W,p+W)
      }
    }else next[pos]=ink
    this.commit(next)
  }
}

// Only generated SGR sequences reach the viewer. Metadata is printable ASCII.
export function ansi(cells,title,author='',{width:W=80,height:H=25}={}){
  validate(cells,W,H)
  let body=''
  for(let y=0;y<H;y++){
    let prev=''
    for(const cell of cells.slice(y*W,(y+1)*W)){
      const style=cell.slice(0,2),fg=parseInt(cell[0],16)
      if(style!==prev)body+='\x1b[0;'+(fg>7?'1;':'')+(30+fg%8)+';'+(40+Number(cell[1]))+'m'
      prev=style
      body+=cell[2]
    }
    // Nightline wraps immediately after column 80. CRLF here adds an empty row.
    body+='\x1b[0m'
  }
  const data=Buffer.from(encodeCP437(body))
  const meta=new Uint8Array(128)
  const view=new DataView(meta.buffer)
  meta.fill(32,0,90)
  const field=(offset,width,value)=>{
    const text=String(value).slice(0,width).replace(/[^ -~]/g,'?')
    for(let i=0;i<text.length;i++)meta[offset+i]=text.charCodeAt(i)
  }
  field(0,7,'SAUCE00')
  field(7,35,title)
  field(42,20,author)
  field(82,8,new Date().toISOString().slice(0,10).replaceAll('-',''))
  view.setUint32(90,data.length,true)
  meta[94]=meta[95]=1
  view.setUint16(96,W,true); view.setUint16(98,H,true)
  return Buffer.concat([data,Buffer.from([26]),meta])
}
