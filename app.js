'use strict';
const $=id=>document.getElementById(id);
const frame=$('frame'),plate=$('plate'),viewer=document.querySelector('.viewer');
let active='pa', own=null, current=null, revision=0, worker=null, timeout;
let zoom=1,dx=0,dy=0,drag=null;

function fit(){
  if(!current)return;
  const scale=Math.min(frame.clientWidth/current.w,frame.clientHeight/current.h);
  plate.style.width=current.w*scale+'px';
  plate.style.height=current.h*scale+'px';
  pan(0,0);
}
function pan(x,y){
  const limit=(v,d)=>Math.min(d,Math.max(-d,v));
  dx=limit(x,Math.max(0,(plate.offsetWidth*zoom-frame.clientWidth)/2));
  dy=limit(y,Math.max(0,(plate.offsetHeight*zoom-frame.clientHeight)/2));
  plate.style.setProperty('--x',dx+'px');
  plate.style.setProperty('--y',dy+'px');
}
function magnify(z){
  zoom=Math.min(4,Math.max(1,z));
  plate.style.setProperty('--z',zoom);
  $('scale').textContent=Math.round(100*zoom)+'%';
  $('minus').disabled=zoom===1;$('plus').disabled=zoom===4;
  frame.style.touchAction=zoom>1?'none':'pan-y';
  frame.style.cursor=zoom>1?'grab':'zoom-in';
  pan(dx,dy);
}
function reset(){
  magnify(1);$('light').value=100;$('light').oninput();
}
$('light').oninput=()=>plate.style.setProperty('--light',$('light').value/100);
$('plus').onclick=()=>magnify(zoom+.25);
$('minus').onclick=()=>magnify(zoom-.25);
$('reset').onclick=reset;
frame.onpointerdown=e=>{
  if(!current||!e.isPrimary||e.button!==0)return;
  drag={x:e.clientX,y:e.clientY,dx,dy};
  frame.setPointerCapture(e.pointerId);
};
frame.onpointermove=e=>{
  if(drag&&e.isPrimary&&zoom>1)pan(drag.dx+e.clientX-drag.x,drag.dy+e.clientY-drag.y);
};
frame.onpointerup=e=>{
  if(!drag||!e.isPrimary)return;
  if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6){
    magnify(zoom>1?1:2);
    const r=frame.getBoundingClientRect();
    pan((r.left+r.width/2-e.clientX)*zoom,(r.top+r.height/2-e.clientY)*zoom);
  }
  drag=null;
};
frame.onpointercancel=()=>drag=null;
new ResizeObserver(fit).observe(frame);
function expand(on){
  document.body.classList.toggle('wide',on);
  for(const el of document.querySelectorAll('header,aside,footer'))el.inert=on;
  $('expandView').setAttribute('aria-pressed',String(on));
  $('expandView').title=on?'Свернуть':'На весь экран';
  $('expandView').setAttribute('aria-label',$('expandView').title);
}
$('expandView').onclick=()=>expand(!document.body.classList.contains('wide'));
document.onkeydown=e=>{if(e.key==='Escape')expand(false)};
function overlay(on){
  $('heat').hidden=!on;
  $('marks').setAttribute('aria-pressed',String(on));
}

