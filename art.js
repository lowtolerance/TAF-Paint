import {encodeCP437} from './vendor/src/term/cp437.js'

export const W=80, H=25, glyphs='█▓▒░▀▄▌▐■─│┌┐└┘╔═╗║╚╝╬+*#.'
const blank='70 '
export function validate(cells) {
  if (!Array.isArray(cells) || cells.length!==W*H) throw Error('Invalid size')
  for (const c of cells) {
    if(typeof c!=='string'||c.length!==3||!/[0-9a-f]/.test(c[0])||!/[0-7]/.test(c[1])||
        !(/[ -~]/.test(c[2])||glyphs.includes(c[2]))) throw Error('Invalid cell')
  }
  return cells
}
export class Canvas {
  cells=Array(W*H).fill(blank)
  undo=[]; redo=[]
  x=0; y=0; fg=14; bg=0; char='█'; tool='brush'; anchor=null
  get ink(){return this.fg.toString(16)+this.bg+this.char}
  get pos(){return this.y*W+this.x}
  history(back){
    const src=back?this.undo:this.redo
    if(src.length){
      (back?this.redo:this.undo).push(this.cells)
      this.cells=src.pop()
    }
    this.anchor=null
  }
  // Consecutive reports can be several cells apart. Keep the snapshot
  // from the press until the entire stroke has ended.
  strokeTo(x,y,original){
    const {x:a,y:b,cells}=this
    const next=cells.slice(),ink=this.tool==='erase'?blank:this.ink
    const n=Math.max(1,Math.abs(x-a),Math.abs(y-b))
    for(let i=0;i<=n;i++){
      next[Math.round(b+(y-b)*i/n)*W+Math.round(a+(x-a)*i/n)]=ink
    }
    this.x=x;this.y=y
    this.commit(next,original)
  }
  stamp(){
    const {x,y,pos,tool,ink,cells,anchor}=this
    if(tool==='pick'){
      const c=cells[pos]
      this.fg=parseInt(c[0],16); this.bg=+c[1]; this.char=c[2]; this.tool='brush'
      return
    }
    const next=cells.slice()
    if(tool==='line'||tool==='rect'){
      if(!anchor){this.anchor=[x,y];return}
      const [a,b]=anchor
      this.anchor=null
      const n=Math.max(1,Math.abs(x-a),Math.abs(y-b))
      for(let i=0;i<=n;i++){
        const u=Math.round(a+(x-a)*i/n),v=Math.round(b+(y-b)*i/n)
        if(tool==='line') next[v*W+u]=ink
        else next[b*W+u]=next[y*W+u]=next[v*W+a]=next[v*W+x]=ink
      }
    }else if(tool==='fill'){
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
    }else next[pos]=tool==='erase'?blank:ink
    this.commit(next,cells)
  }
  commit(next,original){
    if(next.every((v,i)=>v===this.cells[i]))return
    if(this.cells===original)this.undo.push(original)
    if(this.undo.length>100)this.undo.shift()
    this.redo=[]
    this.cells=next
  }
}

// Only generated SGR sequences reach the viewer. Metadata is printable ASCII.
export function ansi(cells,title,author=''){
  validate(cells)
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
  const meta=Buffer.alloc(128)
  meta.fill(32,0,90)
  meta.write('SAUCE00')
  const clean=s=>String(s).replace(/[^ -~]/g,'?')
  meta.write(clean(title),7,35)
  meta.write(clean(author),42,20)
  meta.write(new Date().toISOString().slice(0,10).replaceAll('-',''),82)
  meta.writeUInt32LE(data.length,90)
  meta[94]=meta[95]=1
  meta.writeUInt16LE(W,96); meta.writeUInt16LE(H,98)
  return Buffer.concat([data,Buffer.from([26]),meta])
}
