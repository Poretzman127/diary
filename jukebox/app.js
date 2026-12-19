{
const GENRES=["Rock","Rap","Pop","Disco & Funk","Country & Folk","Foreign"];
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const pad=n=>String(n??"").replace(/\D/g,"").padStart(2,"0").slice(-2);
const cmp=(a,b)=>String(a).localeCompare(String(b),undefined,{numeric:true});
const sortKey=a=>String(a).replace(/^the\s+/i,"").toLowerCase();
const group=(arr,k)=>arr.reduce((m,r)=>((m[r[k]]??=[]).push(r),m),{});
const ls={get(k,d){try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch{return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch{}}};
const slug=s=>String(s).toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g,"").trim().replace(/[\s_]+/g,"-").replace(/-+/g,"-")||"bar";
const status=t=>{$("status").textContent=t||""};

// Same setup as the workout app: shared data syncs through JSONBin (key built in, like there),
// photos are read by Claude vision with the Anthropic key saved in Settings on each device.
const JSONBIN_KEY="$2a$10$Suhd6ugh.yjzb8tt/KynCuzQNrHQtw0xZSCQRjrpx9893YzyKheoa";
const BIN="https://api.jsonbin.io/v3/b";
const AI_DEFAULT="";                       // paste a key here to skip Settings on every device
const AI_MODELS=["claude-sonnet-5-5","claude-haiku-4-5"];
const aiKey=()=>(ls.get("jukebox.aikey","")||"").trim()||AI_DEFAULT;
let state={bars:[],favs:{}},seed=null,binId="",barId=ls.get("jukebox.bar",""),modalMode="new";
const allBars=()=>[...state.bars].map(b=>({...b,name:String(b.name||b.id),cards:Array.isArray(b.cards)?b.cards:[]})).sort((a,b)=>a.name.localeCompare(b.name));
const curBar=()=>allBars().find(b=>b.id===barId);
const favSet=()=>new Set(state.favs?.[barId]||[]);
const clean=d=>({bars:Array.isArray(d?.bars)?d.bars.map(b=>({...b,cards:(b.cards||[]).map(c=>({id:c.id||c.disc,...c}))})):[],favs:d?.favs&&typeof d.favs==="object"?d.favs:{}});

async function getBin(){
  const r=await fetch(`${BIN}/${binId}/latest`,{headers:{"X-Master-Key":JSONBIN_KEY,"X-Bin-Meta":"false"},cache:"no-store"});
  if(!r.ok)throw new Error("bin "+r.status);
  return clean(await r.json());
}
async function load(){
  status("Loading…");
  try{const r=await fetch("data.json?t="+Date.now(),{cache:"no-store"});seed=r.ok?await r.json():{bars:[]}}catch{seed=seed||{bars:[]}}
  const mine=ls.get("jukebox.binId","");
  binId=seed?.binId||mine;
  // A device that started its own bin before the shared one was set: fold its bars into the shared bin once.
  if(seed?.binId&&mine&&mine!==seed.binId){
    try{
      const r=await fetch(`${BIN}/${mine}/latest`,{headers:{"X-Master-Key":JSONBIN_KEY,"X-Bin-Meta":"false"},cache:"no-store"});
      if(r.ok){const old=clean(await r.json());
        state=await getBin();
        await mutate(st=>mergeInto(st,old));
      }
      ls.set("jukebox.binId",seed.binId);
    }catch{}
  }
  try{
    state=binId?await getBin():clean(seed);
    ls.set("jukebox.cache",state);status("");
  }catch{
    state=clean(ls.get("jukebox.cache",seed));
    status("Offline — showing the last saved catalog.");
  }
  if(!allBars().some(b=>b.id===barId))barId=allBars()[0]?.id||"";
  fillBars();render();renderCards();syncNote();
}
function mergeInto(st,old){
  for(const ob of old.bars){
    let b=st.bars.find(x=>x.id===ob.id);
    if(!b){st.bars.push(ob);continue}
    for(const c of ob.cards||[])if(!b.cards.some(x=>x.id===c.id))b.cards.push(c);
  }
  for(const [id,keys] of Object.entries(old.favs||{}))(st.favs??={})[id]=[...new Set([...(st.favs[id]||[]),...keys])];
}
// Every change: pull the latest, apply it, push it back, so two phones don't clobber each other.
let chain=Promise.resolve();
function mutate(fn){
  fn(state);fillBars();render();renderCards();
  chain=chain.then(async()=>{
    try{
      if(binId){
        const fresh=await getBin();fn(fresh);
        const r=await fetch(`${BIN}/${binId}`,{method:"PUT",headers:{"Content-Type":"application/json","X-Master-Key":JSONBIN_KEY},body:JSON.stringify(fresh)});
        if(!r.ok)throw new Error("save "+r.status);
        state=fresh;
      }else{
        const base=clean(seed);fn(base);
        const r=await fetch(BIN,{method:"POST",headers:{"Content-Type":"application/json","X-Master-Key":JSONBIN_KEY,"X-Bin-Name":"jukebox-catalog","X-Bin-Private":"true"},body:JSON.stringify(base)});
        if(!r.ok)throw new Error("create "+r.status);
        binId=(await r.json())?.metadata?.id||"";ls.set("jukebox.binId",binId);state=base;
      }
      ls.set("jukebox.cache",state);status("");
    }catch(e){status("Couldn't sync that change ("+e.message+"). Tap Refresh to retry.")}
    fillBars();render();renderCards();syncNote();
  });
  return chain;
}
function syncNote(){
  $("syncInfo").textContent=binId?(seed?.binId&&binId===seed.binId?"Synced across devices.":`Sync id: ${binId} — send this to Claude once so every device uses it.`):"Syncing starts with your first change.";
  $("copySync").hidden=!binId||(seed?.binId&&binId===seed.binId);
}
/* ---------- catalog ---------- */
function songs(){
  const out=[],b=curBar();
  for(const d of b?.cards||[])
    for(const s of d.songs||[])out.push({key:(String(s.title)+"|"+String(s.artist||"")).toLowerCase().replace(/\s+/g," ").trim(),code:s.code?String(s.code).toUpperCase().slice(0,12):d.disc?pad(d.disc)+pad(s.track):"??"+pad(s.track),sure:s.code?s.codeSure!==false:!!d.disc&&d.discSure!==false,title:String(s.title??""),guess:s.titleSure===false,artist:String(s.artist||"Unknown"),genre:GENRES.includes(s.genre)?s.genre:String(s.genre||"Other"),sub:String(s.sub||"Other")});
  const seen=new Set();return out.filter(r=>!seen.has(r.key)&&seen.add(r.key));   // duplicates: keep one, drop the rest
}
const hl=(t,term)=>{t=String(t??"");const e=esc(t);if(!term)return e;const i=t.toLowerCase().indexOf(term);if(i<0)return e;return esc(t.slice(0,i))+"<mark>"+esc(t.slice(i,i+term.length))+"</mark>"+esc(t.slice(i+term.length))};
const row=(r,term,by)=>{const on=favSet().has(r.key);const tag="";return `<div class="song${tag?" isdup":""}"><span class="code${r.sure?"":" maybe"}" title="${r.sure?"":"Disc number worked out, not fully visible"}">${esc(r.code)}</span><span class="t">${hl(r.title,term)}${r.guess?` <span class="by" title="Title was hard to read; check it at the box">(?)</span>`:""}${by?` <span class="by">· ${esc(r.artist)}</span>`:""}${tag}</span><button class="star" data-k="${esc(r.key)}" aria-pressed="${on}" aria-label="${on?"Remove from":"Add to"} favorites">${on?"★":"☆"}</button></div>`};
function gaps(nums){const out=[];for(let i=0;i<nums.length-1;i++){const a=nums[i]+1,b=nums[i+1]-1;if(b>=a)out.push(a===b?pad(a):pad(a)+"–"+pad(b))}return out}
function renderExtras(all,term){
  const fs=favSet(),favs=all.filter(r=>fs.has(r.key)).sort((a,b)=>{const t=x=>String(x.title).replace(/^(the|a|an)\s+/i,"").toLowerCase();return t(a).localeCompare(t(b))||cmp(a.code,b.code)});
  $("favs").innerHTML=favs.length&&!term?`<details class="fav"${ls.get("jukebox.favOpen",false)?" open":""}><summary><h2>★ Favorites</h2><span class="n">${favs.length}</span></summary>${favs.map(r=>row(r,"",true)).join("")}</details>`:"";
  if(!all.length||term){$("check").innerHTML="";return}
  const cards=curBar()?.cards||[];
  const nums=[...new Set(cards.filter(c=>c.kind!=="strip"&&c.disc).map(c=>parseInt(c.disc,10)).filter(n=>n>0))].sort((a,b)=>a-b);
  const miss=gaps(nums),unsure=cards.filter(c=>c.kind!=="strip"&&(!c.disc||c.discSure===false)).map(c=>c.disc||"??");
  const parts=[];
  if(nums.length)parts.push(`<p>Scanned discs ${pad(nums[0])}–${pad(nums.at(-1))}. ${miss.length?`Missing: <b>${miss.join(", ")}</b>`:"No gaps in between."}</p>`);
  const unsureCodes=cards.filter(c=>c.kind==="strip").flatMap(c=>(c.songs||[]).filter(s=>s.codeSure===false).map(s=>s.code));if(unsureCodes.length)parts.push(`<p>Codes that need a check: <b>${unsureCodes.map(esc).join(", ")}</b></p>`);
  if(unsure.length)parts.push(`<p>Disc number needs a check: <b>${unsure.map(esc).join(", ")}</b></p>`);
  const flags=miss.length+unsure.length+unsureCodes.length;
  $("check").innerHTML=`<details class="chk"><summary>Checkup${flags?` · ${flags} to look at`:" · all clear"}</summary>${parts.join("")}</details>`;
}
// Remember which genres/subgenres are open so a re-render (starring a song, a sync) doesn't slam them shut.
const dPath=d=>{const p=[];for(let x=d;x&&x.id!=="list";x=x.parentElement)if(x.tagName==="DETAILS")p.unshift(x.querySelector(":scope>summary")?.textContent.replace(/\d+$/,"").trim());return p.join("/")};
function render(){
  const openSet=new Set([...$("list").querySelectorAll("details[open]")].map(dPath)),keep=()=>{if(!$("q").value.trim())$("list").querySelectorAll("details").forEach(d=>{if(openSet.has(dPath(d)))d.open=true})};
  const all=songs(),term=$("q").value.trim().toLowerCase(),b=curBar();
  renderExtras(all,term);
  const rows=term?all.filter(r=>(r.title+" "+r.artist+" "+r.code+" "+r.sub).toLowerCase().includes(term)):all;
  $("stats").textContent=!b?"":term?`${rows.length} of ${all.length} songs match`:`${all.length} songs · ${new Set(all.map(r=>r.artist)).size} artists · ${b.cards.length} card${b.cards.length===1?"":"s"}`;
  if(!all.length){$("list").innerHTML=b?`<p class="empty" style="margin:16px 0">No songs yet for ${esc(b.name)}. Tap <b>Add photos</b>, shoot the cards, and send them to Claude.</p>`:'<p class="empty" style="margin:16px 0">Pick a bar or create one.</p>';return}
  const byG=group(rows,"genre");
  const gList=[...GENRES,...Object.keys(byG).filter(g=>!GENRES.includes(g)).sort()];
  const titleKey=t=>String(t).replace(/^(the|a|an)\s+/i,"").toLowerCase();
  const az=[...rows].sort((x,y)=>titleKey(x.title).localeCompare(titleKey(y.title))||cmp(x.code,y.code));
  const fullList=`<details class="g"${term?" open":""}><summary><h2>Full list A–Z</h2><span class="n">${az.length}</span></summary><div style="margin:0 0 10px 18px">${az.map(r=>row(r,term,true)).join("")}</div></details>`;
  $("list").innerHTML=fullList+gList.filter(g=>!term||byG[g]).map(g=>{
    const gr=byG[g]||[];
    const bandsHtml=list=>{const bands=group(list,"artist");return Object.keys(bands).sort((a,b)=>sortKey(a).localeCompare(sortKey(b))).map(bn=>`<div class="band"><b>${hl(bn,term)}</b>`+
        bands[bn].sort((x,y)=>cmp(x.code,y.code)).map(r=>row(r,term)).join("")+`</div>`).join("")};
    let inner;
    if(g==="Rock"){
      const subs=group(gr.map(r=>({...r,sub:/hard/i.test(r.sub)?"Hard Rock":"Soft Rock"})),"sub");
      inner=Object.keys(subs).sort().map(s=>`<details class="s"${term?" open":""}><summary><h3>${esc(s)}</h3><span class="n">${subs[s].length}</span></summary>${bandsHtml(subs[s])}</details>`).join("");
    }else inner=gr.length?`<div style="margin:0 0 10px 18px">${bandsHtml(gr)}</div>`:"";
    return `<details class="g"${term?" open":""}><summary><h2>${esc(g)}</h2><span class="n">${gr.length}</span></summary>${inner||'<p class="empty">Nothing yet</p>'}</details>`;
  }).join("");
  if(term&&!rows.length)$("list").innerHTML='<p class="empty">No matches.</p>';
  keep();
}
$("q").addEventListener("input",render);
$("favs").addEventListener("toggle",e=>{if(e.target.classList.contains("fav"))ls.set("jukebox.favOpen",e.target.open)},true);
$("openAll").onclick=()=>$("list").querySelectorAll("details").forEach(d=>d.open=true);
$("closeAll").onclick=()=>$("list").querySelectorAll("details").forEach(d=>d.open=false);
$("refresh").onclick=load;
$("catalog").addEventListener("click",e=>{
  const b=e.target.closest(".star");if(!b||!barId)return;
  const k=b.dataset.k,id=barId;
  mutate(st=>{const s=new Set(st.favs?.[id]||[]);s.has(k)?s.delete(k):s.add(k);(st.favs??={})[id]=[...s]});
});

/* ---------- export ---------- */
function exportText(){
  const all=songs(),b=curBar(),fs=favSet();
  const L=[`${b?.name||"Jukebox"} jukebox`,`${all.length} songs`,""];
  const byG=group(all,"genre");
  for(const g of [...GENRES,...Object.keys(byG).filter(g=>!GENRES.includes(g))]){
    if(!byG[g])continue;L.push(g.toUpperCase());
    const rock=g==="Rock",subs=rock?group(byG[g].map(r=>({...r,sub:/hard/i.test(r.sub)?"Hard Rock":"Soft Rock"})),"sub"):{"":byG[g]};
    for(const s of Object.keys(subs).sort()){if(rock)L.push("  "+s);const ind=rock?"    ":"  ";
      const bands=group(subs[s],"artist");
      for(const a of Object.keys(bands).sort((x,y)=>sortKey(x).localeCompare(sortKey(y)))){L.push(ind+a);
        for(const r of bands[a].sort((x,y)=>cmp(x.code,y.code)))L.push(`${ind}  ${r.code}  ${r.title}${fs.has(r.key)?"  ★":""}${r.sure?"":"  (code not certain)"}`)}}
    L.push("")}
  return L.join("\n");
}
$("export").onclick=async()=>{
  if(!songs().length){status("Nothing to export yet.");return}
  const text=exportText(),name=(curBar()?.name||"Jukebox").replace(/[^\w .-]/g,"")+" jukebox.txt";
  const file=new File([text],name,{type:"text/plain"});
  try{if(navigator.canShare?.({files:[file]})){await navigator.share({files:[file],title:name});return}}catch(e){if(e?.name==="AbortError")return}
  const a=document.createElement("a");a.href=URL.createObjectURL(file);a.download=name;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),4000);status("Saved "+name+".");
};

