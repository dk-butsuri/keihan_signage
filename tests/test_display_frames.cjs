// 端末（controller の display.html）が1秒あたりのコマ数を数えて /api/displays/info に載せること、60秒ごとに送ることを、スタブの画面で確かめる
const {chromium}=require('playwright');
const assert=require('assert/strict'),fs=require('fs'),path=require('path');
const root=path.resolve(__dirname,'..');
const display=fs.readFileSync(root+'/controller/templates/display.html','utf8');
const screens={a:{label:'A',entry:'/s/a/',item:false,selectable:true,enter:'none',leave:false,special:{},outros:[],features:'ignore',transit:false}};

(async()=>{
    const browser=await chromium.launch(),errors=[],sent=[];
    const page=await browser.newPage({viewport:{width:1280,height:720}});
    page.on('pageerror',e=>errors.push(e.message));
    await page.clock.install();
    await page.route('http://controller.test/**',route=>{
        const request=route.request(),p=new URL(request.url()).pathname;
        if(p==='/')return route.fulfill({contentType:'text/html',body:display});
        if(p==='/s/a/')return route.fulfill({contentType:'text/html',body:'<body>a</body>'});
        if(p==='/api/mode')return route.fulfill({contentType:'application/json',body:JSON.stringify({show:[{screen:'a'}],screens,season:'christmas'})});
        if(p==='/api/mode/stream')return route.fulfill({contentType:'text/event-stream',body:': keepalive\n\n'});
        if(p==='/api/displays/info'){sent.push(JSON.parse(request.postData()));return route.fulfill({status:204,body:''});}
        return route.fulfill({status:200,contentType:'application/json',body:'{}'});
    });
    await page.goto('http://controller.test/');
    await page.waitForFunction(()=>document.getElementById('f').getAttribute('src')==='/s/a/');
    await page.evaluate(()=>setSeason('christmas'));
    const run=async ms=>{for(let done=0;done<ms;done+=500)await page.clock.runFor(500);};
    await run(5000);
    assert.equal(sent.at(-1).frames,null,'数え始めて数秒のうちは記録が無い');
    sent.length=0;
    await run(60000);
    assert.ok(sent.length>=1,'60秒ごとに送る');
    const first=sent.at(-1);
    assert.ok(first.frames.seconds>=1,'記録の秒数');
    assert.equal(typeof first.frames.avg,'number');
    assert.ok(first.frames.avg>30&&first.frames.avg<=63,'偽の時計の rAF は約62コマ（16ミリ秒ごと）: '+first.frames.avg);
    assert.equal(first.season,'christmas');
    assert.equal(first.id,sent[0].id);
    const periodic=()=>sent.filter(s=>s.page_age_ms%60000===0).length,count=periodic();
    await run(60000);
    assert.equal(periodic(),count+1,'次の60秒で定期の送信が1回だけ増える');
    assert.ok(sent.at(-1).frames.seconds>first.frames.seconds,'記録が溜まる');
    assert.ok(sent.at(-1).frames.seconds<=60);
    assert.deepEqual(errors,[]);
    console.log('Display frames: counted per second, sent every 60s with season');
    await browser.close();
})().catch(error=>{console.error(error);process.exit(1);});
