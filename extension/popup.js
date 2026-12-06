const $=id=>document.getElementById(id);
let campaigns=[];
let selected=new Set();
let currentUser=null;

function setRunMessage(message,error=false){
 const el=$("runStatus");
 if(el){el.textContent=message;el.style.color=error?"#fca5a5":"#a995bd";}
}

async function render(){
 const d=await chrome.storage.local.get(["twitchUser","dropCampaigns","dropScanMeta","dropQueue","dropRunState","dropProgress"]);
 currentUser=d.twitchUser||null;
 campaigns=Array.isArray(d.dropCampaigns)?d.dropCampaigns:[];
 selected=new Set(Array.isArray(d.dropQueue)?d.dropQueue:[]);
 if($("campaignMetric"))$("campaignMetric").textContent=campaigns.length;
 if($("queueMetric"))$("queueMetric").textContent=selected.size;
 if($("queueSummary"))$("queueSummary").textContent=selected.size?("Выбрано: "+selected.size):"Выбери кампании";
 const progressItems=Array.isArray(d.dropProgress?.items)?d.dropProgress.items:[];
 const progress=progressItems[0];
 if($("progressTitle"))$("progressTitle").textContent=progress?.title||"Прогресс просмотра";
 if($("progressPercent"))$("progressPercent").textContent=progress?progress.percent+"%":"—";
 if($("progressFill"))$("progressFill").style.width=progress?progress.percent+"%":"0%";
 if($("progressRemaining"))$("progressRemaining").textContent=progress
  ?(progress.remainingPercent===0?"Награда готова к получению":("Осталось примерно "+progress.remainingPercent+"% просмотра"))
  :"Осталось: нет данных";
 if($("progressUpdated"))$("progressUpdated").textContent=d.dropProgress?.scannedAt
  ?"Последняя проверка: "+new Date(d.dropProgress.scannedAt).toLocaleTimeString()
  :"Открой Twitch → Drops → Инвентарь для чтения прогресса.";
 $("account").textContent=currentUser?currentUser.display_name||currentUser.login||"Подключён":"Не подключён";
 $("status").textContent=currentUser?"ПОДКЛЮЧЁН":"НЕ ПОДКЛЮЧЁН";
 $("status").style.color=currentUser?"#6ee7b7":"#fca5a5";
 $("connect").hidden=!!currentUser;
 $("disconnect").hidden=!currentUser;
 $("scanInfo").textContent=d.dropScanMeta?.scannedAt
  ?`Найдено: ${campaigns.length} · ${new Date(d.dropScanMeta.scannedAt).toLocaleTimeString()}`
  :"Открой «Все кампании» на Twitch";
 $("campaignList").replaceChildren();
 if(!campaigns.length){
  const empty=document.createElement("div");
  empty.className="empty";
  empty.innerHTML='<div class="orb">✦</div><p>Пока нет считанных кампаний. Открой Twitch → Drops → Все кампании и нажми «Обновить».</p><button id="openDropsInline">Открыть кампании Twitch</button>';
  $("campaignList").append(empty);
  $("openDropsInline").addEventListener("click",()=>openDrops().catch(e=>setRunMessage("Не удалось открыть Twitch: "+e.message,true)));
 }
 campaigns.forEach(c=>{
  const card=document.createElement("label");card.className="campaign";
  const cb=document.createElement("input");cb.type="checkbox";cb.checked=selected.has(c.title);
  cb.addEventListener("change",async()=>{
   if(cb.checked)selected.add(c.title);else selected.delete(c.title);
   await saveQueue();
  });
  if(c.image){
   const img=document.createElement("img");img.src=c.image;img.alt="";img.referrerPolicy="no-referrer";card.append(img);
  }
  const body=document.createElement("span");body.className="campaignBody";
  const title=document.createElement("strong");title.textContent=c.title||"Кампания Twitch Drops";
  const sub=document.createElement("span");sub.textContent=[c.publisher,c.dates].filter(Boolean).join(" · ");
  body.append(title,sub);card.append(cb,body);$("campaignList").append(card);
 });
 const running=!!d.dropRunState?.active;
 $("start").disabled=!currentUser||selected.size===0||running;
 $("start").title=!currentUser?"Сначала подключи Twitch":selected.size===0?"Отметь хотя бы одну кампанию":"Начать очередь";
 if(running){
  setRunMessage(`Очередь сохранена: ${d.dropRunState.count||selected.size} кампаний. Автоматический просмотр эфиров пока не реализован.`);
 }else if(!currentUser){
  setRunMessage("Сначала подключи аккаунт Twitch.");
 }else if(!campaigns.length){
  setRunMessage("Сначала открой кампании Twitch и нажми «Обновить».");
 }else if(selected.size===0){
  setRunMessage("Отметь галочкой хотя бы одну кампанию.");
 }else{
  setRunMessage("Готово к запуску очереди: выбрано кампаний — "+selected.size+".");
 }
 $("stop").hidden=!running;
 $("start").hidden=running;
}

async function saveQueue(){
 await chrome.storage.local.set({dropQueue:[...selected]});
 await render();
}

async function openDrops(){
 const tabs=await chrome.tabs.query({url:"https://www.twitch.tv/drops/*"});
 if(tabs.length)await chrome.tabs.update(tabs[0].id,{active:true});
 else await chrome.tabs.create({url:"https://www.twitch.tv/drops/campaigns"});
}

