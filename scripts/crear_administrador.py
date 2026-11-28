"""Alta inicial de administrador DELIBES TIC, con diagnóstico claro y reintentos.
No muestra claves, PIN ni tokens en los registros de GitHub Actions.
"""
import json
import os
import time
import urllib.error
import urllib.request

api_url = os.environ['DELIBES_API_URL'].rstrip('/')
setup_key = os.environ['SETUP_KEY']
admin_pin = os.environ['ADMIN_PIN']

if not setup_key:
    raise SystemExit('ERROR: SETUP_KEY no esta configurada en GitHub Actions.')
if not (6 <= len(admin_pin) <= 12 and admin_pin.isascii() and admin_pin.isdigit()):
    raise SystemExit('ERROR: ADMIN_PIN debe tener entre 6 y 12 digitos numericos.')

payload = json.dumps({
    'username': 'responsabletic',
    'name': 'Responsable TIC',
    'pin': admin_pin,
}).encode('utf-8')
endpoint = api_url + '/api/setup'

# Cada vez se crea una nueva Request para que urllib no reenvie un cuerpo agotado.
for attempt in range(1, 6):
    request = urllib.request.Request(
        endpoint,
        data=payload,
        method='POST',
        headers={
            'Content-Type': 'application/json',
            'X-Setup-Key': setup_key,
            'User-Agent': 'DELIBES-TIC-GitHub-Actions/1.5',
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            if response.status != 201:
                raise RuntimeError(f'Respuesta inesperada al crear administrador: HTTP {response.status}')
            print('Administrador responsabletic creado correctamente.')
            break
    except urllib.error.HTTPError as error:
        body = error.read(2048).decode('utf-8', errors='replace')
        # Solo exponemos el mensaje "error" JSON, nunca la solicitud ni encabezados.
        try:
            message = json.loads(body).get('error', '')
        except (ValueError, AttributeError):
            message = ''
        if error.code == 409:
            print('Administrador o usuarios existentes: no se cambian credenciales.')
            break
        if error.code == 403 and message == 'Clave de instalación incorrecta':
            if attempt < 5:
                print(f'El Worker aun no reconoce SETUP_KEY (intento {attempt}/5). Reintentando...')
                time.sleep(4)
                continue
            raise SystemExit(
                'ERROR: La API responde "Clave de instalación incorrecta" despues de 5 intentos. '
                'Comprueba que SETUP_KEY exista como secreto del repositorio GitHub y que el paso '
                '"Guardar clave de instalación del administrador en Cloudflare" haya terminado en verde. '
                'Si ocurre tras un despliegue correcto, revisa el Worker delibes-tic-api y su secreto SETUP_KEY.'
            ) from None
        if error.code == 403:
            raise SystemExit(
                'ERROR HTTP 403 en /api/setup. Mensaje de la API: '
                + (message[:250] if message else 'sin mensaje JSON; revisa restricciones del Worker/Cloudflare Access')
            ) from None
        raise SystemExit(
            f'ERROR HTTP {error.code} en /api/setup: '
            + (message[:250] if message else 'sin detalle JSON en la respuesta')
        ) from None
    except urllib.error.URLError as error:
        if attempt < 5:
            print(f'API todavia no disponible (intento {attempt}/5), reintentando...')
            time.sleep(4)
            continue
        raise SystemExit('ERROR: No se puede conectar a la API del Worker tras 5 intentos.') from None
