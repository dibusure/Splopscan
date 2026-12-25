const assert=require('node:assert/strict');
const fs=require('node:fs');
const {prepare,decodeDcm}=require('../imaging.js');
const dicomParser=require('../vendor/dicomParser.min.js');
const {pathToFileURL}=require('node:url');
process.chdir(__dirname+'/..');
const read=f=>fs.readFileSync(f);
const content=f=>read(f).toString();
const buffer=f=>Uint8Array.from(read(f)).buffer;
const ort=eval(content('vendor/ort.min.js')+';ort');
const worker={location:{href:pathToFileURL(process.cwd()+'/worker.js').href}};
const fetchLocal=async url=>({ok:true,arrayBuffer:async()=>buffer(url)});
new Function('self','fetch','importScripts','ort','dicomParser',
 content('imaging.js')+'\n'+content('worker.js'))(worker,fetchLocal,()=>{},ort,dicomParser);
async function run(msg){
 return new Promise((resolve,reject)=>{
  worker.postMessage=({payload,error})=>error?reject(Error(error)):resolve(payload);
  worker.onmessage({data:msg});
 });
}
(async()=>{
 for(const level of [0,127,255]) assert.throws(()=>prepare({w:128,h:128,pixels:new Uint8Array(128*128).fill(level)}),/однород/);
 assert.throws(()=>decodeDcm(new Uint8Array(256),dicomParser));
 const scores=[];
 for(const name of ['pa','lat']){
   const bytes=new Uint8Array(buffer('samples/wrist-'+name+'.dcm'));
   assert.throws(()=>decodeDcm(bytes.subarray(0,bytes.length-100),dicomParser));
   const image=await run({op:'decode',bytes});
   assert(image.synthetic);assert.equal(image.w,768);assert.equal(image.h,1024);
   const {score,rect,above,map}=await run({op:'infer',image});
   assert.deepEqual(rect,[48,0,288,384]);
   assert.equal(map.length,144);
   assert(map.every(v=>Number.isFinite(v)&&v>=0&&v<=1));
   assert(score>=0&&score<=1);
   console.log(name,score,above,Math.max(...map));
   scores.push(score);
 }
 assert.notEqual(scores[0],scores[1]);
})().catch(err=>{console.error(err);process.exitCode=1});
