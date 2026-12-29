import {parseSauce} from './vendor/src/term/ansi.js'
import {decodeCP437} from './vendor/src/term/cp437.js'
import {Painter,VGA} from './vendor/src/term/painter.js'
import {paint} from './vendor/src/term/mci.js'
import {W,H,blank,glyphs,validate,area} from './cells.js'

export const maxImportBytes=512*1024

// TAF's viewer tolerates sequences that cannot be saved as editable cells.
// Accept only the lossless subset, before passing any text to the painter.
function checkInput(text,W,H){
  const csi=/\x1b\[([0-9;]{0,48})([a-zA-Z])/y
  for(let i=0;i<text.length;i++){
    if(text[i]!=='\x1b'){
      if(!/[ -~\r\n\t]/.test(text[i])&&!glyphs.includes(text[i]))
        throw Error('Unsupported CP437 glyph or control at byte '+(i+1))
      continue
    }
    csi.lastIndex=i
    const match=csi.exec(text)
    if(!match)throw Error('Unsupported ANSI control at byte '+(i+1))
    const [,args,code]=match
    const params=args.split(';').map(Number)
    if(code==='m'){
      if(!params.every(n=>n===0||n===1||n===22||n===39||n===49||
          (n>=30&&n<=37)||(n>=40&&n<=47)||(n>=90&&n<=97)))
        throw Error('Unsupported ANSI color or style at byte '+(i+1))
    }else if(code==='H'||code==='f'){
      if(params.length>2||params[0]>H||params[1]>W)throw Error('ANSI position outside 80 x 25')
    }else if('ABCD'.includes(code)){
      if(params.length>1||params[0]>('AB'.includes(code)?H:W))
        throw Error('ANSI movement outside 80 x 25')
    }else if(!(code==='J'&&args==='2'||code==='K'&&(args===''||args==='0')||
        (code==='s'||code==='u')&&args==='')){
      throw Error('Unsupported ANSI control at byte '+(i+1))
    }
    i=csi.lastIndex-1
  }
}

export function importAnsi(bytes){
  if(!(bytes instanceof Uint8Array))throw TypeError('Expected ANSI bytes')
  if(bytes.length>maxImportBytes)throw Error('ANSI import is limited to 512 KiB')
  const {sauce,data}=parseSauce(Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes))
  if(sauce&&(sauce.dataType!==1||sauce.fileType>1))throw Error('Expected ANSI art')
  const W=sauce?.width||80,H=sauce?.height||25
  area(W,H)
  const body=!sauce&&data.at(-1)===26?data.subarray(0,-1):data
  if(!body.length)throw Error('Empty ANSI artwork')
  const text=decodeCP437(body)
  checkInput(text,W,H)

  // An unbounded art viewer can grow downward. Use bounded SAUCE dimensions,
  // reject overflow, and budget repeated clears separately from input size.
  let writes=0
  const cells=Array(W*H).fill(blank)
  const target={
    cols:W,rows:H,
    set(x,y,ch,fg,bg){
      if(y>=H)throw Error('ANSI artwork exceeds 25 rows')
      if(++writes>Math.min(32*W*H,1200000))throw Error('Too many ANSI drawing operations')
      cells[y*W+x]=VGA.indexOf(fg).toString(16)+VGA.indexOf(bg)+ch
    }
  }
  const p=new Painter(target,{classic:true,base:{fg:VGA[7]}})
  paint(p,text,{mode:'none',ansi:true})
  validate(cells,W,H)
  if(W===80&&H===25)return cells
  return {version:3,width:W,height:H,active:0,layers:[
    {name:'Layer 1',cells,visible:true,locked:false,opacity:100,blend:'normal'}
  ]}
}
