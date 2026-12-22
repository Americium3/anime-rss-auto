// The repo's static folder behind a made-up backend. Nothing here can reach a real one.
const http=require('http'),fs=require('fs'),p=require('path');const R=p.join(__dirname,'..','static');
const T={'.html':'text/html; charset=utf-8','.woff2':'font/woff2','.js':'text/javascript','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.webp':'image/webp','.webmanifest':'application/manifest+json','.ttf':'font/ttf'};
const N=['星尘邮局','夜风与发条少女','守灯人与鲸','纸飞机同盟','听得见雪的人','龙与自动贩卖机','放学后的指挥家','东京零时快车','海底图书馆','盛夏第十三天','二手宇宙飞船','喂，那边的魔女','直到雨停','第七航路','星期一的幽灵','砂糖与风暴','钓星星的猫'];
const JP=['星屑郵便局','夜風とゼンマイ少女','灯台守と鯨','紙飛行機同盟','雪の聞こえる人','竜と自動販売機','放課後の指揮者','東京零時急行','海底図書館','盛夏の十三日目','中古の宇宙船','ねえ、そこの魔女','雨が止むまで','第七航路','月曜日の幽霊','砂糖と嵐','星を釣る猫'];
const EN=['Stardust Post Office','Night Wind and the Clockwork Girl','The Lamplighter and the Whale','Paper Plane Alliance','The One Who Hears Snow','The Dragon and the Vending Machine','Conductor After School','Tokyo Midnight Express','The Library Under the Sea','The Thirteenth Day of Summer','Second-Hand Spaceship','Hey, You There, Witch','Until the Rain Stops','Seventh Sea Route','Monday Ghost','Sugar and Storm','The Cat Who Fished for Stars'];
const LONG=[['关于我转生变成史莱姆这档事 第四季 与魔物们的庆典','転生したらスライムだった件 第4期','That Time I Got Reincarnated as a Slime Season 4: Festival of Monsters'],['葬送的芙莉莲 第二季','葬送のフリーレン 第2期','Frieren: Beyond Journey\'s End Season 2'],['BanG Dream! Ave Mujica','BanG Dream! Ave Mujica','BanG Dream! Ave Mujica'],['ぼっち・ざ・ろっく！','ぼっち・ざ・ろっく！','Bocchi the Rock!'],['鬼滅之刃 無限城篇','鬼滅の刃 無限城編','Demon Slayer: Infinity Castle']];
const now=Date.now()/1000|0,DAY=86400;let sync=0;
const mk=(id,k,o)=>{const L=k<17?[N[k],JP[k],EN[k]]:LONG[k-17];return Object.assign({bgm_id:id,title:L[0],title_jp:L[1],title_en:L[2],date:'2026-10-05',season:'2026.10',pinned:false,cour_kind:null,long_current:false,airing:true,image:`https://lain.bgm.tv/r/400/pic/cover/l/${(k%16).toString(16)}0/0${k%9}/${id}_c${k%17}.jpg`,score:6.2+(id*7%27)/10,status:'subscribed',rule:null,grace:null,no_mikan:false,torrents:[],premiere_date:'2026-10-05',airing_at:null,air_date:null},o)};
const slot=(wd,h,m=0)=>{const d=new Date();d.setHours(h,m,0,0);d.setDate(d.getDate()+((wd-((d.getDay()+6)%7)+7)%7)-77);return d/1000|0};
const rule=(g,n)=>({name:'r',mikan_id:3300+g,subgroup:g,subgroup_name:n,keyword:g===370?'简繁内封':''});
const prog={},shows=[];
const eps=(id,n,aired,seen,disk,dl)=>{const a=[];for(let i=1;i<=n;i++){let s='unaired';if(i<=seen)s='watched';else if(i<=disk)s='downloaded';else if(i===disk+1&&dl&&i<=aired)s='downloading';else if(i<=aired)s='aired';a.push({ep:i,state:s,name:`第${i}话的名字`,airdate:new Date((now+(i-aired)*7*DAY)*1000).toISOString().slice(0,10),progress:s==='downloading'?dl:i<=disk?1:null})}
 prog[id]={cold:false,episodes:a,total:n,aired,watched:seen,downloaded:disk,ready:Math.max(0,disk-seen),depth:Math.max(0,aired-seen),missing:Math.max(0,aired-disk-(dl?1:0)),fetching:dl?1:0}};
