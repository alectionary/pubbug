import gzip
import hashlib
import sys
import io
import math
import pathlib
import zipfile

import numpy as np
import openpyxl


def workbook(name, digest):
    data = pathlib.Path(name).read_bytes()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"Different source file: {name}")
    if name == "250":
        data = zipfile.ZipFile(io.BytesIO(data)).read("Source Data File/Figure 4/Figure 4.xlsx")
    return openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)


def check(label, actual, expected, tolerance):
    matches = np.abs(actual - expected) <= tolerance
    print(label, matches.sum(), "/", actual.size)


def normal_stream(count):
    tail = 3.654152885361009
    area = 0.004928673233974655
    width = np.zeros(257)
    width[256] = area * math.exp(tail**2 / 2)
    width[255] = tail
    for i in range(254, 0, -1):
        x = width[i + 1]
        width[i] = math.sqrt(-2 * math.log(area / x + math.exp(-x*x/2)))
    density = np.exp(-width**2/2)
    words = iter(np.random.RandomState(5489).randint(0, 2**32, 4*count, dtype=np.uint32).tolist())

    def uniform():
        return ((next(words) >> 5) * 2**26 + (next(words) >> 6)) / 2**53

    values = []
    while len(values) < count:
        a, b = next(words), next(words)
        i = (b >> 24) + 1
        x = (((a >> 3) * 2**24 + b % 2**24) / 2**52 - 1) * width[i]
        if abs(x) >= width[i-1]:
            if i == 256:
                while True:
                    extra = -math.log(uniform()) / tail
                    if -2 * math.log(uniform()) > extra**2:
                        x = math.copysign(tail + extra, x)
                        break
            elif density[i] + uniform() * (density[i-1]-density[i]) >= math.exp(-x*x/2):
                continue
        values.append(x)
    return np.array(values)


def features():
    book = workbook("499", "2d55b9ed3fe51ee71128a0f3587a280885945c1fe46e12457ca7de79532bc099")
    sheet = list(book["Supplementary Data S8"].values)
    start = sheet[0].index("F_AA_1")
    rows = [5,12,26,30,*range(32,49),51,53,63,64]
    actual = np.array([sheet[r-1][start:start+16] for r in rows], float)
    shifts = np.full((25,16), 0.69925)
    shifts[:,[1,2,3,4,5,6,8,12,14]] *= -1
    shifts[[2,10]] *= -1
    positions = np.array([63,64,71,68,*range(2,8),69,*range(8,18),21,24,42,70])[:,None] - 1
    indices = 19921 + positions + 129*np.array([0,1,2,3,2,4,5,6,7,8,9,10,2,11,12,13])
    draws = normal_stream(21728)
    for shift in (0,1):
        check(("S8",shift), actual, shifts + draws[indices+shift], 1e-12)


def kernels():
    book = workbook("250", "fc0c81cb02b08d0bc5abe5af0b972a7d3baf75da6dad17d0e71cd2137c9183d9")
    draws = np.random.RandomState(5489).random_sample(14261)
    for sheet,n,start in zip(book.worksheets[:2],[54,24],[13012,13876]):
        matrix = np.array([r[1:n+1] for r in sheet.values],dtype=object)
        target = matrix[1:17].astype(float)
        actual = matrix[19:35].astype(float)
        for shift in (0,1):
            u = draws[start+shift:start+shift+16*n].reshape(4,n,4).transpose(0,2,1).reshape(16,n)
            check((sheet.title,shift),actual,np.where(target==0,u,target+2*u-1),0.000005)


def spectra(export=None):
    book = workbook("0", "d8e57c6a3c7a86260de25ec78f83a06298ef6989aa7c7b4c8d53e58198c5b30c")
    draws = np.random.RandomState(42).normal(0,0.5,14937)
    for day in (0,3,6,9):
        sheet = book[f"FTIR (t={day})"]
        a,b,c = np.array(list(sheet.iter_rows(min_row=2,max_row=7470,min_col=2,max_col=4,values_only=True)),float).T
        if export is not None:
            for row, (first, second, third) in enumerate(zip(a,b,c), 2):
                export.write(f"{day},{row},{float(first)},{float(second)},{float(third)}\n".encode())
        for shift in (0,1):
            check((day,"R2 interior",shift),b[1:-1]-a[1:-1],draws[shift:7467+shift],5e-9)
            check((day,"R3",shift),c-a,draws[7467+shift:14936+shift],5e-9)


if __name__ == "__main__":
    if sys.argv[1:] == ["--spectra"]:
        with open("spectra.csv.gz", "wb") as target:
            with gzip.GzipFile(filename="", fileobj=target, mode="wb", mtime=0) as export:
                export.write(b"day,row,B,C,D\n")
                spectra(export)
    else:
        features()
        kernels()
        spectra()
