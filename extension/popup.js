const $=id=>document.getElementById(id);
async function render(){
  const data=await chrome.storage.local.get(["twitchUser","authStatus"]);
  const user=data.twitchUser;
  $("account").textContent=user?user.display_name||user.login:"Не подключён";
  $("status").textContent=user?"ПОДКЛЮЧЁН":"НЕ ПОДКЛЮЧЁН";
  $("status").style.color=user?"#6ee7b7":"#fca5a5";
  $("connect").hidden=!!user;$("disconnect").hidden=!user;
  $("campaignText").textContent=user
    ?"Аккаунт подключён. Получение реального списка кампаний и прогресса ещё не реализовано."
    :"Сначала подключите аккаунт Twitch. Список кампаний пока не подключён к официальному источнику.";
}
$("connect").addEventListener("click",async()=>{
  $("connect").disabled=true;$("connect").textContent="Открываю авторизацию…";
  try{await chrome.tabs.create({url:chrome.runtime.getURL("auth.html")});window.close();}
  catch(e){$("connect").disabled=false;$("connect").textContent="Подключить Twitch";$("status").textContent="Ошибка: "+e.message;}
});
$("disconnect").addEventListener("click",async()=>{
  await chrome.storage.local.remove(["twitchUser","twitchTokens","authSession"]);
  await render();
});
$("refresh").addEventListener("click",render);
$("inventoryTab").addEventListener("click",()=>{chrome.tabs.create({url:"https://www.twitch.tv/drops/inventory"});});
render();