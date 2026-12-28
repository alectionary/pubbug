import io
import json
import subprocess
import sys
from pathlib import Path
from PIL import Image,ImageDraw

def compare(images):
    pdf=io.BytesIO()
    images[0].save(pdf,format="PDF",save_all=True,append_images=images[1:])
    output=subprocess.check_output([sys.executable,"-I","-B",str(Path(__file__).parent.parent/"store"/"screen-pdf.py")],input=pdf.getvalue())
    result=json.loads(output)
    print(result)
    return result["status"]

first=Image.new("RGB",(128,128),"white")
ImageDraw.Draw(first).rectangle((4,4,50,90),fill="black")
second=Image.new("RGB",(128,128),"white")
ImageDraw.Draw(second).ellipse((20,30,70,100),fill="red")
assert compare([first])=="incomplete"
assert compare([first,second])=="pass"
assert compare([first,first])=="question"
