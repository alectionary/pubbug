import io
import json
import resource
import sys
import warnings

resource.setrlimit(resource.RLIMIT_AS,(448*1024*1024,)*2)
resource.setrlimit(resource.RLIMIT_CPU,(10,10))
resource.setrlimit(resource.RLIMIT_FSIZE,(0,0))
warnings.simplefilter("error")

def screen():
    from PIL import Image,ImageOps
    from pypdf import PdfReader
    Image.MAX_IMAGE_PIXELS=12000000
    reader=PdfReader(io.BytesIO(sys.stdin.buffer.read(8000001)),strict=True)
    if reader.is_encrypted or len(reader.pages)>40:
        raise ValueError()
    seen=[]
    matches=[]
    for page_number,page in enumerate(reader.pages,1):
        for index,entry in enumerate(page.images,1):
            if len(seen)>=40 or index>40:
                raise ValueError()
            im=entry.image
            if im is None:
                raise ValueError()
            if min(im.size)<48:
                continue
            label=f"p{page_number} image {index}"
            scaled=ImageOps.grayscale(im).resize((48,48))
            pixels=scaled.tobytes()
            flipped=ImageOps.mirror(scaled).tobytes()
            for other,prior in seen:
                if pixels==prior or flipped==prior:
                    matches.append(other+" and "+label)
            seen.append((label,pixels))
    if matches:
        return {"status":"question","detail":"Matching reduced images at "+", ".join(matches[:6])+". Check for a shared control, repeated logo or mirrored panel."}
    if len(seen)==1:
        return {"status":"incomplete","detail":"Only one raster image was available. Reuse across images could not be tested."}
    if not seen:
        return {"status":"incomplete","detail":"No comparable raster images found. Vector graphics and small images need separate review."}
    return {"status":"pass","detail":f"Compared {len(seen)} embedded raster images across {len(reader.pages)} pages at 48 × 48 grayscale, including horizontal reflections. No repeated thumbnails."}

try:
    result=screen()
except Exception:
    result={"status":"incomplete","detail":"Could not inspect every image. Check PDF readability and the 40-page and 40-image limits."}
print(json.dumps(result))
