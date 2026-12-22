# contact sheet: waveform over log-frequency spectrogram for each sound
import sys,subprocess,numpy as np
from PIL import Image,ImageDraw,ImageFont
SR=44100
def load(p,ch=1,sr=SR):
    r=subprocess.run(['ffmpeg','-v','error','-i',p,'-ac',str(ch),'-ar',str(sr),'-f','f32le','-'],capture_output=True)
    a=np.frombuffer(r.stdout,np.float32)
    return a if ch==1 else a.reshape(-1,ch)
def spec(a,W,H,sr=SR,fmin=50,fmax=16000,n=2048):
    if len(a)<n: a=np.pad(a,(0,n-len(a)))
    hops=np.linspace(0,len(a)-n,W).astype(int)
    win=np.hanning(n)
    S=np.stack([np.abs(np.fft.rfft(a[h:h+n]*win)) for h in hops],1)
    f=np.geomspace(fmin,fmax,H+1);b=(f*n/sr)
    out=np.zeros((H,W))
    for i in range(H):
        lo=int(b[i]);hi=max(lo+1,int(np.ceil(b[i+1])))
        out[H-1-i]=S[lo:hi].max(0)
    d=20*np.log10(out+1e-9);m=d.max()
    return np.clip((d-m+75)/75,0,1)
def pal(v):
    x=[0,.25,.5,.75,1];c=np.array([[0,0,12],[60,10,110],[190,40,90],[250,150,30],[255,255,210]],float)
    return np.stack([np.interp(v,x,c[:,k]) for k in range(3)],-1).astype(np.uint8)
def sheet(files,out,cols=3,W=420,H=170,trim=None):
    rows=(len(files)+cols-1)//cols
    im=Image.new('RGB',(cols*(W+8),rows*(H+62)),(24,24,28));d=ImageDraw.Draw(im)
    ft=ImageFont.load_default(13)
    for i,p in enumerate(files):
        lab=p
        s=None
        if '@' in p: p,s=p.split('@');s=[float(q) for q in s.split('-')]
        a=load(p)
        if s: a=a[int(s[0]*SR):int(s[1]*SR)]
        x,y=(i%cols)*(W+8),(i//cols)*(H+62)
        if not len(a): d.text((x,y),'EMPTY '+lab,fill='red',font=ft);continue
        pk=np.abs(a).max();rms=np.sqrt((a**2).mean())
        d.text((x+3,y+1),f"{'/'.join(lab.split('/')[-1:])[:48]} {len(a)/SR:.2f}s pk{20*np.log10(pk+1e-9):.0f} rms{20*np.log10(rms+1e-9):.0f}",fill='white',font=ft)
        e=np.array_split(np.abs(a),W);e=np.array([q.max() if len(q) else 0 for q in e])/(pk+1e-9)
        for k,v in enumerate(e): d.line([(x+k,y+37-18*v),(x+k,y+37+18*v)],fill=(120,200,255))
        im.paste(Image.fromarray(pal(spec(a,W,H))),(x,y+58))
        for f in (100,1000,10000):
            yy=y+58+H-1-int(H*np.log(f/50)/np.log(320));d.line([(x,yy),(x+6,yy)],fill='white')
    im.save(out)
if __name__=='__main__': sheet(sys.argv[2:],sys.argv[1])
