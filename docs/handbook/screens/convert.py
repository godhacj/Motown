# Turns the raw screenshots (shots/*.png) into the compressed images the handbook embeds (../img/*.jpg).
from pathlib import Path
from PIL import Image, ImageChops
here = Path(__file__).parent
out = here.parent / 'img'
out.mkdir(exist_ok=True)
for f in sorted((here / 'shots').glob('*.png')):
    im = Image.open(f).convert('RGB')
    if f.stem.startswith('c-status'):  # trim the empty page colour around the card
        bg = Image.new('RGB', im.size, im.getpixel((2, 2)))
        box = ImageChops.difference(im, bg).convert('L').point(lambda v: 255 if v > 12 else 0).getbbox()
        if box:
            pad = 40
            im = im.crop((max(0, box[0] - pad), max(0, box[1] - pad), min(im.width, box[2] + pad), min(im.height, box[3] + pad)))
    im.thumbnail((1500, 1500))
    im.save(out / (f.stem + '.jpg'), quality=82, optimize=True, progressive=True)
print('converted', len(list(out.glob('*.jpg'))))
