import {randomBytes} from 'node:crypto'
import {writeFileSync,rmSync} from 'node:fs'
import {ansi} from './art.js'
import {paint} from './paint.js'

export function galleryServices(session,ctx,canReadArea,canUploadArea){
  const userId=session.user.id
  const eligible=a=>a?.gallery && canReadArea(session,a) && canUploadArea(session,a)
  const area=ctx.files.areas(session.user.level).find(eligible)
  if(!area)return null
  const areaId=area.id
  return {
    read:reader=>session.key(reader),
    async publish(cells,title,size){
      const user=session.user
      const current=ctx.files.area(areaId)
      if(!user||user.id!==userId||!eligible(current))throw Error('Upload denied')
      const bytes=ansi(cells,title,user.handle,size)
      const name='PA'+randomBytes(3).toString('hex').toUpperCase()+'.ANS'
      const tmp=ctx.transfers.tempPath()
      writeFileSync(tmp,bytes,{flag:'wx'})
      let r
      try{r=await ctx.transfers.ingestUpload(areaId,tmp,name,userId,user.level)}
      finally{rmSync(tmp,{force:true})}
      if(r.error)throw Error('Upload rejected')
      if(!r.live){
        const text=session.conference?'A conference upload needs validation.':
          session.str('notify.upload_pending',{handle:user.handle,file:r.file.name,area:current.name})
        for(const id of ctx.users.sysopIds()){
          ctx.msg.notify(id,'upload',userId,{text})
          for(const peer of session.hub.online())
            if(peer!==session&&peer.user.id===id)peer.toast(text,8000)
        }
      }
      session.hub.changed()
      return (r.live?'Published to gallery':'Awaiting sysop review')+' / '+name
    }
  }
}

export async function openPaint(session,ctx,canReadArea,canUploadArea){
  const services=galleryServices(session,ctx,canReadArea,canUploadArea)
  if(!services)return false
  await session.runApp(paint,services)
  return true
}
