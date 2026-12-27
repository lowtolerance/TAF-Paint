import {Canvas,W,H} from '../art.js'

// An editable 80 x 25 scene. No example is loaded by the command-line host.
export function sample(){
  const c=new Canvas()
  let seed=3241
  const rand=()=>((seed=seed*16807%2147483647)/2147483647)
  function layer(name,blend='normal',opacity=100){
    c.layerAction('add')
    c.layerAction('rename',name)
    c.layerAction('blend',blend)
    c.layerAction('opacity',opacity)
  }
  const put=(x,y,ink)=>{if(x>=0&&x<W&&y>=0&&y<H)c.cells[y*W+x]=ink}
  const span=(x,y,n,ink)=>{for(let i=0;i<n;i++)put(x+i,y,ink)}
  function row(x,y,text,inks){
    for(const [i,glyph] of [...text].entries()){
      if(glyph!==' ')put(x+i,y,inks[glyph]??inks.default+glyph)
    }
  }
  c.layerAction('rename','Twilight')
  const sky=['00 ','00 ','40░','40▒','40▓','44 ','54░','54▒','54▓','55 ','15░','15▓','11 ','31░','31▓']
  for(let y=0;y<sky.length;y++)span(0,y,W,sky[y])
  for(let i=0;i<42;i++)put(Math.floor(rand()*W),Math.floor(rand()*3),i%7?'70.':'f0+')
  for(let i=0;i<14;i++){
    const y=7+Math.floor(rand()*7),x=Math.floor(rand()*W)
    span(x,y,Math.floor(2+rand()*12),y>11?'91─':y>8?'d5─':'c4─')
  }
  layer('Setting sun')
  for(const [i,n] of [8,12,14,16,16,14].entries()){
    const y=9+i
    span(54-n/2,y,n,i===0?'b5▄':i===5?'b3▀':'b0█')
  }
  span(42,12,11,'91▀')
  span(57,13,9,'31─')
  for(const x of [28,36,68]){
    const y=x===36?10:9
    row(x,y,'\\/  \\/',{default:'05'})
  }
  layer('Atlantic')
  for(let y=15;y<H;y++){
    const water=['c4░','64▒','64░','44 ','40▓','40▓','40▒','40░','40░','00 '][y-15]
    span(0,y,W,water)
    for(let n=0;n<8;n++)
      span(Math.floor(rand()*W),y,1+Math.floor(rand()*6),y>18?'60─':'e4─')
    for(let n=0;n<5;n++)
      span(Math.floor(54+(rand()-.5)*(10+(y-15)*1.6)),y,1+Math.floor(rand()*5),
        (y<18?'b4':y<21?'34':'50')+['─','─','▄'][Math.floor(rand()*3)])
  }
  layer('Rocky coast')
  for(let x=0;x<W;x++){
    const shore=Math.floor(13+Math.max(0,x-17)*.35+Math.max(0,x-27)*.45+rand()*1.6)
    for(let y=shore;y<H;y++){
      const edge=y===shore
      put(x,y,edge?(y<=14?'01▄':y<=18?'04▄':'00 '):rand()<.14?'40░':'00 ')
    }
    const far=Math.floor(15-Math.max(0,x-61)*.16+rand()*.8)
    for(let y=far;y<=15;y++)put(x,y,y===far&&y<15?'41▄':'40▓')
  }
  for(let i=0;i<8;i++)span(4+Math.floor(rand()*17),17+Math.floor(rand()*7),2,'40─')
  const tree={default:'05','█':'00█'}
  for(const [x,y] of [[0,8],[3,9],[5,7],[9,10],[22,10],[25,11]]){
    for(let j=0;j<6;j++)row(x-Math.floor(j/2),y+j,'█'.repeat(2*Math.floor(j/2)+1),tree)
  }
  layer('Lighthouse')
  const wall={default:'00','█':'f0█','▓':'70▓','▒':'00█','░':'80█','#':'10█','+':'b0█'}
  const tower=[
    '    ▒    ',
    '   ▄▒▄   ',
    '  ▒▒▒▒▒  ',
    '  ▒+++▒  ',
    ' ▒▒▒▒▒▒▒ ',
    '  ░███▓  ',
    '  ░#▒##  ',
    '  ░████  ',
    '  ░█▒██  ',
    ' ░###### ',
    ' ░▓█████ ',
    ' ░▓█▒███ ',
    '░▓███████',
    '░▓█▒▒▒███',
    '▒▒▒▒▒▒▒▒▒'
  ]
  for(const [i,text] of tower.entries())row(11,i+1,text,wall)
  row(19,13,'▄▄▄▄▄',{default:'10'})
  row(19,14,'█+█+█',wall)
  layer('Light beam','screen',100)
  for(let x=18;x<62;x++){
    const radius=Math.floor((x-17)/13)
    for(let j=-radius;j<=radius;j++)put(x,4+j,x<30?'b4█':x<45?'b4▒':'b4░')
  }
  // Keep a useful starting point for changing the light with the layer controls.
  const scene=new Canvas().load(c.project())
  scene.x=25;scene.y=4
  return scene
}
