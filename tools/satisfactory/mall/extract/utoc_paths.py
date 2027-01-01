# Read the file list (directory index) out of an Unreal IoStore .utoc so we know every asset's full path.
import struct,sys,json
b=open(sys.argv[1],'rb').read()
magic=b[:16];ver=b[16]
(hsize,ecount,cbcount,cbsize,cmcount,cmlen,cbs,disize,pcount)=struct.unpack_from('<IIIIIIIII',b,20)
cid,=struct.unpack_from('<Q',b,56);eguid=b[64:80];flags=b[80]
seeds,=struct.unpack_from('<I',b,84);psize,=struct.unpack_from('<Q',b,88);nophash,=struct.unpack_from('<I',b,96)
print('ver',ver,'hsize',hsize,'entries',ecount,'blocks',cbcount,'dirsize',disize,'flags',flags,'seeds',seeds,'nophash',nophash,file=sys.stderr)
o=hsize
o+=ecount*12; o+=ecount*10; o+=seeds*4; o+=nophash*4; o+=cbcount*cbsize; o+=cmcount*cmlen
if flags&4: # signed
    hs,=struct.unpack_from('<i',b,o);o+=4+hs*2+20*cbcount
if flags&2: print('encrypted index',file=sys.stderr)
d=b[o:o+disize];p=0
def fstr():
    global p
    n,=struct.unpack_from('<i',d,p);p+=4
    if n==0:return ''
    if n<0:
        s=d[p:p-2*n].decode('utf-16-le').rstrip('\0');p+=-2*n;return s
    s=d[p:p+n].decode('utf-8','replace').rstrip('\0');p+=n;return s
mount=fstr()
n,=struct.unpack_from('<i',d,p);p+=4;dirs=[struct.unpack_from('<IIII',d,p+16*i) for i in range(n)];p+=16*n
n,=struct.unpack_from('<i',d,p);p+=4;files=[struct.unpack_from('<III',d,p+12*i) for i in range(n)];p+=12*n
n,=struct.unpack_from('<i',d,p);p+=4;names=[fstr() for i in range(n)]
NONE=0xffffffff;out=[]
def walk(i,path):
    nm,child,sib,ff=dirs[i]
    here=path+(names[nm]+'/' if nm!=NONE else '')
    f=ff
    while f!=NONE:
        fn,nx,ud=files[f];out.append(here+names[fn]);f=nx
    c=child
    while c!=NONE: walk(c,here);c=dirs[c][2]
walk(0,mount)
print('\n'.join(out))
