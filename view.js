import {tier} from './chrome.js'
import {glyphs} from './cells.js'

export const tools=Object.freeze({b:'brush',e:'erase',f:'fill',i:'pick',t:'text',l:'line',
  r:'rect',d:'solid',o:'ellipse',c:'copy',v:'paste'})
const labels={r:'Box',o:'Oval'}
const label=(key,name)=>key.toUpperCase()+' '+(labels[key]??name[0].toUpperCase()+name.slice(1))
const fit=(s,n)=>s.slice(0,n).padEnd(n)
const pct=l=>String(l.opacity).padStart(3)+'%'
const flags=l=>(l.visible?'':' HIDDEN')+(l.locked?' LOCK':'')
const follow=(offset,at,size,extent)=>Math.min(extent-size,at,Math.max(offset,at-size+1))

function hint({c,input,solo}){
  if(c.tool==='text')return 'Type ASCII   Enter next row   Esc ends text'
  if(c.anchor)return 'Choose end   Space commits   Esc cancels'
  if(c.tool==='paste')return 'Space places copy   Esc ends paste'
  if(!c.canDraw)return 'Layer unavailable   A opens layers'
  if(solo)return 'Solo shows raw cells   J returns to mix'
  if(input==='drag')return 'Drag to draw   Shift+click sets background   [ ] glyph   , . ink   / paper'
  if(input==='click')return 'Click or Space draws   Shift+click sets background   [ ] glyph   , . ink   / paper'
  return 'Arrows move   Space draws   [ ] glyph   , . ink   / paper   ? tools'
}

function theme(caps){
  // Keep all art in indexed colors. Only the surrounding UI uses RGB.
  const level=tier(caps)
  const [base,panel,bar,ink,muted,mint,gold,edge]=level===1?
    [233,234,237,231,250,80,215,67]:level>=2?
    [0x10c101a,0x1161e30,0x1243048,0x1e7edff,0x1abbad4,level===3?0x190ffed:0x161ebce,0x1ffb577,0x1465570]:
    [0,0,4,15,7,14,11,8]
  return {
    base:{bg:base,fg:ink},panel:{bg:panel,fg:ink},label:{bg:panel,fg:muted},
    accent:{fg:mint,bg:panel},muted:{fg:muted,bg:base},edge:{fg:edge,bg:panel},
    hot:level?{bg:gold,fg:0}:{bg:5,fg:15},on:level?{bg:mint,fg:0}:{bg:3,fg:15},bar:{bg:bar,fg:ink},warning:{bg:panel,fg:gold}
  }
}

// The same geometry paints controls and resolves hits. A modal replaces
// the entire hit map, even where the document still shows around it.
// Reserve chrome before sizing a new document. Subsequent resizes only
// change the viewport. A project can be larger or smaller than the screen.
export function workspace({cols,rows}){
  const dock=cols>=110&&rows>=28?(cols>=120?40:30):0
  return {width:Math.max(1,Math.min(300,cols-dock)),
    height:Math.max(1,Math.min(120,rows-5)),dock}
}

