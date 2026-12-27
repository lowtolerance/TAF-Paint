// Build a portable Paint with the same TAF Web host and shims as Studio.
// Only the optional browser build needs the adjacent framework checkout.
import {createRequire} from 'node:module'
import {execFileSync} from 'node:child_process'
import {join,resolve} from 'node:path'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'

const taf=resolve(process.argv[2]??'../TAF')
const revision=readFileSync('vendor/TAF-REVISION','utf8').trim().split('/').pop()
if(execFileSync('git',['-C',taf,'rev-parse','HEAD'],{encoding:'utf8'}).trim()!==revision)
  throw Error('Use the TAF checkout pinned in vendor/TAF-REVISION')
const esbuild=createRequire(join(taf,'package.json'))('esbuild')
const shims=join(taf,'src/web/shims')
const alias={
  '@lowtolerance/taf/web':join(taf,'src/web/index.js'),
  '@lowtolerance/taf/term':join(taf,'src/term'),
  'taf-page-buffer':join(shims,'buffer.js'),
  'taf-painter':join(taf,'src/dev/web/painter.js'),
  'taf-page-presentation':join(taf,'src/session/presentation.js')
}
for(const name of ['events','string_decoder','crypto','buffer'])alias['node:'+name]=join(shims,name+'.js')
try{
  const result=await esbuild.build({
    entryPoints:['web/entry.js'],bundle:true,platform:'browser',format:'iife',
    target:'es2022',minify:true,write:false,charset:'utf8',alias,
    external:['node:fs/promises'],inject:[join(shims,'globals.js')]
  })
  const code=result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')
  if(code.includes('node:fs'))throw Error('Unexpected filesystem dependency')
  const html=readFileSync('web/page.html','utf8')
    .replace('/*PAINT*/',()=>code)
    .replace('<!--LICENSE-->',()=>'<'+ '!-- TAF '+revision+'\n'+readFileSync('vendor/LICENSE','utf8')+' -->')
  mkdirSync('dist',{recursive:true})
  writeFileSync('dist/TAF-Paint-1.6.html',html)
  console.log('dist/TAF-Paint-1.6.html',Buffer.byteLength(html),'bytes')
}finally{await esbuild.stop()}
