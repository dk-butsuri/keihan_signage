// 端末（controller の display.html）のローテーション（docs/program-plan.md の6.3・6.4）を、スタブの画面と /api/time で確かめる。
// 時計に合わせた切り替え / 2つの器で同じ時刻に同じ画面 / 割り込みで固定 / 正時前後の固定 /
// 準備できない画面を飛ばす / 1つに戻ったら裏の iframe が消える
const {chromium}=require('playwright');
const assert=require('assert/strict'),fs=require('fs'),path=require('path');
const root=path.resolve(__dirname,'..');
const display=fs.readFileSync(root+'/controller/templates/display.html','utf8');

const manifest=(id,transit=false)=>({label:id,entry:`/s/${id}/`,item:false,selectable:true,enter:'none',leave:false,special:{},outros:[],features:'ignore',transit});
const screens={a:manifest('a',true),b:manifest('b'),c:manifest('c'),d:manifest('d')};
const stub=id=>`<body style="margin:0">${id}<script>
addEventListener('message',e=>{if(e.data?.type==='signage:visible'&&parent.__visible)parent.__visible.push(['${id}',e.data.visible]);});
</script></body>`;
const hourStart=Math.floor(Date.now()/3600000)*3600000;
// 正時前後の固定に掛からない、1周（10秒・15秒）の始まりに合う時刻
const calm=hourStart+3600000+1800000;

