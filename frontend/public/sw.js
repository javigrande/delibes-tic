const ROOT = new URL(self.registration.scope).pathname;
self.addEventListener('install', event=>self.skipWaiting());
self.addEventListener('activate', event=>event.waitUntil(self.clients.claim()));
self.addEventListener('push', event=>{
 let info={title:'DELIBES TIC',body:'Tienes una nueva notificación',url:ROOT};
 try{if(event.data)info={...info,...event.data.json()};}catch{}
 const dest=new URL(info.url||ROOT,self.location.origin);
 if(dest.origin!==self.location.origin||!dest.pathname.startsWith(ROOT))dest.href=self.location.origin+ROOT;
 event.waitUntil(self.registration.showNotification(String(info.title).slice(0,100),{body:String(info.body).slice(0,220),icon:ROOT+'icon.svg',badge:ROOT+'icon.svg',tag:'delibes-tic',data:{url:dest.href}}));
});
self.addEventListener('notificationclick', event=>{
 event.notification.close();const target=event.notification.data?.url||self.location.origin+ROOT;
 event.waitUntil((async()=>{const clientsList=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const client of clientsList){if(client.url.startsWith(self.location.origin+ROOT)){await client.navigate(target);return client.focus();}}return self.clients.openWindow(target);})());
});
