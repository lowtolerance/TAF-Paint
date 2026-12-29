import {launch,options} from './local-host.js'
import {uploadLink} from './upload.js'
import {writeFileSync,existsSync,renameSync,openSync,closeSync,unlinkSync,
  constants,fstatSync,lstatSync,readSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {Canvas,ansi} from './art.js'
import {paint} from './paint.js'
const settings=options(process.argv.slice(2))

const size=settings.args[1]
if(size&&!/^\d{1,3}x\d{1,3}$/.test(size))throw Error('Use NAME WIDTHxHEIGHT')
const importing=settings.importPath!==undefined
if(importing&&settings.args.length!==1)throw Error('Use --import FILE.ans NEWNAME')
const name=settings.args[0]??'untitled'
if(!/^[a-zA-Z0-9_-]{1,35}$/.test(name))throw Error('Use a short project name without a path')
const path=name+'.paint.json', output=name+'.ans', canvas=size?new Canvas(...size.split('x').map(Number)):new Canvas()
let newProject=!existsSync(path)
if(size&&!newProject)throw Error('Size applies only to a new project')
if(importing){
  if(!newProject||existsSync(output))throw Error('Choose a new name to protect existing work')
  if(!/\.ans$/i.test(settings.importPath))throw Error('Choose a .ans file to import')
  const {importAnsi,maxImportBytes}=await import('./import-art.js')
  canvas.load(importAnsi(readBounded(settings.importPath,maxImportBytes)))
}else if(!newProject)canvas.load(JSON.parse(readBounded(path,3*1024*1024).toString('utf8')))
else if(existsSync(output))throw Error('Choose a new name to protect existing ANSI art')

function readBounded(file,limit){
  const fd=openSync(file,constants.O_RDONLY|constants.O_NONBLOCK)
  try{
    const stat=fstatSync(fd)
    if(!stat.isFile())throw Error('Expected a regular file')
    if(stat.size>limit)throw Error('File exceeds '+(limit/1024)+' KiB')
    // Bound reads even if the file grows after fstat.
    const buffer=Buffer.alloc(stat.size+1)
    let length=0
    while(length<buffer.length){
      const n=readSync(fd,buffer,length,buffer.length-length)
      if(!n)break
      length+=n
    }
    if(length!==stat.size)throw Error('File changed while loading')
    return buffer.subarray(0,length)
  }finally{closeSync(fd)}
}

// Another editor may have saved under the requested name since launch.
// Reserve both paths exclusively before writing anything on the first save.
function saveNew(files){
  const created=[]
  try{
    try{
      for(const [file,data] of files){
        const entry={file,data,fd:openSync(file,'wx')}
        created.push(entry)
        entry.stat=fstatSync(entry.fd,{bigint:true})
      }
      for(const {fd,data} of created)writeFileSync(fd,data)
    }finally{
      for(const {fd} of created)closeSync(fd)
    }
  }catch(error){
    for(const {file,stat} of created){
      const now=lstatSync(file,{bigint:true,throwIfNoEntry:false})
      if(now&&stat&&now.dev===stat.dev&&now.ino===stat.ino)unlinkSync(file)
    }
    throw error
  }
}

function save(cells,project){
  const bytes=ansi(cells,name,process.env.TAF_ARTIST??'',project)
  const files=[[path,JSON.stringify(project)],[output,bytes]]
  if(newProject){
    saveNew(files)
    newProject=false
    return
  }
  // Stage both writes before replacing either destination. Each rename is
  // atomic on this filesystem, but the pair cannot be committed as one.
  const stage=mkdtempSync('.'+name+'-')
  try{
    for(const [file,data] of files)writeFileSync(join(stage,file),data,{flag:'wx'})
    renameSync(join(stage,path),path)
    try{renameSync(join(stage,output),output)}
    catch(cause){
      const error=Error('Project saved but ANSI export failed',{cause})
      error.code='PAINT_PARTIAL_SAVE'
      throw error
    }
  }finally{
    rmSync(stage,{recursive:true,force:true,maxRetries:3})
  }
}
const publish=process.env.NIGHTLINE_UPLOAD_URL?uploadLink(process.env.NIGHTLINE_UPLOAD_URL,process.env.TAF_ARTIST):undefined
await launch(paint,{canvas:newProject&&!importing&&!size?undefined:canvas,save,publish,name,dirty:importing},settings)
