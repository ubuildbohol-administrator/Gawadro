"""The whole soundtrack, made from oscillators and noise. 120 BPM, B minor to D. Hits: 2, 6, 8, 14 (the drop), 20, 26. Instruments come from the UBuild film."""
import numpy as np, wave, sys
from scipy.signal import butter, sosfilt, fftconvolve
SR=48000; L=30.0; N=int(SR*L); rng=np.random.default_rng(7)
mus=np.zeros((N,2)); drm=np.zeros((N,2)); fx=np.zeros((N,2)); wet=np.zeros((N,2)); duck=np.ones(N)
T=lambda d: np.arange(int(d*SR))/SR
def put(bus,t,x,g=1.,pan=0.,send=0.):
    i=int(t*SR); 
    if x.ndim==1: a=(pan+1)*np.pi/4; x=np.stack([x*np.cos(a),x*np.sin(a)],1)*1.414
    if i<0: x=x[-i:]; i=0
    n=min(len(x),N-i)
    if n<=0: return
    bus[i:i+n]+=x[:n]*g; wet[i:i+n]+=x[:n]*g*send
def filt(x,f,kind='low',o=2): return sosfilt(butter(o,np.clip(np.array(f)/(SR/2),1e-4,.99),kind,output='sos'),x,axis=0)
def sweep(x,f0,f1,q=.7,kind='band'):
    """State-variable filter whose frequency moves through the sound."""
    n=len(x); f=f0*(f1/f0)**np.linspace(0,1,n) if np.isscalar(f0) else f0; g=2*np.sin(np.pi*np.minimum(f,SR/6.5)/SR); lo=ba=0.; out=np.empty(n); d=1/q
    for i in range(n):
        lo+=g[i]*ba; hi=x[i]-lo-d*ba; ba+=g[i]*hi; out[i]=ba if kind=='band' else lo if kind=='low' else hi
    return out
env=lambda d,a,r: np.minimum(1,T(d)/a)*np.exp(-T(d)/r)
def fade(x,a=.004,b=.01): n=int(a*SR);m=int(b*SR); x=x.copy(); x[:n]*=np.linspace(0,1,n)[(...,)+(None,)*(x.ndim-1)]; x[-m:]*=np.linspace(1,0,m)[(...,)+(None,)*(x.ndim-1)]; return x
hz=lambda m: 440*2**((m-69)/12)
# ---------- instruments ----------
def kick(d=.42,f=48,p=170): t=T(d); return np.tanh(2.2*np.sin(2*np.pi*(f*t+p*.028*(1-np.exp(-t/.028))))*np.exp(-t/.13))*.8+fade(rng.normal(size=len(t))*np.exp(-t/.0025),.0005)*.12
def clap(): t=T(.3); x=filt(rng.normal(size=len(t)),[900,5200],'band'); e=sum((t>=o)*np.exp(-np.maximum(t-o,0)/(.007 if o<.02 else .085)) for o in (0,.010,.021)); return x*e*.75
def hat(o=False): d=.22 if o else .06; return filt(rng.normal(size=int(d*SR)),7800,'high')*np.exp(-T(d)/(.07 if o else .016))
def tick(f=2600,d=.05): t=T(d); return np.sin(2*np.pi*f*t)*np.exp(-t/.007)+.4*filt(rng.normal(size=len(t)),4200,'high')*np.exp(-t/.003)
def knock(m,d=.35): # a wooden block, tuned
    t=T(d); f=hz(m); return (np.sin(2*np.pi*f*t)*np.exp(-t/.085)+.45*np.sin(2*np.pi*f*2.76*t)*np.exp(-t/.03)+.2*np.sin(2*np.pi*f*5.4*t)*np.exp(-t/.012))+.3*filt(rng.normal(size=len(t)),1800,'low')*np.exp(-t/.006)
