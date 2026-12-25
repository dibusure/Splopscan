// Run with Playwright, a local HTTP server on port 8000, and a Chromium install.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:{});
 try{
  const page=await browser.newPage({viewport:{width:360,height:740},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(30000);
  const errors=[],badRequests=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('console',m=>{if(m.type()==='error')console.error(m.text())});
  page.on('request',r=>{if(r.method()!=='GET'||(!r.url().startsWith('http://127.0.0.1:8000/')&&!r.url().startsWith('blob:')))badRequests.push(r.url())});
  try {
   await page.goto('http://127.0.0.1:8000/');
   const run=async()=>{
    await page.locator('#run').tap();
    await page.locator('#result').waitFor();
    assert(await page.locator('#heat').isVisible());
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    return await page.locator('#score').textContent();
   };
   const first=await run();
   await page.tap('#marks');
   assert(!await page.locator('#heat').isVisible());
   await page.tap('#lat');
   assert(!await page.locator('#result').isVisible());
   const second=await run();
   console.log('Demo scores',first,second);
   assert.notEqual(first,second);
   await page.setInputFiles('#file','samples/wrist-pa.dcm');
   assert.equal(await run(),first);
   await page.setInputFiles('#file','wrist.webp');
   await run();
   await page.setInputFiles('#file',{name:'broken.dcm',mimeType:'application/dicom',buffer:Buffer.from('bad')});
   await page.locator('#status.error').waitFor();
   assert(!await page.locator('#result').isVisible());
   await page.tap('#clear');
   await page.locator('#plate').waitFor();
   assert.deepEqual(errors,[]);assert.deepEqual(badRequests,[]);
   console.log('Mobile UI and local processing passed');
  } finally {console.log('Last status',await page.locator('#status').textContent(),errors)}
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
