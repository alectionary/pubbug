import fcntl
import hashlib
import os
from pathlib import Path
import re
import shutil
import struct
import sys


def install(stream,digest,size,offset,target,floor=6<<30,goal=10000000):
    if not re.fullmatch("[0-9a-f]{64}",digest) or not 0<=offset<=size<2**32:
        raise ValueError("invalid transfer")
    stage=target.with_name(".occ-"+digest+".next")
    with stage.open("a+b") as output:
        fcntl.flock(output,fcntl.LOCK_EX|fcntl.LOCK_NB)
        if output.tell()!=offset:
            raise ValueError("resume position changed")
        if shutil.disk_usage(target.parent).free<size-offset+floor:
            raise ValueError("insufficient free disk")
        while output.tell()<size:
            data=stream.read(min(1<<20,size-output.tell()))
            if not data:
                raise ValueError("interrupted, resume at "+str(output.tell()))
            if shutil.disk_usage(target.parent).free<floor+len(data):
                raise ValueError("disk reserve reached")
            output.write(data)
        output.flush()
        os.fsync(output.fileno())
        output.seek(0)
        checksum=hashlib.sha256()
        for block in iter(lambda:output.read(1<<20),b""):
            checksum.update(block)
        if checksum.hexdigest()!=digest:
            stage.unlink()
            raise ValueError("wrong digest")
        output.seek(0)
        magic,limit,blocks,sources,targets,pairs,internal,cutoff,rows,length=struct.unpack("<8s9Q",output.read(80))
        if not (magic==b"PUBOCC01" and length==size and limit==64*blocks and goal<=sources<=pairs<=rows and 0<targets<=pairs and internal<=pairs and 0<cutoff<limit):
            raise ValueError("invalid counts")
        last=128+8*(blocks+1)
        for _ in range(2):
            output.seek(128+_*4*(blocks+1))
            table=struct.unpack("<"+"I"*(blocks+1),output.read(4*(blocks+1)))
            if table[0]!=last or any(b-a<64 or b-a>4194304 for a,b in zip(table,table[1:])):
                raise ValueError("invalid offsets")
            last=table[-1]
        if last!=size:
            raise ValueError("invalid end")
        os.fchmod(output.fileno(),0o444)
        os.replace(stage,target)
        directory=os.open(target.parent,os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
        print(sources,targets,pairs,internal,cutoff,rows,length,digest)


if __name__=="__main__":
    install(sys.stdin.buffer,sys.argv[1],int(sys.argv[2]),int(sys.argv[3]),Path("/srv/pubbug-map/baseline/occ.bin"))