const W=+process.env.WATCH||22;
for(let i=0;i<W;i++){const k=i<17?i:17+(i-17)%5,id=5000+i,o={airing_at:slot(i*3%7,[23,0,17,22,1,9][i%6],i%2*30),rule:rule(i%3?583:370,i%3?'ANi':'LoliHouse'),torrents:Array(6).fill({progress:1})};
 if(i===6)Object.assign(o,{status:'grace',grace:{expires:now+5400},rule:null,torrents:[]});if(i===9)Object.assign(o,{status:'unresolved',no_mikan:true,rule:null,torrents:[]});if(i===12)Object.assign(o,{season:'2025.10',cour_kind:'year',long_current:true});if(i===14)o.torrents=[{progress:.4}];
 const s=mk(id,k,o);shows.push(s);
 const c=[[12,11,9,11,0],[12,11,11,11,0],[13,11,5,10,.6],[24,11,8,11,0],[12,11,11,11,0],[12,10,10,9,0],[12,1,0,0,0],[13,11,11,11,0],[12,11,9,10,.3],[12,11,0,0,0]][i%10];
 if(i===12)eps(id,52,46,31,46,0);else if(i===15)prog[id]={cold:true,episodes:[],total:null,aired:0,watched:0,ready:0,depth:0};else eps(id,...c)}
const coll=(s,t)=>{const e={...s,type:t,updated_at:new Date((now-(s.bgm_id%90)*DAY)*1000).toISOString()};delete e.status;delete e.rule;delete e.torrents;delete e.grace;return e};
const groups={watching:shows.map(s=>coll(s,'watching')),want:Array.from({length:9},(_,i)=>coll(mk(6000+i,(i*5+3)%22,{airing:false,season:'2027.01',premiere_date:'2027-01-0'+(i+1),airing_at:now+(i*2+9)*DAY,no_mikan:i===4}),'want')),
 done:Array.from({length:76},(_,i)=>coll(mk(7000+i,(i*7+2)%22,{airing:false,season:`20${15+i%12}.${['01','04','07','10'][i%4]}`,date:`20${15+i%12}-${['01','04','07','10'][i%4]}-05`,premiere_date:`20${15+i%12}-${['01','04','07','10'][i%4]}-05`,airing_at:now-(400+i*30)*DAY}),'done')),onhold:Array.from({length:3},(_,i)=>coll(mk(8000+i,i*4+1,{airing:false,season:'2024.04'}),'onhold')),dropped:[coll(mk(8100,8,{airing:false,season:'2023.01'}),'dropped')]};
