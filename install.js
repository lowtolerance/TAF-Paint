import {readFileSync,writeFileSync,existsSync,mkdirSync,rmSync,renameSync,statSync} from 'node:fs'
import {resolve,join,dirname} from 'node:path'
if(!process.argv[2])throw Error('Pass the path to a Nightline development checkout')
const apps=resolve(process.argv[2],'bbs/src/apps')
const file=join(apps,'gallery.js'),target=join(apps,'taf-paint')
const original=readFileSync(file,'utf8')
let source=original
if(existsSync(target)||source.includes('openPaint'))throw Error('Already installed or directory occupied')
function edit(before,after){
  if(!source.includes(before))throw Error('Unsupported gallery version')
  source=source.replace(before,after)
}
edit("import { canReadArea }", "import { openPaint } from './taf-paint/nightline.js';\nimport { canReadArea, canUploadArea }")
edit("['R', 'random']", "['R', 'random'], ['P', 'paint']")
edit("if (lower === 'r' && total)",`if (lower === 'p') {
      if (!await openPaint(session, ctx, canReadArea, canUploadArea))
        flash(session, 'No gallery area allows uploads for this account.');
      continue;
    }
    if (lower === 'r' && total)`)
// Nightline supplies the session and input reader. Include only the editor
// and its cell composition dependencies. The package map resolves measure.js.
const files=[
  'paint.js','chrome.js','view.js','art.js','cells.js','layers.js','nightline.js',
  'vendor/LICENSE','vendor/package.json','vendor/TAF-REVISION',
  ...['blend','theme'].map(name=>'vendor/src/ui/'+name+'.js'),
  ...['caps','registry','palette','cp437','screen','cell','width','measure']
    .map(name=>'vendor/src/term/'+name+'.js'),
].map(path=>[join(target,path),readFileSync(new URL(path,import.meta.url))])
mkdirSync(target)
try{
  for(const [destination,bytes] of files){
    mkdirSync(dirname(destination),{recursive:true})
    writeFileSync(destination,bytes,{flag:'wx'})
  }
  const patch=join(target,'.gallery.tmp')
  writeFileSync(patch,source,{flag:'wx',mode:statSync(file).mode})
  if(readFileSync(file,'utf8')!==original)throw Error('Gallery changed during installation')
  renameSync(patch,file)
}catch(error){
  rmSync(target,{recursive:true,force:true})
  throw error
}
