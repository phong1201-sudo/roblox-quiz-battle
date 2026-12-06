import struct,json,sys,numpy as np
def load(path):
    b=open(path,'rb').read(); jl=struct.unpack_from('<I',b,12)[0]; j=json.loads(b[20:20+jl]); bs=20+jl+8
    pr=j['meshes'][0]['primitives'][0]; acc=j['accessors']; bv=j['bufferViews']
    ia=acc[pr['indices']]; pa=acc[pr['attributes']['POSITION']]
    I=np.frombuffer(b,dtype=np.uint16 if ia['componentType']==5123 else np.uint32,count=ia['count'],offset=bs+bv[ia['bufferView']].get('byteOffset',0)).reshape(-1,3)
    P=np.frombuffer(b,dtype=np.float32,count=pa['count']*3,offset=bs+bv[pa['bufferView']].get('byteOffset',0)).reshape(-1,3).copy()
    q=j['nodes'][0].get('rotation')
    if q:
        x,y,z,w=q; R=np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]]); P=P@R.T
    return I,P
def seg(p,a,b):
    d=np.array(b)-np.array(a); L=(d*d).sum() or 1e-12; u=np.clip(((p-np.array(a))@d)/L,0,1); return np.linalg.norm(p-(np.array(a)+u[:,None]*d),axis=1)
def classify(n):
    I,P=load(f'lite/{n}.glb'); r=json.load(open(f'{n}.rig.json'))
    good=~((I[:,0]==I[:,1])&(I[:,1]==I[:,2])); C=P[I].mean(1)
    lab=np.full(len(I),-1)
    for k,pt in enumerate(r['parts']):
        m=np.zeros(len(I),bool)
        for lo,hi in pt.get('boxes',[]): m|=np.all((C>=lo)&(C<=hi),1)
        for cap in pt.get('capsules',[]):
            p0,p1,rad=cap[:3]; mm=seg(C[:,:2],p0,p1)<=rad
            if len(cap)>3: mm&=(C[:,2]>=cap[3][0])&(C[:,2]<=cap[3][1])
            m|=mm
        lab[(lab<0)&m]=k
    tk=[p['name'] for p in r['parts']].index('torso'); lab[lab<0]=tk
    return I,P,C,lab,r,good
if __name__=='__main__':
    n=sys.argv[1]; I,P,C,lab,r,good=classify(n); names=[p['name'] for p in r['parts']]
    for k,nm in enumerate(names): print(nm,int(((lab==k)&good).sum()))
    t=names.index('torso'); m=(lab==t)&good
    x0,x1=float(sys.argv[2]),float(sys.argv[3])
    out=m&((C[:,0]<x0)|(C[:,0]>x1))
    print('torso tris outside x',x0,x1,':',int(out.sum()))
    if out.sum(): 
        import collections
        print(np.round(C[out][:40],3))
