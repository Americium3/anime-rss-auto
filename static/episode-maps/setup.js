'use strict'
const $=id=>document.getElementById(id), q=new URLSearchParams(location.search)
const zh=(q.get('lang')||localStorage.getItem('lang')||navigator.language).startsWith('zh')
const l=(a,b)=>zh?a:b
document.documentElement.lang=zh?'zh-CN':'en'
document.documentElement.classList.toggle('embedded',parent!==window)
document.querySelector('.shut').ariaLabel=l('关闭','Close')
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
const btn=(key,label,cls='ref',extra='')=>`<button class="${cls}" data-do="${key}" ${extra}>${esc(label)}</button>`
const bgm=id=>'https://bgm.tv/subject/'+id, mikan=id=>'https://mikanani.me/Home/Bangumi/'+id
const link=(href,label,cls='ref')=>`<a class="${cls}" target="_blank" rel="noreferrer" href="${esc(href)}">${esc(label)}</a>`
const pad=n=>String(n).padStart(2,'0')
const stateName=v=>l(['未收藏','想看','看过','在看','搁置','抛弃'],['Unlisted','Wish','Watched','Watching','On hold','Dropped'])[v]||l('未知','Unknown')
const fx=(name,gain=.45,x=0)=>window.__sfx?.(name,{gain,x})
const play=(el,frames,duration=380,delay=0)=>{
  if(el&&!matchMedia('(prefers-reduced-motion: reduce)').matches)
    el.animate(frames,{duration,delay,easing:'cubic-bezier(.2,.83,.32,1)',fill:'backwards'})
}
const errors={
  range:l('请检查分段，同一集只能对应一次。','Check the ranges. Each episode needs a unique match.'),
  link:l('请粘贴蜜柑作品或 Bangumi 条目链接。','Paste Mikan show or Bangumi subject URLs.'),
  mikan:l('没有找到对应的蜜柑条目，请补上蜜柑链接。','No matching Mikan entry. Add its URL.'),
  anchor:l('蜜柑没有列出 Bangumi 条目，请补上链接。','Add the Bangumi link missing from Mikan.'),
  episodes:l('本篇集数不完整，暂时无法建图。','Episode data is incomplete. Try again later.'),
  group:l('还没有可用的字幕组。','No release group available.'),
  shape:l('至少一侧只能有一个条目。','Use a single entry on at least one side.'),
  overlap:l('条目已在其他映射中，请从列表打开。','Already mapped. Open the existing map.'),
  stale:l('状态已变化或预览已过期，请重新打开。','Status changed or preview expired. Reopen the map.'),
  offline:l('无法确认 Bangumi 收藏，暂不下载。','Cannot verify the watchlist. Downloads paused.'),
  pending:l('Bangumi 尚未确认，请刷新核对。','Bangumi has not confirmed yet. Refresh to check.'),
  conflict:l('已有 RSS 规则，请核对是否允许替换。','Check the existing RSS rules before replacing them.'),
  folder:l('下载路径或种子已由其他条目使用。','Another entry owns that folder or torrent.'),
  sync:l('本轮同步失败，请检查蜜柑和 qBittorrent。','Sync failed. Check Mikan and qBittorrent.'),
  network:l('服务未响应，请检查连接后重试。','Check the connection and try again.')
}
let item=null, src=0, page=0, selected=0, busy=false, text='', groupPrefs={}, editing=false
const action='btn small',secondary='btn ghost small'
const notice=value=>{$('note').hidden=!value;$('note').textContent=value||''}
async function api(path='',data){
  const res=await fetch('/api/maps'+path,data?{method:'POST',headers:{'Content-Type':'application/json','X-Episode-Map':'1'},body:JSON.stringify(data)}:{cache:'no-store'})
  const result=await res.json()
  if(!res.ok)throw Error(result.detail)
  return result
}
async function run(fn){
  if(busy)return
  busy=true
  notice(l('读取中…','Working…'))
  $('detail').setAttribute('aria-busy','true')
  try{await fn();notice('')}
  catch(e){notice(errors[e.message]||errors.network);fx('shut');console.error(e)}
  finally{busy=false;$('detail').removeAttribute('aria-busy')}
}
function head(){
  $('views').innerHTML=`<span class="brand"><img src="../brand/icon.svg" alt="">Anime Autopilot</span>
   ${btn('list',l('集数映射','Episode maps'),secondary)}
   ${btn('new',l('＋ 新建映射','＋ Create new map'),action)}
   ${btn('lang',zh?'EN':'中文',secondary)}`
}
function render(html){
  $('cardsheet').classList.add('vacant')
  $('detail').innerHTML=html
  $('detail').scrollTop=0
  play($('detail'),[{opacity:.5,transform:'translateY(.55rem)'},{opacity:1,transform:'none'}])
}
async function list(){
  const all=await api()
  item=null;editing=false
  render(`<h3>${l('集数映射','Episode maps')}</h3><div class="band"></div>
    ${all.length?all.map(m=>`<div class="match">${btn('open:'+m.id,m.title)}<span>${m.error?errors[m.error]||errors.sync:m.enabled?l('启用','Active'):l('已暂停','Paused')}</span></div>`).join(''):
    `<div class="vacancy">${vista()}<p>${l('还没有映射。未收藏的番也能用链接添加。','No maps yet. Start with a link, even before you add a show to Bangumi.')}</p>${btn('new',l('新建映射','Create new map'),action)}</div>`}`)
}
function create(value=''){
  item=null;editing=false;groupPrefs={}
  render(`<h3>${l('新建映射','Create new map')}</h3><div class="band"></div>
  <label class="field">${l('蜜柑或 Bangumi 链接，每行一个','Mikan or Bangumi URLs, one per line')}
  <textarea id="links" rows="4" maxlength="4096" placeholder="https://mikanani.me/Home/Bangumi/…">${esc(value)}</textarea></label>
  <p>${l('粘贴一个链接查找关联条目。也可以按播放顺序列出一侧的所有链接，再补上另一侧的一个链接。','Paste one link to find related entries. For manual matching, list one side in playback order and add a single link for the other side.')}</p>
  <div class="foot"><span>${l('预览不会修改收藏或下载。','Preview leaves your watchlist and downloads alone.')}</span>${btn('preview',l('查看匹配','Find matches'),action)}</div>`)
  $('links').focus()
}
async function preview(){
  if($('links'))text=$('links').value.trim()
  if(!text)throw Error('link')
  item=await api('/preview',{links:text,groups:groupPrefs})
  src=page=0;selected=0
  configure()
}
function configure(){
  editing=true
  const opts=(a,key,id)=>a.map(x=>`<option value="${x[key]}" ${x[key]===id?'selected':''}>${esc(x.title||x.name||x[key])}</option>`).join('')
  const field=(label,v)=>`<label>${label}<input type="number" min="1" max="999" value="${v}"></label>`
  render(`<h3>${l('核对分段','Review ranges')}</h3>
  ${item.sources.map(x=>`<p>${link(mikan(x.mid),x.title+' ↗')} · ${item.rev?esc(x.groups.find(g=>g.id===x.gid)?.name||x.gid):`<select data-group="${x.mid}" aria-label="${l('字幕组','Group')}">${opts(x.groups,'id',x.gid)}</select>`}</p>
  <div class="source-note">${l('单集资源','Feed episodes')} · ${esc(compact(x.numbers))}</div>
  ${x.blocked.map((tag,j)=>`<label class="field issue"><input type="checkbox" data-mid="${x.mid}" data-tag="${j}" ${x.allow.includes(tag)?'checked':''}>${esc(l('仅此源放行 ','Allow on this feed only · ')+tag)} (${compact(x.restricted)})</label>`).join('')}`).join('')}
  ${item.subjects.map(x=>`<div class="match">${link(bgm(x.bid),x.title+' ↗')}<span>${stateName(item.states[x.bid])} · ${x.episodes.length} ${l('集','eps')}</span></div>`).join('')}
  <p>${l('按起点顺序逐集对应。','Each row pairs consecutive episodes from the two starting numbers.')}</p>
  <div id="ranges">${item.rows.map(([mid,n,bid,ep,count],i)=>`<div class="match range">
  <label>Mikan<select>${opts(item.sources,'mid',mid)}</select></label>${field(l('起始集','Start'),n)}
  <label>Bangumi<select>${opts(item.subjects,'bid',bid)}</select></label>${field(l('起始集','Start'),ep)}${field(l('集数','Count'),count)}
  ${btn('remove:'+i,'×','ref',`aria-label="${l('删除分段','Remove range')}"`)}</div>`).join('')}</div>
  ${btn('row',l('＋ 分段','＋ Range'))}
  <label class="field"><input type="checkbox" id="enabled" ${item.enabled?'checked':''}>${l('启用映射，按 Bangumi 在看状态下载','Enable mapping and download watching entries')}</label>
  ${item.rules.length?`<label class="field issue"><input type="checkbox" id="takeover">${l('替换现有 qB RSS 规则，保留文件','Replace these qB RSS rules and keep files')} · ${esc(item.rules.join(', '))}</label>`:''}
  <div class="foot">${btn('back',l('返回','Back'))}${btn('save',l('保存映射','Save map'),action)}</div>`)
}
function collect(){
  item.rows=Array.from(document.querySelectorAll('.range'),row=>Array.from(row.querySelectorAll('input,select'),el=>Number(el.value)))
  item.enabled=$('enabled').checked
  for(const x of item.sources)x.allow=Array.from(document.querySelectorAll(`[data-mid="${x.mid}"]:checked`),el=>x.blocked[+el.dataset.tag])
}
async function save(){
  collect()
  const {id:key,rev,rows,enabled,sources}=item
  const result=await api('/save',{key,rev,rows,enabled,allow:Object.fromEntries(sources.map(x=>[x.mid,x.allow])),takeover:!!$('takeover')?.checked})
  item.rev=result.rev;item.rules=[];item.error=null
  selected=src=page=0
  fx('bell');show(true)
}
function compact(arr){
  const numbers=[...new Set(arr)].sort((a,b)=>a-b)
  if(!numbers.length)return l('无','None')
  return numbers.filter(n=>!numbers.includes(n-1)).map(first=>{
    let last=first
    while(numbers.includes(last+1))last++
    return pad(first)+(first===last?'':'–'+pad(last))
  }).join(' · ')
}
function cells(){
  const out=[]
  for(const [mid,start,bid,ep,len] of item.rows)if(mid===item.sources[src].mid){
    for(let n=0;n<len;n++)out.push({bid,ep:ep+n,n:start+n})
  }
  return out.sort((a,b)=>a.n-b.n)
}
function title(sub){
  const match=sub.title.match(/第\s*\d+\s*[幕章部期篇編]/)
  return match?match[0]:sub.title
}
