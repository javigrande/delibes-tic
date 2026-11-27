#!/usr/bin/env bash
set -euo pipefail
# Los secretos Cloudflare existentes se conservan; no regenerar claves que invaliden suscripciones.
LIST=$(npx wrangler secret list)
if ! echo "$LIST" | node -e 'let s="";process.stdin.on("data",x=>s+=x).on("end",()=>{const a=JSON.parse(s);process.exit(a.some(x=>x.name==="VAPID_PRIVATE_KEY")?0:1)})'; then
  if [[ -z "${PUSH_CONTACT_EMAIL:-}" ]]; then
    echo 'Push pendiente: añade variable GitHub PUSH_CONTACT_EMAIL (tu correo) y vuelve a ejecutar.'
    exit 0
  fi
  echo 'Creando claves Web Push duraderas en Cloudflare (no se publican en GitHub)...'
  node --input-type=module -e 'import {generateVapidKeys} from "@mmmike/web-push/vapid"; const k=await generateVapidKeys(); console.log(JSON.stringify(k))' > /tmp/delibes_vapid.json
  node -e 'const k=require("/tmp/delibes_vapid.json");process.stdout.write(k.publicKey)' | npx wrangler secret put VAPID_PUBLIC_KEY >/dev/null
  node -e 'const k=require("/tmp/delibes_vapid.json");process.stdout.write(k.privateKey)' | npx wrangler secret put VAPID_PRIVATE_KEY >/dev/null
  printf 'mailto:%s' "$PUSH_CONTACT_EMAIL" | npx wrangler secret put VAPID_SUBJECT >/dev/null
  rm -f /tmp/delibes_vapid.json
  echo 'Notificaciones push configuradas.'
else
  echo 'Claves Web Push existentes conservadas.'
fi
