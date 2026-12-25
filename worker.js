'use strict';
importScripts('./imaging.js', './vendor/dicomParser.min.js');
let model;
async function asset(url) {
  const r=await fetch(url,{credentials:'omit'});
  if(!r.ok) throw Error('asset');
  return r.arrayBuffer();
}
async function loadModel(){
  importScripts('./vendor/ort.min.js');
  ort.env.wasm.numThreads=1;
  ort.env.wasm.wasmPaths=new URL('vendor/',self.location.href).href;
  const [net,head,wasm]=await Promise.all([
    asset('model.onnx'),asset('head.bin'),asset('vendor/ort-wasm-simd-threaded.wasm')
  ]);
  ort.env.wasm.wasmBinary=wasm;
  const session=await ort.InferenceSession.create(net,{executionProviders:['wasm']});
  return {session,weights:new Float32Array(head)};
}
async function infer(image) {
  const {tensor,rect}=prepare(image);
  let runtime;
  try { runtime=await (model??=loadModel()); }
  catch {model=null; throw Error('Модель не загрузилась. Проверьте сеть и поддержку WebAssembly SIMD.');}
  const {session,weights}=runtime;
  const input=new ort.Tensor('float32',tensor,[1,SIZE,SIZE,3]);
  let result;
  try {
    result=await session.run({[session.inputNames[0]]:input});
    const outputs=Object.values(result);
    const score=outputs.find(t=>t.dims.length===2).data[0];
    const feat=outputs.find(t=>t.dims.length===4);
    if(!(score>=0&&score<=1)||feat.dims.join()!=='1,12,12,1280')throw Error();
    const map=activation(feat.data,weights);
    return {score,above:score>=THRESHOLD,rect,map};
  } catch {throw Error('Не удалось выполнить расчёт на устройстве.');}
  finally {input.dispose();if(result)for(const t of Object.values(result))t.dispose();}
}
let queue=Promise.resolve();
self.onmessage=({data})=>{
  queue=queue.then(async()=>{
    const {id,op}=data;
    try{
      const payload=op==='decode'?decodeDcm(data.bytes,dicomParser):await infer(data.image);
      self.postMessage({id,op,payload},[payload.pixels?.buffer??payload.map.buffer]);
    }catch(error){
      self.postMessage({id,op,error:error.message||'Ошибка чтения.'});
    }
  });
};
