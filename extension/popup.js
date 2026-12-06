const $=id=>document.getElementById(id);
let campaigns=[];
let selected=new Set();
async function render(){
 const d=await chrome.storage.local.get(["twitchUser","dropCampaigns","dropScanMeta","dropQueue"]);
 const user=d.twitchUser; campaigns=Array.isArray(d.dropCampaigns)?d.dropCampaigns:[];
 selected=new Set(Array.isArray(d.dropQueue)?d.dropQueue:[]);
 $("account").textContent=user?user.display_name||user.login:"Не подключён";
 $("status").textContent=user?"ПОДКЛЮЧЁН":"НЕ ПОДКЛЮЧЁН";$("status").style.color=user?"#6ee7b7":"#fca5a5";
 $("connect").hidden=!!user;$("disconnect").hidden=!user;
 $("scanInfo").textContent=d.dropScanMeta?.scannedAt?`Найдено: ${campaigns.length} · ${new Date(d.dropScanMeta.scannedAt).toLocaleTimeString()}`:"Открой «Все кампании» на Twitch";
 $("campaignList").replaceChildren();
 if(!campaigns.length){
  const empty=document.createElement("div");empty.className="empty";empty.innerHTML='<div class="orb">✦</div><p>Пока нет считанных кампаний. Открой Twitch → Drops → Все кампании и нажми «Обновить».</p><button id="openDropsInline">Открыть кампании Twitch</button>';
  $("campaignList").append(empty);$("openDropsInline").addEventListener("click",openDrops);
 }
 campaigns.forEach((c,i)=>{
  const card=document.createElement("label");card.className="campaign";
  const cb=document.createElement("input");cb.type="checkbox";cb.checked=selected.has(c.title);cb.addEventListener("change",()=>{cb.checked?selected.add(c.title):selected.delete(c.title);saveQueue();});
  if(c.image){const img=document.createElement("img");img.src=c.image;img.alt="";img.referrerPolicy="no-referrer";card.append(img);}
  const body=document.createElement("span");body.className="campaignBody";
  const title=document.createElement("strong");title.textContent=c.title||"Кампания Twitch Drops";
  const sub=document.createElement("span");sub.textContent=[c.publisher,c.dates].filter(Boolean).join(" · ");
  body.append(title,sub);card.append(cb,body);$("campaignList").append(card);
 });
 $("start").disabled=!user||selected.size===0;
 const run=d.dropRunState;
 $("runStatus").textContent=run?.active?`Очередь запущена: ${run.count} кампаний. Открой Twitch и выбери подходящий эфир с Drops Enabled.`:"Отмечено кампаний: "+selected.size;
 $("stop").hidden=!run?.active;$("start").hidden=!!run?.active;
}
async function saveQueue(){await chrome.storage.local.set({dropQueue:[...selected]});$("start").disabled=selected.size===0;await render();}
async function openDrops(){const tabs=await chrome.tabs.query({url:"https://www.twitch.tv/drops/*"});if(tabs.length)await chrome.tabs.update(tabs[0].id,{active:true});else await chrome.tabs.create({url:"https://www.twitch.tv/drops/campaigns"});}
async function refreshCampaigns(){
 $("refresh").disabled=true;$("refresh").textContent="Сканирую…";
 try{const tabs=await chrome.tabs.query({url:"https://www.twitch.tv/drops/*"});
 if(!tabs.length){await openDrops();$("scanInfo").textContent="Открой вкладку кампаний и нажми «Обновить» снова.";}
 else{const tab=tabs.find(t=>t.url?.includes("/drops/campaigns"))||tabs[0];try{await chrome.tabs.sendMessage(tab.id,{type:"TDA_SCAN"});await new Promise(r=>setTimeout(r,500));}catch(e){$("scanInfo").textContent="Обнови страницу Twitch и повтори сканирование.";}}
 await render();}finally{$("refresh").disabled=false;$("refresh").textContent="Обновить";}
}
$("connect").addEventListener("click",async()=>{await chrome.tabs.create({url:chrome.runtime.getURL("auth.html")});window.close();});
$("disconnect").addEventListener("click",async()=>{await chrome.storage.local.remove(["twitchUser","twitchTokens","authSession"]);await render();});
$("refresh").addEventListener("click",refreshCampaigns);
$("inventoryTab").addEventListener("click",()=>chrome.tabs.create({url:"https://www.twitch.tv/drops/inventory"}));
$("campaignTab").addEventListener("click",render);
$("start").addEventListener("click",async()=>{
 const queue=campaigns.filter(c=>selected.has(c.title)).map(c=>c.title);if(!queue.length)return;
 await chrome.storage.local.set({dropQueue:queue,dropRunState:{active:true,index:0,count:queue.length,startedAt:Date.now()}});
 await openDrops();await render();
});
$("stop").addEventListener("click",async()=>{await chrome.storage.local.set({dropRunState:{active:false,stoppedAt:Date.now()}});await render();});
chrome.storage.onChanged.addListener((c,a)=>{if(a==="local"&&(c.dropCampaigns||c.dropScanMeta||c.twitchUser||c.dropQueue||c.dropRunState))render();});
render();