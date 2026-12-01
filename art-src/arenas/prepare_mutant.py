import cv2, numpy as np, os
from prep import load, unmark, save, save_rgba
m=unmark(load('mutant_src.webp')); h,w=m.shape[:2]
hsv=cv2.cvtColor(m,cv2.COLOR_BGR2HSV); H,S,V=[hsv[:,:,i].astype(int) for i in range(3)]
green=(H>=40)&(H<=85)&(S>110)&(V>120)
purple=(H>=125)&(H<=160)&(S>80)&(V>120)
torch=((green|purple)).astype(np.uint8)*255; torch[int(h*0.62):,:]=0          # torches & DNA pillars (upper part)
dna=(green).astype(np.uint8)*255; dna[:int(h*0.62),:]=0                     # glowing DNA under the ice
blur=lambda x,s:cv2.GaussianBlur(cv2.dilate(x,np.ones((3,3),np.uint8)),(0,0),s)
print(save('out/mutant.webp',m), save_rgba('out/mutant_torch.webp',m,blur(torch,2.5)), save_rgba('out/mutant_dna.webp',m,blur(dna,2.0)), m.shape)
