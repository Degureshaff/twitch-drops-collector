(() => {
  if (window.__tdaDropsScanner) return;
  window.__tdaDropsScanner = true;
  const clean = value => (value || "").replace(/\\s+/g, " ").trim();
  const datePattern = /(\\d{1,2}\\s+[а-яё]{3,}|[A-Z][a-z]{2},?\\s+\\d{1,2}|\\d{1,2}\\s+[A-Z][a-z]{2})/i;
  const excluded = /^(drops и награды|инвентарь|все кампании|значок за посты в соцсетях|доступные кампании|доступные кампании drops)$/i;

  function scan() {
    const nodes = [...document.querySelectorAll('[aria-expanded], [role="button"], button')];
    const found = new Map();
    for (const node of nodes) {
      const text = clean(node.innerText || node.textContent);
      if (!text || text.length < 12 || text.length > 900 || !datePattern.test(text)) continue;
      let card = node;
      for (let i=0; i<5 && card.parentElement; i++) {
        const parent = card.parentElement;
        const t = clean(parent.innerText || parent.textContent);
        if (t.length > 900 || !datePattern.test(t)) break;
        card = parent;
        if (card.querySelector("img") && t.length > 20) break;
      }
      const full = clean(card.innerText || card.textContent);
      if (!full || full.length > 900) continue;
      const lines = (card.innerText || card.textContent).split(/\\n+/).map(clean).filter(Boolean);
      const title = lines.find(line => !datePattern.test(line) && !excluded.test(line) && line.length > 2 && line.length < 100);
      if (!title) continue;
      const img = card.querySelector("img");
      const dates = lines.find(line => datePattern.test(line)) || "";
      const publisher = lines.find(line => line !== title && line !== dates && !excluded.test(line) && line.length < 80) || "";
      const image = img?.currentSrc || img?.src || "";
      const key = title.toLocaleLowerCase();
      const item = {title, publisher, dates, image, source:"twitch-page"};
      if (!found.has(key) || (image && !found.get(key).image)) found.set(key,item);
    }
    const campaigns = [...found.values()];
    chrome.storage.local.set({
      dropCampaigns: campaigns,
      dropScanMeta: {scannedAt: Date.now(), url: location.href, count: campaigns.length}
    });
    return campaigns.length;
  }
  let timer;
  const schedule = () => { clearTimeout(timer); timer=setTimeout(scan,500); };
  new MutationObserver(schedule).observe(document.documentElement,{childList:true,subtree:true,characterData:true});
  chrome.runtime.onMessage.addListener((message,_sender,sendResponse)=>{
    if(message?.type==="TDA_SCAN"){const count=scan();sendResponse({ok:true,count});}
    return true;
  });
  setTimeout(scan,1200);
})();