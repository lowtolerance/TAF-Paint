import {uploadLink} from './upload.js'
import {TerminalSession,Disconnected} from './vendor/src/session/index.js'
import {runApp} from './vendor/src/runtime/index.js'
import {stdioTransport} from './vendor/src/transport/stdio.js'
import {readFileSync,writeFileSync,existsSync,renameSync} from 'node:fs'
import {Canvas,ansi,validate} from './art.js'
import {paint} from './paint.js'

const name=process.argv[2]??'untitled'
if(!/^[a-zA-Z0-9_-]{1,35}$/.test(name))throw Error('Use a short project name without a path')
const path=name+'.paint.json', canvas=new Canvas()
if(existsSync(path))canvas.cells=validate(JSON.parse(readFileSync(path,'utf8')))
else if(existsSync(name+'.ans'))throw Error('Choose a new name to protect existing ANSI art')
function save(cells){
  const bytes=ansi(cells,name,process.env.TAF_ARTIST??'')
  for(const [file,data] of [[path,JSON.stringify(cells)],[name+'.ans',bytes]]){
    const tmp=file+'.'+process.pid+'.tmp'
    writeFileSync(tmp,data,{flag:'wx'})
    renameSync(tmp,file)
  }
}
const publish=process.env.NIGHTLINE_UPLOAD_URL?uploadLink(process.env.NIGHTLINE_UPLOAD_URL,process.env.TAF_ARTIST):undefined
const terminal=stdioTransport()
try{await runApp(new TerminalSession(terminal),paint,{canvas,save,publish})}
catch(e){if(!(e instanceof Disconnected))throw e}
finally{terminal.close()}
