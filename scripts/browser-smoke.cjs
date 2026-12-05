const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { chromium, devices } = require('playwright');
const url = 'http://127.0.0.1:8000/';
(async () => {
  const browser = await chromium.launch({headless:true,...(process.env.GEOMONITOR_CHROME ? {executablePath:process.env.GEOMONITOR_CHROME} : {})});
  try {
    for (const [label, opts] of [
      ['desktop', {viewport:{width:1440,height:900}}],
      ['mobile', devices['Pixel 7']]
    ]) {
      const ctx = await browser.newContext({...opts,acceptDownloads:true});
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => {errors.push(e.message); console.error(label+' PAGE ERROR: '+e.stack);});
      page.on('response', r => {if(r.url().startsWith(url) && r.status()>=400) errors.push(r.status()+' '+r.url());});
      console.log('START '+label);
      await page.goto(url);
      await page.locator('#welcome[open]').waitFor();
      await page.locator('#understood').click();
      await page.waitForFunction(()=>document.querySelector('#scale').textContent.includes('EPSG:2177'));
      const slider=page.locator('#divider');
      const before=await slider.getAttribute('aria-valuenow');
      await slider.press('ArrowRight');
      await page.waitForFunction(v=>document.querySelector('#divider').getAttribute('aria-valuenow')!==v,before);
      console.log('PASS '+label+' boot and slider');
      if(label==='mobile') await page.locator('#mobile').click();
      await page.locator('#search').fill('40SP');
      await page.locator('#search').press('Enter');
      await page.locator('#dialog[open]').waitFor({timeout:8000}).catch(async e=>{console.error('Search diagnostics',await page.evaluate(()=>({search:document.getElementById('search').value,msg:document.getElementById('searchMsg').textContent,dialog:document.getElementById('dialog').open,title:document.getElementById('title').textContent})),errors);throw e;});
      assert.match(await page.locator('#title').innerText(),/40SP/);
      console.log('PASS '+label+' zone search');
      await page.locator('#close').click();
      if(label==='mobile') await page.locator('#mobile').click();
      await page.locator('#search').fill('Działka 021503_5.0013.101/11');
      await page.locator('#search').press('Enter');
      await page.locator('#reportRadius').waitFor();
      assert.match(await page.locator('#analysis').innerText(),/Otoczenie punktu/);
      if(label==='mobile') await page.locator('#hidePanel').click();
      await page.locator('#export').click();
      const downloadP=page.waitForEvent('download');
      await page.locator('#png').click();
      const download=await downloadP;
      const png=await fs.readFile(await download.path());
      assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
      const pdfP=page.waitForEvent('download');
      await page.locator('#pdf').click();
      const pdf=await fs.readFile(await (await pdfP).path());
      assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
      assert.deepEqual(errors,[]);
      console.log('PASS '+label+': loading, welcome, slider, zone 40SP, parcel search, radius analysis, PNG and PDF exports, no page or HTTP errors.');
      await ctx.close();
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
