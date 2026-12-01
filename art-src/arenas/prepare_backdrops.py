import cv2, numpy as np, os
W=1600
def load(p):
    im=cv2.imread(p, cv2.IMREAD_COLOR); h,w=im.shape[:2]
    im=cv2.resize(im,(W,round(h*W/w)),interpolation=cv2.INTER_AREA); return im
def unmark(im):  # remove the generator's sparkle mark (same spot, bottom-right, in every picture)
    h,w=im.shape[:2]; m=np.zeros((h,w),np.uint8)
    cx,cy,r=int(w*0.959),int(h*0.925),int(w*0.022)
    pts=np.array([[cx,cy-r],[cx+r//4,cy-r//4],[cx+r,cy],[cx+r//4,cy+r//4],[cx,cy+r],[cx-r//4,cy+r//4],[cx-r,cy],[cx-r//4,cy-r//4]],np.int32)
    cv2.fillPoly(m,[pts],255); m=cv2.dilate(m,np.ones((9,9),np.uint8))
    return cv2.inpaint(im,m,9,cv2.INPAINT_TELEA)
def save(name,im,q=80): cv2.imwrite(name,im,[cv2.IMWRITE_WEBP_QUALITY,q]); return os.path.getsize(name)
def save_rgba(name,bgr,alpha,q=80):
    rgba=np.dstack([bgr,alpha]); cv2.imwrite(name,rgba,[cv2.IMWRITE_WEBP_QUALITY,q]); return os.path.getsize(name)
os.makedirs('out',exist_ok=True); sizes={}
# FROST: base only (snow is drawn by code)
f=unmark(load('frost_src.png')); sizes['frost.webp']=save('out/frost.webp',f)
# THUNDER: split the lightning out of the picture -> calm base + bolt layer to flash
t=unmark(load('thunder_src.webp')); hsv=cv2.cvtColor(t,cv2.COLOR_BGR2HSV)
b,g,r=[t[:,:,i].astype(int) for i in range(3)]
bolt=((hsv[:,:,2]>175)&(b>=r)&(b-r>-10)).astype(np.uint8)*255
h=t.shape[0]; bolt[int(h*0.68):,:]=np.where(cv2.cvtColor(t,cv2.COLOR_BGR2GRAY)[int(h*0.68):,:]>215,255,0)  # on the floor keep only the brightest sparks
bolt=cv2.dilate(bolt,np.ones((3,3),np.uint8))
soft=cv2.GaussianBlur(bolt,(0,0),2.5)
base=cv2.inpaint(t,cv2.dilate(bolt,np.ones((7,7),np.uint8)),9,cv2.INPAINT_TELEA)
base=(base*0.82).astype(np.uint8)          # a bit darker when no lightning
sizes['thunder.webp']=save('out/thunder.webp',base)
glow=cv2.GaussianBlur(bolt,(0,0),9)
alpha=np.clip(soft.astype(int)+glow.astype(int)//2,0,255).astype(np.uint8)
sizes['thunder_bolts.webp']=save_rgba('out/thunder_bolts.webp',t,alpha)
# FIRE: lava/flame glow layer to pulse
fi=unmark(load('fire_src.png')); b,g,r=[fi[:,:,i].astype(int) for i in range(3)]
lava=((r>200)&(g>60)&(b<140)&(r-b>110)).astype(np.uint8)*255
lava=cv2.GaussianBlur(cv2.dilate(lava,np.ones((5,5),np.uint8)),(0,0),3)
sizes['fire.webp']=save('out/fire.webp',fi)
sizes['fire_glow.webp']=save_rgba('out/fire_glow.webp',fi,lava)
print(sizes, 'total KB', sum(sizes.values())//1024, 'size', f.shape)
cv2.imwrite('out/_thunder_base_check.jpg',base); cv2.imwrite('out/_thunder_mask.jpg',alpha)
