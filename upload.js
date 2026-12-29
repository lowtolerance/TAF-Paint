import {randomBytes} from 'node:crypto'
import {ansi} from './art.js'

// Nightline issues a short-lived, single-use link for a specific file area.
// Never forward the token on redirects or include it in an error message.
export function uploadLink(link,artist='',send=fetch){
  if(!/^https:\/\/nightlinebbs\.com\/ul\/[A-Za-z0-9_-]{24}$/.test(link))
    throw Error('Expected a Nightline HTTPS upload link for the ANSI Art area')
  let used=false
  return async (cells,title,size)=>{
    if(used)throw Error('Link already used')
    const body=ansi(cells,title,artist,size)
    const name='PA'+randomBytes(3).toString('hex').toUpperCase()+'.ANS'
    used=true
    const response=await send(link,{method:'POST',body,redirect:'error',
      signal:AbortSignal.timeout(30000),headers:{'x-filename':name,'content-type':'application/octet-stream'}})
    if(!response.ok||!(await response.json()).ok)throw Error('Upload not confirmed')
    return 'Submitted '+name+' / finish in Nightline to check review status'
  }
}
