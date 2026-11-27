import json, os, urllib.request, urllib.error
url=os.environ['DELIBES_API_URL']+'/api/setup'
data=json.dumps({'username':'responsabletic','name':'Responsable TIC','pin':os.environ['ADMIN_PIN']}).encode()
r=urllib.request.Request(url,data=data,method='POST',headers={'Content-Type':'application/json','X-Setup-Key':os.environ['SETUP_KEY']})
try:
    with urllib.request.urlopen(r,timeout=40) as x:
        if x.status!=201:raise RuntimeError('Código inesperado al crear administrador')
        print('Administrador responsabletic creado correctamente')
except urllib.error.HTTPError as e:
    if e.code==409:print('Administrador previamente creado: no se modifica PIN ni usuarios')
    else:raise RuntimeError(f'Error creando administrador: HTTP {e.code}') from e
