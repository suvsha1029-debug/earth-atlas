"""Pack the atlas as a single HTML file that opens directly from disk."""
from pathlib import Path
from base64 import b64encode
import json
from hashlib import sha256

root = Path(__file__).resolve().parent
def read(name):
    return (root/name).read_text(encoding='utf-8')
def link(url,label):
    return f'<a href="{url}" target="_blank" rel="noopener noreferrer">{label}</a>'
def paragraph(content):
    return f'<p>{content}</p>'
def data_url(path):
    mime='jpeg' if path.suffix=='.jpg' else 'png'
    return f'data:image/{mime};base64,'+b64encode(path.read_bytes()).decode('ascii')
assets={'images':{},'classes':{'climate':json.loads(read('climate.json'))}}
for name in ['earth.jpg','clouds.jpg','climate.png','aridity.png']:
    path=root/name
    if path.exists():assets['images'][path.stem]=data_url(path)
if 'aridity' in assets['images']:
    assets['classes']['aridity']=json.loads(read('aridity.json'))
nasa=link('https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography/','NASA Blue Marble Next Generation')
cloud=link('https://science.nasa.gov/earth/earth-observatory/the-blue-marble-true-color-global-imagery-at-1km-resolution/','NASA Blue Marble cloud mosaic')
beck=link('https://doi.org/10.1038/s41597-023-02549-6','Beck et al. (2023)')
kg=link('https://www.gloh2o.org/koppen/','GloH2O')
lic=link('https://creativecommons.org/licenses/by/4.0/','CC BY 4.0')
ai=link('https://doi.org/10.6084/m9.figshare.7504448','Global Aridity Index v3.1')
paper=link('https://doi.org/10.1038/s41597-022-01493-1','Zomer, Xu and Trabucco (2022)')
entries={
    'css':read('style.css'),'renderer':read('render.js'),'shader':json.dumps(read('shader.glsl')),
    'imagery':paragraph(f'September 2004 natural-colour surface composite with shaded relief. The globe overview is 8192 × 4096. On the hosted WebGL globe, regional zoom loads detail from the 21,600 × 10,800 source image. The Clouds switch in Satellite shows a historical cloud mosaic. Choose Cloud loop for recent infrared imagery. {nasa} · {cloud}.'),
    'climate':paragraph(f'The 1991–2020 Köppen–Geiger map groups temperature and precipitation patterns into 30 land climate classes. The atlas preserves the class IDs and colours of the published 0.1° grid and shortens the labels. {beck} · {kg} · {lic}.'),
    'aridity':paragraph(f'Annual precipitation divided by annual reference evapotranspiration, averaged over 1970–2000. The atlas samples the published index at 0.1° intervals. {ai} · {paper}.')+paragraph('The index thresholds used here are below 0.05 for hyper-arid, 0.05 to below 0.20 for arid, 0.20 to below 0.50 for semi-arid, 0.50 to below 0.65 for dry subhumid, and 0.65 or above for humid. Zero and missing source values are left unclassified, including open water. The dataset provider specifies non-commercial use.'),
}
def brand(template):
    svg=read('helix.svg').strip()
    inline=svg.replace('<svg ', '<svg class="helix" aria-hidden="true" ').replace('  <title>Atlas Shader</title>\n','')
    template=template.replace('@@helix@@',inline).replace('@@brand-css@@',read('brand.css')).replace('@@startup@@',read('startup.js'))
    favicon='data:image/svg+xml;base64,'+b64encode(svg.encode()).decode()
    template=template.replace('@@favicon@@',f'<link rel="icon" type="image/svg+xml" href="{favicon}">')
    for key,identifier,label in [('globe','status','Loading globe and tools'),('studio','loading','Loading 3D terrain and tools')]:
        if f'@@{key}-loading@@' not in template:
            continue
        symbol=f'<div class="boot-symbol">{inline}</div>'
        if key=='studio':
            symbol=('<div class="studio-seal" aria-hidden="true">'+read('studio-seal.svg')+
                    '</div><div class="seal-caption" aria-hidden="true">Terrain Studio</div>')
            template=template.replace('@@studio-loader-css@@',read('studio-loader.css'))
        back='<button data-return hidden>Back to globe</button>' if key=='studio' else ''
        template=template.replace(f'@@{key}-loading@@',f'<div id="{identifier}" class="boot-screen" role="status" aria-label="{label}">{symbol}<div class="boot-error" hidden><span></span><div><button>Retry</button>{back}</div></div></div>')
    return template
html=brand(read('atlas.html'))
assets['terrain']=data_url(root/'terrain.jpg')
assets['heights']=data_url(root/'heights.png')
assets['pinNormals']='data:application/octet-stream;base64,'+b64encode((root/'pin-normals.bin').read_bytes()).decode()
def binary_url(path):
    return 'data:application/octet-stream;base64,'+b64encode(path.read_bytes()).decode()
assets['placeBundle']={'worker':read('place-worker.js'),'wasm':binary_url(root/'place-lookup.wasm'),
    'tiles':[binary_url(root/'places'/f'{i}.gz') for i in range(72)]}
assets['adminBundle']={'manifest':json.loads(read('admin/manifest.json')),'worker':read('admin-tile-worker.js'),'wasm':binary_url(root/'admin-project.wasm'),
    'tiles':{p.stem:binary_url(p) for p in (root/'admin').glob('*.gz')}}
entries['assets']=json.dumps(assets,ensure_ascii=False)
modules=['vendor/d3-array.js','vendor/d3-contour.js','surface-probe.js','atlas.js','import.js','weather.js','cartography.js','shorelines.js','countries.js','region-tools.js','studio-bridge.js','pin-weather.js','workbench.js','admin-layer.js']
def offline_module(name):
    if name.startswith('vendor/'):
        return '/*\n'+read(name.replace('.js','-LICENSE.txt'))+'\n*/\n'+read(name)
    return read(name)
entries['app']='\n'.join(offline_module(name) for name in modules)+'\nboot().catch(reportBootError);'
def asset_path(name):
    version=sha256(read(name).encode()).hexdigest()[:10]
    return f'./src/{name}?v={version}'
(root.parent/'terraform.html').write_text(brand(read('terraform.html')).replace('@@probe-script@@',asset_path('surface-probe.js')).replace('@@studio-script@@',asset_path('sculpt.js')),encoding='utf-8')
styles=['style.css','atlas-panels.css','workbench.css']
entries['css']='\n'.join(read(name) for name in styles)
page=html.replace('<style>@@css@@</style>','\n'.join(f'<link rel="stylesheet" href="{asset_path(name)}">' for name in styles))
scripts=['render.js',*modules,'pages.js']
page=page.replace('</title>','</title>\n<link rel="preload" as="image" fetchpriority="high" href="./src/earth.jpg">',1)
page=page[:page.index('<script>')]+'\n'.join(f'<script defer src="{asset_path(name)}"></script>' for name in scripts)+'\n</body></html>\n'
for key in ['imagery','climate','aridity']:
    page=page.replace(f'@@{key}@@',entries[key])
(root.parent/'index.html').write_text(page,encoding='utf-8')
for key,value in entries.items():html=html.replace(f'@@{key}@@',value)
if 'aridity' not in assets['images']:html=html.replace(",['aridity','Aridity','Moisture balance']",'')
(root.parent/'Earth_Atlas.html').write_text(html,encoding='utf-8')


