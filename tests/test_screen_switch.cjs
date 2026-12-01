// 端末（controller の display.html）の普通の切り替え（専用演出なし）を、スタブの画面で確かめる。
// 準備ができる前は入れ替わらない / できたら入れ替えて signage:enter を送る / 15秒で準備ができなくても入れ替える /
// 退場（leave）を待つ / 登場の演出が無い画面はフェードで入れ替える / 途中で切り替えたら裏の iframe を消す
const {chromium}=require('playwright');
const assert=require('assert/strict'),fs=require('fs'),path=require('path');
const root=path.resolve(__dirname,'..');
const display=fs.readFileSync(root+'/controller/templates/display.html','utf8');

const entry=id=>`/s/${id}/`;
const screens={
    a:{label:'A',entry:entry('a'),item:false,selectable:true,enter:'hold',leave:false,special:{},outros:[],features:'ignore',transit:false},
    b:{label:'B',entry:entry('b'),item:false,selectable:true,enter:'hold',leave:true,special:{},outros:[],features:'ignore',transit:false},
    c:{label:'C',entry:entry('c'),item:false,selectable:true,enter:'none',leave:false,special:{},outros:[],features:'ignore',transit:false},
};
// 画面のスタブ。親（端末）に記録を残す。ready は親が test:ready を送ったときに返す（enter=hold のときだけ）
const stub=id=>`<body style="margin:0">${id}<script>
const hold=new URLSearchParams(location.search).get('enter')==='hold';
addEventListener('message',e=>{
  if(e.data?.type==='test:ready'&&hold)parent.postMessage({type:'signage:screen',state:'ready'},location.origin);
  if(e.data?.type==='signage:enter')parent.__enters.push('${id}');
  if(e.data?.type==='signage:leave'){parent.__leaves.push('${id}');if(parent.__leave!=='silent')setTimeout(()=>parent.postMessage({type:'signage:screen',state:'left'},location.origin),100);}
});
</script></body>`;

(async()=>{
    const browser=await chromium.launch(),errors=[];
    async function open() {
        const page=await browser.newPage({viewport:{width:1920,height:1080}});page.on('pageerror',e=>errors.push(e.message));
        await page.route('http://controller.test/**',route=>{
            const p=new URL(route.request().url()).pathname;
            if(p==='/')return route.fulfill({contentType:'text/html',body:display});
            const match=p.match(/^\/s\/(\w)\/$/);
            if(match)return route.fulfill({contentType:'text/html',body:stub(match[1])});
            if(p==='/api/mode')return route.fulfill({contentType:'application/json',body:JSON.stringify({mode:'transit',screen:'a',screens})});
            if(p==='/api/mode/stream')return route.fulfill({contentType:'text/event-stream',body:': keepalive\n\n'});
            return route.fulfill({status:200,contentType:'application/json',body:'{}'});
        });
        await page.goto('http://controller.test/');
        await page.evaluate(()=>{window.__enters=[];window.__leaves=[];window.__leave='';});
        await page.waitForFunction(()=>document.getElementById('f').getAttribute('src')==='/s/a/');
        return page;
    }
    const frames=page=>page.evaluate(()=>[...document.querySelectorAll('iframe')].map(f=>({id:f.id,cls:f.className,src:f.getAttribute('src'),opacity:getComputedStyle(f).opacity})));
    const sendReady=page=>page.evaluate(()=>document.querySelector('iframe.next').contentWindow.postMessage({type:'test:ready'},location.origin));
    const loaded=page=>page.waitForFunction(()=>{const f=document.querySelector('iframe.next');return f&&f.contentDocument?.readyState==='complete'&&f.contentDocument.body;});
    const single=(page,src)=>page.waitForFunction(src=>document.querySelectorAll('iframe').length===1&&document.getElementById('f').getAttribute('src')===src,src);

    {
        // 準備ができる前は入れ替わらず、できたら入れ替えて enter を送る
        const page=await open();
        await page.evaluate(()=>switchTo('b'));
        assert.deepEqual((await frames(page)).map(f=>[f.id,f.src,f.opacity]),[['f','/s/a/','1'],['','/s/b/?enter=hold','0']],'裏で読み込む');
        await loaded(page);await page.waitForTimeout(500);
        assert.equal((await frames(page)).length,2,'ready の前は入れ替わらない');
        assert.deepEqual(await page.evaluate(()=>window.__enters),[]);
        await sendReady(page);
        await single(page,'/s/b/?enter=hold');
        await page.waitForFunction(()=>window.__enters.length===1);
        assert.deepEqual(await page.evaluate(()=>window.__enters),['b'],'入れ替えたあと enter が届く');
        // 退場（leave が真の b）→ 登場の演出が無い c: b に leave を送り left を待ち、load から少し置いてフェードで入れ替える
        await page.evaluate(()=>switchTo('c'));
        await page.waitForFunction(()=>window.__leaves.length===1);
        await single(page,'/s/c/');
        assert.deepEqual(await page.evaluate(()=>[window.__leaves,window.__enters]),[['b'],['b']],'enter が無い画面には enter を送らない');
        await page.close();
    }
    {
        // 準備ができる前に別の画面へ切り替えたら、裏の iframe を消す。今の画面に戻す指示でも消える
        const page=await open();
        await page.evaluate(()=>switchTo('b'));
        await loaded(page);
        await page.evaluate(()=>switchTo('c'));
        assert.deepEqual((await frames(page)).map(f=>f.src),['/s/a/','/s/c/'],'b の iframe は消えて c を読み込む');
        await page.evaluate(()=>switchTo('a'));
        assert.deepEqual((await frames(page)).map(f=>[f.id,f.src]),[['f','/s/a/']],'いま出している画面に戻したら裏の iframe を消す');
        await page.waitForTimeout(800);
        assert.equal((await frames(page)).length,1);
        assert.deepEqual(await page.evaluate(()=>window.__enters),[]);
        await page.close();
    }
    {
        // 15秒たっても準備ができなければ、入れ替えて enter を送る
        const page=await open();await page.clock.install();
        await page.evaluate(()=>switchTo('b'));
        await page.clock.runFor(14900);assert.equal((await frames(page)).length,2);
        await page.clock.runFor(200);await single(page,'/s/b/?enter=hold');
        await page.waitForFunction(()=>window.__enters.length===1);
        // 退場の返事が無くても3秒で入れ替える
        await page.evaluate(()=>{window.__leave='silent';switchTo('a');});
        await page.waitForFunction(()=>window.__leaves.length===1);
        await page.clock.runFor(2900);assert.equal((await frames(page)).length,2);
        await page.clock.runFor(200);
        await page.clock.runFor(15100);await single(page,'/s/a/?enter=hold');
        await page.close();
    }
    assert.deepEqual(errors,[]);
    console.log('Screen switch: wait for ready, enter after swap, leave, fade for enter=none, cancel, 15s limit passed');
    await browser.close();
})().catch(error=>{console.error(error);process.exit(1);});