function status(message='',error=false){
  $('status').textContent=message;
  $('status').classList.toggle('error',error);
}
function fail(message){
  clearTimeout(timeout);timeout=null;
  status(message,true);
  $('run').disabled=!current;
  $('run').textContent='Повторить';
  $('pending').hidden=!!current;
  $('pending').textContent='Откройте другой файл';
}
function stop(){
  worker?.terminate();worker=null;clearTimeout(timeout);timeout=null;
}
function send(op,data,transfer=[]){
  if(!worker){
    worker=new Worker('./worker.js');
    worker.onmessage=({data:{id,op,payload,error}})=>{
      if(id!==revision)return;
      clearTimeout(timeout);timeout=null;
      if(error)return fail(error);
      if(op==='decode')display(payload);else finish(payload);
    };
    worker.onerror=e=>{
      if(e.currentTarget!==worker)return;
      stop();fail('Не удалось запустить обработчик. Перезагрузите страницу.');
    };
  }
  clearTimeout(timeout);timeout=null;
  timeout=setTimeout(()=>{stop();fail('Обработка заняла слишком много времени.')},op==='infer'?120000:20000);
  worker.postMessage({id:revision,op,...data},transfer);
}
async function raster(file){
  const image=new Image(), url=URL.createObjectURL(file);
  try {
    image.src=url;
    await image.decode();
    const w=image.naturalWidth,h=image.naturalHeight;
    checkSize(w,h);
    const c=document.createElement('canvas');
    c.width=w;c.height=h;
    const ctx=c.getContext('2d',{alpha:false});
    ctx.drawImage(image,0,0);
    const rgba=ctx.getImageData(0,0,w,h).data;
    c.width=c.height=1;
    const pixels=new Uint8Array(w*h);
    let color=0;
    for(let i=0,j=0;i<pixels.length;i++,j+=4){
      const r=rgba[j],g=rgba[j+1],b=rgba[j+2];
      if(Math.max(r,g,b)-Math.min(r,g,b)>35)color++;
      pixels[i]=Math.round(.299*r+.587*g+.114*b);
    }
    if(color>pixels.length*.15)throw Error('Нужна чёрно-белая рентгенограмма.');
    return {pixels,w,h,format:'Изображение'};
  }finally{URL.revokeObjectURL(url)}
}
async function select(key){
  const id=++revision;
  if(timeout){stop();timeout=null}
  active=key;current=null;drag=null;reset();overlay(false);
  $('marks').disabled=$('run').disabled=true;
  $('run').textContent='Проверить';
  $('plate').hidden=$('result').hidden=true;
  $('xray').width=$('heat').width=1;
  $('pending').hidden=false;$('pending').textContent='Открываем снимок…';
  $('meta').textContent=$('caption').textContent='';
  $('own').hidden=!own;
  $('clear').hidden=!own;
  const custom=key==='own';
  $('title').textContent=custom?'Свой снимок':'Запястье';
  $('kind').textContent=custom?'Локально':'Демо';
  for(const k of ['pa','lat','own'])$(k).setAttribute('aria-pressed',String(k===key));
  status();
  try{
    let file=own;
    if(!custom){
      const res=await fetch('./samples/wrist-'+key+'.dcm');
      if(!res.ok)throw Error('Не удалось загрузить пример.');
      file=await res.blob();
    }
    if(!file?.size||file.size>40*1024*1024)throw Error('Нужен непустой файл до 40 МБ.');
    const sig=new Uint8Array(await file.slice(0,132).arrayBuffer());
    if(id!==revision)return;
    if(String.fromCharCode(...sig.subarray(128,132))==='DICM'){
      const bytes=new Uint8Array(await file.arrayBuffer());
      if(id===revision)send('decode',{bytes},[bytes.buffer]);
    }else if((sig[0]===255&&sig[1]===216)||(sig[0]===137&&sig[1]===80)||
      String.fromCharCode(...sig.subarray(8,12))==='WEBP'){
      const im=await raster(file);
      if(id===revision)display(im);
    }else throw Error('Выберите DICOM (.dcm), JPEG, PNG или WebP.');
  }catch(e){if(id===revision)fail(e.name==='Error'?e.message:'Не удалось прочитать снимок. Попробуйте другой файл.')}
}
function display(image){
  const {w,h,pixels,format,synthetic}=image;
  const canvas=$('xray');
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d');
  try{
    const img=ctx.createImageData(w,h);
    for(let i=0,j=0;i<pixels.length;i++,j+=4){
      img.data[j]=img.data[j+1]=img.data[j+2]=pixels[i];img.data[j+3]=255;
    }
    ctx.putImageData(img,0,0);
  }catch{return fail('Не хватает памяти. Выберите снимок меньшего размера.')}
  current=image;plate.hidden=false;fit();
  $('pending').hidden=true;$('run').disabled=false;
  $('meta').textContent=format+' · '+w+' × '+h;
  $('caption').textContent=synthetic?'Синтетический снимок':'';
}
function finish({score,above,map,rect}){
  $('traffic').hidden=true;
  $('run').disabled=true;
  $('run').textContent='Проверено';
  $('result').hidden=false;
  $('result').classList.toggle('high',above);
  $('score').textContent=score.toFixed(3).replace('.',',');
  $('fill').style.width=100*score+'%';
  $('verdict').textContent=above?'Выше порога':'Ниже порога';
  $('caution').textContent=above?'Модель отметила возможный перелом. Нужна проверка врача.':'Низкий балл не исключает перелом.';
  status();
  if(Math.max(...map)>0){
    const small=document.createElement('canvas');
    small.width=small.height=12;
    const ctx=small.getContext('2d'),img=ctx.createImageData(12,12);
    map.forEach((v,i)=>img.data.set([255,Math.round(70+155*v),24,Math.round(170*v)],i*4));
    ctx.putImageData(img,0,0);
    const [x,y,w,h]=rect, heat=$('heat');
    heat.width=w;heat.height=h;
    heat.getContext('2d').drawImage(small,x/32,y/32,w/32,h/32,0,0,w,h);
    $('marks').disabled=false;overlay(true);
    $('caption').textContent=(current.synthetic?'Синт. · ':'')+'Карта влияния';
  } else status('Карта влияния пуста.');
}
$('marks').onclick=()=>{
  overlay($('heat').hidden);
  $('caption').textContent=$('heat').hidden?(current.synthetic?'Синтетический снимок':''):(current.synthetic?'Синт. · ':'')+'Карта влияния';
};
$('run').onclick=()=>{
  if(!current)return;
  $('run').disabled=true;
  $('run').textContent='Проверяем…';
  status($('traffic').hidden?'Расчёт на устройстве…':'Загрузка и запуск модели…');
  send('infer',{image:current});
};
$('upload').onclick=()=>$('file').click();
function openFile(file){if(file){own=file;select('own')}}
$('file').onchange=e=>{openFile(e.target.files[0]);e.target.value=''};
$('clear').onclick=()=>{own=null;stop();select('pa')};
viewer.ondragover=e=>{e.preventDefault();viewer.classList.add('drag')};
viewer.ondragleave=()=>viewer.classList.remove('drag');
viewer.ondrop=e=>{e.preventDefault();viewer.classList.remove('drag');openFile(e.dataTransfer.files[0])};
for(const key of ['pa','lat','own'])$(key).onclick=()=>{if(key!==active||!current)select(key)};
select('pa');
