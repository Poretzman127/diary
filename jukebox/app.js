{
const GENRES=["Rock","Rap","Pop","Disco & Funk","Country & Folk","Foreign"];
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const pad=n=>String(n??"").replace(/\D/g,"").padStart(2,"0").slice(-2);
const sortKey=a=>String(a).replace(/^the\s+/i,"").toLowerCase();
const group=(arr,k)=>arr.reduce((m,r)=>((m[r[k]]??=[]).push(r),m),{});
const ls={get(k,d){try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch{return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch{}}};
const slug=s=>String(s).toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g,"").trim().replace(/[\s_]+/g,"-").replace(/-+/g,"-")||"bar";
const status=t=>{$("status").textContent=t||""};

// Shared catalog comes from data.json in the repo; Claude updates it.
// Bars you create and your stars stay on this device.
let remote=[],barId=ls.get("jukebox.bar",""),modalMode="new",photos=[];
const localBars=()=>ls.get("jukebox.localBars",[]);
const allBars=()=>{
  const m=new Map(remote.map(b=>[b.id,{id:b.id,name:String(b.name||b.id),cards:Array.isArray(b.cards)?b.cards:[]}]));
  for(const b of localBars())if(!m.has(b.id))m.set(b.id,{id:b.id,name:b.name,cards:[],local:true});
  const names=ls.get("jukebox.names",{});
  for(const [id,n] of Object.entries(names))if(m.has(id))m.get(id).name=n;
  return [...m.values()].sort((a,b)=>a.name.localeCompare(b.name));
};
const curBar=()=>allBars().find(b=>b.id===barId);
const favSet=()=>new Set(ls.get("jukebox.favs."+barId,[]));

async function load(){
  status("Loading…");
  try{
    const r=await fetch("data.json?t="+Date.now(),{cache:"no-store"});
    if(!r.ok)throw new Error(r.status);
    const d=await r.json();
    remote=Array.isArray(d?.bars)?d.bars:[];
    ls.set("jukebox.cache",remote);
    status("");
  }catch{
    remote=ls.get("jukebox.cache",[]);
    status(remote.length?"Offline — showing the last saved catalog.":"Couldn't load the catalog. Check your connection and tap Refresh.");
  }
  const bars=allBars();
  if(!bars.some(b=>b.id===barId))barId=bars[0]?.id||"";
  fillBars();render();
}

/* ---------- catalog ---------- */
function songs(){
  const out=[],b=curBar();
  for(const d of b?.cards||[])
    for(const s of d.songs||[])out.push({key:(String(s.title)+"|"+String(s.artist||"")).toLowerCase().replace(/\s+/g," ").trim(),code:d.disc?pad(d.disc)+pad(s.track):"??"+pad(s.track),sure:!!d.disc&&d.discSure!==false,title:String(s.title??""),artist:String(s.artist||"Unknown"),genre:GENRES.includes(s.genre)?s.genre:String(s.genre||"Other"),sub:String(s.sub||"Other")});
  return out;
}
const hl=(t,term)=>{t=String(t??"");const e=esc(t);if(!term)return e;const i=t.toLowerCase().indexOf(term);if(i<0)return e;return esc(t.slice(0,i))+"<mark>"+esc(t.slice(i,i+term.length))+"</mark>"+esc(t.slice(i+term.length))};
let dupMap={};
const row=(r,term,by)=>{const on=favSet().has(r.key),d=dupMap[r.key];const others=d?d.filter(c=>c!==r.code):[];const tag=d&&d.length>1?` <span class="dup">${d.length}× · also ${esc(others.join(", "))}</span>`:"";return `<div class="song${tag?" isdup":""}"><span class="code${r.sure?"":" maybe"}" title="${r.sure?"":"Disc number worked out, not fully visible"}">${esc(r.code)}</span><span class="t">${hl(r.title,term)}${by?` <span class="by">· ${esc(r.artist)}</span>`:""}${tag}</span><button class="star" data-k="${esc(r.key)}" aria-pressed="${on}" aria-label="${on?"Remove from":"Add to"} favorites">${on?"★":"☆"}</button></div>`};
function gaps(nums){const out=[];for(let i=0;i<nums.length-1;i++){const a=nums[i]+1,b=nums[i+1]-1;if(b>=a)out.push(a===b?pad(a):pad(a)+"–"+pad(b))}return out}
function renderExtras(all,term){
  const fs=favSet(),favs=all.filter(r=>fs.has(r.key)).sort((a,b)=>a.code.localeCompare(b.code));
  $("favs").innerHTML=favs.length&&!term?`<details class="fav" open><summary><h2>★ Favorites</h2><span class="n">${favs.length}</span></summary>${favs.map(r=>row(r,"",true)).join("")}</details>`:"";
  if(!all.length||term){$("check").innerHTML="";return}
  const cards=curBar()?.cards||[];
  const nums=[...new Set(cards.map(c=>parseInt(c.disc,10)).filter(n=>n>0))].sort((a,b)=>a-b);
  const miss=gaps(nums),unsure=cards.filter(c=>!c.disc||c.discSure===false).map(c=>c.disc||"??");
  const dupes=Object.values(group(all,"key")).filter(g=>g.length>1);
  const parts=[];
  if(nums.length)parts.push(`<p>Scanned discs ${pad(nums[0])}–${pad(nums.at(-1))}. ${miss.length?`Missing: <b>${miss.join(", ")}</b>`:"No gaps in between."}</p>`);
  if(unsure.length)parts.push(`<p>Disc number needs a check: <b>${unsure.map(esc).join(", ")}</b></p>`);
  parts.push(dupes.length?`<p>Duplicates:</p>${dupes.map(g=>`<p style="margin:0 0 6px 10px">${esc(g[0].title)} · ${esc(g[0].artist)} — <b>${g.map(r=>esc(r.code)).join(", ")}</b></p>`).join("")}`:"<p>No duplicate songs.</p>");
  const flags=miss.length+unsure.length+dupes.length;
  $("check").innerHTML=`<details class="chk"><summary>Checkup${flags?` · ${flags} to look at`:" · all clear"}</summary>${parts.join("")}</details>`;
}
function render(){
  const all=songs(),term=$("q").value.trim().toLowerCase(),b=curBar();
  dupMap={};for(const r of all)(dupMap[r.key]??=[]).push(r.code);
  renderExtras(all,term);
  const rows=term?all.filter(r=>(r.title+" "+r.artist+" "+r.code+" "+r.sub).toLowerCase().includes(term)):all;
  $("stats").textContent=!b?"":term?`${rows.length} of ${all.length} songs match`:`${all.length} songs · ${new Set(all.map(r=>r.artist)).size} artists · ${b.cards.length} card${b.cards.length===1?"":"s"}`;
  if(!all.length){$("list").innerHTML=b?`<p class="empty" style="margin:16px 0">No songs yet for ${esc(b.name)}. Tap <b>Add photos</b>, shoot the cards, and send them to Claude.</p>`:'<p class="empty" style="margin:16px 0">Pick a bar or create one.</p>';return}
  const byG=group(rows,"genre");
  const gList=[...GENRES,...Object.keys(byG).filter(g=>!GENRES.includes(g)).sort()];
  $("list").innerHTML=gList.filter(g=>!term||byG[g]).map(g=>{
    const gr=byG[g]||[],subs=group(gr,"sub");
    const inner=Object.keys(subs).sort().map(s=>{
      const bands=group(subs[s],"artist");
      return `<details class="s"${term?" open":""}><summary><h3>${esc(s)}</h3><span class="n">${subs[s].length}</span></summary>`+
      Object.keys(bands).sort((a,b)=>sortKey(a).localeCompare(sortKey(b))).map(bn=>`<div class="band"><b>${hl(bn,term)}</b>`+
        bands[bn].sort((x,y)=>x.code.localeCompare(y.code)).map(r=>row(r,term)).join("")+`</div>`).join("")+`</details>`;
    }).join("");
    return `<details class="g"${term?" open":""}><summary><h2>${esc(g)}</h2><span class="n">${gr.length}</span></summary>${inner||'<p class="empty">Nothing yet</p>'}</details>`;
  }).join("")||'<p class="empty">No matches.</p>';
}
$("q").addEventListener("input",render);
$("openAll").onclick=()=>$("list").querySelectorAll("details").forEach(d=>d.open=true);
$("closeAll").onclick=()=>$("list").querySelectorAll("details").forEach(d=>d.open=false);
$("refresh").onclick=load;
$("catalog").addEventListener("click",e=>{
  const b=e.target.closest(".star");if(!b||!barId)return;
  const s=favSet(),k=b.dataset.k;s.has(k)?s.delete(k):s.add(k);
  ls.set("jukebox.favs."+barId,[...s]);render();
});

/* ---------- export ---------- */
function exportText(){
  const all=songs(),b=curBar(),fs=favSet();
  const L=[`${b?.name||"Jukebox"} jukebox`,`${all.length} songs`,""];
  const byG=group(all,"genre");
  for(const g of [...GENRES,...Object.keys(byG).filter(g=>!GENRES.includes(g))]){
    if(!byG[g])continue;L.push(g.toUpperCase());
    const subs=group(byG[g],"sub");
    for(const s of Object.keys(subs).sort()){L.push("  "+s);
      const bands=group(subs[s],"artist");
      for(const a of Object.keys(bands).sort((x,y)=>sortKey(x).localeCompare(sortKey(y)))){L.push("    "+a);
        for(const r of bands[a].sort((x,y)=>x.code.localeCompare(y.code)))L.push(`      ${r.code}  ${r.title}${fs.has(r.key)?"  ★":""}${r.sure?"":"  (disc not certain)"}`)}}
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
function fillBars(){
  const bars=allBars();
  $("bar").innerHTML=(bars.length?"":'<option value="">No bars yet</option>')+bars.map(b=>`<option value="${esc(b.id)}">${esc(b.name)}</option>`).join("")+
    (barId?'<option value="__rename">✎ Rename this bar</option>':"")+'<option value="__new">＋ Create new bar</option>';
  $("bar").value=barId||"";
  $("upTitle").textContent="Add photos · "+(curBar()?.name||"");
}
function chooseBar(id){barId=id;ls.set("jukebox.bar",id);$("q").value="";fillBars();render()}
$("bar").addEventListener("change",e=>{
  const v=e.target.value;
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
  if(modalMode==="new"){
    const taken=new Set(allBars().map(b=>b.id));let id=slug(name),i=2;while(taken.has(id))id=slug(name)+"-"+i++;
    ls.set("jukebox.localBars",[...localBars(),{id,name}]);
    $("modal").hidden=true;chooseBar(id);showUpload();
  }else{
    const n=ls.get("jukebox.names",{});n[barId]=name;ls.set("jukebox.names",n);
    const lb=localBars().map(b=>b.id===barId?{...b,name}:b);ls.set("jukebox.localBars",lb);
    $("modal").hidden=true;fillBars();render();
  }
});

/* ---------- photos ---------- */
function showUpload(){if(!barId){openModal("new");return}$("catalog").hidden=true;$("upload").hidden=false;scrollTo(0,0)}
function showCatalog(){$("upload").hidden=true;$("catalog").hidden=false;scrollTo(0,0)}
$("addPhotos").onclick=showUpload;$("back").onclick=showCatalog;
function drawThumbs(){
  $("thumbs").innerHTML=photos.map((p,i)=>`<div><img src="${p.url}" alt="Photo ${i+1}"><button data-i="${i}" aria-label="Remove photo ${i+1}">×</button></div>`).join("");
  $("sendRow").hidden=!photos.length;
  $("sendNote").textContent=photos.length?`${photos.length} photo${photos.length>1?"s":""} ready`:"";
}
$("thumbs").addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;const [p]=photos.splice(+b.dataset.i,1);URL.revokeObjectURL(p.url);drawThumbs()});
for(const id of ["cam","roll"])$(id).addEventListener("change",e=>{
  for(const f of e.target.files)photos.push({f,url:URL.createObjectURL(f)});
  e.target.value="";drawThumbs();
});
$("clear").onclick=()=>{photos.forEach(p=>URL.revokeObjectURL(p.url));photos=[];drawThumbs()};
$("send").onclick=async()=>{
  const b=curBar();if(!photos.length||!b)return;
  const n=b.name.replace(/[^\w-]+/g,"_");
  const files=photos.map((p,i)=>new File([p.f],`${n}_${String(i+1).padStart(2,"0")}.${(p.f.type.split("/")[1]||"jpg").replace("jpeg","jpg")}`,{type:p.f.type||"image/jpeg"}));
  const text=`Jukebox photos for "${b.name}" (bar id: ${b.id}). Add these cards to the catalog.`;
  try{
    if(navigator.canShare?.({files})){await navigator.share({files,text});$("sendNote").textContent="Sent. Claude will add them and you'll see them after Refresh.";return}
  }catch(e){if(e?.name==="AbortError")return}
  try{await navigator.clipboard.writeText(text)}catch{}
  $("sendNote").textContent="Sharing isn't supported in this browser. Attach the photos in your Claude chat; the bar name is copied.";
};

/* ---------- boot ---------- */
render();load();
if("serviceWorker" in navigator)addEventListener("load",()=>navigator.serviceWorker.register("sw.js").catch(()=>{}));
}
