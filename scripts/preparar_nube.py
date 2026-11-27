"""Provisionamiento repetible de DELIBES TIC, sin herramientas en el PC del colegio."""
import json, os, urllib.request, urllib.error, sys, pathlib
BASE='https://api.cloudflare.com/client/v4'
account=os.environ['CLOUDFLARE_ACCOUNT_ID']; token=os.environ['CLOUDFLARE_API_TOKEN']
repo=os.environ['GITHUB_REPOSITORY']; owner, name=repo.split('/',1)
origin=f'https://{owner.lower()}.github.io'
app_url=f'{origin}/{name}/'

def api(method, endpoint, payload=None, allow_404=False):
    data=None if payload is None else json.dumps(payload).encode()
    r=urllib.request.Request(BASE+endpoint, data=data, method=method, headers={'Authorization':'Bearer '+token,'Content-Type':'application/json'})
    try:
        with urllib.request.urlopen(r, timeout=35) as response:
            obj=json.load(response)
    except urllib.error.HTTPError as e:
        if e.code==404 and allow_404:return None
        msg=e.read().decode(errors='replace')[:1200]
        raise RuntimeError(f'Cloudflare HTTP {e.code} en {endpoint}: {msg}') from e
    if not obj.get('success'):
        raise RuntimeError(f'Cloudflare rechazo {endpoint}: {obj.get("errors")}')
    return obj.get('result')

# Paginación mínima de Cloudflare D1: nombre único por cuenta.
dbs=api('GET',f'/accounts/{account}/d1/database?per_page=100')
if isinstance(dbs,dict): dbs=dbs.get('results', dbs.get('databases',[]))
existing=next((x for x in dbs if x.get('name')=='delibes-tic'),None)
if existing:
    database_id=existing.get('uuid') or existing.get('id');print('Base D1 reutilizada')
else:
    new=api('POST',f'/accounts/{account}/d1/database',{'name':'delibes-tic'})
    database_id=new.get('uuid') or new.get('id');print('Base D1 creada')
if not database_id:raise RuntimeError('No se pudo determinar UUID de D1')

bucket=api('GET',f'/accounts/{account}/r2/buckets/delibes-tic-fotos',allow_404=True)
if bucket is None:
    api('POST',f'/accounts/{account}/r2/buckets',{'name':'delibes-tic-fotos'})
    print('Bucket R2 creado')
else: print('Bucket R2 reutilizado')

sub=api('GET',f'/accounts/{account}/workers/subdomain')
subdomain=(sub or {}).get('subdomain')
if not subdomain:
    raise RuntimeError('Activa un subdominio workers.dev en Cloudflare > Workers & Pages antes de continuar')
api_url=f'https://delibes-tic-api.{subdomain}.workers.dev'
content=f'''name = "delibes-tic-api"
main = "src/index.js"
compatibility_date = "2026-09-01"
workers_dev = true

[vars]
ALLOWED_ORIGIN = {json.dumps(origin)}
APP_URL = {json.dumps(app_url)}

[[d1_databases]]
binding = "DB"
database_name = "delibes-tic"
database_id = {json.dumps(database_id)}
migrations_dir = "migrations"

[[r2_buckets]]
binding = "PHOTOS"
bucket_name = "delibes-tic-fotos"
'''
pathlib.Path('worker/wrangler.toml').write_text(content,encoding='utf-8')
with open(os.environ['GITHUB_OUTPUT'],'a') as f:f.write('api_url='+api_url+'\n')
with open(os.environ['GITHUB_ENV'],'a') as f:f.write('DELIBES_API_URL='+api_url+'\n')
print('URL API:',api_url)
print('Origen Pages:',origin)