/* ---------- bars ---------- */
// Everything the old Checkup flagged, as a to-do list: missing discs, unsure disc numbers, unsure strip codes.
function issues(b){
  const cards=b?.cards||[],skip=new Set((b?.skipDiscs||[]).map(pad)),out=[];
  const nums=[...new Set(cards.filter(c=>c.kind!=="strip"&&c.disc).map(c=>parseInt(c.disc,10)).filter(n=>n>0))].sort((a,b)=>a-b);
  for(let i=0;i<nums.length-1;i++)for(let n=nums[i]+1;n<nums[i+1];n++)if(!skip.has(pad(n)))out.push({type:"missing",disc:pad(n)});
  for(const c of cards)if(c.kind!=="strip"&&(!c.disc||c.discSure===false))out.push({type:"disc",cid:c.id,disc:c.disc||"",songs:(c.songs||[]).slice(0,3)});
  for(const c of cards)if(c.kind==="strip")for(const s of c.songs||[])if(s.codeSure===false)out.push({type:"code",cid:c.id,code:s.code,song:s});
  return out;
}
function fillBars(){
  const bars=allBars(),mine=issues(curBar());
  $("bar").innerHTML=(bars.length?"":'<option value="">No bars yet</option>')+bars.map(b=>{const n=issues(b).length;return `<option value="${esc(b.id)}">${esc(b.name)}${n?` 🔴 ${n}`:""}</option>`}).join("")+
    (mine.length?`<option value="__fix">🛠 Fix ${mine.length} problem${mine.length===1?"":"s"}</option>`:"")+
    (barId?'<option value="__rename">✎ Rename this bar</option>':"")+'<option value="__new">＋ Create new bar</option>';
  $("bar").value=barId||"";
  $("upTitle").textContent="Add photos · "+(curBar()?.name||"");
  renderFix();
}
function chooseBar(id){barId=id;ls.set("jukebox.bar",id);$("q").value="";fillBars();render()}
$("bar").addEventListener("change",e=>{
  const v=e.target.value;
  if(v==="__fix"){e.target.value=barId||"";showFix();return}
  if(v==="__new"||v==="__rename"){e.target.value=barId||"";openModal(v==="__new"?"new":"rename");return}
  chooseBar(v);
});
function openModal(mode){
  modalMode=mode;
  $("mTitle").textContent=mode==="new"?"New bar":"Rename bar";
  $("mok").textContent=mode==="new"?"Create":"Save";
  $("bname").value=mode==="rename"?(curBar()?.name||""):"";
  $("modal").hidden=false;setTimeout(()=>$("bname").focus(),30);
}
$("mcancel").onclick=()=>{$("modal").hidden=true};
$("mform").addEventListener("submit",e=>{
  e.preventDefault();
  const name=$("bname").value.trim().slice(0,60);if(!name)return;
  $("modal").hidden=true;
  if(modalMode==="new"){
    const taken=new Set(state.bars.map(b=>b.id));let id=slug(name),i=2;while(taken.has(id))id=slug(name)+"-"+i++;
    barId=id;ls.set("jukebox.bar",id);
    mutate(st=>{if(!st.bars.some(b=>b.id===id))st.bars.push({id,name,cards:[]})});
    showUpload();
  }else{
    const id=barId;mutate(st=>{const b=st.bars.find(x=>x.id===id);if(b)b.name=name});
  }
});

