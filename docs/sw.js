const CACHE='jarvis-phone-46-3-download';
const SHELL=['./','./index.html','./app.js','./crypto.js','./delivery.js','./manifest.webmanifest','./icon-192.png','./icon-512.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('jarvis-phone-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{const url=new URL(event.request.url);if(event.request.method!=='GET'||url.origin!==self.location.origin||!url.pathname.startsWith(new URL(self.registration.scope).pathname)||url.pathname.includes('/api/')||url.pathname.includes('/v1/'))return;
  const downloadPath=new URL('download/',self.registration.scope).pathname;
  if(url.pathname===downloadPath.slice(0,-1)||url.pathname.startsWith(downloadPath))return;
  const file=url.pathname.split('/').pop();if(event.request.mode==='navigate'){event.respondWith(fetch(event.request).then(response=>{if(response.ok)caches.open(CACHE).then(cache=>cache.put('./index.html',response.clone()));return response}).catch(()=>caches.match('./index.html')));return}
  if(!['app.js','crypto.js','delivery.js','manifest.webmanifest','icon-192.png','icon-512.png'].includes(file))return;
  event.respondWith(fetch(event.request).then(response=>{if(response.ok)caches.open(CACHE).then(cache=>cache.put(event.request,response.clone()));return response}).catch(()=>caches.match(event.request)));
});