async function refreshCampaigns(){
 $("refresh").disabled=true;$("refresh").textContent="Сканирую…";
 try{
  const tabs=await chrome.tabs.query({url:"https://www.twitch.tv/drops/*"});
  if(!tabs.length){
   await openDrops();
   $("scanInfo").textContent="Страница открыта. Дождись загрузки кампаний и нажми «Обновить» ещё раз.";
  }else{
   const tab=tabs.find(t=>t.url?.includes("/drops/campaigns"))||tabs[0];
   try{
    const response=await chrome.tabs.sendMessage(tab.id,{type:"TDA_SCAN"});
    await new Promise(resolve=>setTimeout(resolve,350));
    if(response?.ok)setRunMessage("Сканирование завершено. Найдено кампаний: "+response.count+".");
    else setRunMessage("Twitch не ответил на сканирование. Обнови страницу Twitch.",true);
   }catch(error){
    setRunMessage("Не удалось связаться со страницей Twitch. Обнови её и повтори сканирование.",true);
   }
  }
  await render();
 }catch(error){
  setRunMessage("Ошибка сканирования: "+error.message,true);
 }finally{
  $("refresh").disabled=false;$("refresh").textContent="Обновить";
 }
}

$("connect").addEventListener("click",async()=>{
 try{await chrome.tabs.create({url:chrome.runtime.getURL("auth.html")});window.close();}
 catch(error){setRunMessage("Не удалось открыть авторизацию: "+error.message,true);}
});
$("disconnect").addEventListener("click",async()=>{
 await chrome.storage.local.remove(["twitchUser","twitchTokens","authSession"]);
 await render();
});
$("refresh").addEventListener("click",refreshCampaigns);
$("scanProgress").addEventListener("click",async()=>{
 const button=$("scanProgress");
 button.disabled=true;button.textContent="…";
 try{
  const tabs=await chrome.tabs.query({url:"https://www.twitch.tv/drops/*"});
  const inventory=tabs.find(t=>t.url?.includes("/drops/inventory"));
  if(!inventory){
   await chrome.tabs.create({url:"https://www.twitch.tv/drops/inventory"});
   setRunMessage("Открыл инвентарь Twitch. Дождись загрузки страницы и нажми «Обновить» рядом с прогрессом.");
  }else{
   const response=await chrome.tabs.sendMessage(inventory.id,{type:"TDA_SCAN_PROGRESS"});
   await new Promise(resolve=>setTimeout(resolve,250));
   await render();
   setRunMessage(response?.ok
    ?"Проверка прогресса завершена. Найдено индикаторов: "+response.progress+"."
    :"Twitch не вернул данные прогресса.",!response?.ok);
  }
 }catch(error){setRunMessage("Не удалось прочитать прогресс: "+error.message,true);}
 finally{button.disabled=false;button.textContent="Обновить";}
});
$("inventoryTab").addEventListener("click",()=>{
 $("inventoryTab").classList.add("active");$("campaignTab").classList.remove("active");
 chrome.tabs.create({url:"https://www.twitch.tv/drops/inventory"});
});
$("campaignTab").addEventListener("click",()=>{
 $("campaignTab").classList.add("active");$("inventoryTab").classList.remove("active");
 render().catch(e=>setRunMessage(e.message,true));
});

$("start").addEventListener("click",async()=>{
 const button=$("start");
 if(button.disabled)return;
 button.disabled=true;
 setRunMessage("Запускаю очередь кампаний…");
 try{
  const data=await chrome.storage.local.get(["twitchUser","dropCampaigns","dropQueue"]);
  const user=data.twitchUser;
  const queue=(Array.isArray(data.dropCampaigns)?data.dropCampaigns:[])
   .filter(c=>Array.isArray(data.dropQueue)&&data.dropQueue.includes(c.title))
   .map(c=>c.title);
  if(!user){
   setRunMessage("Аккаунт Twitch не подключён. Нажми «Подключить».",true);
   return;
  }
  if(!queue.length){
   setRunMessage("Нет выбранных кампаний. Отметь кампании галочками.",true);
   return;
  }
  await chrome.storage.local.set({
   dropQueue:queue,
   dropRunState:{active:true,index:0,count:queue.length,startedAt:Date.now()}
  });
  await openDrops();
  setRunMessage("Очередь из "+queue.length+" кампаний сохранена. Страница Twitch открыта. Автоматический просмотр эфиров и получение прогресса пока не реализованы.");
  await render();
 }catch(error){
  setRunMessage("Не удалось запустить очередь: "+error.message,true);
  button.disabled=false;
 }
});

$("stop").addEventListener("click",async()=>{
 try{
  await chrome.storage.local.set({dropRunState:{active:false,stoppedAt:Date.now()}});
  await render();
 }catch(error){setRunMessage("Не удалось остановить очередь: "+error.message,true);}
});

chrome.storage.onChanged.addListener((changes,area)=>{
 if(area==="local"&&(changes.dropCampaigns||changes.dropScanMeta||changes.twitchUser||changes.dropQueue||changes.dropRunState||changes.dropProgress)){
  render().catch(error=>setRunMessage("Ошибка интерфейса: "+error.message,true));
 }
});
render().catch(error=>setRunMessage("Не удалось загрузить расширение: "+error.message,true));