/* ---------- photos ---------- */
function showUpload(){if(!barId){openModal("new");return}$("fix").hidden=true;$("pickWrap").after($("jobs"));$("needKey").hidden=!!aiKey();$("catalog").hidden=true;$("upload").hidden=false;renderCards();scrollTo(0,0)}
function showCatalog(){$("upload").hidden=true;$("fix").hidden=true;$("catalog").hidden=false;$("upload").append($("jobs"));scrollTo(0,0)}
$("addPhotos").onclick=showUpload;$("back").onclick=showCatalog;

function renderCards(){
  if(!$("cards"))return;
  const label=c=>c.kind==="strip"?(c.songs||[]).map(s=>s.code).join(" / "):"Disc "+(c.disc||"??");
  const list=[...(curBar()?.cards||[])].sort((a,b)=>cmp(label(a),label(b)));
  $("cards").innerHTML=list.length?list.map(c=>`<div class="crd" data-id="${esc(c.id)}"><span><b>${esc(label(c))}</b>${c.kind!=="strip"&&(c.discSure===false||!c.disc)?" · needs a check":""} · ${(c.songs||[]).length} song${(c.songs||[]).length===1?"":"s"}</span>${c.kind==="strip"?"":`<input inputmode="numeric" maxlength="2" value="${esc(c.disc||"")}" aria-label="Disc number"><button class="btn sv">Save</button>`}<button class="btn dl">Delete</button></div>`).join(""):'<p class="empty" style="margin-left:0">No cards yet.</p>';
}
$("cards").addEventListener("click",e=>{
  const row=e.target.closest(".crd");if(!row)return;
  const cid=row.dataset.id,id=barId;
  if(e.target.classList.contains("dl")){
    if(e.target.dataset.arm!=="1"){e.target.dataset.arm="1";e.target.textContent="Tap again to delete";return}
    mutate(st=>{const b=st.bars.find(x=>x.id===id);if(b)b.cards=b.cards.filter(c=>c.id!==cid)});
  }
  if(e.target.classList.contains("sv")){
    const disc=pad(row.querySelector("input").value);if(disc==="00")return;
    mutate(st=>{const b=st.bars.find(x=>x.id===id);if(!b)return;const c=b.cards.find(x=>x.id===cid);if(!c)return;
      b.cards=b.cards.filter(x=>x===c||x.id!==disc);c.disc=disc;c.discSure=true;c.id=disc;for(const s of c.songs||[]){if(s.track){s.code=disc+pad(s.track);s.codeSure=true}}});
  }
});

