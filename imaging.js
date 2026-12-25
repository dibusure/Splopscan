'use strict';
// Pixel coordinates are shared by the viewer, model and activation map.
const SIZE = 384;
const THRESHOLD = 0.1190350279211998;
function checkSize(w, h) {
  if (!Number.isInteger(w) || !Number.isInteger(h) || Math.min(w,h)<96)
    throw Error('Нужен снимок не меньше 96 × 96 пикселей.');
  if (Math.max(w,h)>8192 || w*h>20000000)
    throw Error('Снимок слишком большой. Максимум 20 Мп и 8192 пикселя по стороне.');
}
function decodeDcm(data, parser) {
  let ds;
  try {
    const meta=parser.readPart10Header(data);
    const syntax=meta.string('x00020010');
    if (!['1.2.840.10008.1.2','1.2.840.10008.1.2.1'].includes(syntax))
      throw new RangeError();
    ds=parser.parseDicom(data,{untilTag:'x7fe00010'});
  } catch(e) {
    if(e instanceof RangeError) throw Error('Нужен DICOM без сжатия, Little Endian.');
    throw Error('Не удалось прочитать файл. Поддерживаются DICOM Part 10, JPEG, PNG и WebP.');
  }
  const u=k=>ds.uint16('x0028'+k), str=k=>(ds.string('x'+k)||'').trim();
  const number=(k,d)=>str(k)?Number(str(k).split('\\')[0]):d;
  const w=u('0011'), h=u('0010'), bits=u('0100'), used=u('0101'), high=u('0102'), sign=u('0103');
  checkSize(w,h);
  const photo=str('00280004'), el=ds.elements.x7fe00010;
  if(u('0002')!==1 || !['MONOCHROME1','MONOCHROME2'].includes(photo) ||
     number('00280008',1)!==1 || ![8,16].includes(bits) || !(used>0 && used<=bits) ||
     high!==used-1 || ![0,1].includes(sign))
    throw Error('Нужен однокадровый монохромный DICOM на 8 или 16 бит.');
  const bytes=w*h*(bits/8);
  if(!el || el.encapsulatedPixelData || el.length<bytes || el.dataOffset+bytes>data.length)
    throw Error('Пиксельные данные отсутствуют или повреждены.');
  const modality=str('00080060');
  if(modality && !['OT','DX','CR','XR','DR','SC'].includes(modality))
    throw Error('Для этой модели нужна обычная рентгенограмма костей.');
  if(ds.elements.x00283000 || ds.elements.x20500010) throw Error('Таблицы преобразования DICOM не поддерживаются.');
  const slope=number('00281053',1), intercept=number('00281052',0);
  const center=number('00281050',NaN), width=number('00281051',NaN);
  if(!Number.isFinite(slope)||!slope||!Number.isFinite(intercept)) throw Error('Недопустимый масштаб DICOM.');
  const view=new DataView(data.buffer,data.byteOffset+el.dataOffset,bytes);
  const n=2**used, mask=n-1, pixels=new Uint8Array(w*h);
  const value=i=>{
    const v=(bits===8?view.getUint8(i):view.getUint16(i*2,true)) & mask;
    return (sign && v>=n/2 ? v-n : v)*slope+intercept;
  };
  let lo=Infinity,hi=-Infinity;
  if(Number.isFinite(center)&&Number.isFinite(width)&&width>1){
    const method=str('00281056')||'LINEAR';
    if(!['LINEAR','LINEAR_EXACT'].includes(method)) throw Error('Неподдерживаемое окно DICOM.');
    lo=center-width/2; hi=center+width/2-(method==='LINEAR'?1:0);
  }else{
    for(let i=0;i<pixels.length;i++){const v=value(i);lo=Math.min(lo,v);hi=Math.max(hi,v)}
  }
  for(let i=0;i<pixels.length;i++){
    const p=Math.round(255*Math.max(0,Math.min(1,(value(i)-lo)/(hi-lo||1))));
    pixels[i]=photo==='MONOCHROME1'?255-p:p;
  }
  return {pixels,w,h,format:'DICOM · '+used+' бит',synthetic:str('00080064')==='SYN'};
}

// Preserve aspect ratio. Average source pixels over each destination cell.
function prepare({pixels,w,h}) {
  checkSize(w,h);
  if(pixels.length!==w*h)throw Error('Размер данных не совпадает с размером снимка.');
  const scale=SIZE/Math.max(w,h), width=Math.round(w*scale),height=Math.round(h*scale);
  if(Math.min(width,height)<64)throw Error('Слишком узкое изображение.');
  const x0=Math.floor((SIZE-width)/2),y0=Math.floor((SIZE-height)/2);
  const tensor=new Float32Array(SIZE*SIZE*3);
  let total=0,squares=0;
  for(let y=0;y<height;y++) {
    const top=Math.floor(y*h/height),bottom=Math.max(top+1,Math.floor((y+1)*h/height));
    for(let x=0;x<width;x++) {
      const left=Math.floor(x*w/width),right=Math.max(left+1,Math.floor((x+1)*w/width));
      let sum=0;
      for(let j=top;j<bottom;j++)for(let k=left;k<right;k++)sum+=pixels[j*w+k];
      const v=sum/((bottom-top)*(right-left));
      const i=((y+y0)*SIZE+x+x0)*3;
      tensor[i]=tensor[i+1]=tensor[i+2]=v;
      total+=v;squares+=v*v;
    }
  }
  const count=width*height;
  if(squares/count-(total/count)**2<12)throw Error('Почти однородное изображение. Проверьте снимок и контраст.');
  return {tensor,rect:[x0,y0,width,height]};
}

// Grad-CAM for global average pooling followed by Dense, ReLU and Dense.
function activation(features, weights) {
  const C=1280, N=64, cells=12*12;
  if(features.length!==cells*C || weights.length!==C*N+N+N+1)throw Error('Несовместимые веса.');
  const pooled=new Float32Array(C),alpha=new Float32Array(C);
  for(let i=0;i<features.length;i++)pooled[i%C]+=features[i]/cells;
  for(let j=0;j<N;j++){
    let v=weights[C*N+j];
    for(let c=0;c<C;c++) v+=pooled[c]*weights[c*N+j];
    if(v>0)for(let c=0;c<C;c++)alpha[c]+=weights[c*N+j]*weights[C*N+N+j];
  }
  const map=new Float32Array(cells);
  for(let i=0;i<cells;i++){
    let v=0;
    for(let c=0;c<C;c++)v+=features[i*C+c]*alpha[c];
    map[i]=Math.max(v,0);
  }
  const peak=Math.max(...map);
  if(!Number.isFinite(peak))throw Error('Ошибка карты активации.');
  if(peak>0)for(let i=0;i<cells;i++)map[i]/=peak;
  return map;
}
if(typeof module!=='undefined')module.exports={SIZE,THRESHOLD,decodeDcm,prepare,activation,checkSize};
