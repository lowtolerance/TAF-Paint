import {Canvas,glyphs,shapeTools} from './art.js'
import {blends} from './layers.js'
import {draw,tools,workspace} from './view.js'

const clamp=(n,max)=>Math.max(0,Math.min(n,max))
const step=(items,current,delta=1)=>items[(items.indexOf(current)+delta+items.length)%items.length]
const printable=ch=>/^[ -~]$/.test(ch)
const enter=k=>k.name==='enter'||k.name==='space'||k.ch===' '
const shape=c=>shapeTools.includes(c.tool)

export class Editor {
  mode=''
  field=''
  note=''
  gesture=null
  textEnd=false
  solo=false
  left=0
  top=0
  constructor(services,input='keyboard'){
    this.services=services
    this.c=services.canvas??new Canvas()
    this.saved=services.dirty?null:this.c.layers
    this.input=input
  }
  get dirty(){return this.c.layers!==this.saved}
  finish(cancel=false){
    const c=this.c
    if(cancel){
      c.cancelStroke()
      if(this.gesture==='shape')c.anchor=null
    }else c.endStroke()
    this.gesture=null
  }
  canApply(){
    const c=this.c
    if(c.canDraw||['pick','copy'].includes(c.tool))return true
    this.note=c.layer.visible?'Layer locked. A opens layers.':'Layer hidden. A opens layers.'
    return false
  }
  layer(action,value){
    this.note=this.c.layerAction(action,value)||''
    if(action==='flatten'&&!this.note)this.solo=false
  }
  layerKey(k,key){
    const c=this.c
    if(k.name==='enter'||key==='a'||k.name==='escape'){this.mode='';return}
    if(k.shift&&['left','right','up','down'].includes(k.name))return this.layer('shift',k.name)
    if(k.name==='up'||k.name==='down')this.layer('select',clamp(c.active+(k.name==='up'?1:-1),c.layers.length-1))
    if(/^[1-8]$/.test(key)&&+key<=c.layers.length)this.layer('select',+key-1)
    const actions={n:'add',d:'duplicate',h:'visible',k:'lock','>':'up','<':'down'}
    if(Object.hasOwn(actions,key))this.layer(actions[key])
    if(key==='b'||k.name==='right'||k.name==='left')
      this.layer('blend',step(blends,c.layer.blend,k.name==='left'?-1:1))
    if(['+','=','-'].includes(key))this.layer('opacity',clamp(c.layer.opacity+(key==='-'?-10:10),100))
    if(key==='r'){this.field='';this.mode='rename'}
    if(key==='x')this.mode='delete'
    if(key==='f')this.mode='flatten'
    if(key==='j'){this.solo=!this.solo;this.mode=''}
    if(key==='u'||key==='y')c.history(key==='u')
  }
  async fieldKey(k,ch){
    const rename=this.mode==='rename'
    if(k.name==='escape'){this.mode=rename?'layers':'';return}
    if(k.name==='backspace')this.field=this.field.slice(0,-1)
    if(printable(ch))this.field=(this.field+ch).slice(0,rename?18:35)
    if(k.name==='paste')this.field=(this.field+k.text.slice(0,8192).replace(/[^ -~]/g,'')).slice(0,rename?18:35)
    if(k.name!=='enter'||!this.field.trim()))return
    this.mode=rename?'layers':''
    if(rename){this.layer('rename',this.field.trim());return}
    try{
      this.note=await this.services.publish(this.c.flatten(),this.field.trim(),{width:this.c.width,height:this.c.height})
      const {layers,layer}=this.c
      if(!this.services.save&&layers.length===1&&layer.visible&&layer.opacity===100&&layer.blend==='normal')
        this.saved=layers
    }catch{this.note='Submission failed. Check gallery permissions.'}
  }
  move(k,view){
    const c=this.c
    const dx=Number(k.name==='right')-Number(k.name==='left')
    const dy=Number(k.name==='down')-Number(k.name==='up')
    if(dx||dy){
      const stroke=k.shift&&['brush','erase'].includes(c.tool)&&this.mode===''&&this.canApply()
      if(stroke)c.beginStroke()
      c.x=clamp(c.x+dx,c.width-1)
      c.y=clamp(c.y+dy,c.height-1)
      if(stroke){c.extendStroke();c.endStroke()}
      return true
    }
    if(k.name==='home'||k.name==='end'){c.x=k.name==='home'?0:c.width-1;return true}
    if(k.name==='pageup'||k.name==='pagedown'){
      c.y=clamp(c.y+(k.name==='pageup'?-1:1)*view.height,c.height-1)
      return true
    }
    return false
  }
  async key(k,view,button=false){
    if(!k||k.phase==='release')return
    const c=this.c, {save,publish}=this.services
    const ch=k.name==='char'?k.ch:k.name==='space'?' ':'',key=ch.toLowerCase()
    const escape=k.name==='escape'
    this.finish(escape||k.name==='resize')
    if(k.name==='resize')return
    if(k.name==='paste'&&!['rename','publish'].includes(this.mode)&&!(c.tool==='text'&&!this.mode))return
    if(k.name==='f6'&&this.services.locate){
      // Host navigator selections go through the same reader as drawing.
      this.textEnd=false
      const point=this.services.locate()
      if(point&&(!this.mode||this.mode==='preview')){
        c.x=clamp(point.x,c.width-1);c.y=clamp(point.y,c.height-1)
        this.left=clamp(c.x-Math.floor(view.width/2),c.width-view.width)
        this.top=clamp(c.y-Math.floor(view.height/2),c.height-view.height)
      }
      return
    }
    this.note=''
    if(save&&((k.ctrl&&k.name==='s')||(!view.small&&!this.mode&&key==='s'&&(button||c.tool!=='text')))){
      try{
        const message=await save(c.flatten(),c.project())
        if(!this.services.downloadOnly)this.saved=c.layers
        this.note=typeof message==='string'?message:'Saved project and ANSI file'
      }catch(error){
        this.note=error?.code==='PAINT_PARTIAL_SAVE'?'Project saved. ANSI export failed. Retry Save.':
          error?.code==='EEXIST'?'Name taken. Move conflicting files before retrying.':
          'Save failed. Check storage and write access.'
      }
      return
    }
    if(view.small){
      if(key==='q'){if(!this.dirty||this.mode==='quit')return true;this.mode='quit'}
      else if(escape)this.mode=''
      return
    }
    if(['quit','delete','flatten'].includes(this.mode)){
      if(key==='y'){
        if(this.mode==='quit')return true
        this.layer(this.mode)
      }
      this.mode=this.mode==='quit'?'':'layers'
      return
    }
    if(this.mode==='publish'||this.mode==='rename')return this.fieldKey(k,ch)
    if(this.mode==='layers')return this.layerKey(k,key)
    if(this.mode==='preview'){
      if(!this.move(k,view))this.mode=''
      return
    }
    if(this.mode==='palette'){
      if(escape||enter(k)||key==='g'){this.mode='';return}
      const delta=new Map([['left',-1],['right',1],['up',-12],['down',12]]).get(k.name)
      if(delta){c.char=step(glyphs,c.char,delta);return}
      this.ink(key)
      return
    }
    if(this.mode==='tools'){
      this.mode=''
      button=true
      if(!Object.hasOwn(tools,key)&&!['a','g','m','j','w'].includes(key))return
    }
    if(escape){c.anchor=null;c.tool='brush';return}
    if(this.move(k,view)){this.textEnd=false;return}
    if(c.tool==='text'&&!button){
      if(!this.canApply())return
      if(printable(ch)||k.name==='paste')this.writeText(k.name==='paste'?k.text:ch)
      if(k.name==='enter'){c.x=0;c.y=clamp(c.y+1,c.height-1);this.textEnd=false}
      if(k.name==='backspace'&&(this.textEnd||c.x>0)){
        if(!this.textEnd)c.x--
        this.textEnd=false
        c.commit(c.cells.with(c.pos,null))
      }
      return
    }
    if(key==='q'){if(!this.dirty)return true;this.mode='quit'}
    if(Object.hasOwn(tools,key)){
      if(key==='v'&&!c.clipboard){this.note='Copy a region first with C.';return}
      c.tool=tools[key];c.anchor=null;this.textEnd=false
    }
    if(enter(k)&&this.canApply())c.stamp()
    if(key==='u'||key==='y')c.history(key==='u')
    if(key==='m')c.mirror=!c.mirror
    if(key==='j')this.solo=!this.solo
    if(key==='-'||key==='+'||key==='=')this.layer('opacity',clamp(c.layer.opacity+(key==='-'?-10:10),100))
    if(key==='\\')this.layer('blend',step(blends,c.layer.blend))
    if(key==='>'||key==='<')this.layer('select',clamp(c.active+(key==='>'?1:-1),c.layers.length-1))
    if(key==='?'||key==='k'||k.name==='f1')this.mode='tools'
    if(key==='g')this.mode='palette'
    if(key==='a')this.mode='layers'
    if(key==='w'||k.name==='tab')this.mode='preview'
    this.ink(key)
    if(key==='p'&&publish){this.mode='publish';this.field=''}
  }
  writeText(raw){
    const c=this.c,next=c.cells.slice()
    for(const ch of raw.slice(0,8192).replace(/\r\n?/g,'\n')){
      if(ch==='\n'){
        if(c.y===c.height-1)break
        c.y++;c.x=0;this.textEnd=false
        continue
      }
      if(!printable(ch))continue
      if(this.textEnd){
        if(c.y===c.height-1)break
        c.x=0;c.y++;this.textEnd=false
      }
      c.char=ch
      next[c.pos]=c.ink
      if(c.x===c.width-1)this.textEnd=true
      else c.x++
    }
    c.commit(next)
  }
  ink(key){
    const c=this.c
    if(key==='.'||key===',')c.fg=(c.fg+(key==='.'?1:15))%16
    if(key==='/')c.bg=(c.bg+1)%8
    if(key==='['||key===']')c.char=step(glyphs,c.char,key===']'?1:-1)
  }

  pointer(e,view){
    const c=this.c,{action,col,row}=e
    if(action==='cancel'){this.finish(true);return}
    if(view.small)return
    if(action==='wheel'){
      if(this.mode&&this.mode!=='preview')return
      this.finish()
      this.textEnd=false
      const axis=e.shift?'x':'y',size=e.shift?c.width:c.height
      c[axis]=clamp(c[axis]+3*e.deltaRows,size-1)
      return
    }
    if(e.button!==0)return
    const hit=view.hit(col,row)
    if(action==='press'){
      this.finish()
      this.note=''
      if(this.mode==='preview'){this.mode='';return}
      if(!hit)return
      if(hit.key)return this.key(hit.key.length===1?{name:'char',ch:hit.key}:{name:hit.key},view,true)
      if(hit.shift)return this.layer('shift',hit.shift)
      if(hit.layer!==undefined){
        this.layer('select',hit.layer)
        if(hit.action)this.layer(hit.action)
        return
      }
      if(hit.fg!==undefined){if(e.shift)c.bg=hit.fg%8;else c.fg=hit.fg;return}
      if(hit.bg!==undefined){c.bg=hit.bg;return}
      if(hit.glyph){c.char=hit.glyph;return}
      if(hit.x===undefined||this.mode)return
      c.x=hit.x;c.y=hit.y;this.textEnd=false
      if(c.tool==='text'||!this.canApply())return
      if(this.input==='drag'){
        if(c.tool==='brush'||c.tool==='erase'){c.beginStroke();this.gesture='stroke';return}
        if(shape(c)&&!c.anchor)this.gesture='shape'
      }
      c.stamp()
      return
    }
    if(!this.gesture)return
    if(hit?.x===undefined){
      this.finish(this.gesture==='shape')
      return
    }
    c.x=hit.x;c.y=hit.y
    if(c.stroking)c.extendStroke()
    if(action==='release'){
      // A click starts a two-click shape, dragging to another cell completes it.
      if(c.anchor&&(c.x!==c.anchor[0]||c.y!==c.anchor[1]))c.stamp()
      this.finish()
    }
  }
}

