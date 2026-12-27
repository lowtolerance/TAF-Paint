// Optional end-to-end test. Pass a Playwright install path as the first argument.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {Canvas} from '../art.js'
import {importAnsi} from '../import-art.js'
import {sample} from './sample.js'

const {chromium}=createRequire(resolve(process.argv[2]??'.','package.json'))('playwright')
const browser=await chromium.launch({executablePath:process.env.TAF_CHROMIUM})
try{
  const file=pathToFileURL(resolve('dist/TAF-Paint-1.6.html')).href
  for(const mobile of [false,true]){
    const page=await browser.newPage({viewport:mobile?{width:390,height:780}:{width:1280,height:800},
      acceptDownloads:true,hasTouch:mobile,isMobile:mobile})
    const errors=[]
    page.on('request',r=>{if(r.url()!==file&&!r.url().startsWith('blob:'))errors.push(r.url())})
    page.on('pageerror',err=>errors.push(err.message))
    const shows=value=>page.waitForFunction(text=>document.querySelector('#reader').textContent.includes(text),
      value,{timeout:3500})
    const download=async selector=>{
      const [item]=await Promise.all([page.waitForEvent('download',{timeout:3000}),page.locator(selector).click()])
      return readFile(await item.path())
    }
    const load=async(name,buffer)=>{
      await page.locator('#file').setInputFiles({name,mimeType:'application/octet-stream',buffer})
    }
    await page.goto(file)
    await shows('Light beam, screen 100%')
    assert.equal(await page.locator('#map').isVisible(),mobile)
    const original=sample()
    assert.deepEqual(importAnsi(await download('#export')),original.flatten())
    const canvas=page.locator('[data-taf=screen]')
    if(mobile){
      const box=await page.locator('#map').boundingBox()
      await page.touchscreen.tap(box.x+box.width*.94,box.y+box.height*.91)
      await shows('Column 76, row 23')
      await page.locator('[data-taf-key=space]').tap()
      await shows('Unsaved changes')
      const project=JSON.parse(await download('#save'))
      assert.equal(project.layers[5].cells[22*80+75],'e0█')
    }else{
      await page.keyboard.press('a')
      await shows('Up or down selects')
      await page.keyboard.press('b')
      await page.keyboard.press('-')
      await shows('Light beam, multiply 90%')
      await page.keyboard.press('n')
      await page.keyboard.press('r')
      await page.keyboard.type('Skyline')
      await page.keyboard.press('Enter')
      await page.keyboard.press('Enter')
      await shows('Layer 7 of 7, Skyline')
      await page.waitForTimeout(80)
      const box=await canvas.boundingBox(),rows=Math.floor(box.height/19)
      const y=box.y+(Math.floor((rows-30)/2)+3.5)*box.height/rows
      await page.mouse.move(box.x+45,y)
      await page.mouse.down()
      await page.mouse.move(box.x+145,y,{steps:4})
      await page.mouse.up()
      await shows('Column 11, row 1')
      const bytes=await download('#save')
      const project=new Canvas().load(JSON.parse(bytes))
      assert.equal(project.layer.name,'Skyline')
      assert.deepEqual(project.cells.slice(0,11),Array(11).fill('e0█'))
      const ansi=await download('#export')
      assert.deepEqual(importAnsi(ansi),project.flatten())
      await page.click('#new')
      await page.click('#keep')
      await shows('Skyline')
      await page.click('#new')
      await page.click('#discard')
      await shows('Layer 1 of 1')
      await load('test.paint.json',bytes)
      await shows('Layer 7 of 7, Skyline')
      await load('test.ans',ansi)
      await shows('Layer 1 of 1')
      assert.deepEqual(importAnsi(await download('#export')),project.flatten())
      await load('bad.ans',Buffer.from('\x1b]52;data\x07'))
      await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('Unsupported'))
      await shows('Layer 1 of 1')
    }
    assert.deepEqual(errors,[])
    console.log(mobile?'Mobile overview, touch and download passed':'Desktop drag, layers, save, import, export and discard passed')
    await page.close()
  }
}finally{await browser.close()}
