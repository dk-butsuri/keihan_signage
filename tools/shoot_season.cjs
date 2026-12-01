// 季節の装飾を、画面の時計を早送りしながら決まった時点で撮る。
// 使い方: node tools/shoot_season.cjs <transit か controller の /demo の URL> <装飾のid> [--at 秒,秒,...] [--out 出力先] [--date YYYY-MM-DD]
// 既定の時点は 0,1,2,5,15,30,60,120,300,600 秒。出力は 各時点の PNG と、全部を並べた sheet.png。
// tests/node_modules の playwright を使うので、実行は NODE_PATH=tests/node_modules node tools/shoot_season.cjs ...
const {chromium}=require('playwright');
const fs=require('fs'),path=require('path');

const args=process.argv.slice(2),positional=[],options={};
for(let i=0;i<args.length;i++){
    if(args[i].startsWith('--'))options[args[i].slice(2)]=args[++i];
    else positional.push(args[i]);
}
const [baseUrl,id]=positional;
if(!baseUrl||!id){console.error('使い方: node tools/shoot_season.cjs <URL> <装飾のid> [--at 秒,秒,...] [--out 出力先] [--date YYYY-MM-DD]');process.exit(2);}
const labels=(options.at||'0,1,2,5,15,30,60,120,300,600').split(',').map(text=>text.trim());
const times=labels.map(Number);
if(times.some(Number.isNaN)||times.some((time,i)=>i&&time<times[i-1])){console.error('--at は小さい順の数で書く');process.exit(2);}
const out=options.out||`/tmp/season-shots/${id}`;
const seasonUrl=`${baseUrl.replace(/\/$/,'')}/season-${id}`;

// 偽の時計で動く Web Animations は performance.now() が進んでも currentTime が実時間で進むので、生まれた時刻を覚えて撮る前に合わせ直す
function installTracking(){
    const born=new WeakMap(),started=new WeakMap();
    const animate=Element.prototype.animate;
    Element.prototype.animate=function(...rest){
        const animation=animate.apply(this,rest);
        born.set(animation,performance.now());
        return animation;
    };
    document.addEventListener('animationstart',event=>{
        if(!started.has(event.target))started.set(event.target,new Map());
        started.get(event.target).set(event.animationName,performance.now());
    },true);
    // 装飾の付け外しのフェードは CSS の transition なので、偽の時計で始まった時刻を覚えておかないと 0 秒が暗く写る
    const transitions=new WeakMap();
    document.addEventListener('transitionrun',event=>{
        if(!transitions.has(event.target))transitions.set(event.target,new Map());
        transitions.get(event.target).set(event.propertyName,performance.now());
    },true);
    window.__seasonShoot={
        align(fallback){
            const now=performance.now();
            for(const animation of document.getAnimations()){
                animation.pause();
                let at;
                if(animation instanceof CSSAnimation)at=started.get(animation.effect?.target)?.get(animation.animationName);
                else if(animation instanceof CSSTransition)at=transitions.get(animation.effect?.target)?.get(animation.transitionProperty);
                else at=born.get(animation);
                animation.currentTime=now-(at===undefined?fallback:at);
            }
        },
        now:()=>performance.now()
    };
}

function label(seconds){
    if(seconds<60)return `${seconds} 秒`;
    const minutes=Math.floor(seconds/60),rest=Math.round((seconds-minutes*60)*1000)/1000;
    return `${minutes} 分 ${rest} 秒`;
}

(async()=>{
    const started=Date.now();
    fs.mkdirSync(out,{recursive:true});
    const browser=await chromium.launch();
    try{
        const response=await fetch(`${seasonUrl}/data`);
        if(!response.ok)throw new Error(`${seasonUrl}/data が ${response.status}`);
        const data=await response.json();
        let timestamp=data.timestamp;
        if(options.date){
            if(!/^\d{4}-\d{2}-\d{2}$/.test(options.date))throw new Error('--date は YYYY-MM-DD');
            const jst=new Date(timestamp*1000+9*3600e3),pad=n=>String(n).padStart(2,'0');
            const clock=`${pad(jst.getUTCHours())}:${pad(jst.getUTCMinutes())}:${pad(jst.getUTCSeconds())}`;
            timestamp=Date.parse(`${options.date}T${clock}+09:00`)/1000;
        }
        const context=await browser.newContext({viewport:{width:1920,height:1080},deviceScaleFactor:0.5});
        const page=await context.newPage();
        page.on('pageerror',error=>console.error('pageerror:',error.message));
        if(options.date)await page.route(`${seasonUrl}/data`,async route=>{
            const body=await (await route.fetch()).json();
            await route.fulfill({json:{...body,timestamp}});
        });
        await page.addInitScript(installTracking);
        await page.clock.install({time:timestamp*1000});
        await page.goto(seasonUrl);

        const ready=()=>page.evaluate(()=>{
            const root=document.documentElement;
            return root.hasAttribute('data-season-visible')&&!['pending','running'].includes(root.dataset.assembly);
        });
        let waited=0;
        while(!(await ready())){
            if(waited>=60000)throw new Error('装飾が出ない（偽の時計の60秒待っても data-season-visible が付かない）');
            await page.clock.runFor(200);waited+=200;
        }
        const zero=await page.evaluate(()=>window.__seasonShoot.now());

        const files=[];
        let current=0;
        for(let i=0;i<times.length;i++){
            let remaining=Math.round((times[i]-current)*1000);
            while(remaining>0){
                const step=Math.min(1000,remaining);
                await page.clock.runFor(step);
                remaining-=step;
            }
            current=times[i];
            await page.evaluate(fallback=>window.__seasonShoot.align(fallback),zero);
            const file=path.join(out,`${labels[i]}.png`);
            await page.locator('#screen').screenshot({path:file});
            files.push(file);
        }

        const sheet=await context.newPage();
        const cells=files.map((file,i)=>`<figure><img src="data:image/png;base64,${fs.readFileSync(file).toString('base64')}"><figcaption>${label(times[i])}</figcaption></figure>`).join('');
        await sheet.setContent(`<style>body{margin:0;background:#222;display:grid;align-content:start;grid-template-columns:repeat(4,480px);gap:4px;width:1932px}
figure{margin:0;position:relative}img{display:block;width:480px}
figcaption{position:absolute;left:0;top:0;background:#fff;color:#000;font:14px sans-serif;padding:2px 6px}</style>${cells}`);
        await sheet.waitForFunction(()=>[...document.images].every(image=>image.complete));
        await sheet.screenshot({path:path.join(out,'sheet.png'),fullPage:true});
        console.log(`${files.length} 枚: ${out}（sheet.png に一覧）`);
    }finally{
        await browser.close();
    }
    console.log(`撮影にかかった実時間: ${((Date.now()-started)/1000).toFixed(1)} 秒`);
})().catch(error=>{console.error(error);process.exit(1);});
