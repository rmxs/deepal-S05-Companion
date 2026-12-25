const assert=require("assert"),fs=require("fs"),path=require("path");
module.exports=async page=>{
  const report=[];
  const panel=page.locator("deepal-companion-panel");
  const cc=require('./cc_nav.cjs');
  for(const width of [1440,1024,768,430,390,360]){
    await page.setViewportSize({width,height:1000});
    for(const mode of ["settings","chargers","history"]){
      await cc.legacy(page,mode);
      await page.waitForTimeout(200);
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
      assert.equal(overflow,false,mode+" horizontal page overflow at "+width);
      if(mode==='settings'){
        await cc.studio(page);
        const colours=await panel.evaluate(root=>{
          root.settings._setTab('advanced');const sr=root.settings.shadowRoot,swatch=sr.querySelector('.sw-c input[type=color]'),r=swatch.getBoundingClientRect();
          return {scroll:sr.querySelector('.tabs').scrollWidth>sr.querySelector('.tabs').clientWidth+1,swatchWidth:r.width,swatchHeight:r.height,radius:parseFloat(getComputedStyle(swatch).borderRadius),labels:[...sr.querySelectorAll('.sw-c span')].map(n=>n.textContent)};
        });
        assert.equal(colours.scroll,false,'Settings menu must fit without scrolling at '+width);
        assert(colours.swatchWidth>colours.swatchHeight,'Swatches must be rectangular at '+width);
        assert(colours.radius<colours.swatchHeight/2,'Swatches must not be circular at '+width);
        assert.deepEqual(colours.labels,['Cool','Mild','Warm','Red','Orange','Yellow','Green']);
        for(const tab of ['layout','look','controls','charge','vehicle','advanced']){
          const fits=await panel.evaluate((root,tab)=>{
            root.settings._setTab(tab);
            const widget=root.settings,sr=widget.shadowRoot,bounds=widget.getBoundingClientRect();
            return widget.scrollWidth<=widget.clientWidth+1&&[...sr.querySelectorAll('input,select,.grp,.tabs')].filter(n=>n.getClientRects().length).every(n=>{const r=n.getBoundingClientRect();return r.left>=bounds.left-1&&r.right<=bounds.right+1;});
          },tab);
          assert.equal(fits,true,tab+' fields overflow at '+width);
        }
        await panel.evaluate(root=>root.settings._setTab('advanced'));
      }
      report.push({width,mode,passed:true});
    }
  }
  await cc.close(page).catch(()=>{});
  if(process.env.TEST_PICTURES)fs.writeFileSync(path.resolve(__dirname,"../LAYOUT_VALIDATION.json"),JSON.stringify(report,null,2)+"\n");
  console.log("PASS: 18 responsive layouts, including 360/390/430 px mobile widths.");
};
