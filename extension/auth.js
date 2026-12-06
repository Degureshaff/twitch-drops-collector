const cfg=globalThis.APP_CONFIG;
const $=id=>document.getElementById(id);
const formEncode=o=>new URLSearchParams(o).toString();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function start(){
  if(!cfg?.twitchClientId){$("title").textContent="Не настроен Client ID";return;}
  try{
    const saved=await chrome.storage.local.get(["twitchTokens","twitchUser"]);
    if(saved.twitchTokens?.access_token){
      const valid=await validate(saved.twitchTokens.access_token);
      if(valid){await finish(saved.twitchTokens);return;}
      if(saved.twitchTokens.refresh_token){
        const refreshed=await refreshToken(saved.twitchTokens.refresh_token);
        if(refreshed){await finish(refreshed);return;}
      }
    }
    const r=await fetch("https://id.twitch.tv/oauth2/device",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:formEncode({client_id:cfg.twitchClientId,scopes:""})});
    const d=await r.json();
    if(!r.ok)throw new Error(d.message||"Не удалось создать код авторизации");
    await chrome.storage.local.set({authSession:{device_code:d.device_code,interval:d.interval||5,expires_at:Date.now()+d.expires_in*1000}});
    $("title").textContent="Подтвердите вход в Twitch";
    $("message").textContent="Введите код на странице активации Twitch. Это отдельная вкладка: закрытие popup расширения не прервёт процесс.";
    $("code").textContent=d.user_code;
    $("open").hidden=false;
    $("open").onclick=()=>chrome.tabs.create({url:d.verification_uri});
    await poll(d);
  }catch(e){$("title").textContent="Ошибка авторизации";$("message").textContent=e.message;$("detail").textContent="Проверьте Client ID, подключение к интернету и настройки приложения Twitch Developer.";}
}
async function validate(token){
  try{const r=await fetch("https://id.twitch.tv/oauth2/validate",{headers:{Authorization:"OAuth "+token}});return r.ok;}catch{return false;}
}
async function refreshToken(refresh){
  try{
    const r=await fetch("https://id.twitch.tv/oauth2/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:formEncode({client_id:cfg.twitchClientId,grant_type:"refresh_token",refresh_token:refresh})});
    const data=await r.json();
    return r.ok&&data.access_token&&data.refresh_token?data:null;
  }catch{return null;}
}
async function poll(d){
  let interval=Math.max(5,d.interval||5);
  const end=Date.now()+d.expires_in*1000;
  while(Date.now()<end){
    await sleep(interval*1000);
    const r=await fetch("https://id.twitch.tv/oauth2/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:formEncode({client_id:cfg.twitchClientId,device_code:d.device_code,scopes:"",grant_type:"urn:ietf:params:oauth:grant-type:device_code"})});
    const t=await r.json();
    if(r.ok&&t.access_token){await finish(t);return;}
    const error=t.message||t.error;
    if(error==="authorization_pending")continue;
    if(error==="slow_down"){interval+=5;continue;}
    if(error==="expired_token")break;
    if(error==="access_denied")throw new Error("Вы отменили авторизацию.");
    throw new Error(t.message||error||"Ошибка получения токена");
  }
  throw new Error("Код истёк. Закройте эту вкладку и начните подключение заново.");
}
async function finish(tokens){
  const v=await fetch("https://id.twitch.tv/oauth2/validate",{headers:{Authorization:"OAuth "+tokens.access_token}});
  if(!v.ok)throw new Error("Twitch не подтвердил токен.");
  await v.json();
  const u=await fetch("https://api.twitch.tv/helix/users",{headers:{"Client-Id":cfg.twitchClientId,Authorization:"Bearer "+tokens.access_token}});
  const userData=await u.json();
  if(!u.ok||!userData.data?.[0])throw new Error("Не удалось получить профиль Twitch.");
  await chrome.storage.local.set({twitchTokens:{access_token:tokens.access_token,refresh_token:tokens.refresh_token||null,expires_at:Date.now()+(tokens.expires_in||0)*1000,scope:tokens.scope||[]},twitchUser:userData.data[0]});
  await chrome.storage.local.remove("authSession");
  $("title").textContent="Аккаунт подключён";
  $("message").textContent="Авторизация успешно сохранена в хранилище расширения. Теперь можно закрыть эту вкладку.";
  $("code").textContent="✓";
  $("open").hidden=true;
}
start();