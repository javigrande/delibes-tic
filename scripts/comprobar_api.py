"""Comprueba la API DELIBES TIC y muestra diagnósticos seguros en GitHub Actions."""
import json
import os
import sys
import time
import urllib.error
import urllib.request

base = os.environ.get('DELIBES_API_URL', '').rstrip('/')
if not base.startswith('https://'):
    sys.exit('ERROR: DELIBES_API_URL no es una URL HTTPS válida. Revisa la salida de preparar_nube.py.')
url = base + '/api/health'
print('Comprobando API:', url, flush=True)


def clean(message):
    for key in ('CLOUDFLARE_API_TOKEN', 'SETUP_KEY', 'ADMIN_PIN'):
        secret = os.environ.get(key, '')
        if secret:
            message = message.replace(secret, '[OCULTO]')
    return message


for attempt in range(1, 4):
    request = urllib.request.Request(
        url,
        headers={
            'Accept': 'application/json',
            'User-Agent': 'DELIBES-TIC-GitHub-Actions-HealthCheck/1.1',
            'Cache-Control': 'no-cache',
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            content_type = response.headers.get('Content-Type', '')
            content = response.read(10000).decode('utf-8', errors='replace')
            try:
                payload = json.loads(content)
            except json.JSONDecodeError:
                sys.exit('ERROR: /api/health devuelve HTTP 200 pero no JSON. Content-Type: ' + content_type + '. Inicio: ' + clean(content[:350]))
            if payload.get('ok') is True:
                print('API disponible: OK. ' + str(payload.get('app', 'DELIBES TIC')))
                sys.exit(0)
            sys.exit('ERROR: /api/health no indica ok=true. Respuesta: ' + clean(content[:350]))
    except urllib.error.HTTPError as error:
        body = error.read(1200).decode('utf-8', errors='replace')
        content_type = error.headers.get('Content-Type', 'sin especificar')
        ray = error.headers.get('Cf-Ray', 'no disponible')
        print(f'Intento {attempt}/3: HTTP {error.code}, tipo={content_type}, CF-Ray={ray}', flush=True)
        print('Respuesta (resumida): ' + clean(' '.join(body.split())[:600]), flush=True)
        if error.code == 403:
            print('DIAGNÓSTICO: la ruta /api/health no exige login ni PIN en el código de DELIBES TIC.', flush=True)
            print('Si la respuesta es HTML de Cloudflare, revisa reglas WAF/Access o restricciones de workers.dev.', flush=True)
            print('Si la respuesta es JSON con "Origen no autorizado", revisa ALLOWED_ORIGIN en el Worker.', flush=True)
            print('Abre esta dirección en tu navegador y comprueba si muestra {"ok":true}: ' + url, flush=True)
            sys.exit(1)
        if error.code not in (429, 500, 502, 503, 504) or attempt == 3:
            sys.exit(1)
    except urllib.error.URLError as error:
        print(f'Intento {attempt}/3: error de red: {clean(str(error.reason))}', flush=True)
        if attempt == 3:
            sys.exit(1)
    time.sleep(3)

sys.exit(1)