const PROMPT=`This is a photo of the song listings inside a bar jukebox. Jukeboxes number their selections in different ways; read each song's selection code exactly the way THIS jukebox shows it.
Common layouts:
- CD title cards: a 2-digit disc number in a box marked "DISC NO." plus numbered tracks. kind "cd"; code = disc + 2-digit track (disc 69 track 1 → "6901"). If the disc number is partly covered, work it out from what is visible and from neighbouring cards' numbers, and set discSure false.
- 45 rpm title strips: each strip has the top song (A side), the artist in a band across the middle, and the bottom song (B side). The selection codes are printed on a rail beside the strips, usually letter+digit in pairs (e.g. S1 for the top song, S2 for the bottom). A rail showing two letters side by side (e.g. "P1 | S1") gives the left letter to the strips on its left and the right letter to the strips on its right. kind "strip": one card per strip, with its two songs, both by the middle artist.
- Anything else: use the code exactly as printed.
Photos are often blurry, glary or taken at an angle by people in a bar. Use the zoomed images, the strip/card layout and your knowledge of real songs, artists and their A/B-side singles to work out text that is hard to read (a smudged "Bad Bad L... Br..." by Jim Croce is "Bad Bad Leroy Brown"). Give the real, correctly spelled title and artist when you recognise them. If a title is still a best guess, include it with "titleSure":false rather than dropping it.
If a code is partly hidden, infer it from the sequence and set codeSure false. Read every strip or card whose song titles you can read, even near the photo's edges; skip only the ones whose titles are cut off or unreadable. The photo may be rotated.
For every song also give:
- genre: exactly one of ${GENRES.join(", ")}. "Foreign" only for songs not sung in English. Funk, soul, R&B and instrumental R&B go in "Disco & Funk"; metal, punk, surf, rockabilly, garage, indie, grunge and alternative go in "Rock"; hip-hop goes in "Rap"; country and folk go in "Country & Folk".
- sub: for Rock songs ONLY, either "Hard Rock" or "Soft Rock". For every other genre use "".
Reply with ONLY compact JSON on one line (no spaces or line breaks between fields), no prose, like:
{"cards":[{"kind":"cd","disc":"69","discSure":true,"songs":[{"code":"6901","codeSure":true,"track":1,"title":"Midnight Rider","artist":"Allman Brothers","genre":"Rock","sub":"Soft Rock"}]},{"kind":"strip","songs":[{"code":"S1","codeSure":true,"title":"Stop the War Now","artist":"Edwin Starr","genre":"Disco & Funk","sub":"Soul & R&B"},{"code":"S2","codeSure":true,"title":"War","artist":"Edwin Starr","genre":"Disco & Funk","sub":"Soul & R&B"}]}]}`;
// Blurry bar photos: boost contrast, sharpen, and send zoomed quarters so small text keeps its detail.
function loadImg(file){return new Promise((res,rej)=>{const img=new Image();img.onload=()=>res(img);img.onerror=rej;img.src=URL.createObjectURL(file)})}
function enhance(ctx,w,h){
  const d=ctx.getImageData(0,0,w,h),p=d.data,n=w*h;
  let lo=255,hi=0;const hist=new Uint32Array(256);
  for(let i=0;i<p.length;i+=4)hist[(p[i]*77+p[i+1]*150+p[i+2]*29)>>8]++;
  let c=0;for(let v=0;v<256;v++){c+=hist[v];if(c>n*.01){lo=v;break}}
  c=0;for(let v=255;v>=0;v--){c+=hist[v];if(c>n*.01){hi=v;break}}
  const k=hi>lo?255/(hi-lo):1,src=new Uint8ClampedArray(p.length);
  for(let i=0;i<p.length;i+=4)for(let ch=0;ch<3;ch++)src[i+ch]=(p[i+ch]-lo)*k;
  const s=.8;                                        // unsharp mask, 3x3
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=(y*w+x)*4;
    for(let ch=0;ch<3;ch++){const v=src[i+ch],blur=(src[i+ch-4]+src[i+ch+4]+src[i+ch-w*4]+src[i+ch+w*4]+v*4)/8;p[i+ch]=v+(v-blur)*s*2}}
  ctx.putImageData(d,0,0);
}
function crop(img,sx,sy,sw,sh,max){
  const k=Math.min(1,max/Math.max(sw,sh)),c=document.createElement("canvas");
  c.width=Math.round(sw*k);c.height=Math.round(sh*k);const ctx=c.getContext("2d",{willReadFrequently:true});
  ctx.drawImage(img,sx,sy,sw,sh,0,0,c.width,c.height);enhance(ctx,c.width,c.height);
  return c.toDataURL("image/jpeg",.9).split(",")[1];
}
async function prepare(file){
  const img=await loadImg(file),W=img.width,H=img.height,o=.12;
  const out=[crop(img,0,0,W,H,1568)];
  if(Math.max(W,H)>1800)for(const [fx,fy] of [[0,0],[1,0],[0,1],[1,1]]){
    const w=W*(.5+o),h=H*(.5+o);out.push(crop(img,fx?W-w:0,fy?H-h:0,w,h,1568));
  }
  URL.revokeObjectURL(img.src);return out;
}
function parseLoose(t){try{return JSON.parse(t)}catch{}const m=t&&t.match(/\{[\s\S]*\}/);if(m){try{return JSON.parse(m[0])}catch{}}return null}
async function readPhoto(file,strong){
  const imgs=await prepare(file);let last="";
  const note=imgs.length>1?`Image 1 is the whole photo; images 2-${imgs.length} are zoomed-in, overlapping quarters of it (top-left, top-right, bottom-left, bottom-right) for detail. List each strip or card only once.\n\n`:"";
  for(const model of strong?["claude-opus-5-5",...AI_MODELS]:AI_MODELS){
    let r;
    for(let attempt=0;;attempt++){
      try{
        r=await fetch("https://api.anthropic.com/v1/messages",{method:"POST",headers:{"content-type":"application/json","x-api-key":aiKey(),"anthropic-version":"2023-06-01","anthropic-dangerous-direct-browser-access":"true"},
          body:JSON.stringify({model,max_tokens:16000,messages:[{role:"user",content:[...imgs.map(data=>({type:"image",source:{type:"base64",media_type:"image/jpeg",data}})),{type:"text",text:note+PROMPT}]}]})});
        break;
      }catch(e){                                   // "Load failed" = the connection dropped
        if(attempt>=1)throw new Error("the connection dropped. Keep the app open with the screen on, then tap Retry.");
        await new Promise(r=>setTimeout(r,2500));
      }
    }
    if(r.ok){
      const j=await r.json(),txt=(j.content||[]).filter(x=>x.type==="text").map(x=>x.text).join("");
      const parsed=parseLoose(txt);
      if(!parsed)throw new Error(j.stop_reason==="max_tokens"?"too many songs in one shot. Take two closer photos instead.":"the answer came back garbled. Tap Retry.");
      return parsed;
    }
    last=`${r.status} ${(await r.text().catch(()=>"")).slice(0,120)}`;
    if([401,403,429].includes(r.status))break;
  }
  throw new Error(last);
}
let queue=[],busy=false;
let failed=[];
function retryAllBtn(){
  let b=$("retryAll");
  if(!b){b=document.createElement("button");b.id="retryAll";b.className="btn hot";b.style.margin="8px 0";$("jobs").before(b);
    b.onclick=()=>{const list=failed.splice(0);for(const j of list){j.rb?.remove();j.st.className="st";j.st.textContent="Waiting…";queue.push(j)}retryAllBtn();run()}}
  b.textContent=`Retry all failed (${failed.length})`;b.hidden=failed.length<2;
}
function addRetry(j){
  j.rb?.remove();
  const b=document.createElement("button");b.className="btn";b.textContent="Retry";b.style.marginTop="6px";
  b.onclick=()=>{b.remove();failed=failed.filter(x=>x!==j);retryAllBtn();j.st.className="st";j.st.textContent="Waiting…";queue.push(j);run()};
  j.rb=b;j.st.after(b);failed.push(j);retryAllBtn();
}
function addFiles(files){
  if(!aiKey()){$("needKey").hidden=false;openSettings();return}
  for(const f of files){
    const el=document.createElement("div");el.className="job";
    const img=document.createElement("img");img.alt="";img.src=URL.createObjectURL(f);
    const st=document.createElement("div");st.className="st";st.textContent="Waiting…";
    const nm=document.createElement("div");nm.style.flex="1";nm.append(document.createTextNode("Photo"),document.createElement("br"),st);
    el.append(img,nm);$("jobs").prepend(el);queue.push({f,st,bar:barId});
  }
  run();
}
async function run(){
  if(busy)return;busy=true;
  while(queue.length){
    const j=queue.shift();j.st.className="st";j.st.textContent="Reading the cards…";
    try{
      const res=await readPhoto(j.f,j.tries>0);j.tries=(j.tries||0)+1;
      const got=(Array.isArray(res?.cards)?res.cards:[]).map((c,i)=>{
        const strip=c.kind==="strip"||(!c.disc&&(c.songs||[]).some(s=>s&&/[a-z]/i.test(String(s.code||""))));
        const disc=strip||c.disc==null?"":pad(c.disc),ok=disc&&disc!=="00";
        const songs=(Array.isArray(c.songs)?c.songs:[]).filter(s=>s&&s.title).map(s=>{
          let code=String(s.code||"").toUpperCase().replace(/\s+/g,"").slice(0,12);
          if(!strip&&ok&&s.track!=null)code=disc+pad(s.track);
          return {code,codeSure:strip?s.codeSure!==false:(!!ok&&c.discSure!==false&&s.codeSure!==false),...(strip?{}:{track:pad(s.track)}),title:String(s.title).slice(0,200),artist:String(s.artist||"").slice(0,200),genre:String(s.genre||""),sub:String(s.sub||"").slice(0,60),...(s.titleSure===false?{titleSure:false}:{})};
        }).filter(s=>s.code);
        const id=strip?"s-"+songs.map(s=>s.code).join("-"):ok?disc:"x"+Date.now().toString(36)+i;
        return strip?{id,kind:"strip",songs,added:Date.now()}:{id,kind:"cd",disc:ok?disc:"",discSure:!!ok&&c.discSure!==false,songs,added:Date.now()};
      }).filter(c=>c.songs.length);
      if(got.length){const id=j.bar;await mutate(st=>{const b=st.bars.find(x=>x.id===id);if(!b)return;for(const c of got){b.cards=b.cards.filter(x=>x.id!==c.id);b.cards.push(c)}})}
      const n=got.reduce((t,c)=>t+c.songs.length,0);
      j.st.className=n?"st ok":"st bad";
      if(!n)addRetry(j);
      j.st.textContent=n?`Added ${n} songs · ${got.map(c=>c.kind==="strip"?c.songs.map(s=>s.code).join("/"):"disc "+(c.disc||"??")).join(", ")}`:"Couldn't read any cards. Try a sharper, straighter shot.";
    }catch(e){j.st.className="st bad";j.st.textContent="Reading failed: "+String(e.message||e).slice(0,160);addRetry(j)}
  }
  busy=false;
}
for(const id of ["cam","roll"])$(id).addEventListener("change",e=>{const fs=[...e.target.files];e.target.value="";if(fs.length&&barId)addFiles(fs)});

