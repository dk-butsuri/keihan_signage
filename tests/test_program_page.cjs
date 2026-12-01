// 番組ページ（/admin/program、docs/program-plan.md の7章）を、試験用の controller を相手に確かめる。
// 使い方: PROGRAM_URL=http://127.0.0.1:18746 ADMIN_TOKEN=test NODE_PATH=/tmp/ks-pw/node_modules node tests/test_program_page.cjs
// 本番の controller には向けないこと（下書きと公開を書き換え、終わりに元へ戻す）。
const {chromium}=require('playwright');
const assert=require('node:assert/strict');

const BASE=process.env.PROGRAM_URL||'http://127.0.0.1:18746';
const TOKEN=process.env.ADMIN_TOKEN||'test';
const HOUR=26;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function api(method,url,body){
    const res=await fetch(BASE+url,{method,headers:{Authorization:`Bearer ${TOKEN}`,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
    const text=await res.text();
    return {status:res.status,body:text?JSON.parse(text):null};
}
const getProgram=async()=>(await api('GET','/api/program')).body;
async function waitDraft(predicate,message){
    let last;
    for(let i=0;i<60;i++){
        last=(await getProgram()).draft;
        if(predicate(last))return last;
        await sleep(150);
    }
    assert.fail(`${message}\n${JSON.stringify(last)}`);
}
const toMin=text=>Number(text.slice(0,2))*60+Number(text.slice(3));
const usual=draft=>draft.usual.blocks;
const dayBlocks=(list,day)=>list.filter(b=>b.day===day).sort((a,b)=>a.from<b.from?-1:1);

(async()=>{
    const original=(await getProgram()).published;
    const decorations=original.decorations;
    const base={version:2,usual:{background:[{screen:'clock'}],blocks:[]},periods:[],
        decorations:{items:[
            {id:'christmas',from:'12-20',to:'12-25',enabled:true},
            {id:'doshisha',from:'11-23',to:'11-29',enabled:true},
            {id:'shogatsu',from:'01-01',to:'01-10',enabled:true}],override:null,known:decorations.known}};
    assert.equal((await api('PUT','/api/program/draft',base)).status,200);
    assert.equal((await api('POST','/api/program/publish')).status,200);

    const browser=await chromium.launch(),errors=[];
    try {
        // ログイン前: リンクだけ
        const anon=await browser.newPage({viewport:{width:1440,height:900}});
        await anon.route(/fonts\.(googleapis|gstatic)/,route=>route.abort());
        await anon.goto(BASE+'/admin/program');
        await anon.waitForSelector('#locked:not([hidden])');
        assert.equal(await anon.locator('#app').isVisible(),false,'ログイン前は表を出さない');
        assert.equal(await anon.locator('#locked a[href="/admin"]').count(),1);
        await anon.close();

        const context=await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:1});
        await context.addInitScript(token=>localStorage.setItem('admin_token',token),TOKEN);
        const page=await context.newPage();
        await page.route(/fonts\.(googleapis|gstatic)/,route=>route.abort());
        page.on('pageerror',error=>errors.push(error.message));
        await page.goto(BASE+'/admin/program');
        await page.waitForSelector('#cols .col');
        assert.equal((await page.locator('#chip').textContent()).trim(),'公開と同じ');
        assert.deepEqual(await page.locator('#palette-list .name').allTextContents(),['交通情報','時計'],'画面の並びは選べる画面だけ');
        assert.match(await page.locator('.links a.current').textContent(),/番組/);

        const box=async()=>page.locator('#cols').boundingBox();
        const pos=async(day,minute)=>{const b=await box();return {x:b.x+(day-.5)*b.width/7,y:b.y+minute/60*HOUR};};
        const press=async(day,minute)=>{const p=await pos(day,minute);await page.mouse.move(p.x,p.y);await page.mouse.down();};
        const moveTo=async(day,minute,steps=6)=>{const p=await pos(day,minute);await page.mouse.move(p.x,p.y,{steps});};
        const dragGrid=async(d0,m0,d1,m1)=>{await press(d0,m0);await moveTo(d1,m1);await page.mouse.up();};
        const blockEl=(day,from)=>page.locator(`#cols .blk[data-day="${day}"][data-from="${from}"]`);
        const pickMenu=async id=>{await page.locator(`.menu button[data-id="${id}"]`).click();};
        const dragPalette=async(id,day,minute,x=0.5,hover)=>{
            const src=await page.locator(`.pal[data-screen="${id}"] .thumb`).boundingBox();
            await page.mouse.move(src.x+20,src.y+20);await page.mouse.down();
            const b=await box();const p=await pos(day,minute);
            await page.mouse.move(p.x,p.y,{steps:8});
            const target=b.x+(day-1)*b.width/7+x*b.width/7;
            await page.mouse.move(target,p.y,{steps:3});
            if(hover)await hover();
            await page.mouse.up();
        };

        const dragFilm=async id=>{
            const src=await page.locator(`.pal[data-screen="${id}"] .thumb`).boundingBox();
            const film=await page.locator('#side .film').boundingBox();
            await page.mouse.move(src.x+20,src.y+20);await page.mouse.down();
            await page.mouse.move(film.x+film.width/2,film.y+film.height/2,{steps:8});
            assert.equal(await page.locator('#side .film.drop').count(),1,'フィルムの上で受け口が光る');
            await page.mouse.up();
        };

        // 空いている所を縦にドラッグ: 範囲と時刻が出て、離して選ぶと各曜日にブロックができる
        await press(1,12*60);await moveTo(3,15*60);
        assert.equal(await page.locator('#cols .range').count(),3,'3つの曜日に範囲が出る');
        assert.match(await page.locator('.dragtip').textContent(),/月〜水 12:00〜15:00/);
        await page.mouse.up();
        await pickMenu('transit');
        let draft=await waitDraft(d=>usual(d).length===3,'範囲に3つのブロックができる');
        assert.deepEqual(usual(draft).map(b=>[b.day,b.from,b.to,b.show[0].screen]).sort(),[[1,'12:00','15:00','transit'],[2,'12:00','15:00','transit'],[3,'12:00','15:00','transit']]);
        assert.equal((await page.locator('#chip').textContent()).trim(),'未公開の変更あり');
        assert.equal(await page.locator('#undo').isDisabled(),false);

        // 絵を空いている所に落とす: 1時間のブロック。次のブロックの始まりで止まる
        await dragPalette('clock',5,9*60);
        draft=await waitDraft(d=>dayBlocks(usual(d),5).length===1,'絵を落としてブロックができる');
        assert.deepEqual([dayBlocks(usual(draft),5)[0].from,dayBlocks(usual(draft),5)[0].to,dayBlocks(usual(draft),5)[0].show[0].screen],['09:00','10:00','clock']);
        await dragPalette('transit',1,11*60+30);
        draft=await waitDraft(d=>dayBlocks(usual(d),1).length===2,'次のブロックの始まりで止まる');
        assert.deepEqual([dayBlocks(usual(draft),1)[0].from,dayBlocks(usual(draft),1)[0].to],['11:30','12:00']);

        // 絵をブロックに落とす: 右で交互に足す、左で置き換える
        await dragPalette('clock',2,13*60,.8,async()=>{
            assert.equal(await page.locator('.dropover .half.on').textContent(),'交互に足す');
            assert.equal(await page.locator('.dropover .half').count(),2);
        });
        draft=await waitDraft(d=>dayBlocks(usual(d),2)[0].show.length===2,'交互に足す');
        assert.deepEqual(dayBlocks(usual(draft),2)[0].show,[{screen:'transit',seconds:18},{screen:'clock',seconds:7}]);
        await dragPalette('clock',3,13*60,.2,async()=>{
            assert.equal(await page.locator('.dropover .half.on').textContent(),'置き換える');
        });
        draft=await waitDraft(d=>dayBlocks(usual(d),3)[0].show[0].screen==='clock','置き換える');
        assert.deepEqual(dayBlocks(usual(draft),3)[0].show,[{screen:'clock'}]);

        // 端のドラッグで時刻が変わる（5分刻み）。ドラッグ中は時刻が出る
        await press(5,10*60-4);await moveTo(5,11*60);
        assert.match(await page.locator('.dragtip').textContent(),/09:00〜11:00/);
        await page.mouse.up();
        draft=await waitDraft(d=>dayBlocks(usual(d),5)[0].to==='11:00','下の端');
        await press(5,9*60+4);await moveTo(5,8*60+2);
        assert.match(await page.locator('.dragtip').textContent(),/08:00〜11:00/,'5分刻みに丸まる');
        await page.mouse.up();
        draft=await waitDraft(d=>dayBlocks(usual(d),5)[0].from==='08:00','上の端');

        // 真ん中のドラッグで長さを保ったまま曜日と時刻が動く。別のブロックの真ん中に重なると2つに分かれる
        await dragGrid(4,10*60,4,16*60);
        await pickMenu('transit');
        draft=await waitDraft(d=>dayBlocks(usual(d),4).length===1,'木曜に 10:00〜16:00');
        await press(5,9*60+30);await moveTo(4,13*60);
        assert.match(await page.locator('.dragtip').textContent(),/11:30〜14:30|11:00〜14:00|12:00〜15:00/);
        await page.mouse.up();
        draft=await waitDraft(d=>dayBlocks(usual(d),4).length===3,'重なったブロックが2つに分かれる');
        const thursday=dayBlocks(usual(draft),4).map(b=>[b.from,b.to,b.show[0].screen]);
        assert.equal(thursday.length,3);
        assert.deepEqual(thursday.map(t=>t[2]),['transit','clock','transit']);
        assert.equal(thursday[0][1],thursday[1][0]);
        assert.equal(thursday[1][1],thursday[2][0]);
        assert.equal(toMin(thursday[1][1])-toMin(thursday[1][0]),180,'動かしたブロックは長さを保つ');
        assert.equal(dayBlocks(usual(draft),5).length,0,'元の曜日からは消える');
        // 全部重なったブロックは消える
        await dragPalette('clock',6,8*60);
        await waitDraft(d=>dayBlocks(usual(d),6).length===1,'土曜にブロック');
        await press(6,8*60+30);await moveTo(1,11*60+30,8);
        assert.match(await page.locator('.dragtip').textContent(),/11:00〜12:00/);
        await page.mouse.up();
        draft=await waitDraft(d=>dayBlocks(usual(d),6).length===0,'動かしたブロックが元の曜日から消える');
        assert.deepEqual(dayBlocks(usual(draft),1).map(b=>[b.from,b.to,b.show[0].screen]),[['11:00','12:00','clock'],['12:00','15:00','transit']],'11:30〜12:00 のブロックは全部重なって消える');

        // Delete で消える
        await blockEl(2,'12:00').click();
        assert.equal(await page.locator('#e-day').isVisible(),true,'選ぶと右がブロックの編集になる');
        await page.keyboard.press('Delete');
        draft=await waitDraft(d=>dayBlocks(usual(d),2).length===0,'Delete で消える');

        // 元に戻す: ボタンと Ctrl+Z
        await page.locator('#undo').click();
        draft=await waitDraft(d=>dayBlocks(usual(d),2).length===1,'元に戻す（ボタン）');
        await blockEl(2,'12:00').click();
        await page.keyboard.press('Delete');
        await waitDraft(d=>dayBlocks(usual(d),2).length===0,'もう一度消える');
        await page.keyboard.press('Control+z');
        draft=await waitDraft(d=>dayBlocks(usual(d),2).length===1,'元に戻す（Ctrl+Z）');

        // ブロックの編集: 時刻の入力欄。24:00 は終わりの 00:00
        await blockEl(2,'12:00').click();
        await page.locator('#e-to').fill('00:00');
        draft=await waitDraft(d=>dayBlocks(usual(d),2)[0].to==='24:00','終わりを 24:00 に');
        assert.equal(await page.locator('#e-24').count(),1);
        await page.locator('#e-from').fill('12:35');
        draft=await waitDraft(d=>dayBlocks(usual(d),2)[0].from==='12:35','始まりを変える');
        assert.equal(await page.locator('#cols .blk.sel').getAttribute('data-from'),'12:35','表のブロックも動く');

        // フィルム: 幅は秒数に比例し、区切りのドラッグで1秒刻みに変わる（どちらも5秒より短くならない）
        const cells=()=>page.locator('#side .film .cell');
        assert.equal(await cells().count(),2);
        const widths=async()=>Promise.all([0,1].map(async i=>(await cells().nth(i).boundingBox()).width));
        let [w0,w1]=await widths();
        assert.ok(Math.abs(w0/w1-18/7)<0.15,`幅が秒数に比例する ${w0}:${w1}`);
        const dragCut=async seconds=>{
            const cut=await page.locator('#side .film .cut').boundingBox();
            const film=await page.locator('#side .film').boundingBox();
            await page.mouse.move(cut.x+cut.width/2,cut.y+30);await page.mouse.down();
            await page.mouse.move(cut.x+cut.width/2+film.width/25*seconds,cut.y+30,{steps:5});await page.mouse.up();
        };
        await dragCut(-2);
        draft=await waitDraft(d=>dayBlocks(usual(d),2)[0].show[0].seconds===16,'区切りで秒数が変わる');
        assert.deepEqual(dayBlocks(usual(draft),2)[0].show.map(e=>e.seconds),[16,9]);
        await dragCut(30);
        draft=await waitDraft(d=>dayBlocks(usual(d),2)[0].show[0].seconds===20,'5秒より短くならない');
        assert.deepEqual(dayBlocks(usual(draft),2)[0].show.map(e=>e.seconds),[20,5]);
        // 絵をフィルムに落とすと最後に足す。順番の入れ替え。×で外す
        await dragFilm('transit');
        draft=await waitDraft(d=>dayBlocks(usual(d),2)[0].show.length===3,'フィルムに落として足す');
        assert.deepEqual(dayBlocks(usual(draft),2)[0].show.map(e=>[e.screen,e.seconds]),[['transit',20],['clock',5],['transit',7]]);
        const pic=await cells().nth(2).locator('.pic').boundingBox();
        const first=await cells().nth(0).locator('.pic').boundingBox();
        await page.mouse.move(pic.x+pic.width/2,pic.y+pic.height/2);await page.mouse.down();
        await page.mouse.move(first.x+4,first.y+20,{steps:8});await page.mouse.up();
        draft=await waitDraft(d=>dayBlocks(usual(d),2)[0].show[0].seconds===7,'ドラッグで順番が入れ替わる');
        assert.deepEqual(dayBlocks(usual(draft),2)[0].show.map(e=>[e.screen,e.seconds]),[['transit',7],['transit',20],['clock',5]]);
        await cells().nth(0).locator('.x').click();
        await cells().nth(0).locator('.x').click();
        draft=await waitDraft(d=>dayBlocks(usual(d),2)[0].show.length===1,'×で外す（最後の1つは外せない）');
        assert.deepEqual(dayBlocks(usual(draft),2)[0].show,[{screen:'clock'}]);
        assert.equal(await page.locator('#side .film .x').count(),0,'1つのときは外せない');
        assert.equal(await page.locator('#side .film .sec').count(),0,'1つのときは秒数を出さない');
        assert.match(await page.locator('#tnote').textContent(),/見合わせや警報でも交通情報に戻りません/);

        // ポインタのある時刻に出る画面（/api/program/at に聞く）
        const blank=await pos(7,3*60);
        await page.mouse.click(blank.x,blank.y);
        await page.waitForFunction(()=>!document.querySelector('#e-day'));
        const p=await pos(1,11*60+42);
        await page.mouse.move(p.x,p.y,{steps:3});
        await page.waitForFunction(()=>/11:40/.test(document.getElementById('when')?.textContent||''));
        assert.match(await page.locator('#src').textContent(),/いつもの1週間/);
        assert.match(await page.locator('#rot').textContent(),/時計/,'1日目の 11:40 は塗っていない時間（背景の時計）か、11:30 のブロック');
        assert.match(await page.locator('#side .big').getAttribute('style'),/thumb\.jpg/);

        // 期間: 作る・名前を変える・消す。透けて見える
        await page.locator('#add-period').click();
        await page.locator('#p-name').fill('冬休み前');
        await page.locator('#p-from').fill('2026-12-20');
        await page.locator('#p-to').fill('2026-12-25');
        await page.locator('#p-ok').click();
        await page.locator('.tab[aria-selected="true"]').waitFor();
        assert.match(await page.locator('.tab[aria-selected="true"]').textContent(),/冬休み前 12\/20〜12\/25/);
        draft=await waitDraft(d=>d.periods.length===1,'期間ができる');
        assert.deepEqual([draft.periods[0].name,draft.periods[0].from,draft.periods[0].to,draft.periods[0].blocks.length],['冬休み前','2026-12-20','2026-12-25',0]);
        assert.equal(await page.locator('#cols .under .ublk').count(),usual(draft).length,'いつもの1週間が下に透けて見える');
        assert.equal(await page.locator('#cols .blk').count(),0);
        await dragGrid(1,12*60+35,5,24*60+30);
        await pickMenu('transit');
        draft=await waitDraft(d=>d.periods[0].blocks.length===5,'期間にブロックができる（平日）');
        assert.deepEqual(draft.periods[0].blocks.map(b=>[b.day,b.from,b.to]).sort(),[1,2,3,4,5].map(day=>[day,'12:35','24:00']));
        assert.ok((await page.locator('#cols .blk.period').count())===5);
        assert.equal(usual(draft).length,7,'いつもの1週間は変わらない');
        const periodId=draft.periods[0].id;
        await page.locator('.tab[aria-selected="true"] .more').click();
        await page.locator('.menu button[data-id="edit"]').click();
        await page.locator('#p-name').fill('冬休み直前');
        await page.locator('#p-ok').click();
        draft=await waitDraft(d=>d.periods[0].name==='冬休み直前','名前を変える');
        assert.match(await page.locator('.tab[aria-selected="true"]').textContent(),/冬休み直前 12\/20〜12\/25/);
        // 期間の時刻に出る画面は、期間のブロック（下書き）
        await page.locator('#add-period').click();
        await page.locator('#p-name').fill('毎年の期間');
        await page.locator('#p-yearly').check();
        await page.locator('#p-from').fill('2026-12-28');
        await page.locator('#p-to').fill('2026-01-03');
        await page.locator('#p-ok').click();
        draft=await waitDraft(d=>d.periods.length===2,'毎年の期間');
        const yearly=draft.periods.find(x=>x.name==='毎年の期間');
        assert.deepEqual([yearly.from,yearly.to],['12-28','01-03'],'毎年の期間は月日だけ');
        assert.match(await page.locator('.tab[aria-selected="true"]').textContent(),/毎年の期間 毎年 12\/28〜1\/3/);
        await page.locator('.tab[aria-selected="true"] .more').click();
        await page.locator('.menu button[data-id="remove"]').click();
        await page.locator('dialog button[data-ok]').click();
        draft=await waitDraft(d=>d.periods.length===1,'期間を消す');
        assert.equal(await page.locator('.tab[aria-selected="true"]').getAttribute('data-tab'),'usual','消すといつもの1週間に戻る');
        await page.locator(`.tab[data-tab="${periodId}"]`).click();
        assert.equal(await page.locator('#cols .blk.period').count(),5,'タブを切り替えると期間のブロックが出る');
        await page.locator('.tab[data-tab="usual"]').click();
        assert.equal(await page.locator('#cols .blk.period').count(),0);

        // 装飾: 棒の端のドラッグで期間が変わる。押すと窓。強制
        const bar=page.locator('.dbar[data-id="christmas"]');
        await bar.scrollIntoViewIfNeeded();
        const dayPx=(await page.locator('#year').boundingBox()).width/365;
        let rect=await bar.boundingBox();
        await page.mouse.move(rect.x+rect.width-3,rect.y+8);await page.mouse.down();
        await page.mouse.move(rect.x+rect.width-3+dayPx*3,rect.y+8,{steps:5});await page.mouse.up();
        draft=await waitDraft(d=>d.decorations.items.find(i=>i.id==='christmas').to==='12-28','棒の右端で終わりが変わる');
        rect=await bar.boundingBox();
        await page.mouse.move(rect.x+3,rect.y+8);await page.mouse.down();
        await page.mouse.move(rect.x+3-dayPx*5,rect.y+8,{steps:5});await page.mouse.up();
        draft=await waitDraft(d=>d.decorations.items.find(i=>i.id==='christmas').from==='12-15','棒の左端で始まりが変わる');
        rect=await bar.boundingBox();
        await page.mouse.move(rect.x+rect.width/2,rect.y+8);await page.mouse.down();
        await page.mouse.move(rect.x+rect.width/2-dayPx*10,rect.y+8,{steps:5});await page.mouse.up();
        draft=await waitDraft(d=>d.decorations.items.find(i=>i.id==='christmas').from==='12-05','真ん中で長さを保って動く');
        assert.equal(draft.decorations.items.find(i=>i.id==='christmas').to,'12-18');
        await bar.click();
        await page.locator('.decor-pop').waitFor();
        await page.locator('.decor-pop .switch').click();
        draft=await waitDraft(d=>d.decorations.items.find(i=>i.id==='christmas').enabled===false,'出すのオフ');
        assert.equal(await bar.evaluate(el=>el.classList.contains('off')),true,'オフの棒は薄い');
        await page.locator('.decor-pop select[data-key="tod"]').selectOption('20');
        draft=await waitDraft(d=>d.decorations.items.find(i=>i.id==='christmas').to==='12-20','窓で終わりの日を変える');
        await page.keyboard.press('Escape');
        await page.locator('#override').selectOption('off');
        draft=await waitDraft(d=>d.decorations.override==='off','強制');
        await page.locator('#override').selectOption('doshisha');
        draft=await waitDraft(d=>d.decorations.override==='doshisha','強制（装飾を指定）');

        // 保存の失敗は上の帯に赤く出る
        await page.route('**/api/program/draft',route=>route.request().method()==='PUT'?route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({detail:'試験用の失敗です'})}):route.continue());
        await page.locator('#override').selectOption('');
        await page.waitForFunction(()=>/試験用の失敗です/.test(document.getElementById('msg').textContent));
        assert.equal(await page.locator('#msg').evaluate(el=>el.classList.contains('err')),true);
        await page.unroute('**/api/program/draft');
        await page.locator('#override').selectOption('christmas');
        await page.waitForFunction(()=>!document.getElementById('msg').textContent);

        // 公開: 確認の窓 → program.json（公開中）が下書きと同じになる
        await page.locator('#publish').click();
        const text=await page.locator('dialog').textContent();
        assert.match(text,/端末の表示が変わります/);
        assert.match(text,/違う所: [1-9]\d*件/);
        await page.locator('dialog button[data-ok]').click();
        await page.waitForFunction(()=>document.getElementById('chip').textContent.trim()==='公開と同じ');
        const after=await getProgram();
        assert.equal(after.dirty,false);
        assert.deepEqual(after.published,after.draft);
        assert.equal(after.published.periods.length,1);
        assert.equal(after.published.decorations.override,'christmas');
        // 下書きを捨てる
        await dragPalette('clock',7,20*60);
        await waitDraft(d=>dayBlocks(usual(d),7).length===1,'日曜にブロック');
        await page.locator('#discard').click();
        await page.locator('dialog button[data-ok]').click();
        await page.waitForFunction(()=>document.getElementById('chip').textContent.trim()==='公開と同じ');
        draft=(await getProgram()).draft;
        assert.equal(dayBlocks(usual(draft),7).length,0,'下書きを捨てると公開中に戻る');
        assert.equal(await page.locator('#undo').isDisabled(),true);

        assert.deepEqual(errors,[]);
        console.log('Program page: login lock, tabs, range drag, palette drop (empty / replace / add), edge and move drag with carving, delete and undo, film resize / reorder / remove, hover preview, periods, decorations, save failure, publish and discard.');
        await context.close();
    } finally {
        await api('PUT','/api/program/draft',original);
        await api('POST','/api/program/publish');
        await browser.close();
    }
})().catch(error=>{console.error(error);process.exit(1);});
