const $=id=>document.getElementById(id);
let campaigns=[];
const normalize=s=>(s||"").replace(/\\s+/g," ").trim();
async function render(){
  const data=await chrome.storage.local.get(["twitchUser","dropCampaigns","dropScanMeta"]);
  const user=data.twitchUser;
  campaigns=Array.isArray(data.dropCampaigns)?data.dropCampaigns:[];
  $("account").textContent=user?user.display_name||user.login:"Не подключён";
  $("status").textContent=user?"ПОДКЛЮЧЁН":"НЕ ПОДКЛЮЧЁН";
  $("status").style.color=user?"#6ee7b7":"#fca5a5";
  $("connect").hidden=!!user;$("disconnect").hidden=!user;
  const meta=data.dropScanMeta;
  $("scanInfo").textContent=meta?.scannedAt
    ? `Найдено: ${campaigns.length} · обновлено ${new Date(meta.scannedAt).toLocaleTimeString()}`
    :"Открой «Все кампании» на Twitch";
  if(!campaigns.length){
    $("campaignList").innerHTML='<div class="empty"><div class="orb">✦</div><p>Пока нет считанных кампаний. Открой Twitch → Drops и награды → Все кампании, затем нажми «Обновить».</p><button id="openDropsInline">Открыть кампании Twitch</button></div>';
    $("openDropsInline").addEventListener("click",openDrops);
    return;
  }
  $("campaignList").replaceChildren();
  campaigns.forEach(c=>{
    const card=document.createElement("article");card.className="campaign";
    if(c.image){const img=document.createElement("img");img.src=c.image;img.alt="";img.referrerPolicy="no-referrer";card.append(img);}
    const body=document.createElement("div");body.className="campaignBody";
    const title=document.createElement("strong");title.textContent=c.title||"Кампания Twitch Drops";
    const subtitle=document.createElement("span");subtitle.textContent=[c.publisher,c.dates].filter(Boolean).join(" · ");
    body.append(title,subtitle);card.append(body);$("campaignList").append(card);
  });
}
async function openDrops(){
  const tabs=await chrome.tabs.query({url:"https://www.twitch.tv/drops/*"});
  if(tabs.length) await chrome.tabs.update(tabs[0].id,{active:true});
  else await chrome.tabs.create({url:"https://www.twitch.tv/drops/campaigns"});
}
async function refreshCampaigns(){
  $("refresh").disabled=true;$("refresh").textContent="Сканирую…";
  try{
    const tabs=await chrome.tabs.query({url:"https://www.twitch.tv/drops/*"});
    if(!tabs.length){await openDrops();$("scanInfo").textContent="Открой вкладку «Все кампании» и нажми «Обновить» ещё раз.";}
    else{
      const tab=tabs.find(t=>t.url?.includes("/drops/campaigns"))||tabs[0];
      try{await chrome.tabs.sendMessage(tab.id,{type:"TDA_SCAN"});await new Promise(r=>setTimeout(r,700));}
      catch(e){$("scanInfo").textContent="Обнови страницу Twitch и повтори сканирование.";}
    }
    await render();
  }finally{$("refresh").disabled=false;$("refresh").textContent="Обновить";}
}
$("connect").addEventListener("click",async()=>{try{await chrome.tabs.create({url:chrome.runtime.getURL("auth.html")});window.close();}catch(e){$("status").textContent="Ошибка: "+e.message;}});
$("disconnect").addEventListener("click",async()=>{await chrome.storage.local.remove(["twitchUser","twitchTokens","authSession"]);await render();});
$("refresh").addEventListener("click",refreshCampaigns);
$("openDrops").addEventListener("click",openDrops);
$("inventoryTab").addEventListener("click",()=>chrome.tabs.create({url:"https://www.twitch.tv/drops/inventory"}));
$("campaignTab").addEventListener("click",render);
chrome.storage.onChanged.addListener((changes,area)=>{if(area==="local"&&(changes.dropCampaigns||changes.dropScanMeta||changes.twitchUser))render();});
render();