(async()=>{
    const browser=await chromium.launch(),errors=[];
    // fake: 偽の時計を使う（/api/time は偽の時計の今を返すので、時刻合わせのずれは 0）。skew: 端末の時計をずらす
    async function open({show,time,skew=0,hang=[]}) {
        const page=await browser.newPage({viewport:{width:960,height:540}});page.on('pageerror',e=>errors.push(e.message));
        const state={show,hang:new Set(hang)};
        page.state=state;
        if(skew)await page.addInitScript(ms=>{const now=Date.now.bind(Date);Date.now=()=>now()+ms;},skew);
        if(time!==undefined)await page.clock.install({time});
        await page.route('http://controller.test/**',async route=>{
            const p=new URL(route.request().url()).pathname;
            if(p==='/')return route.fulfill({contentType:'text/html',body:display});
            const match=p.match(/^\/s\/(\w)\/$/);
            if(match){if(state.hang.has(match[1]))return;return route.fulfill({contentType:'text/html',body:stub(match[1])});}
            if(p==='/api/mode')return route.fulfill({contentType:'application/json',body:JSON.stringify({show:state.show,screens})});
            if(p==='/api/mode/stream')return route.fulfill({contentType:'text/event-stream',body:': keepalive\n\n'});
            if(p==='/api/time') {
                let now=Date.now();
                if(time!==undefined)try{now=await page.evaluate(()=>Date.now());}catch(error){}
                return route.fulfill({contentType:'application/json',headers:{'cache-control':'no-store'},body:JSON.stringify({ts:now/1000})});
            }
            return route.fulfill({status:200,contentType:'application/json',body:'{}'});
        });
        await page.goto('http://controller.test/');
        await page.evaluate(()=>{window.__visible=[];});
        return page;
    }
    // 偽の時計は進めないとタイマーが動かないので、少しずつ進める
    async function advance(page,ms) {
        for(let left=ms;left>0;left-=250){await page.clock.runFor(Math.min(250,left));await page.waitForTimeout(15);}
    }
    const shown=page=>page.evaluate(()=>document.getElementById('f')?.dataset.key||null);
    const frames=page=>page.evaluate(()=>[...document.querySelectorAll('iframe')].map(f=>({id:f.id,key:f.dataset.key,src:f.getAttribute('src'),opacity:+getComputedStyle(f).opacity})));
    const waitShown=async(page,key,limit=4000)=>{for(let t=0;t<limit;t+=250){if(await shown(page)===key)return;await advance(page,250);}assert.equal(await shown(page),key);};

    /* 1. 時計に合わせて切り替える。1周 15秒（a 10秒・b 5秒）。時刻は a の番の始まりぴったり */
    {
        const page=await open({show:[{screen:'a',seconds:10},{screen:'b',seconds:5}],time:calm});
        await advance(page,1600);
        assert.equal(await shown(page),'a|','時刻合わせのあと、いまの番の画面が出る');
        let list=await frames(page);
        assert.deepEqual(list.map(f=>[f.key,f.opacity]).sort(),[['a|',1],['b|',0]],'次の番の画面は裏で読み込んでおく（opacity:0）');
        const hiddenBefore=list.find(f=>f.key==='b|');
        await advance(page,9000);  // 10.6秒あたり: b の番
        assert.equal(await shown(page),'b|');
        await page.waitForTimeout(800);  // CSS のフェードは偽の時計ではなく実時間で進む
        list=await frames(page);
        assert.deepEqual(list.map(f=>[f.key,f.opacity]).sort(),[['a|',0],['b|',1]],'裏に回った画面は残し、opacity:0 にする');
        assert.equal(list.find(f=>f.key==='b|').src,hiddenBefore.src);
        const visible=await page.evaluate(()=>window.__visible);
        assert.ok(visible.some(v=>v[0]==='b'&&v[1]===true)&&visible.some(v=>v[0]==='a'&&v[1]===false),'signage:visible を送る: '+JSON.stringify(visible));
        const loads=await page.evaluate(()=>document.querySelectorAll('iframe').length);
        await advance(page,5000);  // 15.6秒あたり: a の番に戻る。iframe は作り直さない
        assert.equal(await shown(page),'a|');
        assert.equal(await page.evaluate(()=>document.querySelectorAll('iframe').length),loads);
        await page.close();
    }

    /* 2. 2つの器で同じ時刻に同じ画面。片方の端末の時計は7秒ずれている（/api/time で合わせる） */
    {
        const show=[{screen:'b',seconds:3},{screen:'c',seconds:2},{screen:'d',seconds:5}];
        const pages=[await open({show}),await open({show,skew:7000})];
        for(const page of pages) {
            await page.evaluate(()=>{
                window.__log=[];let last=null;
                setInterval(()=>{const key=document.getElementById('f')?.dataset.key;if(key!==last){last=key;window.__log.push({t:serverNow(),key});}},20);
            });
        }
        await pages[0].waitForTimeout(23000);
        const logs=await Promise.all(pages.map(page=>page.evaluate(()=>window.__log)));
        // 最初の読み込み以外の切り替えを時刻つきで比べる
        const [first,second]=logs.map(log=>log.slice(1));
        console.log('tab 1:',first.slice(0,6).map(e=>`${new Date(e.t).toISOString().slice(14,23)} ${e.key}`).join(' / '));
        console.log('tab 2:',second.slice(0,6).map(e=>`${new Date(e.t).toISOString().slice(14,23)} ${e.key}`).join(' / '));
        const count=Math.min(first.length,second.length);
        assert.ok(count>=4,'切り替えが何回か起きる: '+count);
        for(let i=0;i<count;i++) {
            assert.equal(first[i].key,second[i].key,`${i}回目の画面`);
            assert.ok(Math.abs(first[i].t-second[i].t)<400,`${i}回目の時刻の差 ${Math.abs(first[i].t-second[i].t)}ms`);
        }
        // 同じ時刻に出ている画面が、時刻の計算どおり（1周10秒の中の位置）であること
        for(const entry of first.slice(1,5)) {
            const position=entry.t%10000,expected=position<3000?'b|':position<5000?'c|':'d|';
            assert.equal(entry.key,expected,`${entry.t%10000}ms の位置`);
        }
        await Promise.all(pages.map(page=>page.close()));
    }

    /* 3. 正時前後の固定。1周 15秒（a 5秒・b 10秒。a は交通情報の系統）。59分35秒は b の番 */
    {
        const page=await open({show:[{screen:'a',seconds:5},{screen:'b',seconds:10}],time:hourStart+59*60000+35000});
        // 59:00 からの秒数まで進める。偽の時計は実時間でも進むので、足りない分を測りながら少しずつ進める
        const at=async seconds=>{
            const target=hourStart+3600000-60000+seconds*1000;
            for(let left=target-await page.evaluate(()=>serverNow());left>0;left=target-await page.evaluate(()=>serverNow())){await page.clock.runFor(Math.min(250,left));await page.waitForTimeout(15);}
            await page.waitForTimeout(100);
        };
        await at(37);
        assert.equal(await shown(page),'b|','59分37秒は b の番');
        await at(42);  // 59:40 から固定
        assert.equal(await shown(page),'a|');
        await at(50);  // 位置は b の番（5〜15秒）だが、固定のまま a
        assert.equal(await shown(page),'a|','固定のあいだは b の番が来ても a のまま');
        await at(67);  // 00:07 も位置は b の番。固定のまま
        assert.equal(await shown(page),'a|');
        await at(81);  // 00:21: 固定が解け、位置どおり（21秒 mod 15 = 6秒 → b の番）
        assert.equal(await shown(page),'b|');
        await page.close();
    }

    /* 4. 準備できない画面は、その周は飛ばして前の画面を出し続ける */
    {
        // 先読みは開いた直後に始まるので、読み込みを止める指定は開く前に渡す
        const page=await open({show:[{screen:'a',seconds:5},{screen:'c',seconds:5},{screen:'b',seconds:5}],time:calm,hang:['c']});
        await page.evaluate(()=>{window.__x=1;});
        await advance(page,1600);
        assert.equal(await shown(page),'a|');
        await advance(page,5000);  // 6.6秒: c の番。c は読み込めない
        assert.equal(await shown(page),'a|','c が準備できないので a のまま');
        await advance(page,5000);  // 11.6秒: b の番
        await waitShown(page,'b|');
        await page.close();
    }

    /* 5. 割り込み・1つに戻ったとき: 1つだけの show が来たらローテーションを止め、裏の iframe を消す */
    {
        const page=await open({show:[{screen:'a',seconds:5},{screen:'b',seconds:5}],time:calm});
        await advance(page,1600);
        assert.equal((await frames(page)).length,2);
        await page.evaluate(s=>applyStatus({show:[{screen:'a'}],interrupt:'weather',screens:s}),screens);
        await advance(page,300);
        await page.waitForTimeout(700);
        assert.deepEqual((await frames(page)).map(f=>[f.id,f.key,f.opacity]),[['f','a|',1]],'1つに戻ったら残した iframe を消す');
        await advance(page,20000);
        assert.deepEqual((await frames(page)).map(f=>f.key),['a|'],'ローテーションは動き続けない');
        // 出ている画面が b のときに a だけに固定されたら、普通の切り替え（読み込んでから入れ替え）になる
        await page.evaluate(s=>applyStatus({show:[{screen:'a',seconds:5},{screen:'b',seconds:5}],screens:s}),screens);
        await advance(page,2000);
        await waitShown(page,'b|',6000);
        await page.evaluate(s=>applyStatus({show:[{screen:'a'}],screens:s}),screens);
        for(let i=0;i<20&&(await frames(page)).length>1;i++)await advance(page,250);
        assert.deepEqual((await frames(page)).map(f=>[f.id,f.key]),[['f','a|']]);
        await page.close();
    }

    /* 6. 番組が変わってもローテーションが続く（同じ顔ぶれなら iframe を作り直さない） */
    {
        const page=await open({show:[{screen:'a',seconds:5},{screen:'b',seconds:5}],time:calm});
        await advance(page,1600);
        const before=await page.evaluate(()=>[...document.querySelectorAll('iframe')].map(f=>f.dataset.key));
        await page.evaluate(s=>{window.__same=[...document.querySelectorAll('iframe')];applyStatus({show:[{screen:'a',seconds:10},{screen:'b',seconds:5}],screens:s});},screens);
        await advance(page,300);
        assert.equal(await page.evaluate(()=>[...document.querySelectorAll('iframe')].every(f=>window.__same.includes(f))),true,'iframe を作り直さない');
        // 顔ぶれが変わると、いなくなった画面の iframe は消える
        await page.evaluate(s=>applyStatus({show:[{screen:'a',seconds:5},{screen:'d',seconds:5}],screens:s}),screens);
        await advance(page,12000);
        assert.ok((await frames(page)).every(f=>['a|','d|'].includes(f.key)),JSON.stringify(await frames(page))+' / '+before);
        await page.close();
    }
    assert.deepEqual(errors,[]);
    console.log('Rotation: clock-driven slots, same screen on two displays, pin around the hour, skip unready, back to single passed');
    await browser.close();
})().catch(error=>{console.error(error);process.exit(1);});