const counts=Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,v.length]));counts.no_mikan=Object.values(groups).flat().filter(s=>s.no_mikan).length;
const q=process.env.QUIET;
const api={'/api/overview':()=>({season:'2026.10',grace_hours:3,qb_ok:!process.env.BAD&&!process.env.NOQB,anilist_faults:process.env.BAD?3:0,group_priority:[{id:583,name:'ANi'},{id:370,name:'LoliHouse'},{id:615,name:'Sakurato'}],last_sync:new Date(Date.now()-new Date().getTimezoneOffset()*6e4-9e5).toISOString().slice(0,19).replace('T',' '),sync_running:sync>Date.now(),shows:process.env.NOQB?shows.map(x=>['subscribed','unresolved'].includes(x.status)&&!x.no_mikan?{...x,status:'unknown',rule:null,torrents:[]}:x):shows}),
'/api/collections':()=>({groups,counts}),'/api/progress':()=>({shows:process.env.NOQB?Object.fromEntries(Object.entries(prog).map(([k,p])=>[k,p.cold?p:{...p,ready:0,downloaded:0,fetching:0,missing:p.depth,episodes:p.episodes.map(e=>['downloaded','seeding','downloading'].includes(e.state)?{...e,state:'aired',progress:null}:e)}])):prog,qb_ok:!process.env.NOQB,qb_known:!process.env.NOQB}),
'/api/notifications':()=>({config_path:'config.local.json',notifications:q?[]:[{bgm_id:5001,kind:'premiere',title:N[1],title_jp:JP[1],image:shows[1].image,subgroup_name:'ANi',detected_at:new Date().toISOString(),read:false,promoted:true},{bgm_id:7003,kind:'completed',title:'x',title_jp:'x',image:groups.done[3].image,eps_total:12,season:'2026.07',detected_at:new Date().toISOString(),read:false},...(process.env.LOGIN?[{bgm_id:0,kind:'mikan_login',pending:3,detected_at:new Date().toISOString()}]:[])]}),
'/api/unresolved':()=>({unresolved:q?[]:[{bgm_id:5009,title:N[9],title_jp:JP[9],image:shows[9].image,detected_at:new Date().toISOString()},{bgm_id:6004,title:groups.want[4].title,title_jp:'',image:groups.want[4].image,detected_at:new Date().toISOString()}]}),
'/api/held':()=>({held:q?[]:[{hash:'ab',name:'[Raw] '+N[2]+' - 05 [1080p]',reason:'raw',state:'unsure',verdict:{reason:'标题里看不出语言'},since:now-9000}]}),
'/api/sync/status':()=>({running:sync>Date.now(),ok:true,output:'...'}),'/api/logs':()=>({lines:['2026-12-21 22:05:01 watch: 0 new','2026-12-21 22:10:01 watch: 1 new','  + '+N[0]+' - 09']}),'/api/version':()=>({build:1}),
'/api/rule/keyword':()=>({matched:9,total:22,episodes_hit:9,episodes:11,doubled:0,titles:[{t:'[LoliHouse] '+N[0]+' - 09 [WebRip 1080p HEVC-10bit AAC][简繁内封]',hit:true},{t:'[LoliHouse] '+N[0]+' - 09 [WebRip 720p]',hit:false}]})};
http.createServer((r,w)=>{const u=decodeURIComponent(r.url.split('?')[0]);const send=(b,t)=>{w.writeHead(200,{'content-type':t||'application/json','cache-control':'no-cache'});w.end(b)};
 if(u==='/')return send(fs.readFileSync(R+'/index.html'),T['.html']);
 if(/^\/__[a-z]+\.js$/.test(u))return send(fs.readFileSync(__dirname+'/'+u.slice(3)),T['.js']);
 if(u.startsWith('/__art/'))return send(fs.readFileSync(__dirname+'/_art/'+u.slice(7).replace(/[^\w.-]/g,'_')),T[p.extname(u)]);
 if(u==='/__die')return process.exit();
 if(process.env.DEAD&&u.startsWith('/api/')){w.writeHead(503);return w.end('no')}
 if(u.startsWith('/__shot/')){const n=u.slice(8).replace(/[^\w.-]/g,'_'),b=[];r.on('data',c=>b.push(c));return r.on('end',()=>{const d=process.env.SHOTS||p.join(__dirname,'shots');fs.mkdirSync(d,{recursive:true});fs.writeFileSync(p.join(d,n),Buffer.concat(b));send('{"ok":true}')})}
 if(r.method==='POST'){if(u==='/api/sync'){sync=Date.now()+(+process.env.SYNC||6000);return send('{"started":true}')}console.log('POST',u);return send('{"ok":true,"code":"switched","group":"ANi","keyword":""}')}
 if(u.startsWith('/api/subgroups/'))return send(JSON.stringify({subgroups:[{id:583,name:'ANi'},{id:370,name:'LoliHouse'},{id:615,name:'Sakurato'},{id:202,name:null}]}));
 if(api[u])return send(JSON.stringify(api[u]()));
 const c=/^\/cover\/\d+\/.*_c(\d+)\.jpg$/.exec(u);if(c)return send(fs.readFileSync(`${__dirname}/covers/${c[1]}.jpg`),'image/jpeg');
 const f=p.join(R,u.replace(/^\/static/,''));if(!f.startsWith(R)||!u.startsWith('/static/')||!fs.existsSync(f)){w.writeHead(404);console.log('404',u);return w.end()}
 send(fs.readFileSync(f),T[p.extname(f)])}).listen(+process.env.PORT||8797,'127.0.0.1');
