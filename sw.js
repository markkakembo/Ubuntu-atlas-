// Production builds inject a content digest and the exact set of flag paths.
const version = 'development'
const flags = []
const prefix='ubuntu-atlas:'+self.registration.scope+':'
const cacheName=prefix+version
const shell=['./','index.html','quality.html','quality.js','coverage.js','shell.css','atlas.css','atlas.js','logic.js','manifest.webmanifest',
  'icon.svg','icon-192.png','icon-512.png','data/meta.json','data/series.json',
  'data/sources.json','data/outlines.json','data/landmarks.json',...flags]
const urls=new Set(shell.map(path=>new URL(path,self.registration.scope).href))
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(shell.map(path=>new Request(path,{cache:'reload'})))))
})
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for (const key of await caches.keys()) if (key.startsWith(prefix) && key!==cacheName) await caches.delete(key)
    await self.clients.claim()
  })())
})
self.addEventListener('fetch',event=>{
  const req=event.request
  const url=new URL(req.url)
  // The map is never cached, so its files must all come from the same, current release.
  if (new URL(req.referrer||url).pathname.endsWith('/hex-map.html') && req.mode!=='navigate') return
  if (req.mode==='navigate') url.search=''
  if(req.method!=='GET'||!urls.has(url.href)) return
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName)
    if(version==='development') {
      try {
        const res=await fetch(req)
        if(res.ok) await cache.put(url.href,res.clone())
        return res
      } catch {}
    }
    return await cache.match(url.href) || fetch(req)
  })())
})