export function draw(s,e,caps){
  const {cols,rows}=s,{c,mode,services}=e,p=theme(caps)
  const {width:W,height:H}=c
  const preview=mode==='preview',small=cols<32||rows<12
  const dock=preview?0:workspace(s).dock
  const width=Math.min(cols-dock,W),height=Math.min(H,Math.max(1,rows-(preview?0:5)))
  const total=cols, area=cols-dock
  const x=0,y=0
  const origin=Math.floor((area-width)/2)
  const offset=Math.floor((rows-height-(preview?0:5))/2)
  const cy=offset+y+(preview?0:3)
  e.left=follow(e.left,c.x,width,W);e.top=follow(e.top,c.y,height,H)
  const {left,top}=e,hits=[]
  const layout=[cols,rows,left,top,mode,c.layers.length,c.active].join('/')
  const view={layout,left,top,width,height,small,hit(col,row){
    const h=hits.find(b=>row===b.row&&col>=b.col&&col<b.end)
    if(h)return h.target
    if(!mode&&col>=origin&&col<origin+width&&row>=cy&&row<cy+height)
      return {x:col-origin+left,y:row-cy+top}
  }}
  const put=(col,row,text,style=p.panel)=>s.put(col,row,text,style)
  function button(col,row,text,target,style=p.bar){
    hits.push({col,row,end:col+text.length,target:typeof target==='string'?{key:target}:target})
    return put(col,row,text,style)
  }
  function palette(col,row,kind,n,span=2){
    for(let i=0;i<n;i++){
      const selected=c[kind]===i
      const fg=i
      const mark=selected?'▐▌':i===0?'▓▓':'██'
      button(col+i*span,row,mark,{[kind]:i},{fg,bg:selected?(i===15?0:15):i===0?8:0})
    }
  }
  function glyphGrid(col,row,step){
    for(let i=0;i<glyphs.length;i++){
      const glyph=glyphs[i]
      button(col+i%12*step,row+Math.floor(i/12),step===3?' '+glyph+' ':glyph+' ',
        {glyph},glyph===c.char?p.on:p.panel)
    }
  }
  function list(col,row,w,count){
    const start=Math.min(Math.max(0,c.active-Math.floor(count/2)),Math.max(0,c.layers.length-count))
    for(let i=Math.min(c.layers.length,start+count)-1;i>=start;i--,row++){
      const l=c.layers[i],style=i===c.active?p.on:p.panel
      button(col,row,l.visible?' +':' -',{layer:i,action:'visible'},style)
      button(col+2,row,l.locked?'L ':'. ',{layer:i,action:'lock'},style)
      const text=(i+1)+' '+fit(l.name,w-11)+' '+pct(l)
      button(col+4,row,text,{layer:i},style)
    }
  }
  s.clear(p.base);s.hideCursor()
  if(small){
    put(0,0,mode==='quit'?'Q again discards work':'Q exit / 32x12',p.warning)
    return view
  }
  const active=preview?c.cells:c.preview()
  const composite=c.flatten(active)
  view.current=composite[c.pos]
  services.overview?.(composite,view)
  const raster=e.solo&&!preview?active:composite
  const selection=c.anchor&&c.tool==='copy'
  for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const u=left+i,v=top+j,cell=raster[v*W+u]
    if(selection&&!preview&&u>=Math.min(c.x,c.anchor[0])&&u<=Math.max(c.x,c.anchor[0])&&
      v>=Math.min(c.y,c.anchor[1])&&v<=Math.max(c.y,c.anchor[1])){
      s.set(origin+i,cy+j,cell?.[2]??' ',0,6)
    }else if(cell===null)s.set(origin+i,cy+j,(u+v)%2?'░':' ',8,0)
    else s.set(origin+i,cy+j,cell[2],parseInt(cell[0],16),+cell[1])
  }
  if(preview)return view
  const full=area>=80
  const foot=rows-2
  s.fill(x,y,total,3,' ',p.panel)
  s.fill(x,foot,total,1,' ',p.panel)
  s.fill(x,foot+1,total,1,' ',p.bar)
  put(x,y,cols<40?' PAINT ':' TAF PAINT ',p.on)
  let right=x+total
  function action(text,key,style=p.bar){right-=text.length;button(right,y,text,key,style);right--}
  action(full?' Q Exit ':' Q ','q')
  if(services.publish)action(full?' P Post ':' P ','p')
  if(services.save)action(full?' S Save ':' S ','s',p.on)
  action(full?' W Preview ':' W ','w')
  action(full?' A Layers ':cols<40?' A ':' A Layer ','a')
  action(full?' ? Tools ':' ? ','?')
  const name=String(services.name||'untitled').replace(/[^ -~]/g,'?')
  if(right>x+16)put(x+12,y,fit((e.dirty?'* ':'')+name,right-x-12),p.label)
  if(full){
    let j=x
    for(const [key,name] of Object.entries(tools)){
      j=button(j,y+1,label(key,name)+' ',key,c.tool===name?p.hot:p.panel)
    }
    palette(x,y+2,'fg',16)
    button(x+33,y+2,' '+c.char+' ', 'g',{fg:c.fg,bg:c.bg})
    button(x+37,y+2,' G Ink ','g')
    button(x+45,y+2,' / BG '+c.bg+' ','/')
    button(x+54,y+2,' M Mirror ','m',c.mirror?p.hot:p.bar)
    button(x+65,y+2,' U Undo ','u',c.undo.length?p.bar:p.label)
    button(x+73,y+2,' Y Redo','y',c.redo.length?p.bar:p.label)
  }else if(cols<40){
    let j=0
    for(const [key,text] of [['k','K Tool'],['g','G Ink'],['u','U Undo'],['y','Y Redo'],['m','M']])
      j=button(j,1,text,key)+1
    palette(0,2,'fg',16)
  }else{
    button(x,y+1,' K Tools ','k',p.hot)
    button(x+10,y+1,' G Ink ','g')
    button(x+18,y+1,' U Undo ','u')
    button(x+27,y+1,' Y Redo ','y')
    button(x+36,y+1,' M ','m',c.mirror?p.hot:p.bar)
    palette(x,y+2,'fg',16)
    button(x+33,y+2,' '+c.char+' ','g',{fg:c.fg,bg:c.bg})
    button(x+37,y+2,'/'+c.bg+' ','/')
  }
  if(dock){
    const col=area+2+Math.floor((dock-30)/2)
    s.fill(area+1,3,dock-1,rows-5,' ',p.panel)
    put(col+1,3+1,'GLYPHS                  G',p.accent)
    glyphGrid(col+1,3+2,2)
    put(col+1,3+6,'PAPER',p.label);palette(col+9,3+6,'bg',8)
    button(col+1,3+8,'LAYERS  '+c.layers.length+'/8       A Edit ','a',p.accent)
    list(col,3+9,27,8)
    const ly=rows-2-5
    button(col+1,ly,' '+c.layer.blend.toUpperCase()+'  '+pct(c.layer)+' ','a',p.bar)
    button(col+18,ly,' J Solo ','j',e.solo?p.hot:p.bar)
    put(col+1,ly+2,'INK  '+String(c.fg).padStart(2)+'    PAPER  '+c.bg,p.label)
    put(col+1,ly+3,W+' x '+H+' CP437 '+e.input.toUpperCase(),p.label)
  }
  const info=(e.dirty?'* ':'')+c.tool.toUpperCase()+(c.mirror?' M':'')+'  '+(c.x+1)+','+(c.y+1)
  const detail=(e.solo?'SOLO ':'')+(c.active+1)+'/'+c.layers.length+' '+c.layer.name+flags(c.layer)
  const status=info+'   '+detail+(full?'   '+c.layer.blend+' '+pct(c.layer):'')
  put(x,foot,fit(' '+status,total),c.canDraw?p.accent:p.warning)
  const guide=e.note||(full?hint(e):c.tool==='text'?'Type ASCII   Esc ends text':c.anchor?'Set endpoint or Esc to cancel':'Space draws   G ink   A layers')
  put(x,foot+1,fit(' '+guide,total-1),e.note?p.hot:p.bar)
  if(!mode){s.showCursor(origin+c.x-left,cy+c.y-top);return view}

  hits.length=0
  const layerMode=mode==='layers',toolsMode=mode==='tools',colors=mode==='palette'
  const side=layerMode&&dock===40
  const w=Math.min(cols,side?40:layerMode?52:toolsMode?54:colors?44:50)
  const h=Math.min(rows,side?rows-5:layerMode?18:toolsMode?14:colors?12:7)
  const a=side?area:Math.floor((cols-w)/2),b=side?3:Math.floor((rows-h)/2),l=a+2,bottom=b+h-2
  s.box(a,b,w,h,p.edge,{kind:'single'})
  button(a+w-9,b,' Esc x ','escape',p.bar)
  if(cols<40&&layerMode){
    put(l,b,' A LAYERS ',p.on)
    list(l,b+1,w-4,Math.min(8,h-9))
    const groups=[
      [['n','New'],['d','Copy'],['r','Name'],['x','Del']],
      [['h','Show'],['k','Lock'],['<','Down'],['>','Up']],
      [['b','Mix'],['-','-'],['+','+'],['j','Solo']],
      [['f','Flat'],['u','Undo'],['y','Redo']],
    ]
    groups.forEach((group,i)=>group.forEach(([key,text],j)=>
      button(l+j*7,bottom-5+i,fit(key.toUpperCase()+' '+text,6),key)))
    put(l,bottom-1,fit(e.note||c.layer.blend+' '+pct(c.layer),w-4),p.warning)
    button(l,bottom,' Enter Done ','enter',p.on)
  }else if(layerMode){
    put(l,b,' A  LAYERS ',p.on)
    if(side){
      put(l,b+10,'+ visible   - hidden   L locked',p.label)
      put(l,b+12,'Shift+arrows move and clip edges',p.accent)
      put(l,b+13,'J isolates the active layer',p.label)
    }
    const n=Math.min(8,h-10),bar=b+h-9
    list(l,b+1,w-4,n)
    put(l,bar,fit(c.layer.name+flags(c.layer),w-4),p.accent)
    button(l,bar+1,' B '+fit(c.layer.blend,8)+' ','b')
    button(l+13,bar+1,' - ','-')
    put(l+16,bar+1,' '+pct(c.layer)+' ',p.warning)
    button(l+22,bar+1,' + ','+')
    button(l+26,bar+1,' J Solo ','j',e.solo?p.hot:p.bar)
    const lines=[
      [[' N New ','n'],[' D Copy ','d'],[' R Name ','r'],[' X Del ','x']],
      [[c.layer.visible?' H Hide ':' H Show ','h'],[c.layer.locked?' K Unlock ':' K Lock ','k'],[' < Down ','<'],[' > Up ','>']],
      [[' F Flatten ','f'],[' U Undo ','u'],[' Y Redo ','y']]
    ]
    for(const [i,line] of lines.entries()){
      let at=l
      for(const [text,key] of line)at=button(at,bar+2+i,text,key)+1
    }
    put(l,bar+5,fit(e.note||'Up/down or 1-8 select. B cycles mix.',w-4),p.warning)
    put(l,bar+6,'Move',p.label)
    let at=l+5
    for(const dir of ['left','up','down','right'])
      at=button(at,bar+6,' '+dir+' ',{shift:dir})+1
    button(l,bottom,' Enter  Back to canvas ','enter',p.on)
  }else if(toolsMode){
    put(l,b,' K  TOOLS ',p.on)
    const options=[...Object.entries(tools),['m','mirror'],['g','ink'],['a','layers'],['w','preview']]
    for(const [i,[key,name]] of options.entries()){
      button(l+(i%3)*Math.floor((w-4)/3),b+2+Math.floor(i/3),fit(label(key,name),Math.min(11,Math.floor((w-4)/3)-1)),key,c.tool===name?p.hot:p.bar)
    }
    put(l,b+8,'Arrows move  Shift draws',p.accent)
    put(l,b+9,'Space applies   Esc cancels',p.label)
    if(h>12&&w>=40)put(l,b+10,'[ ] glyph   , . ink   / background',p.label)
  }else if(colors){
    put(l,b,' G  INK ',p.on)
    glyphGrid(l,b+2,w<40?2:3)
    put(l,b+6,'FG',p.accent);palette(w<40?a:l+3,b+6,'fg',16)
    put(l,b+8,'BG',p.accent);palette(l+3,b+8,'bg',8)
    button(l,bottom,' Enter  Done ','enter',p.on)
    if(w>=40)put(l+14,bottom,'Arrows change glyph',p.label)
  }else{
    const field=mode==='rename'||mode==='publish'
    const prompt={quit:'Discard unsaved work?',delete:'Delete this layer?',flatten:'Flatten and lose hidden layers?',
      rename:'New layer name',publish:'Title for Nightline'}[mode]
    put(l,b+1,fit(prompt,w-4),p.warning)
    if(field){
      put(l,b+3,fit(e.field.slice(-(w-5)),w-4),p.bar)
      s.showCursor(l+Math.min(w-5,e.field.length),b+3)
    }
    button(l,bottom,field?' Enter  Accept ':' Y Yes ',field?'enter':'y',p.on)
    button(l+17,bottom,' Esc Cancel ','escape')
  }
  return view
}
