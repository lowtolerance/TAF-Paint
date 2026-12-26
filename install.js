import {readFileSync,writeFileSync,existsSync,mkdirSync,copyFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
if(!process.argv[2])throw Error('Pass the path to a Nightline development checkout')
const apps=resolve(process.argv[2],'bbs/src/apps')
const file=join(apps,'gallery.js'),target=join(apps,'taf-paint')
let source=readFileSync(file,'utf8')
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
mkdirSync(join(target,'vendor/src/term'),{recursive:true})
for(const p of ['paint.js','nightline.js','art.js','vendor/LICENSE','vendor/src/term/cp437.js'])
  copyFileSync(fileURLToPath(new URL(p,import.meta.url)),join(target,p))
writeFileSync(file,source)
