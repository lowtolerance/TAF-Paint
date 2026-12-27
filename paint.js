import { Canvas, W, H, glyphs } from './art.js'
const tools={b:'brush',e:'erase',f:'fill',l:'line',r:'rect',i:'pick',t:'text'}
const clamp=(n,max)=>Math.max(0,Math.min(n,max))

export async function paint(ui){
  const {canvas:c=new Canvas(),save,publish,read}=ui.services
  let stroke
  const drag=ui.capabilities?.drag===true
  const pointer=read||ui.capabilities?.pointer===false?null:ui.openPointer?.({drag})
  let mode='', title='', note='', saved=c.cells, revision=0, last=''
  try{
    for(;;){
      const {screen:s,cols,rows}=ui
      const top=clamp(c.y-(rows-6),H-(rows-5))
      const small=cols<80||rows<12
      const layout=[cols,rows,top,mode].join('/')
      if(layout!==last){last=layout;revision++;stroke=null}
      s.clear(); s.hideCursor()
      const hits=[]
      function button(x,y,label,key,active=false){
        s.put(x,y,label,active?{fg:0,bg:14}:{fg:15,bg:4})
        hits.push({x,y,end:x+label.length,key})
      }
      if(small)s.put(0,0,mode==='quit'?'Q again discards work':'Resize to 80x12 or Q to leave',{fg:11})
      else{
        s.put(0,0,' TAF / PAINT ',{fg:0,bg:14})
        let x=14
        for(const [key,name] of Object.entries(tools)){
          const label=key.toUpperCase()+':'+name+' '
          button(x,0,label,key,name===c.tool); x+=label.length
        }
        button(69,0,' Q:exit ','q')
        for(let i=0;i<16;i++){
          s.put(i*2,1,i===c.fg?'▐▌':'██',{fg:i,bg:i===0?7:0})
        }
        s.put(33,1,'FG '+c.fg+'  BG '+c.bg,{fg:15})
        s.put(46,1,' '+c.char+' ',{fg:c.fg,bg:c.bg})
        button(50,1,'U:undo ','u');button(58,1,'Y:redo ','y')
        if(save)button(66,1,'S:save ','s')
        if(publish)button(save?73:66,1,save?'P:post':'P:publish ','p')
        for(let i=0;i<glyphs.length;i++)
          s.put(i*2,2,glyphs[i]+' ',glyphs[i]===c.char?{fg:0,bg:11}:{fg:7})
        s.put(54,2,'[ ] glyph  , . ink  / bg',{fg:14})
        for(let y=top;y<Math.min(H,top+rows-5);y++)
          for(let j=0;j<W;j++){
            const v=c.cells[y*W+j]
            s.put(j,3+y-top,v[2],{fg:parseInt(v[0],16),bg:+v[1]})
          }
        const hint=c.tool==='text'?'Type text  Esc ends text':
          c.anchor?'Choose endpoint  Esc cancels':!pointer?'Arrows move   Space draws   [ ] glyph   , . ink   / background':'Arrows move   Space / click draws   Shift+click color sets background'
        s.put(0,rows-2,(note||hint).slice(0,79),{fg:11})
        const status=mode==='quit'?'Discard unsaved work? Y / Esc':
          mode==='publish'?'Title > '+title+'   Enter submits / Esc cancels':
          ' '+(saved===c.cells?' ':'*')+' '+(c.x+1)+','+(c.y+1)+'   /   80 x 25   '+c.tool.toUpperCase()
        s.put(0,rows-1,status.padEnd(79),{fg:15,bg:4})
        if(!mode)s.showCursor(c.x,3+c.y-top)
      }
      let event
      if(pointer){
        pointer.flush(revision)
        event=await pointer.read()
      }else{
        ui.flush()
        event={kind:'key',key:await (read?read(()=>ui.key()):ui.key())}
      }
      if(!event)continue
      let k=event.key
      if(event.kind==='pointer'){
        const {col:x,row:y}=event
        const inside=!mode&&!small&&ui.cols===cols&&ui.rows===rows&&
          y>=3&&y<rows-2&&x>=0&&x<W&&y-3+top<H
        if(stroke&&event.button===0&&inside&&
            (event.action==='move'||event.action==='release')){
          c.strokeTo(x,y-3+top,stroke)
          if(event.action==='release')stroke=null
          continue
        }
        stroke=null
        if(mode||small||event.action!=='press'||event.button!==0||
            ui.cols!==cols||ui.rows!==rows)continue
        note=''
        if(y===1&&x<32){
          if(event.shift)c.bg=(x>>1)%8
          else c.fg=x>>1
          continue
        }
        if(y===2&&x<glyphs.length*2){c.char=glyphs[x>>1];continue}
        if(inside){
          if(drag&&(c.tool==='brush'||c.tool==='erase'))stroke=c.cells
          c.x=x;c.y=y-3+top
          if(c.tool!=='text')c.stamp()
          continue
        }
        const hit=hits.find(b=>y===b.y&&x>=b.x&&x<b.end)
        if(!hit)continue
        if(c.tool==='text')c.tool='brush'
        k={name:'char',ch:hit.key}
      }
      stroke=null
      if(!k)continue
      const ch=k.name==='char'?k.ch:'', key=ch.toLowerCase()
      if(small){
        if(key==='q'){if(saved===c.cells||mode==='quit')return;mode='quit'}
        continue
      }
      note=''
      if(k.name==='escape'){mode='';c.anchor=null;c.tool='brush';continue}
      if(mode==='quit'){if(key==='y')return;mode='';continue}
      if(mode==='publish'){
        if(k.name==='backspace')title=title.slice(0,-1)
        if(/^[ -~]$/.test(ch)&&title.length<35)title+=ch
        if(k.name==='enter'&&title.trim()){
          mode=''
          try{note=await publish(c.cells,title.trim());if(!save)saved=c.cells}
          catch{note='Submission failed. Check the gallery and your permissions.'}
        }
        continue
      }
      if(k.name==='left')c.x=clamp(c.x-1,W-1)
      if(k.name==='right')c.x=clamp(c.x+1,W-1)
      if(k.name==='up')c.y=clamp(c.y-1,H-1)
      if(k.name==='down')c.y=clamp(c.y+1,H-1)
      if(c.tool==='text'){
        if(/^[ -~]$/.test(ch)){c.char=ch;c.stamp();c.x=clamp(c.x+1,W-1)}
        if(k.name==='enter'){c.x=0;c.y=clamp(c.y+1,H-1)}
        continue
      }
      if(key==='q'){if(saved===c.cells)return;mode='quit'}
      if(Object.hasOwn(tools,key)){c.tool=tools[key];c.anchor=null}
      if(key===' '||k.name==='enter'||k.name==='space')c.stamp()
      if(key==='u'||key==='y')c.history(key==='u')
      if(key==='.'||key===',')c.fg=(c.fg+(key==='.'?1:15))%16
      if(key==='/')c.bg=(c.bg+1)%8
      if(key==='['||key===']')c.char=glyphs[(glyphs.indexOf(c.char)+(key===']'?1:glyphs.length-1))%glyphs.length]
      if(key==='p'&&publish)mode='publish'
      if(key==='s'&&save){
        try{await save(c.cells);saved=c.cells;note='Saved project and ANSI file'}
        catch{note='Save failed. Check disk space and write access.'}
      }
    }
  }finally{pointer?.close();ui.screen.hideCursor()}
}