// A project link opens a fresh copy. Only the host can resolve the id,
// and its ordinary Save callback may refer to a different file.
export async function linkedProject(services){
  const path=services.destination
  if(path===undefined||path==='/paint')return services
  const id=typeof path==='string'&&/^\/paint\/project\/([a-z0-9][a-z0-9_-]{0,63})$/.exec(path)?.[1]
  if(id&&typeof services.readProject==='function'){
    try{
      const snapshot=await services.readProject(id)
      const canvas=new Canvas().load(snapshot)
      return {...services,canvas,dirty:false,save:services.downloadOnly?services.save:undefined}
    }catch{/* A private or stale project has the same result as a missing one. */}
  }
  throw Error('Paint project unavailable')
}

export async function paint(ui){
  const services=ui.services.destination===undefined?ui.services:await linkedProject(ui.services)
  const {read}=ui.services, caps=ui.capabilities, screen=ui.screen
  const drag=caps?.drag===true
  const pointer=read||caps?.pointer===false?null:ui.openPointer?.({drag})
  const {width,height}=workspace(screen)
  const initial=services.canvas??new Canvas(width,height)
  const editor=new Editor({...services,canvas:initial},pointer?(drag?'drag':'click'):'keyboard')
  let revision=0,last,view,painted=0,moving=false
  try{
    for(;;){
      // Delay only intermediate motion. Keep one reader, always present the
      // final endpoint, and never sleep through a queued release or key.
      const fps=ui.capabilities?.maxFPS
      const wait=moving?Math.ceil(1000/((fps??60)||10)-(performance.now()-painted)):0
      if(wait<=0){
        view=draw(screen,editor,ui.capabilities)
        if(ui.services.describe)ui.services.describe(describe(editor,view))
        if(view.layout!==last){last=view.layout;revision++}
        if(pointer)pointer.flush(revision)
        else ui.flush()
        painted=performance.now()
      }
      const event=pointer?await pointer.read(wait>0?wait:undefined):
        {kind:'key',key:await (read?read(()=>ui.key()):ui.key())}
      moving=false
      if(!event)continue
      if(event.kind==='pointer'){
        if(event.revision!==revision)continue
        if(await editor.pointer(event,view))return
        moving=event.action==='move'&&!!editor.gesture
      }else if(await editor.key(event.key,view))return
    }
  }finally{
    editor.finish(true)
    pointer?.close()
    screen.hideCursor()
  }
}