def boom(d=2.6,f=36): t=T(d); return np.tanh(1.9*np.sin(2*np.pi*(f*t+110*.06*(1-np.exp(-t/.06))))*np.exp(-t/.62))+.28*filt(rng.normal(size=len(t)),420,'low')*np.exp(-t/.28)*3
def slam(): t=T(.8); return kick(.8,42,230)*1.1+filt(rng.normal(size=len(t)),[180,3400],'band')*np.exp(-t/.075)*1.1
def whoosh(d,up=.55,lo=220,hi=3400,seed=0):
    """Air going past: pitch and level rise to `up`, then fall away. Two different noises make it wide."""
    n=int(d*SR); k=np.linspace(0,1,n); e=np.where(k<up,(k/up)**2.6,np.exp(-(k-up)/(1-up)*4.2)); f=lo*(hi/lo)**np.where(k<up,(k/up)**1.4,1-(k-up)/(1-up)*.75); r=np.random.default_rng(seed); y=np.stack([sweep(r.normal(size=n),f,None,1.15) for _ in 'LR'],1); p=np.linspace(-.7,.7,n)*(1 if seed%2 else -1); y[:,0]*=1-np.maximum(p,0);y[:,1]*=1+np.minimum(p,0); return fade(y*e[:,None]*1.5)
def riser(d,lo=160,hi=6500): n=int(d*SR);k=np.linspace(0,1,n); y=np.stack([sweep(np.random.default_rng(s).normal(size=n),lo*(hi/lo)**k,None,1.6) for s in(3,4)],1)*(k**2.2)[:,None]; ph=np.cumsum(hz(45)*2**(k*2))/SR; s=sum(((ph*x)%1*2-1) for x in(1,1.007,.993))/3; s=filt(s,2600)*k**2*.28; return fade(y*.9+s[:,None],.01,.004)
def saw(m,d,det=(.994,1,1.006),r=0): t=T(d); return sum(((hz(m)*x*t+rng.random())%1)*2-1 for x in det)/len(det)
def pad(ch,d,cut=1500,a=.03,r=.25):
    out=np.zeros((int(d*SR),2)); 
    for m in ch: out[:,0]+=saw(m,d,(.9935,1.001,1.004)); out[:,1]+=saw(m,d,(1.0065,.999,.996))
    e=np.minimum(1,T(d)/a)*np.minimum(1,(d-T(d))/r); return filt(out/len(ch),cut)*e[:,None]
def pluck(m,d=.5,br=1.): t=T(d); f=hz(m); return sum(np.sin(2*np.pi*f*k*t)*np.exp(-t*(5+3.2*k)/br)/k**1.15 for k in range(1,8))*np.minimum(1,t/.002)*.55
def bell(m,d=1.6): t=T(d); f=hz(m); return np.sin(2*np.pi*f*t+1.6*np.sin(2*np.pi*f*3.5*t)*np.exp(-t/.16))*np.exp(-t/.42)*.6
def bass(m,d): t=T(d); f=hz(m); return np.tanh(1.7*(np.sin(2*np.pi*f*t)+.35*((f*2*t%1)*2-1)*np.exp(-t/.09)))*np.minimum(1,t/.004)*np.minimum(1,(d-t)/.02)*.55
def rev(x): return x[::-1].copy()
def pen(d,seed): # a nib on paper: gritty strokes that swell and stop
    n=int(d*SR); r=np.random.default_rng(seed); k=T(d); e=np.abs(np.sin(2*np.pi*(3.1*k+.6*np.sin(2*np.pi*.9*k))))**.6*(.6+.4*np.sin(2*np.pi*11*k)); x=filt(r.normal(size=n),[2300,7600],'band')+.35*filt(r.normal(size=n),[600,1500],'band'); return fade(x*e*(.75+.25*filt(r.normal(size=n),60)*8),.03,.06)
def flap(seed,d=.16): r=np.random.default_rng(seed); n=int(d*SR); k=T(d); return fade(filt(r.normal(size=n),[350,3800],'band')*np.exp(-k/.045)*(1+.8*np.sin(2*np.pi*r.uniform(38,60)*k)),.004,.02) # one sheet of paper
def stamp(): t=T(1.); return kick(1.,38,260)*1.2+filt(rng.normal(size=len(t)),[120,1500],'band')*np.exp(-t/.05)*1.6+bell(62,1.)*.25
def pump(t,a=.72):
    i=int(t*SR); k=T(.34); duck[i:i+len(k)]=np.minimum(duck[i:i+len(k)],1-a*np.exp(-k/.085))
