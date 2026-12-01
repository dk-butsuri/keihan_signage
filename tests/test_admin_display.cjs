const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

(async()=>{
    const browser=await chromium.launch({headless:true});
    try {
        const page=await browser.newPage({viewport:{width:1440,height:1000}});
        const errors=[];
        page.on('pageerror',error=>errors.push(error.message));
        const config={
            features:{trains:true,buses:true,delays:true,extra:false},
            trains:{station_id:18,min_minutes_until:15,max_trains_per_direction:6,sub_station_id:17,map_compress_ranges:[[5,10],[14,15]],force_suspended:false},
            buses:{stop_name:'Test',stop_numbers:[1,2],custom:null},
            delays:{providers:'all',only_lines:{jrw:['大阪環状線']}},
            intervals:{train_seconds:60,bus_seconds:60,delay_seconds:600},
            extra_section:{values:['a','b']},
        };
        const now=new Date().toISOString();
        const M=Object.fromEntries(['transit','clock','board-bus','board-train'].map(id=>{const {id:_,...m}=JSON.parse(fs.readFileSync(path.join(__dirname,'../templates/screens/'+id+'/manifest.json'),'utf8'));return [id,m];}));
        let status={now,trains:{enabled:true,last_success:now,position_created_at:now,active:30,error:null,suspended:false,forced:false,unreliable_ratio:0.1,interval_seconds:60},
            buses:{enabled:true,last_success:now,count:6,error:null,interval_seconds:60},
            delays:{enabled:true,last_success:now,affected:2,error:null,interval_seconds:600}};
        const entryOf=id=>M[id].entry;
        const view=(ids,extra={})=>({show:ids.map(id=>({screen:id,entry:entryOf(id)})),screen:ids[0],screens:M,source:'schedule',override_until:null,
            program_source:{kind:'usual',id:null,block:'b-000001'},interrupt:null,transit_disabled:false,transit_view:'full',...extra});
        let frames={avg:58.4,min:41,seconds:60}, savedConfig, modeRequest, clearRequest=false, transitUp=true;
        const authed=request=>request.headers()['authorization']==='Bearer secret';
        await page.route('http://admin.test/**',route=>{
            const request=route.request(),pathname=new URL(request.url()).pathname,method=request.method();
            if(pathname==='/admin')return route.fulfill({contentType:'text/html',body:fs.readFileSync(path.join(__dirname,'../controller/templates/admin.html'),'utf8')});
            if(pathname==='/api/auth')return route.fulfill({status:authed(request)?204:401,body:''});
            if(pathname==='/api/config/json'&&method==='GET')return route.fulfill({json:config});
            if(pathname==='/api/config'&&method==='GET')return route.fulfill({contentType:'text/plain',body:'features:\n  trains: true\n'});
            if(pathname==='/api/config/json'&&method==='PUT'){
                if(!authed(request))return route.fulfill({status:401,json:{detail:'Unauthorized'}});
                savedConfig=JSON.parse(request.postData());return route.fulfill({json:{ok:true,reloaded:true}});
            }
            if(pathname==='/api/override'&&method==='POST'){modeRequest=JSON.parse(request.postData());return route.fulfill({json:view(modeRequest.show.map(e=>e.screen),{source:'manual',override_until:new Date(Date.now()+3600e3).toISOString()})});}
            if(pathname==='/api/override'&&method==='DELETE'){clearRequest=true;return route.fulfill({json:view(['transit'])});}
            if(pathname==='/api/program')return route.fulfill({json:{published:{periods:[{id:'p-000001',name:'冬休み前'}]},draft:{},dirty:false,decorations:[{id:'christmas',label:'クリスマス',from:'12-20',to:'12-25'}]}});
            if(pathname==='/api/mode')return route.fulfill({json:view(['transit'])});
            if(pathname==='/api/mode/stream')return route.fulfill({contentType:'text/event-stream',body:''});
            if(pathname==='/api/displays')return route.fulfill({json:{count:1,connected_since:[now],...(authed(request)?{clients:[{since:now,connections:1,user_agent:'TestUA',browser:'Edge 120',platform:'Windows',page:'/transit/',frames,season:frames?'christmas':''}]}:{})}});
            if(pathname==='/transit/api/status')return transitUp?route.fulfill({json:status}):route.fulfill({status:502,json:{detail:'Upstream unreachable'}});
            return route.fulfill({contentType:'text/html',body:'<body style="background:#123"></body>'});
        });
        await page.goto('http://admin.test/admin');
        await page.waitForFunction(()=>document.getElementById('status-list').children.length>=5);
        assert.match(await page.locator('#overall-text').textContent(),/正常/);
        assert.match(await page.locator('#status-list').textContent(),/1台が表示中/);
        assert.equal(await page.locator('#login-card').isVisible(),true);
        await page.waitForSelector('#override-buttons button');
        assert.deepEqual(await page.locator('#override-buttons button').allTextContents(),['交通情報に切り替え','時計に切り替え'],'手動で選べる画面だけがボタンになる（測量の2画面は出ない）');
        assert.equal(await page.locator('#override-buttons button').first().isDisabled(),true,'controls are locked before login');

        await page.locator('#token').fill('wrong');await page.locator('#login-form button').click();
        await page.waitForFunction(()=>document.getElementById('login-msg').textContent.includes('違います'));
        await page.locator('#token').fill('secret');await page.locator('#login-form button').click();
        await page.waitForSelector('#login-card',{state:'hidden'});
        assert.equal(await page.locator('#override-buttons button').first().isDisabled(),false);

        await page.locator('#override-buttons button[data-screen=clock]').click();
        await page.waitForFunction(()=>document.getElementById('mode-name').textContent==='時計');
        assert.deepEqual(modeRequest,{show:[{screen:'clock'}],minutes:60});
        assert.equal(await page.locator('#back-to-schedule').isVisible(),true);
        assert.match(await page.locator('#mode-source').textContent(),/手動で切り替え中/);
        assert.equal(await page.locator('#override-buttons button[data-screen=clock]').evaluate(b=>b.classList.contains('primary')),true);
        await page.locator('#back-to-schedule').click();
        await page.waitForFunction(()=>document.getElementById('mode-name').textContent==='交通情報');
        assert.equal(clearRequest,true);

        // 端末の描画のコマ数
        await page.evaluate(()=>refreshStatus());
        await page.waitForFunction(()=>document.getElementById('status-list').textContent.includes('描画 1秒あたり'));
        assert.match(await page.locator('#status-list').textContent(),/描画 1秒あたり 58.4 コマ（直近 60 秒・いちばん少ない1秒は 41）・装飾 クリスマス/);
        assert.doesNotMatch(await page.locator('#status-list').textContent(),/描画が重くなっています/);
        frames={avg:22.5,min:9,seconds:30};await page.evaluate(()=>refreshStatus());
        await page.waitForFunction(()=>document.getElementById('status-list').textContent.includes('描画が重くなっています（1秒あたり30コマ未満）'));
        frames=null;await page.evaluate(()=>refreshStatus());
        await page.waitForFunction(()=>!document.getElementById('status-list').textContent.includes('描画 1秒あたり'));

        // いま効いているもの
        await page.evaluate(v=>applyMode(v),view(['transit']));
        assert.match(await page.locator('#mode-source').textContent(),/効いているもの: いつもの1週間/);
        await page.evaluate(v=>applyMode(v),view(['clock'],{program_source:{kind:'background',id:null,block:null}}));
        assert.match(await page.locator('#mode-source').textContent(),/効いているもの: 塗っていない時間/);
        assert.equal(await page.locator('#mode-name').textContent(),'時計');
        await page.evaluate(v=>applyMode(v),view(['transit','clock'],{program_source:{kind:'period',id:'p-000001',block:'b-000002'}}));
        await page.waitForFunction(()=>document.getElementById('mode-source').textContent.includes('期間「冬休み前」'));
        assert.equal(await page.locator('#mode-name').textContent(),'交通情報 ⇄ 時計');
        assert.match(await page.locator('#mode-source').textContent(),/時計に合わせて交互に出しています/);
        assert.equal(await page.locator('#preview-note').textContent(),'縮小表示は最初の画面');
        await page.evaluate(v=>applyMode(v),view(['transit'],{interrupt:'weather'}));
        assert.match(await page.locator('#mode-source').textContent(),/気象警報が出ているので、交通情報の画面に固定中/);
        await page.evaluate(v=>applyMode(v),view(['clock'],{transit_disabled:true}));
        assert.match(await page.locator('#mode-source').textContent(),/列車とバスがオフのため、交通情報は時計に置き換えています/);
        assert.equal(await page.locator('#preview-frame').getAttribute('src'),'/clock/');
        assert.equal(await page.locator('#preview-note').textContent(),'');
        await page.evaluate(v=>applyMode(v),view(['board-bus'],{transit_view:'bus'}));
        assert.match(await page.locator('#mode-source').textContent(),/バスだけオンのため「バス「測量」」で表示中/);
        assert.equal(await page.locator('#preview-frame').getAttribute('src'),'/transit/board/bus/');
        await page.evaluate(v=>applyMode(v),view(['transit']));
        assert.equal(await page.locator('#preview-frame').getAttribute('src'),'/transit/?motion=off');
        assert.equal(await page.locator('#preview-note').textContent(),'端末と同じ画面を縮小して表示');
        assert.equal(await page.locator('#schedule-card,#season-card').count(),0,'切り替えの予定と季節の装飾のカードは外した');

        assert.equal(await page.locator('#save-config').isDisabled(),true,'nothing to save before an edit');
        await page.locator('#b-stop').fill('駅 "東口"');
        await page.locator('#b-numbers').fill('1, 3');
        await page.locator('#t-sub').fill('');
        await page.locator('#save-config').click();
        await page.waitForFunction(()=>document.getElementById('config-msg').textContent.includes('反映'));
        assert.equal(savedConfig.buses.stop_name,'駅 "東口"');
        assert.deepEqual(savedConfig.buses.stop_numbers,[1,3]);
        assert.equal(savedConfig.trains.sub_station_id,null);
        for(const [key,value] of [['features.extra',false],['trains.map_compress_ranges',[[5,10],[14,15]]],['buses.custom',null],['delays',config.delays],['intervals',config.intervals],['extra_section',config.extra_section]])
            assert.deepEqual(key.split('.').reduce((o,k)=>o[k],savedConfig),value,`${key} should be preserved`);

        const box=id=>page.locator(`#d-providers input[value=${id}]`);
        const save=async()=>{await page.evaluate(()=>{document.getElementById('config-msg').textContent='';});await page.locator('#save-config').click();await page.waitForFunction(()=>document.getElementById('config-msg').textContent.includes('反映'));};
        assert.equal(await page.locator('#d-providers input:checked').count(),0,'all is not shown as a set of companies');
        assert.match(await page.locator('#providers-hint').textContent(),/全国/);
        await box('keihan').check();await box('hankyu').check();await save();
        assert.deepEqual(savedConfig.delays.providers,['keihan','hankyu']);
        assert.deepEqual(savedConfig.delays.only_lines,config.delays.only_lines,'other delay settings are kept');
        config.delays={...config.delays,providers:['hankyu','keihan','tobu']};await page.evaluate(()=>loadConfig());
        assert.equal(await page.locator('#save-config').isDisabled(),true,'order and unknown providers do not make the form dirty');
        assert.match(await page.locator('#providers-hint').textContent(),/tobu/);
        await box('keihan').uncheck();await box('yahoo').check();
        assert.match(await page.locator('#providers-hint').textContent(),/二次利用/);
        await save();
        assert.deepEqual(savedConfig.delays.providers,['hankyu','yahoo','tobu'],'unknown providers survive');
        config.delays={...config.delays,providers:['hankyu']};await page.evaluate(()=>loadConfig());
        await box('hankyu').uncheck();await save();
        assert.deepEqual(savedConfig.delays.providers,[],'no company means nothing, not the default');
        delete config.delays.providers;await page.evaluate(()=>loadConfig());
        assert.equal(await page.locator('#d-providers input:checked').count(),8,'missing setting shows the eight default companies');
        config.delays={providers:'all',only_lines:{jrw:['大阪環状線']}};await page.evaluate(()=>loadConfig());

        status={...status,trains:{...status.trains,error:'列車位置を取得できていないため表示を止めています（12:00時点の情報）'},buses:{...status.buses,error:'のりば1: timeout'}};
        await page.evaluate(()=>refreshStatus());
        assert.match(await page.locator('#overall-text').textContent(),/問題/);
        assert.match(await page.locator('#status-list').textContent(),/列車の表示を止めています/);
        assert.match(await page.locator('#status-list').textContent(),/一部を取得できていません/);
        transitUp=false;await page.evaluate(()=>refreshStatus());
        assert.match(await page.locator('#status-list').textContent(),/応答しません/);

        await page.setViewportSize({width:390,height:844});
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'no horizontal scroll on a phone');
        assert.deepEqual(errors,[]);
        console.log('Admin dashboard: status summary, login lock, mode switch and what is in effect, config save keeps unexposed settings, failure states.');
    } finally {
        await browser.close();
    }
})().catch(error=>{console.error(error);process.exit(1);});
