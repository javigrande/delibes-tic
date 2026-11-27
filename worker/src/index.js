import { sendPushNotification } from '@mmmike/web-push/send';

const allowedStatuses = ['pendiente','en_proceso','pendiente_material','derivada','resuelta','reabierta'];
const categories = {
 'Panel digital':['No se enciende','No muestra la imagen','No responde al tacto','No se escucha','No conecta con el ordenador','Otro problema'],
 'Ordenador':['No se enciende','Va muy lento','No puedo iniciar sesión','Pantalla negra','No funciona teclado o ratón','No se escucha','Otro problema'],
 'Portátil':['No se enciende','No carga','Pantalla negra','Va lento','No conecta al Wi-Fi','No se escucha','Otro problema'],
 'Tablet':['No se enciende','No carga','No conecta a Internet','No abre una aplicación','Pantalla rota','Otro problema'],
 'Impresora':['No imprime','Atasco de papel','Falta tóner o tinta','Imprime mal','No se conecta','Otro problema'],
 'Internet / Wi-Fi':['Sin conexión','Conexión lenta','Se corta la conexión','No conecta un dispositivo','Otro problema'],
 'Proyector':['No se enciende','No muestra imagen','Imagen borrosa','Problema de conexión','Otro problema'],
 'Sonido':['No se escucha','Micrófono no funciona','Altavoz averiado','Otro problema'],
 'Aplicaciones y cuentas':['No puedo iniciar sesión','Aplicación no abre','Permisos insuficientes','Error al usar el programa','Otro problema'],
 'Otro / No lo sé':['No funciona','Avería física','Otro problema']
};
const enc = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), b=>b.toString(16).padStart(2,'0')).join('');
const hash = async text => hex(await crypto.subtle.digest('SHA-256',enc.encode(text)));
const newId = prefix => prefix + crypto.randomUUID();
const randomSecret = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const inviteExpiry = 7*24*3600;
const MAX_SESSIONS_DAYS = 90;
const j = (value,status=200,headers={}) => new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json; charset=utf-8',...headers}});
const fail = (message,status=400) => j({error:message},status);
const bodyJson = async req => {if(Number(req.headers.get('content-length')||0)>3_000_000) throw new Error('Solicitud demasiado grande'); return req.json();};
const utc = seconds => new Date(Date.now()+seconds*1000).toISOString();
const toB64 = array => btoa(String.fromCharCode(...array));
const b64ToBytes = base64 => Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
async function pinHash(pin,salt){
 const key=await crypto.subtle.importKey('raw',enc.encode(pin),'PBKDF2',false,['deriveBits']);
 return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:b64ToBytes(salt),iterations:180000,hash:'SHA-256'},key,256));
}
async function createUser(env,{username,name,pin,role='teacher'}){
 username=String(username||'').trim().toLowerCase();name=String(name||'').trim();pin=String(pin||'');
 if(!/^[a-z0-9._-]{3,40}$/.test(username)||name.length<2||name.length>90||(role==='admin'&&!/^[0-9]{6,12}$/.test(pin))) throw new Error('Usuario o nombre inválidos; el administrador necesita un PIN de 6 a 12 cifras');
 const salt=role==='admin'?toB64(crypto.getRandomValues(new Uint8Array(16))):'';
 const id=newId('U-');
 await env.DB.prepare('INSERT INTO users(id,username,name,role,pin_hash,salt) VALUES(?,?,?,?,?,?)').bind(id,username,name,role,role==='admin'?await pinHash(pin,salt):'',salt).run();
 return {id,username,name,role};
}
async function auth(req,env){
 const token=(req.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');
 if(!token) return null;
 const value=await env.DB.prepare(`SELECT u.id,u.username,u.name,u.role,u.active FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND datetime(s.expires_at)>datetime('now')`).bind(await hash(token)).first();
 return value?.active?value:null;
}
async function pushTo(env,userIds,data){
 if(!env.VAPID_PUBLIC_KEY||!env.VAPID_PRIVATE_KEY||!env.VAPID_SUBJECT) return;
 for(const userId of [...new Set(userIds)]){
  const {results}=await env.DB.prepare('SELECT id,subscription_json FROM push_subscriptions WHERE user_id=?').bind(userId).all();
  for(const sub of results){
   try {
    const ok=await sendPushNotification(JSON.parse(sub.subscription_json),data,{publicKey:env.VAPID_PUBLIC_KEY,privateKey:env.VAPID_PRIVATE_KEY,subject:env.VAPID_SUBJECT});
    if(!ok) await env.DB.prepare('DELETE FROM push_subscriptions WHERE id=?').bind(sub.id).run();
   }catch(e){console.error('Error Web Push',String(e));}
  }
 }
}
async function listIncidents(env,user,filter){
 const admin=user.role==='admin';
 const conditions=admin?[]:['i.reporter_id=?']; const binds=admin?[]:[user.id];
 if(filter&&allowedStatuses.includes(filter)){conditions.push('i.status=?');binds.push(filter);}
 const sql=`SELECT i.*,u.name reporter_name,l.name location_name,a.name asset_name FROM incidents i JOIN users u ON u.id=i.reporter_id JOIN locations l ON l.id=i.location_id LEFT JOIN assets a ON a.id=i.asset_id ${conditions.length?'WHERE '+conditions.join(' AND '):''} ORDER BY i.created_at DESC LIMIT 200`;
 return (await env.DB.prepare(sql).bind(...binds).all()).results;
}
export default {
 async fetch(req,env,ctx){
  const origin=req.headers.get('origin');const allowed=env.ALLOWED_ORIGIN;
  const cors={'access-control-allow-origin':origin&&origin===allowed?origin:allowed,'vary':'Origin','access-control-allow-headers':'Content-Type, Authorization, X-Setup-Key','access-control-allow-methods':'GET, POST, PATCH, DELETE, OPTIONS'};
  if(req.method==='OPTIONS') return new Response(null,{status:204,headers:cors});
  if(origin&&origin!==allowed) return new Response(JSON.stringify({error:'Origen no autorizado'}),{status:403,headers:{...cors,'content-type':'application/json'}});
  try{
   const url=new URL(req.url),p=url.pathname;
   const result=await route(req,env,ctx,p,url);
   const h=new Headers(result.headers);Object.entries(cors).forEach(([k,v])=>h.set(k,v));h.set('cache-control','no-store');h.set('x-content-type-options','nosniff');
   return new Response(result.body,{status:result.status,headers:h});
  }catch(e){console.error(e);const res=fail(e.message==='Solicitud demasiado grande'?e.message:'Error al procesar la solicitud',e.message==='Solicitud demasiado grande'?413:500);Object.entries(cors).forEach(([k,v])=>res.headers.set(k,v));return res;}
 }
};
async function route(req,env,ctx,p,url){
 const method=req.method;
 if(p==='/api/health') return j({ok:true,app:'DELIBES TIC',version:'1.0.0'});
 if(p==='/api/setup'&&method==='POST'){
  if(!env.SETUP_KEY||req.headers.get('x-setup-key')!==env.SETUP_KEY) return fail('Clave de instalación incorrecta',403);
  if((await env.DB.prepare('SELECT COUNT(*) n FROM users').first()).n>0) return fail('Instalación ya realizada',409);
  const b=await bodyJson(req);
  return j({user:await createUser(env,{...b,role:'admin'})},201);
 }
 if(p==='/api/login'&&method==='POST'){
  const b=await bodyJson(req),username=String(b.username||'').trim().toLowerCase(),pin=String(b.pin||'');
  const user=await env.DB.prepare('SELECT * FROM users WHERE username=? AND active=1').bind(username).first();
  if(!user||user.role!=='admin'||!/^\d{6,12}$/.test(pin)) return fail('Usuario o PIN incorrectos',401);
  if(user.locked_until&&new Date(user.locked_until).getTime()>Date.now()) return fail('Acceso bloqueado temporalmente por intentos fallidos',429);
  const valid=(await pinHash(pin,user.salt))===user.pin_hash;
  if(!valid){const n=(user.failed_attempts||0)+1;await env.DB.prepare('UPDATE users SET failed_attempts=?,locked_until=? WHERE id=?').bind(n>=5?0:n,n>=5?utc(900):null,user.id).run();return fail('Usuario o PIN incorrectos',401);}
  await env.DB.prepare('UPDATE users SET failed_attempts=0,locked_until=NULL WHERE id=?').bind(user.id).run();
  const token=hex(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').bind(await hash(token),user.id,utc(60*60*24*14)).run();
  return j({token,user:{id:user.id,name:user.name,username:user.username,role:user.role}});
 }
 // Invitación individual de un solo uso: prueba de autorización sin PIN del docente.
 if(p==='/api/invite/inspect'&&method==='POST'){
  const b=await bodyJson(req),code=String(b.code||'');
  if(!/^[a-f0-9]{64}$/.test(code)) return fail('Invitación inválida o caducada',401);
  const invite=await env.DB.prepare(`SELECT v.user_id,u.name,u.username FROM teacher_invitations v JOIN users u ON u.id=v.user_id WHERE v.token_hash=? AND v.used_at IS NULL AND datetime(v.expires_at)>datetime('now') AND u.active=1 AND u.role='teacher'`).bind(await hash(code)).first();
  if(!invite) return fail('Invitación inválida, utilizada o caducada',401);
  return j({teacher:{id:invite.user_id,name:invite.name,username:invite.username}});
 }
 if(p==='/api/invite/activate'&&method==='POST'){
  const b=await bodyJson(req),code=String(b.code||''),teacherId=String(b.user_id||'');
  if(!/^[a-f0-9]{64}$/.test(code)||!teacherId) return fail('Invitación inválida',401);
  const token=randomSecret(),tokenHash=await hash(token),codeHash=await hash(code);
  // Actualización condicional: solo una activación puede consumir cada invitación.
  const result=await env.DB.prepare(`UPDATE teacher_invitations SET used_at=CURRENT_TIMESTAMP WHERE token_hash=? AND user_id=? AND used_at IS NULL AND datetime(expires_at)>datetime('now') AND EXISTS(SELECT 1 FROM users WHERE id=? AND active=1 AND role='teacher')`).bind(codeHash,teacherId,teacherId).run();
  if(result.meta.changes!==1) return fail('Invitación inválida, utilizada o caducada',401);
  await env.DB.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').bind(tokenHash,teacherId,utc(60*60*24*MAX_SESSIONS_DAYS)).run();
  const user=await env.DB.prepare('SELECT id,username,name,role FROM users WHERE id=?').bind(teacherId).first();
  return j({token,user});
 }
 const user=await auth(req,env);if(!user) return fail('Sesión no válida. Inicia sesión.',401);
 if(p==='/api/me'&&method==='GET') return j({user});
 if(p==='/api/logout'&&method==='POST'){const t=req.headers.get('authorization').slice(7);await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await hash(t)).run();return j({ok:true});}
 if(p==='/api/catalog'&&method==='GET'){
  const [locations,assets]=await Promise.all([env.DB.prepare('SELECT * FROM locations WHERE active=1 ORDER BY name').all(),env.DB.prepare('SELECT * FROM assets WHERE active=1 ORDER BY name').all()]);
  return j({categories,locations:locations.results,assets:assets.results,pushPublicKey:env.VAPID_PUBLIC_KEY||''});
 }
 if(p==='/api/incidents'&&method==='GET') return j({incidents:await listIncidents(env,user,url.searchParams.get('status'))});
 if(p==='/api/incidents'&&method==='POST'){
  const b=await bodyJson(req),device=String(b.device_type||''),problem=String(b.problem||'');
  if(!categories[device]||!categories[device].includes(problem)) return fail('Selecciona dispositivo y avería válidos');
  if(!['sin_uso','dificultades','leve'].includes(b.impact)) return fail('Impacto inválido');
  const loc=await env.DB.prepare('SELECT id FROM locations WHERE id=? AND active=1').bind(b.location_id).first();if(!loc) return fail('Ubicación inválida');
  const asset=b.asset_id?await env.DB.prepare('SELECT id FROM assets WHERE id=? AND active=1 AND category=?').bind(b.asset_id,device).first():null;
  if(b.asset_id&&!asset) return fail('Equipo inválido');
  const details=String(b.details||'').trim().slice(0,2000);
  const diagnostics=JSON.stringify(b.diagnostics&&typeof b.diagnostics==='object'?b.diagnostics:{});
  if(diagnostics.length>1800) return fail('Diagnóstico demasiado largo');
  const priority=b.impact==='sin_uso'?'alta':b.impact==='dificultades'?'media':'baja';
  const id=newId('I-');
  await env.DB.prepare('INSERT INTO incidents(id,reporter_id,location_id,asset_id,device_type,problem,impact,details,diagnostics,priority) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,user.id,b.location_id,b.asset_id||null,device,problem,b.impact,details,diagnostics,priority).run();
  await env.DB.prepare('INSERT INTO incident_events(id,incident_id,actor_id,type,note) VALUES(?,?,?,?,?)').bind(newId('E-'),id,user.id,'creada','Incidencia registrada').run();
  const admins=(await env.DB.prepare("SELECT id FROM users WHERE role='admin' AND active=1").all()).results.map(a=>a.id);
  ctx.waitUntil(pushTo(env,admins,{title:'DELIBES TIC · Nueva incidencia',body:`${device}: ${problem} · ${(await env.DB.prepare('SELECT name FROM locations WHERE id=?').bind(b.location_id).first()).name} · ${priority.toUpperCase()}`,url:env.APP_URL+'?incident='+encodeURIComponent(id)}));
  return j({id,priority,status:'pendiente'},201);
 }
 const match=p.match(/^\/api\/incidents\/([^/]+)$/);
 if(match&&method==='GET'){
  const incident=await env.DB.prepare('SELECT i.*,u.name reporter_name,l.name location_name,a.name asset_name FROM incidents i JOIN users u ON i.reporter_id=u.id JOIN locations l ON l.id=i.location_id LEFT JOIN assets a ON a.id=i.asset_id WHERE i.id=?').bind(match[1]).first();
  if(!incident) return fail('Incidencia no encontrada',404);
  if(user.role!=='admin'&&incident.reporter_id!==user.id) return fail('Acceso denegado',403);
  const [events,photos]=await Promise.all([env.DB.prepare('SELECT e.*,u.name actor_name FROM incident_events e JOIN users u ON e.actor_id=u.id WHERE incident_id=? ORDER BY e.created_at DESC').bind(match[1]).all(),env.DB.prepare('SELECT id,mime,created_at FROM photos WHERE incident_id=? ORDER BY created_at').bind(match[1]).all()]);
  return j({incident,events:events.results,photos:photos.results});
 }
 if(match&&method==='PATCH'){
  if(user.role!=='admin') return fail('Solo el responsable TIC puede modificar incidencias',403);
  const b=await bodyJson(req);if(!allowedStatuses.includes(b.status)) return fail('Estado inválido');
  const incident=await env.DB.prepare('SELECT id,reporter_id FROM incidents WHERE id=?').bind(match[1]).first();if(!incident) return fail('Incidencia no encontrada',404);
  const note=String(b.note||'').trim().slice(0,1500);
  await env.DB.prepare('UPDATE incidents SET status=?,resolution=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(b.status,note,match[1]).run();
  await env.DB.prepare('INSERT INTO incident_events(id,incident_id,actor_id,type,note) VALUES(?,?,?,?,?)').bind(newId('E-'),match[1],user.id,b.status,note).run();
  ctx.waitUntil(pushTo(env,[incident.reporter_id],{title:'DELIBES TIC · Incidencia actualizada',body:`Estado: ${b.status.replaceAll('_',' ')}${note?' · '+note.slice(0,85):''}`,url:env.APP_URL+'?incident='+encodeURIComponent(match[1])}));
  return j({ok:true});
 }
 if(p==='/api/photos'&&method==='POST'){
  const b=await bodyJson(req);if(!b.incident_id||!b.base64) return fail('Faltan datos');
  const inc=await env.DB.prepare('SELECT reporter_id FROM incidents WHERE id=?').bind(b.incident_id).first();if(!inc) return fail('Incidencia no encontrada',404);
  if(user.role!=='admin'&&inc.reporter_id!==user.id) return fail('Acceso denegado',403);
  const mime=String(b.mime||'');if(!['image/jpeg','image/png','image/webp'].includes(mime)) return fail('Tipo de archivo no permitido');
  if(String(b.base64).length>2_700_000) return fail('Imagen demasiado grande (máximo aprox. 2 MB)',413);
  const count=(await env.DB.prepare('SELECT COUNT(*) n FROM photos WHERE incident_id=?').bind(b.incident_id).first()).n;
  if(count>=3) return fail('Máximo 3 fotografías por incidencia');
  let bytes;try{bytes=b64ToBytes(b.base64);}catch{return fail('Imagen inválida');}
  if(bytes.length>2_000_000||bytes.length<20) return fail('La imagen debe ocupar menos de 2 MB');
  const ok=mime==='image/png'&&bytes[0]===137&&bytes[1]===80||mime==='image/jpeg'&&bytes[0]===255&&bytes[1]===216||mime==='image/webp'&&String.fromCharCode(...bytes.slice(0,4))==='RIFF';
  if(!ok) return fail('El contenido no corresponde al formato indicado');
  const id=newId('P-'),object_key=`incidents/${b.incident_id}/${id}`;
  await env.PHOTOS.put(object_key,bytes,{httpMetadata:{contentType:mime}});
  try{await env.DB.prepare('INSERT INTO photos(id,incident_id,object_key,mime) VALUES(?,?,?,?)').bind(id,b.incident_id,object_key,mime).run();}catch(e){await env.PHOTOS.delete(object_key);throw e;}
  return j({id},201);
 }
 const photoMatch=p.match(/^\/api\/photos\/([^/]+)$/);
 if(photoMatch&&method==='GET'){
  const photo=await env.DB.prepare('SELECT p.*,i.reporter_id FROM photos p JOIN incidents i ON i.id=p.incident_id WHERE p.id=?').bind(photoMatch[1]).first();
  if(!photo) return fail('Foto no encontrada',404);
  if(user.role!=='admin'&&photo.reporter_id!==user.id) return fail('Acceso denegado',403);
  const obj=await env.PHOTOS.get(photo.object_key);if(!obj) return fail('Imagen no disponible',404);
  return new Response(obj.body,{headers:{'content-type':photo.mime,'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
 }
 if(p==='/api/push/subscribe'&&method==='POST'){
  const b=await bodyJson(req);
  if(typeof b.endpoint!=='string'||!b.endpoint.startsWith('https://')||!b.keys?.p256dh||!b.keys?.auth||JSON.stringify(b).length>3000) return fail('Suscripción push inválida');
  await env.DB.prepare('INSERT INTO push_subscriptions(id,user_id,endpoint,subscription_json) VALUES(?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,subscription_json=excluded.subscription_json').bind(newId('S-'),user.id,b.endpoint,JSON.stringify(b)).run();
  return j({ok:true});
 }
 if(p==='/api/push/unsubscribe'&&method==='POST'){
  const b=await bodyJson(req);await env.DB.prepare('DELETE FROM push_subscriptions WHERE user_id=? AND endpoint=?').bind(user.id,String(b.endpoint||'')).run();return j({ok:true});
 }
 if(p==='/api/admin/invitations'&&method==='POST'&&user.role==='admin'){
  const b=await bodyJson(req),id=String(b.user_id||'');
  const teacher=await env.DB.prepare("SELECT id,name FROM users WHERE id=? AND role='teacher' AND active=1").bind(id).first();
  if(!teacher) return fail('Docente no encontrado o inactivo',404);
  const code=randomSecret();
  // Invalidar invitaciones previas pendientes para este docente.
  await env.DB.prepare('DELETE FROM teacher_invitations WHERE user_id=? AND used_at IS NULL').bind(id).run();
  await env.DB.prepare('INSERT INTO teacher_invitations(token_hash,user_id,expires_at,created_by) VALUES(?,?,?,?)').bind(await hash(code),id,utc(inviteExpiry),user.id).run();
  return j({name:teacher.name,code,expires_at:utc(inviteExpiry)});
 }
 if(p==='/api/admin/users'&&method==='PATCH'&&user.role==='admin'){
  const b=await bodyJson(req),id=String(b.user_id||'');
  if(id===user.id) return fail('No puedes desactivar tu propio acceso',400);
  if(typeof b.active!=='boolean') return fail('Estado inválido');
  const res=await env.DB.prepare("UPDATE users SET active=? WHERE id=? AND role='teacher'").bind(b.active?1:0,id).run();
  if(!res.meta.changes) return fail('Docente no encontrado',404);
  if(!b.active){await env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(id).run();await env.DB.prepare('DELETE FROM teacher_invitations WHERE user_id=?').bind(id).run();await env.DB.prepare('DELETE FROM push_subscriptions WHERE user_id=?').bind(id).run();}
  return j({ok:true});
 }
 if(p==='/api/admin/users'&&method==='GET'&&user.role==='admin') return j({users:(await env.DB.prepare('SELECT id,username,name,role,active,created_at FROM users ORDER BY name').all()).results});
 if(p==='/api/admin/users'&&method==='POST'&&user.role==='admin'){
  const b=await bodyJson(req);return j({user:await createUser(env,b)},201);
 }
 if(p==='/api/admin/locations'&&method==='POST'&&user.role==='admin'){
  const b=await bodyJson(req),name=String(b.name||'').trim();if(name.length<3||name.length>90)return fail('Ubicación no válida');
  const id=newId('L-');await env.DB.prepare('INSERT INTO locations(id,name) VALUES(?,?)').bind(id,name).run();return j({id,name},201);
 }
 if(p==='/api/admin/assets'&&method==='POST'&&user.role==='admin'){
  const b=await bodyJson(req),name=String(b.name||'').trim(),category=String(b.category||'');
  if(name.length<3||name.length>90||!categories[category]) return fail('Datos del equipo incorrectos');
  const loc=await env.DB.prepare('SELECT id FROM locations WHERE id=?').bind(b.location_id).first();if(!loc) return fail('Ubicación inválida');
  const id=newId('A-');await env.DB.prepare('INSERT INTO assets(id,name,category,location_id,tag) VALUES(?,?,?,?,?)').bind(id,name,category,b.location_id,b.tag?String(b.tag).slice(0,45):null).run();return j({id},201);
 }
 return fail('Ruta no encontrada o acceso denegado',404);
}