# ---------- air: one wind that follows the real camera ----------
fl=np.load('flow.npy'); tt=np.arange(len(fl))/120; sp=np.interp(np.arange(N)/SR,tt,np.minimum(fl[:,0],9)); yw=np.interp(np.arange(N)/SR,tt,np.clip(fl[:,1]/3,-.7,.7)); sp=filt(np.pad(sp,(0,0)),6); yw=filt(yw,4)
wind=np.stack([sweep(np.random.default_rng(s).normal(size=N),220+330*np.clip(sp,0,9),None,.9) for s in(11,12)],1)*(np.clip(sp,0,9)/9)[:,None]**1.35; wind[:,0]*=1-np.maximum(yw,0); wind[:,1]*=1+np.minimum(yw,0); wind[int(26.6*SR):]*=.35; put(fx,0,wind,.36)
# ---------- 1. 200 names, due tomorrow (0 to 4) ----------
put(mus,0,pad([35,47,54,59],2.0,700,.4,.05),.5,send=.15); put(fx,0,boom(1.8,34),.5); put(fx,0,riser(.36),.3)
for i in range(3): put(fx,.36+i*.07,slam(),.55+.1*i,-.3+.3*i,.25)
put(fx,.72,knock(54,.35),.4,.2,.3)
for q in range(4): put(drm,.5+q*.5-.0,kick(.4,44,140),.55) if q else None
for i in range(24): put(fx,.1+i*.075,tick(1500+60*(i%7),.03),.10,.7*np.sin(i*2.1),.3)
put(fx,1.35,riser(.62,180,7000),.65); put(fx,2,boom(2.0,36),.8); put(fx,1.97,whoosh(.9,.12,3000,200,3),.8); put(fx,2,bell(78,1.6),.25,0,.6)
put(mus,2.02,pad([31,43,55,58,62],1.95,1100,.03,.2),.55,send=.2)
for i in range(13): put(fx,2.08+i*.018,knock(50+(i%4)*3,.15),.16,-.5+.08*i,.25)
for q in range(7): put(fx,2.25+q*.25,tick(2100 if q%2 else 1500,.06),.32,.25*(-1)**q,.3) # a clock
for q in(2.5,3,3.5): put(drm,q,kick(.4,44,150),.7)
put(fx,3.3,whoosh(.95,.6,200,4600,5),.7); put(fx,3.45,riser(.55),.35)
# ---------- 2 and 3. groove (4 to 14): Bm  G  D  A  Bm ----------
CH=[(4,(47,59,62,66,69)),(6,(43,55,59,62,66)),(8,(50,57,62,66,69)),(10,(45,57,61,64,69)),(11,(47,59,62,66,71)),(13,(43,55,59,62,66))]
def groove(CH,end,k=1.,skip=()):
    for n,(b,ch) in enumerate(CH):
        e=CH[n+1][0] if n+1<len(CH) else end; d=e-b
        put(mus,b,pad(ch[1:],d+.02,2200*k,.01,.04),.44*k,send=.12); put(mus,b,pad([c+12 for c in ch[2:]],d+.02,3400,.01,.04),.13*k,send=.2); ar=[ch[1],ch[3],ch[2],ch[4],ch[3]+12,ch[2],ch[4],ch[2]+12]
        for s in range(int(d*8)):
            put(mus,b+s*.125,pluck(ar[s%8]+12,.4),(.11+.06*(s%3==0))*k,.55*np.sin(s*1.7),.35)
            if s%8 in(0,3,6,7): put(mus,b+s*.125,bass(ch[0]-12,.115 if s%8==7 else .2),.62)
    for q in range(int((end-CH[0][0])*4)):
        t=CH[0][0]+q*.25
        if any(a<=t<b for a,b in skip): continue
        if q%2==0: put(drm,t,kick(),.9); pump(t)
        if q%4==2: put(drm,t,clap(),.52,send=.12)
        if q%2: put(drm,t,hat(True),.15,.2)
        for s in(0,.125): put(drm,t+s,hat(),.075 if s else .11,.45*(-1)**q)