/* ---------- fix walkthrough ---------- */
let fixStep=0,fixSkipped=new Set();
const fixKey=it=>it.type+":"+(it.disc||"")+":"+(it.cid||"")+":"+(it.code||"");
function showFix(){fixStep=0;fixSkipped=new Set();$("catalog").hidden=true;$("upload").hidden=true;$("fix").hidden=false;$("fixJobs").append($("jobs"));renderFix();scrollTo(0,0)}
function renderFix(){
  if(!$("fix")||$("fix").hidden)return;
  const all=issues(curBar()),todo=all.filter(it=>!fixSkipped.has(fixKey(it)));
  $("fixBar").textContent=curBar()?.name||"";
  const miss=all.filter(it=>it.type==="missing").map(it=>it.disc);
  $("fixSum").innerHTML=all.length?`<b>${all.length}</b> left${miss.length?` · discs to shoot: <b>${miss.join(", ")}</b>`:""}`:"";
  const it=todo[0];
  if(!it){$("fixStep").innerHTML=all.length?`<p>You skipped the rest. <button class="btn" id="fixAgain">Go through them again</button></p>`:`<h3 class="fixdone">All fixed ✓</h3><p>Nothing left to check at this bar.</p>`;return}
  const songsTxt=l=>l.map(s=>`<div class="fs">${esc(s.title)} <span class="by">· ${esc(s.artist)}</span></div>`).join("");
  let body="";
  if(it.type==="missing")body=`<p class="fk">Missing disc</p><h3 class="fbig">Disc ${esc(it.disc)}</h3>
    <p>Find disc <b>${esc(it.disc)}</b> in the box and take a photo of its card.</p>
    <label class="btn hot fcam">Take photo<input class="fin" type="file" accept="image/*" capture="environment"></label>
    <button class="btn" data-a="nodisc">This disc isn't in the box</button>`;
  if(it.type==="disc")body=`<p class="fk">Disc number not certain</p><h3 class="fbig">Disc ${esc(it.disc||"??")}?</h3>
    <p>Find the card with these songs and type its real disc number:</p>${songsTxt(it.songs)}
    <div class="frow"><input class="fval" inputmode="numeric" maxlength="2" value="${esc(it.disc)}" aria-label="Disc number"><button class="btn hot" data-a="disc">Save</button></div>`;
  if(it.type==="code")body=`<p class="fk">Code not certain</p><h3 class="fbig">${esc(it.code)}?</h3>
    <p>Check the code for this song at the box:</p>${songsTxt([it.song])}
    <div class="frow"><input class="fval" maxlength="12" value="${esc(it.code)}" aria-label="Selection code" autocapitalize="characters"><button class="btn hot" data-a="code">Save</button></div>`;
  $("fixStep").innerHTML=`<p class="fpos">${todo.length} to go</p>${body}<button class="btn" data-a="skip">Skip for now</button>`;
  $("fixStep").dataset.k=fixKey(it);
}
$("fix").addEventListener("click",e=>{
  if(e.target.id==="fixAgain"){fixSkipped=new Set();renderFix();return}
  if(e.target.id==="fixBack"){showCatalog();render();return}
  const a=e.target.dataset.a;if(!a)return;
  const it=issues(curBar()).find(x=>fixKey(x)===$("fixStep").dataset.k);if(!it)return;
  const id=barId,val=$("fixStep").querySelector(".fval")?.value.trim();
  if(a==="skip"){fixSkipped.add(fixKey(it));renderFix();return}
  if(a==="nodisc")mutate(st=>{const b=st.bars.find(x=>x.id===id);if(b)b.skipDiscs=[...new Set([...(b.skipDiscs||[]),it.disc])]});
  if(a==="disc"){const disc=pad(val);if(!val||disc==="00")return;
    mutate(st=>{const b=st.bars.find(x=>x.id===id);if(!b)return;const c=b.cards.find(x=>x.id===it.cid);if(!c)return;
      b.cards=b.cards.filter(x=>x===c||x.id!==disc);c.disc=disc;c.discSure=true;c.id=disc;for(const s of c.songs||[]){if(s.track){s.code=disc+pad(s.track);s.codeSure=true}}});}
  if(a==="code"){const code=String(val||"").toUpperCase().replace(/\s+/g,"");if(!code)return;
    mutate(st=>{const b=st.bars.find(x=>x.id===id);const c=b?.cards.find(x=>x.id===it.cid);const s=c?.songs.find(x=>x.code===it.code&&x.title===it.song.title);if(s){s.code=code;s.codeSure=true}});}
});
$("fix").addEventListener("change",e=>{
  if(!e.target.classList.contains("fin"))return;
  const fs=[...e.target.files];e.target.value="";if(fs.length&&barId)addFiles(fs);
});

/* ---------- settings ---------- */
function openSettings(){$("aikey").value=ls.get("jukebox.aikey","");syncNote();$("settings").hidden=false}
$("openSettings").onclick=openSettings;$("openSettings2").onclick=openSettings;
$("copySync").onclick=async e=>{try{await navigator.clipboard.writeText(binId);e.target.textContent="Copied"}catch{e.target.textContent=binId}};
$("scancel").onclick=()=>{$("settings").hidden=true};
$("sform").addEventListener("submit",e=>{e.preventDefault();ls.set("jukebox.aikey",$("aikey").value.trim());$("settings").hidden=true;$("needKey").hidden=!!aiKey()});

/* ---------- boot ---------- */
render();load();
if("serviceWorker" in navigator)addEventListener("load",()=>navigator.serviceWorker.register("sw.js",{updateViaCache:"none"}).then(r=>r.update()).catch(()=>{}));
document.addEventListener("visibilitychange",()=>{if(!document.hidden)load()});
}