// A concise semantic view for the host reader. Never send title input,
// a project path, a screen dump or an upload link to the live region.
export function describe(editor,view){
  const {c,mode}=editor
  if(view.small)return [{role:'status',label:mode==='quit'?'Q again discards work':'Resize to 32 by 12 or Q to exit'}]
  const layer=c.layer
  const current=view.current
  const help={
    layers:'Up or down selects. N new, D duplicate, R rename, H visibility, K lock, B blend, plus or minus opacity, less or greater reorder, Shift arrows move art and clip edges, X delete, F flatten. Enter closes.',
    palette:'Arrows select a glyph. Comma and period change ink, slash changes paper. Enter closes.',
    tools:'B brush, E erase, F fill, I pick, T text, L line, R box, D solid, O ellipse, C copy, V paste, M mirror, G ink, A layers, W preview.',
    publish:'Enter a title, then Enter submits or Escape cancels.',
    rename:'Type a new name then Enter. Escape cancels.',
    preview:'Preview. Arrows explore, Escape returns.',
    quit:'Discard unsaved work? Y confirms.',delete:'Delete selected layer? Y confirms.',
    flatten:'Flatten visible layers and discard hidden layers? Y confirms.'
  }
  return [
    {role:mode?'dialog':'group',label:help[mode]||'TAF Paint. Arrows move, Space draws. K tools, A layers, G ink, Q exit.'},
    {role:'text',label:'Layer '+(c.active+1)+' of '+c.layers.length+', '+layer.name+', '+layer.blend+' '+layer.opacity+'%'+(layer.visible?'':' hidden')+(layer.locked?' locked':'')},
    {role:'surface',focused:true,label:c.tool+' '+c.char+', ink '+c.fg+', background '+c.bg+'. Column '+(c.x+1)+', row '+(c.y+1)+', '+(current[2]===' '?'space':current[2])+' ink '+parseInt(current[0],16)+' background '+current[1]},
    {role:'status',label:editor.note||(editor.dirty?'Unsaved changes':'No changes')}
  ]
}
