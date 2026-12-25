'use strict';
const $ = id => document.getElementById(id);
const film = $('film');
const views = [...document.querySelectorAll('[data-view]')].filter(b=>b.tagName==='BUTTON');
function navigate(){
  const econ = location.hash === '#economy';
  $('study').hidden = econ;
  $('economy').hidden = !econ;
  document.querySelectorAll('nav a').forEach(a=>{
    if(a.hash===(econ?'#economy':'#study')) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  });
  expand(false);
  window.scrollTo(0,0);
}
let zoom=1;
function setZoom(value) {
  zoom=Math.max(1,Math.min(3,value));
  film.style.setProperty('--z',zoom);
  $('scale').textContent=Math.round(zoom*100)+'%';
  $('minus').disabled=zoom<=1;
  $('plus').disabled=zoom>=3;
  film.querySelectorAll('.frame').forEach(f=>{
    f.style.touchAction=zoom>1?'none':'pan-y';
    f.style.cursor=zoom>1?'grab':'zoom-in';
    f.style.setProperty('--x','0px');
    f.style.setProperty('--y','0px');
  });
}
views.forEach(btn=>btn.onclick=()=>{
  film.dataset.view=btn.dataset.view;
  views.forEach(v=>v.setAttribute('aria-pressed',String(v===btn)));
  setZoom(1);
});
$('marks').onclick=()=> $('marks').setAttribute('aria-pressed',String(!film.classList.toggle('bare')));
$('plus').onclick=()=>setZoom(zoom+.25);
$('minus').onclick=()=>setZoom(zoom-.25);
$('light').oninput=()=>film.style.setProperty('--light',$('light').value/100);
$('reset').onclick=()=>{
  $('light').value=100;
  $('light').oninput();
  setZoom(1);
};
function expand(open){
  document.body.classList.toggle('wide',open);
  $('expandView').setAttribute('aria-pressed',String(open));
  $('expandView').title=open?'Свернуть просмотр (Esc)':'Развернуть просмотр';
  $('expandView').setAttribute('aria-label',$('expandView').title);
  document.querySelectorAll('header,footer,.intro,#study aside,#study .draft').forEach(el=>el.inert=open);
  setZoom(1);
}
$('expandView').onclick=()=>expand(!document.body.classList.contains('wide'));
document.addEventListener('keydown',e=>{
  if(e.key==='Escape' && document.body.classList.contains('wide')) expand(false);
});
film.querySelectorAll('.frame').forEach(f=>{
  let start;
  f.onpointerdown=e=>{
    if(!e.isPrimary || e.button!==0) return;
    start={x:e.clientX,y:e.clientY,dx:parseFloat(f.style.getPropertyValue('--x')),dy:parseFloat(f.style.getPropertyValue('--y'))};
    f.setPointerCapture(e.pointerId);
  };
  f.onpointermove=e=>{
    if(!start || !e.isPrimary || zoom===1) return;
    const plate=f.querySelector('.plate');
    const limit=(n,m)=>Math.max(-m,Math.min(n,m));
    f.style.setProperty('--x',limit(start.dx+e.clientX-start.x,plate.offsetWidth*(zoom-1)*.53)+'px');
    f.style.setProperty('--y',limit(start.dy+e.clientY-start.y,plate.offsetHeight*(zoom-1)*.55)+'px');
  };
  f.onpointerup=e=>{
    if(!start || !e.isPrimary) return;
    if(Math.hypot(e.clientX-start.x,e.clientY-start.y)<5) setZoom(zoom===1?2:1);
    start=null;
  };
  f.onpointercancel=()=>start=null;
});
$('compare').onclick=()=>{
  const open=$('reference').hidden;
  $('reference').hidden=!open;
  $('compare').setAttribute('aria-expanded',String(open));
  $('compare').firstChild.textContent=open?'Скрыть сравнение ':'Сравнить с врачом ';
  if(open) $('reference').scrollIntoView({block:'nearest'});
};
const draft=$('draftText');
function edit(active){
  draft.hidden=!active;
  $('plain').hidden=active;
  $('plain').textContent=draft.value;
  $('edit').textContent=active?'Готово':'Редактировать';
  $('edit').setAttribute('aria-expanded',String(active));
  if(active) draft.focus();
}
$('restore').onclick=()=>{draft.value=draft.defaultValue;edit(false)};
$('edit').onclick=()=>edit(draft.hidden);
edit(false);
const fmt=n=>n.toLocaleString('ru-RU',{maximumFractionDigits:2});
const money=n=>fmt(n)+' ₽';
function calculate(){
  const good=$('inputs').checkValidity();
  $('numbers').hidden=!good;
  $('invalid').hidden=good;
  const [v,r,c,s]=['volume','rate','cost','seconds'].map(id=>$(id).valueAsNumber);
  $('sec').textContent=fmt(s)+' с';
  if(!good) return;
  const hours=v*s/3600, benefit=hours*r;
  $('hours').textContent=fmt(hours)+' ч';
  $('benefit').textContent=money(benefit);
  $('expenses').textContent=money(c);
  $('net').textContent=(benefit>c?'+':'')+money(benefit-c);
  $('net').classList.toggle('loss',benefit<c);
  $('threshold').textContent='Чтобы покрыть расходы стоимостью времени, нужно сэкономить '+fmt(Math.ceil(c*3600/(v*r)))+' с на исследование (с округлением вверх).';
}
$('inputs').oninput=calculate;
$('inputs').onreset=()=>setTimeout(calculate,0);
$('inputs').onsubmit=e=>e.preventDefault();
calculate();
window.addEventListener('hashchange',navigate);
navigate();
