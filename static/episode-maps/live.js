function show(animate=false){
  editing=false
  const source=item.sources[src], all=cells(), size=innerWidth<700?6:12
  let current=all.find(x=>x.n===selected)||all[0]
  selected=current.n
  page=Math.floor(all.indexOf(current)/size)
  const shown=all.slice(page*size,(page+1)*size), sub=item.subjects.find(x=>x.bid===current.bid)
  const hasBlock=source.blocked.some(tag=>!source.allow.includes(tag))
  const eligible=x=>item.enabled&&item.states[x.bid]===3&&!(hasBlock&&source.restricted.includes(x.n))
  const numbers=all.filter(eligible).map(x=>x.n)
  const old=document.querySelector('.flap.selected')?.getBoundingClientRect()
  const y=$('detail').scrollTop
  const cover=/^https:\/\/lain\.bgm\.tv\//.test(sub.cover)?`<img referrerpolicy="no-referrer" src="${esc(sub.cover)}" alt="">`:''
  $('poster').innerHTML=`<div class="cover${cover?'':' bare'}">${cover}</div><div class="links">${link(bgm(sub.bid),'Bangumi','ticket')}${link(mikan(source.mid),'Mikan','ticket mikan')}</div>`
  $('cardsheet').classList.remove('vacant')
  const columns=shown.map(x=>`<span class="col ${x===current?'chosen':''}">${pad(x.n)}</span>`).join('')
  const gap='<span></span>'.repeat(Math.min(size,all.length)-shown.length)
  const grid=item.subjects.map((subject,i)=>{
    const bid=subject.bid, status=item.states[bid], lit=status===3
    const label=title(subject,i)
    const hint=lit?l('改为搁置','Put on hold'):l('加入在看','Mark watching')
    return `<div class="pointer ${current.bid===bid?'pointed':''}" data-row="${bid}">
      <button class="watch ${lit?'lit':''}" data-do="watch:${bid}" title="${esc(subject.title+' · '+hint)}" aria-label="${esc(label+' · '+stateName(status)+' · '+hint)}" aria-pressed="${lit}" ${status==null?'disabled':''}>
      <i></i><strong>${esc(label)}</strong><small>${stateName(status)}</small></button>${link(bgm(bid),'#'+bid+' ↗')}</div>
      ${shown.map(x=>x.bid===bid?btn('ep:'+x.n,pad(x.ep),'ep flap '+(eligible(x)?'lit ':'')+(current===x?'selected':''),`data-row="${bid}" aria-label="Mikan ${x.n} / ${esc(label)} ${x.ep}" aria-pressed="${x===current}"`):`<span class="empty" data-row="${bid}"></span>`).join('')}${gap}`
  }).join('')
  $('detail').innerHTML=`<h3 class="long">${esc(source.title)}</h3>
  <div class="jp">${esc(sub.jp)}</div>
  <div class="band"><span>${esc(source.groups.find(g=>g.id===source.gid)?.name||source.gid)}</span></div>
  <div class="tools">${btn('config',l('调整映射','Edit map'))}
    ${item.sources.length>1?`<select id="feed" aria-label="Mikan">${item.sources.map((x,i)=>`<option value="${i}" ${i===src?'selected':''}>Mikan #${x.mid}</option>`).join('')}</select>`:''}
    ${btn('reload',l('刷新','Refresh'))}${btn('sync',l('立即同步','Sync now'),secondary)}</div>
  <div class="drawing matrix">
    <div class="mh"><span>Bangumi</span>${all.length>size?`${btn('prev','‹','ref',page?'':'disabled')} ${page+1} / ${Math.ceil(all.length/size)} ${btn('next','›','ref',(page+1)*size<all.length?'':'disabled')}`:''}${link(mikan(source.mid),'Mikan #'+source.mid+' ↗')}</div>
    <div class="grid" style="--cols:${Math.max(shown.length,Math.min(size,all.length))}"><span class="ax">Mikan ↘</span>${columns}${'<span></span>'.repeat(Math.min(size,all.length)-shown.length)}${grid}</div>
    <div class="legend">${l('点圆灯直接更新 Bangumi。亮起为在看，熄灭时改为搁置。','Click a lamp to update Bangumi. On marks watching. Off puts it on hold.')}</div>
  </div>
  <div class="readout" aria-live="polite">
  <div class="trace"><b>Mikan ${pad(selected)} / ${esc(title(sub))} · ${pad(current.ep)}</b><span>${stateName(item.states[sub.bid])}</span></div>
  <div class="plan"><span>${l('下载范围','Eligible')} <strong>${numbers.length} / ${all.length}</strong></span><b>${compact(numbers)}</b></div>
  <div class="tide">${shown.map(x=>`<i class="${eligible(x)?'wet':''} ${x===current?'here':''}"></i>`).join('')}</div>
  </div>
  <div class="foot"><span>${item.enabled?l('上次检查','Last check')+' · '+(item.checked?new Date(item.checked*1000).toLocaleString():l('等待同步','Pending')):l('映射暂停，保留所有文件。','Paused. Files retained.')}</span>
  <span class="issue">${esc(item.error?errors[item.error]||errors.sync:hasBlock?l('过滤中 · ','Filtered · ')+source.blocked.join(', '):'')}</span></div>`
  $('detail').scrollTop=animate?0:y
  const now=document.querySelector('.flap.selected'), rect=now.getBoundingClientRect()
  if(animate)cascade()
  else if(old){
    play(now,[{transform:`translate(${old.x-rect.x}px,${old.y-rect.y}px)`},{transform:'none'}],280)
  }
  play(document.querySelector('.trace'),[{opacity:.45,transform:'translateY(.3rem)'},{opacity:1,transform:'none'}])
}
async function openMap(id,bid){
  item=await api('/'+id)
  src=page=selected=0
  if(bid){
    const row=item.rows.find(r=>r[2]===bid)
    if(row){src=item.sources.findIndex(x=>x.mid===row[0]);selected=row[1]}
  }
  show(true)
}
async function watch(bid){
  const expected=item.states[bid],desired=expected===3?4:3
  if(expected==null)throw Error('offline')
  if([2,5].includes(expected)&&!confirm(l('将这部作品改为在看？','Change this entry to watching?')))return
  const lamp=document.querySelector(`[data-do="watch:${bid}"]`)
  lamp.disabled=true
  fx('toggle')
  try{
    const answer=await api('/watch',{key:item.id,bid,expected,desired})
    item.states[bid]=answer.state
  }catch(error){
    lamp.disabled=false
    if(['pending','stale','network'].includes(error.message))await openMap(item.id,bid)
    throw error
  }
  const row=item.rows.find(r=>r[2]===bid)
  if(!cells().some(x=>x.bid===bid&&x.n===selected)){
    src=item.sources.findIndex(x=>x.mid===row[0]);selected=row[1]
  }
  show();cascade(bid);blossom(document.querySelector('.selected'))
  fx('flip');setTimeout(()=>fx(desired===3?'bell':'drop',.28),210)
  document.querySelector(`[data-do="watch:${bid}"]`)?.focus({preventScroll:true})
  later()
}
function later(){
  const current=item
  setTimeout(async()=>{
    if(item!==current||editing||busy)return
    try{
      const data=await api('/'+current.id)
      if(item===current&&!editing&&!busy){item=data;show()}
    }catch{}
  },5500)
}
async function act(k){
  const [op,arg]=k.split(':'),n=Number(arg)
  if(op==='lang'){const u=new URL(location.href);u.searchParams.set('lang',zh?'en':'zh');location.replace(u);return}
  if(op==='list')return list()
  if(op==='open')return openMap(arg)
  if(op==='new')return create()
  if(op==='preview')return preview()
  if(op==='back')return item.rev?openMap(item.id):create(text)
  if(op==='save'){await save();later();return}
  if(op==='config')return configure()
  if(op==='watch')return watch(n)
  if(op==='sync'||op==='reload'){
    item=op==='sync'?await api('/sync',{key:item.id}):await api('/'+item.id)
    show(true);fx('bell');return
  }
  if(op==='remove'||op==='row'){
    collect()
    if(op==='remove')item.rows.splice(n,1)
    else item.rows.push([item.sources[0].mid,1,item.subjects[0].bid,1,1])
    configure();return
  }
  if(op==='ep'||op==='next'||op==='prev'){
    const size=innerWidth<700?6:12
    selected=op==='ep'?n:cells()[(page+(op==='prev'?-1:1))*size].n
    show(op!=='ep');fx('flip',.46);blossom(document.querySelector('.selected'))
    document.querySelector('.selected').focus({preventScroll:true})
  }
}
function closeMap(){
  if(parent!==window)parent.postMessage('close-map',location.origin)
  else location.href='/'
}
document.addEventListener('click',e=>{
  const key=e.target.closest('[data-do]')?.dataset.do
  if(!key)return
  if(key==='close')return closeMap()
  if(!busy){fx('press',.3);run(()=>act(key))}
})
document.addEventListener('change',e=>{
  if(e.target.id==='feed'){src=+e.target.value;selected=0;show(true)}
  if(e.target.dataset.group){
    groupPrefs[e.target.dataset.group]=+e.target.value
    run(async()=>{try{await preview()}catch(err){configure();throw err}})
  }
})
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){e.preventDefault();closeMap()}
  if(!busy&&!editing&&item&&['ArrowLeft','ArrowRight'].includes(e.key)&&!e.target.matches('select,input,textarea')){
    const a=cells(),next=a[a.findIndex(x=>x.n===selected)+(e.key==='ArrowRight'?1:-1)]
    if(next)run(()=>act('ep:'+next.n))
  }
})
let last=0
document.addEventListener('pointerover',e=>{
  const row=e.target.closest('[data-row]')?.dataset.row
  document.querySelectorAll('[data-row]').forEach(el=>el.classList.toggle('hot',el.dataset.row===row))
  if(e.target.closest('.flap')&&performance.now()-last>110){last=performance.now();fx('tick',.24)}
})
addEventListener('resize',()=>{if(item&&!editing&&!busy)show()})
head()
run(async()=>{
  const id=q.get('subject')
  if(id==='new')return create()
  if(!id)return list()
  const hit=(await api()).find(m=>m.bids.includes(+id))
  if(hit)return openMap(hit.id,+id)
  create(bgm(+id))
})

