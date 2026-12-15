"""Download and fit production artwork *only* when a permitted URL and organization appear in the registry.
Output base64 RGB PNG; all other cases yield an empty result. No rights inferred from public access."""
import base64, io, json, pathlib, sys, urllib.request, urllib.parse, warnings
from PIL import Image, ImageOps, ImageFilter
root=pathlib.Path(__file__).resolve().parent
if len(sys.argv)!=3: sys.exit(2)
org,url=sys.argv[1:]
approved=json.loads((root/'frm-discovery-allowed-artwork.json').read_text())['sources']
def allowed(u):
    p=urllib.parse.urlparse(u)
    if p.scheme!='https' or p.username or p.password or p.port not in (None,443): return False
    for a in approved:
        prefix=a.get('url_prefix','')
        if not prefix or not a.get('permission_note') or a.get('organization','').casefold()!=org.casefold(): continue
        ap=urllib.parse.urlparse(prefix)
        if ap.scheme=='https' and p.hostname==ap.hostname and u.startswith(prefix): return True
    return False
class Redirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not allowed(newurl): raise ValueError('Redirect not authorized')
        return super().redirect_request(req, fp, code, msg, headers, newurl)
if not allowed(url): sys.exit(0)
try:
    Image.MAX_IMAGE_PIXELS=25_000_000
    warnings.simplefilter('error',Image.DecompressionBombWarning)
    with urllib.request.build_opener(Redirect()).open(urllib.request.Request(url,headers={'User-Agent':'FrontRowMaryland authorized artwork preparation'}),timeout=12) as r:
        raw=r.read(8*1024*1024+1)
    if len(raw)>8*1024*1024: sys.exit(0)
    image=ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert('RGB')
    if image.width<100 or image.height<100: sys.exit(0)
    # Fit artwork without distortion or cropping. Blur a cover copy as fill.
    fit=ImageOps.contain(image,(1100,660),Image.Resampling.LANCZOS)
    bg=ImageOps.fit(image,(1100,660),Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(40))
    bg.paste(fit,((1100-fit.width)//2,(660-fit.height)//2))
    out=io.BytesIO();bg.save(out,'PNG',optimize=True)
    if out.tell()>650000:
        out=io.BytesIO();bg.quantize(colors=256).save(out,'PNG',optimize=True)
    if out.tell()<=650000: print(base64.b64encode(out.getvalue()).decode('ascii'))
except Exception: sys.exit(0)
