import struct, json, sys, numpy as np
def fix(path):
    b=bytearray(open(path,'rb').read()); jl=struct.unpack_from('<I',b,12)[0]; j=json.loads(b[20:20+jl]); bs=20+jl+8
    acc=j['accessors']; bv=j['bufferViews']
    ia=acc[j['meshes'][0]['primitives'][0]['indices']]; pa=acc[j['meshes'][0]['primitives'][0]['attributes']['POSITION']]
    dt=np.uint16 if ia['componentType']==5123 else np.uint32
    iv=bv[ia['bufferView']]; io=bs+iv.get('byteOffset',0)
    I=np.frombuffer(b,dtype=dt,count=ia['count'],offset=io).reshape(-1,3).copy()
    pv=bv[pa['bufferView']]; P=np.frombuffer(b,dtype=np.float32,count=pa['count']*3,offset=bs+pv.get('byteOffset',0)).reshape(-1,3)
    A,B,C=P[I[:,0]],P[I[:,1]],P[I[:,2]]
    e=np.stack([np.linalg.norm(B-A,axis=1),np.linalg.norm(C-B,axis=1),np.linalg.norm(A-C,axis=1)],1); mx=e.max(1)
    area=0.5*np.linalg.norm(np.cross(B-A,C-A),axis=1); h=2*area/np.maximum(mx,1e-9)
    bad=((mx>0.1)&(h<0.02*mx))|(mx>0.24)
    print(path,'tris',len(I),'removed',int(bad.sum()),'max edge kept',float(mx[~bad].max()))
    I[bad]=I[bad][:,[0,0,0]]   # degenerate
    b[io:io+I.nbytes]=I.astype(dt).tobytes(); open(path,'wb').write(b)
for n in sys.argv[1:]: fix(n)