groove(CH,14,1.,((13.5,14),))
put(fx,4,slam(),.6,send=.3)
for i in range(12): put(fx,4.35+i*.1+.12,knock([47,50,54,57,59,62][i%6],.22),.34,.45*(-1)**i,.2); put(fx,4.35+i*.1+.1,flap(200+i),.3,.45*(-1)**i)
for i in range(15): put(fx,4.58+i*.022,tick(1900+40*i,.03),.12,-.5+.07*i,.2)
put(fx,5.6,whoosh(.45,.85,260,4200,6),.5); put(fx,6,slam(),.95,send=.3); put(fx,6,bell(81,1.4),.42,.4,.5); put(fx,6.09,bell(86,1.4),.3,.4,.5); put(fx,7.15,whoosh(.85,.9,200,5200,7),.8)
put(fx,8,slam(),.95,send=.3); put(fx,8,boom(1.6,38),.5)
for i,m in enumerate([66,69,71,74,78]): u=8.5+.5*i; put(fx,u-.16,whoosh(.32,.55,420,4200,40+i),.6); put(fx,u+.03,knock(m-12,.3),.5,.3*(-1)**i,.25); put(fx,u+.02,flap(260+i,.22),.5); put(fx,u+.1,bell(m+12,.8),.16,.3*(-1)**i,.4)
put(fx,11,whoosh(1.0,.4,180,2600,48),.6)
for i in range(13): put(fx,11.08+i*.045,tick(700+130*i,.06),.22,-.6+.1*i,.35); put(mus,11.08+i*.045,pluck(66+[0,3,5,8,10,12,15,17,20,22,24,27,29][i]-5,.7,1.2),.07,-.6+.1*i,.5)
put(fx,13.0,rev(whoosh(.55,.4,180,3600,49)),.6); put(fx,13.5,slam(),.6,send=.2); put(fx,13.32,knock(62,.3),.4,0,.3); put(fx,12.9,riser(1.02,180,8000),.75); put(fx,13.86,tick(1700,.05),.5) # the press
# ---------- 4. one click, 200 certificates (14 to 20) ----------
put(fx,14,stamp(),1.1,send=.35); put(fx,14,boom(3.0,34),1.0,send=.2); put(fx,14,filt(rng.normal(size=(int(2.2*SR),2)),4800,'high')*np.exp(-T(2.2)/.6)[:,None],.2,send=.2)
for i in range(200): x=i/200; put(fx,14.02+x*1.05,flap(500+i,.13),.30*(1-.6*x),rng.uniform(-.9,.9),.15) # one sound per certificate
groove([(14,(47,59,62,66,71)),(15.5,(43,55,59,62,66)),(17,(50,57,62,66,69)),(18.5,(45,57,61,64,69))],20,1.15)
for i in range(9): put(fx,14.3+i*.022,knock(54+i,.2),.2,-.4+.1*i,.3)
for i in range(16): put(mus,15.5+i*.125,pluck([59,62,66,71,74,78][i%6]+12*(i//8),.6,1.3),.13,.7*np.sin(i*1.3),.5) # the climb
put(fx,16.7,riser(.8),.4); put(fx,17.5,whoosh(.6,.3,3000,240,66),.6)
for i in range(3): put(fx,17.6+i*.07,slam(),.62,-.3+.3*i,.3)
put(fx,17.95,bell(90,1.6),.2,.2,.5)
for i in range(60): put(fx,19.35+rng.random()*1.1,flap(720+i,.14),.2,rng.uniform(-.9,.9),.2)
# ---------- 5. nothing leaves your computer (20 to 24): the beat steps back ----------
for b,ch,d in((20,(31,43,55,62,66),1.5),(21.5,(33,45,57,64,69),1.35),(22.75,(35,47,59,62,66),1.3),(24,(31,43,59,62,67),1.0),(25,(33,45,57,61,64),.92)): put(mus,b,pad(ch,d+.04,900 if b<22 else 1500+500*(b-22.7),.05,.1),.62,send=.25)
put(fx,20.25,knock(47,.4),.5,-.2,.4); put(fx,20.7,knock(50,.4),.5,.2,.4)
for i in range(18): put(mus,20.25+i*.125,pluck([66,69,74,78,74,69][i%6],.9,1.4),.12,.6*np.sin(i*1.9),.6)
for q in(20,21,22): put(drm,q,kick(.5,42,130),.5)
put(fx,22.45,whoosh(1.0,.45,180,3800,77),.75)
cells=np.load('land.npy')
for i,u in enumerate(cells): put(fx,u,tick(900+7*i,.03),.10,.6*np.sin(i),.15); put(fx,u-.05,flap(900+i,.09),.12,.6*np.sin(i))
for q in range(16): put(drm,23+q*.125 if q<8 else 24+(q-8)*.125,hat(),.06+.006*q,.4*(-1)**q)
for u in(24,24.5,25,25.25,25.5,25.625,25.75): put(drm,u,kick(.35,46,150),.65)
for i in range(16): put(drm,25+i*.0555,clap(),.05+.02*i)
put(fx,24.7,riser(1.2,160,9000),.95)
# ---------- 6. Gawadro (26 to 30) ----------
put(fx,26,boom(3.6,33),1.15,send=.3); put(fx,26,stamp(),1.15,send=.35); put(fx,26,filt(rng.normal(size=(int(3*SR),2)),4300,'high')*np.exp(-T(3)/.8)[:,None],.13,send=.2); put(fx,26,bell(74,2.4),.35,.2,.6)
for i in range(40): put(fx,26.02+rng.random()*.9,flap(1200+i),.15,rng.uniform(-.9,.9),.2)
for b,ch,d in((26,(38,50,62,66,69,74),1.02),(27,(43,55,62,67,71,74),1.02),(28,(38,50,62,66,69,78),2.0)):
    put(mus,b,pad(ch,d,2500 if b<28 else 1700,.008,.05 if b<28 else 1.7),.75,send=.25); put(mus,b,bass(ch[0],min(d,1.6)),.5)
    if b<28:
        for q in range(2):
            u=b+q*.5
            if u>26: put(drm,u,kick(),.55); pump(u,.45)
            put(drm,u+.25,hat(True),.10)
        put(drm,b+.5,clap(),.3,send=.2)
    for s in range(8): put(mus,b+s*.125,pluck([ch[2],ch[3],ch[4],ch[5],ch[4],ch[3],ch[5],ch[4]][s]+12,.6,1.3),.13*(1-.08*s if b==28 else 1),.55*np.sin(s*1.9),.5)
for i in range(7): put(fx,26.36+i*.055,knock([62,66,69,71,74,78,81][i]-12,.22),.26,-.4+.13*i,.3)
put(fx,28.03,tick(1500,.06),.35,0,.3); put(fx,28,bell(86,2),.24,0,.6); put(fx,28.06,bell(93,2),.14,0,.6)
# ---------- room, glue, level ----------
ir=np.stack([np.random.default_rng(s).normal(size=int(2.2*SR)) for s in(1,2)],1)*np.exp(-T(2.2)/.42)[:,None]; ir=filt(filt(ir,350,'high'),6200); ir/=np.sqrt((ir**2).sum(0)); room=np.stack([fftconvolve(wet[:,c],ir[:,c])[:N] for c in(0,1)],1)
air=lambda x,g: x-(1-g)*filt(x,4200,'high') # a gentle shelf: less hiss, same punch
out=mus*duck[:,None]*.86+air(drm,.62)*.60+air(fx,.50)*.60+room*.55*(.4+.6*duck[:,None]); out=filt(out,28,'high')
side=(out[:,0]-out[:,1])/2; side+=.7*filt(side,250,'high'); mid=out.mean(1); out=np.stack([mid+side,mid-side],1)
def gate(a,b): i,j=int(a*SR),int(b*SR); r=int(.012*SR); out[i-r:i]*=np.linspace(1,0,r)[:,None]; out[i:j]*=0. # the breath before a hit
for a,b in((13.93,14),(25.90,26)): gate(a,b)
out[int(29.2*SR):]*=(np.linspace(1,0,N-int(29.2*SR))**1.6)[:,None]
from scipy.ndimage import maximum_filter1d, uniform_filter1d
out*=float(sys.argv[2]) if len(sys.argv)>2 else 1.5; pk=maximum_filter1d(np.abs(out).max(1),int(.006*SR)); g=np.minimum(1,.82/np.maximum(pk,1e-9)); g=uniform_filter1d(np.minimum(g,maximum_filter1d(-g,int(.01*SR))*-1),int(.005*SR)); print('limiter: loudest cut %.1f dB, touched %.0f%% of the time'%(20*np.log10(g.min()),(g<.98).mean()*100)); out=np.clip(out*g[:,None],-.95,.95)
w=wave.open(sys.argv[1],'wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((out*32767).astype('<i2').tobytes()); w.close()
