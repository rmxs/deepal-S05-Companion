/* Pictures and reports of a test run are written only on request (TEST_PICTURES=1). No check reads them, and a whole-page picture
   costs up to a second; a run without them checks exactly the same things.
   picture(page or locator, name relative to the project folder, options); without options the whole page is drawn. */
const path=require("path");
module.exports=async(target,name,options={fullPage:true})=>{if(process.env.TEST_PICTURES)await target.screenshot({path:path.resolve(__dirname,"..",name),...options});};
