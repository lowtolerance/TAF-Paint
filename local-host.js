// The terminal owner negotiates before the app gets a reader. Never forward
// detection or the host report through a door, file service or network client.
import {makeCaps} from './vendor/src/term/caps.js'
import {openLocalSession,clientDiagnostics} from './vendor/src/term/client.js'
import {stdioTransport} from './vendor/src/transport/stdio.js'
import {Disconnected} from './vendor/src/session/index.js'
import {presentation} from './vendor/src/session/presentation.js'
import {runApp} from './vendor/src/runtime/index.js'

export function options(argv) {
  const args=[],flags=new Set()
  let literal=false,importPath,linkBytesPerSecond
  for(let i=0;i<argv.length;i++){
    const arg=argv[i]
    if(!literal && arg==='--'){literal=true;continue}
    if(!literal && arg==='--import'){
      if(importPath!==undefined)throw Error('Choose one file to import')
      importPath=argv[++i]
      if(!importPath||importPath.startsWith('--'))throw Error('Expected a file path after --import')
      continue
    }
    if(!literal && (arg==='--bytes-per-second'||arg.startsWith('--bytes-per-second='))){
      const raw=arg.slice('--bytes-per-second='.length)
      if(linkBytesPerSecond!==undefined||!/^\d+$/.test(raw)||!Number.isSafeInteger(+raw)||+raw<1)
        throw Error('Use one --bytes-per-second=N with a positive whole number')
      linkBytesPerSecond=+raw
      continue
    }
    if(!literal && ['--reduced-motion','--ansi','--plain','--detect','--no-rbi','--keyboard-only','--client-report'].includes(arg)) flags.add(arg)
    else args.push(arg)
  }
  if(flags.has('--ansi') && flags.has('--detect')) throw Error('Choose --ansi or --detect')
  if(flags.has('--plain') && flags.has('--detect')) throw Error('Choose --plain or --detect')
  return {args,importPath,linkBytesPerSecond,reducedMotion:flags.has('--reduced-motion'),plain:flags.has('--plain'),ansi:flags.has('--ansi'),detect:flags.has('--detect'),rbi:flags.has('--detect')&&!flags.has('--no-rbi'),
    keys:flags.has('--keyboard-only'),report:flags.has('--client-report')}
}

export async function launch(app,services,settings,{interrupt=true,input,output,log=console.error}={}){
  const {ansi,detect,keys,report,plain=false}=settings
  const wire=stdioTransport({interrupt,input,output,alternateScreen:!plain,caps:ansi?makeCaps('ansi'):plain?makeCaps('modern'):undefined})
  wire.reducedMotion=settings.reducedMotion===true
  let session
  try{
    session=await openLocalSession(wire,{detect,rbi:settings.rbi===true,plain,linkBytesPerSecond:settings.linkBytesPerSecond,mouse:keys||ansi?'none':undefined,diagnostics:report})
    const describe=plain?presentation.get(session).onSemantics:undefined
    return await runApp(session,app,plain?{...services,describe}:services)
  }catch(error){
    if(!(error instanceof Disconnected))throw error
  }finally{
    // Sample the effective session while it can still render. Close the
    // terminal before writing anything to the diagnostic stream.
    let snapshot
    try{
      if(report&&session)snapshot=clientDiagnostics(session)
    }finally{
      try{session?.close()}finally{wire.close()}
    }
    if(snapshot)log(JSON.stringify(snapshot))
  }
}
