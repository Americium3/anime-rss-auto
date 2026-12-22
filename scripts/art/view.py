import sys,numpy as np
import bpy
from PIL import Image
def load(p):
    im=bpy.data.images.load(p); w,h=im.size; a=np.empty(w*h*4,np.float32); im.pixels.foreach_get(a); return a.reshape(h,w,4)[::-1]
def tone(c,e=1.0):
    c=np.maximum(c,0)*e
    k=.72
    c=np.where(c>k,k+(1-k)*(1-np.exp(-(c-k)/(1-k))),c)
    return np.where(c<=.0031308,c*12.92,1.055*np.power(np.maximum(c,1e-9),1/2.4)-.055)
if __name__=='__main__':
    a=load(sys.argv[1]); e=float(sys.argv[3]) if len(sys.argv)>3 else 1
    bg=np.array([.35,.62,.9],np.float32); c=a[...,:3]*e+(1-a[...,3:4])*bg
    Image.fromarray(np.uint8(np.clip(tone(c),0,1)*255)).save(sys.argv[2],quality=92)
