"""Front Row Maryland — fit a production's promotional image to the listing size.

Reads image bytes on stdin and writes an 1100 x 660 JPEG (under 200 KB) to stdout.
The whole poster is kept (nothing cropped); the empty space is filled with a soft,
blurred copy of the same artwork. Writes nothing (exit 0) if the image isn't usable:
too small, a long thin banner/logo strip, or not a readable picture.
"""
import io
import sys
import warnings

from PIL import Image, ImageFilter, ImageOps

W, H = 1100, 660
MAX_BYTES = 200 * 1024


def main():
    raw = sys.stdin.buffer.read(8 * 1024 * 1024 + 1)
    if len(raw) > 8 * 1024 * 1024:
        return
    Image.MAX_IMAGE_PIXELS = 40_000_000
    warnings.simplefilter('error', Image.DecompressionBombWarning)
    try:
        img = Image.open(io.BytesIO(raw))
        img = ImageOps.exif_transpose(img)
        if img.mode in ('RGBA', 'LA', 'P'):
            img = img.convert('RGBA')
            flat = Image.new('RGBA', img.size, (24, 40, 60, 255))
            flat.alpha_composite(img)
            img = flat
        img = img.convert('RGB')
    except Exception:
        return

    w, h = img.size
    if min(w, h) < 250 or w * h < 120_000:      # thumbnails and icons
        return
    if w / h > 3.2 or h / w > 3.2:               # logo strips and skinny banners
        return

    background = ImageOps.fit(img, (W, H), Image.Resampling.LANCZOS)
    background = background.resize((W // 4, H // 4)).filter(ImageFilter.GaussianBlur(10)).resize((W, H), Image.Resampling.BILINEAR)
    background = Image.blend(background, Image.new('RGB', (W, H), (16, 28, 48)), 0.35)
    poster = ImageOps.contain(img, (W, H), Image.Resampling.LANCZOS)
    background.paste(poster, ((W - poster.width) // 2, (H - poster.height) // 2))

    for quality in (86, 80, 74, 68, 62, 56, 50):
        out = io.BytesIO()
        background.save(out, 'JPEG', quality=quality, progressive=True, optimize=True)
        if out.tell() <= MAX_BYTES:
            sys.stdout.buffer.write(out.getvalue())
            return


if __name__ == '__main__':
    main()
