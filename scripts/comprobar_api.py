import os,json,urllib.request
with urllib.request.urlopen(os.environ['DELIBES_API_URL']+'/api/health',timeout=30) as f:
    d=json.load(f)
    assert d['ok'] is True,d
print('API disponible: OK')