function vista(){
 return `<svg viewBox="0 0 460 108" class="vista" aria-hidden="true">
 <g fill="none" stroke="#70aed1" stroke-width="1.5"><path d="M0 80Q55 45 90 64T165 52T231 55T315 60T396 52T460 62" fill="#dbeff9"/>
 <path d="M0 79h460M0 87h460M6 97h112m11 0h54m126 0h105m-201 6h129M32 77V22m-13 8h32m-11 0v9m-12 0h19m-2 0v39M405 78V30m-13 0h27m-32 8h41M24 31Q237 54 410 31"/>
 <g fill="#fcfaf7" stroke="#2a6084" stroke-width="2"><path d="M147 79V39h145v40M139 40l18-13h117l27 13zM163 79V49h31v30m13 0V49h28v30m13-28h30v15h-30zM220 50v28m43-27v15"/>
 <path fill="#6ab3da" d="M137 40h166v5H137zM158 61h40v5h-40z"/><circle cx="222" cy="29" r="11"/><path d="M222 21v8l5 3"/></g>
 <path stroke="#5b5774" stroke-width="3" d="M346 79q10-22-7-45m12 18 19-23m-22 19-26-15"/>
 <g fill="#f6b5cd" stroke="#e78eaf"><circle cx="327" cy="28" r="18"/><circle cx="354" cy="22" r="21"/><circle cx="375" cy="32" r="14"/></g></g></svg>`
}
function cascade(row){
  document.querySelectorAll('.flap').forEach((el,n)=>{
    if(row!==undefined&&Number(el.dataset.row)!==row)return
    play(el,[{transform:'perspective(10rem) rotateX(-82deg)',filter:'brightness(.76)'},{transform:'perspective(10rem) rotateX(12deg)',filter:'brightness(1.27)',offset:.65},{transform:'none',filter:'none'}],450,(row===undefined?n:n%3)*34)
  })
}
function blossom(el){
  if(!el||matchMedia('(prefers-reduced-motion: reduce)').matches)return
  const box=el.getBoundingClientRect()
  for(let j=0;j<6;j++){
    const petal=document.createElement('i')
    petal.className='sakura'
    petal.style.left=box.x+box.width/2+'px'
    petal.style.top=box.y+box.height/2+'px'
    document.body.append(petal)
    const x=(j-2.5)*16,y=-30-(j%3)*11
    petal.animate([{opacity:0,transform:'scale(.2)'},{opacity:.94,transform:`translate(${x*.7}px,${y}px) rotate(${j*61}deg)`,offset:.38},{opacity:0,transform:`translate(${x}px,${20+j*3}px) rotate(${200+j*80}deg) scale(.65)`}],{duration:690+j*54,easing:'ease-out'}).finished.then(()=>petal.remove())
  }
}
