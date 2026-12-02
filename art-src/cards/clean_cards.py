import cv2, numpy as np
STARS={'cuoi':[(1680,2288,48)],'nho':[(1552,2160,48),(1680,2288,48)],'be':[(1584,2276,52),(1584,2416,52)]}
def star(m,cx,cy,r):
    pts=np.array([[cx,cy-r],[cx+r//4,cy-r//4],[cx+r,cy],[cx+r//4,cy+r//4],[cx,cy+r],[cx-r//4,cy+r//4],[cx-r,cy],[cx-r//4,cy-r//4]],np.int32)
    cv2.fillPoly(m,[pts],255)
for n,stars in STARS.items():
    im=cv2.imread(n+'.png',cv2.IMREAD_COLOR); h,w=im.shape[:2]
    m=np.zeros((h,w),np.uint8)
    for cx,cy,r in stars: star(m,cx,cy,r)
    m=cv2.dilate(m,np.ones((15,15),np.uint8))
    im=cv2.inpaint(im,m,11,cv2.INPAINT_TELEA)
    # white outside the rounded black border -> transparent
    ff=im.copy(); mask=np.zeros((h+2,w+2),np.uint8)
    for seed in [(0,0),(w-1,0),(0,h-1),(w-1,h-1)]:
        if ff[seed[1],seed[0]].min()>200: cv2.floodFill(ff,mask,seed,(255,0,255),(30,30,30),(30,30,30))
    alpha=np.where(mask[1:-1,1:-1]>0,0,255).astype(np.uint8)
    rgba=np.dstack([im,alpha]); W=720; rgba=cv2.resize(rgba,(W,round(h*W/w)),interpolation=cv2.INTER_AREA)
    cv2.imwrite(f'card_{n}.webp',rgba,[cv2.IMWRITE_WEBP_QUALITY,84])
    cv2.imwrite(f'_chk_{n}.png',cv2.resize(im[h-420:,w-420:],None,fx=0.6,fy=0.6))
import os; print({f:os.path.getsize(f) for f in os.listdir('.') if f.startswith('card_')})
