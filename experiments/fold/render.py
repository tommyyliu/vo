"""Render the board study from the two Sound foley sessions. Units are ms, Hz and dB."""
from pathlib import Path
from scipy.io import wavfile
from scipy import signal
import numpy as np
from scipy.ndimage import gaussian_filter1d
sr=24000
def read(f):
    s,x=wavfile.read(f)
    return signal.resample_poly(x.astype(float)/32768,sr,s,axis=0)
def write(f,x):
    assert abs(x).max()<.999, (f,abs(x).max())
    wavfile.write(f,sr,np.rint(32767*x).astype('int16'))
def db(x):return 10*np.log10(max(1e-14,x))
def kweight(x):
    # BS.1770 filter response at 24 kHz, without time gates or loudness integration.
    for freq,Q in [(1681.97445,.70717524),(38.13547,.50032704)]:
        k=np.tan(np.pi*freq/sr); d=1+k/Q+k*k
        v=10**(3.99984385/20); b=v**.49966677
        num=np.array([v+b*k/Q+k*k,2*(k*k-v),v-b*k/Q+k*k])/d if freq>1000 else [1,-2,1]
        x=signal.lfilter(num,[1,2*(k*k-1)/d,(1-k/Q+k*k)/d],x,axis=0)
    return x
def energy(x):return np.sum(kweight(x)**2)
def norm(x,e=1):return x*np.sqrt(e/energy(x))
def times(ms):return np.arange(round(ms*24))/24
def rise(t,length):return np.sin(np.clip(t/length,0,1)*np.pi/2)**2
def env(t,a,d):return rise(t,a)*np.exp(-t/d)
def trim(x,a=.4,d=8):
    t=np.arange(len(x))/24
    return x*rise(t,a)*rise(t[::-1],d)
def band(x,lo=90,hi=5600):
    return signal.sosfilt(signal.butter(2,(lo,hi),'bandpass',fs=sr,output='sos'),x)
def tone(t,f,delta=0,sweep=10,phase=0):
    return np.sin(.002*np.pi*(f*t+delta*sweep*(1-np.exp(-t/sweep)))+phase)
def layer(x,length,delay=0):
    return np.pad(x,(int(delay*24),length))[:length]
def sample(x,a,b,rate=1):
    return signal.resample_poly(x[int(a*24):int(b*24)],100,round(rate*100))

old=Path("inputs")
ref=read(old/'fold0.wav')
E=energy(ref)
T=times(165)
N=len(T)

def bb(x,lo,hi):
    return signal.sosfiltfilt(signal.butter(2,(lo,hi),'bandpass',fs=sr,output='sos'),x)
def unit(x):return norm(trim(x,.48,7))
def filt(x,frequency,Q,db):
    b,a=signal.iirpeak(frequency,Q,fs=sr)
    return x+(10**(db/20)-1)*signal.filtfilt(b,a,x)
def put(name,x):
    assert np.max(abs(x))<.98,name
    write('assets/'+name+'.wav',x)
def frame(index):
    i=index%2
    dry=read(old/f'fold{i}.wav')
    base=layer(dry,N)
    oldbend=read(old/f'foldC{i}.wav')-base
    orig=read(old/f'slate{1+i}.wav')
    t=T
    # Tight field of stone contacts captured in a single Foley session.
    pebble=read(old/f"pebble{index}.wav").mean(1)[24:]
    raw=layer(sample(pebble,0,107,[1.1,1.07,1.08,1.11][index]),N)
    dust=bb(raw,1050,5300)*np.exp(-t/14)
    grit=bb(raw,480,3700)*rise(t,1)*np.exp(-t/24)
    # Move the focus away from the 730 Hz partial.
    muted=filt(base,730,3.2,-9)
    low=bb(muted,135,1350)
    press=unit(env(t,2.55,12.5)*(tone(t,352,132,5.8)+.32*tone(t,514,104,6,.41)))
    cloth=bb(raw,510,1950)*np.exp(-t/13)
    heel=bb(layer(orig,N),155,1140)
    matte=unit(low)*.91+.50*press+.27*unit(cloth)
    # The hard alternative brings out the mineral edge.
    edge=env(t,1.2,5.6)*(tone(t,1280+index*13,138,2)+.42*tone(t,2170-13*index,105,2.3))
    flint=.58*unit(muted)+.64*unit(grit)+.29*unit(edge)+.32*unit(dust)+.40*unit(heel)
    # Extend the body without a fresh onset. Mix several close modes of
    # a damped slab with a short, decorrelated reflection of the contact.
    ring=env(t,4.3,19)*(tone(t,333,40,6,.75)+.56*tone(t,486,56,11)+.31*tone(t,777+index*4,68,6)+.19*tone(t,1105,30,4))
    room=np.random.default_rng(131).normal(size=N)*env(t,4.9,7.3)
    grain=bb(signal.fftconvolve(raw,room)[:N],310,2450)*np.exp(-t/34)
    velvet=(.82*unit(matte)+.58*unit(ring)+.28*unit(bb(grain,260,1200)))*rise(t,2.6)
    fired=.53*unit(muted)+.25*unit(base)+.32*unit(grit)+.18*unit(dust)+.19*unit(edge)+.61*unit(ring)+.47*unit(grain)
    gloss=layer(sample(read(old/'china0.wav').mean(1),1,109,.77),N)*np.exp(-t/16)
    china=.8*unit(flint)+.35*unit(bb(gloss,660,3700))+.27*unit(grain)+.45*unit(ring)
    contacts={'fold':base,'flint':flint,'velvet':velvet,'fired':fired,'china':china}
    # Pressure follows the original direction. Replace the clean portamento
    # with a slower rolloff of the high partials than the low ones at first,
    # then let the upper modes disappear. Use only the body of the tap.
    rough=layer(pebble[:24*118],N,5)
    rough=bb(rough,260,1800)
    rms=np.sqrt(gaussian_filter1d(rough**2,24*3))
    rough=rough/(rms+.017*max(rms))
    g=rise(t-5.5,25)*np.exp(-t/28)
    vel=[.99,1.011,1,.998][index]
    vib=vel*t
    dark= g*(tone(vib,294,432,16)+.44*tone(vib,403,374,16,.35)+.39*np.exp(-t/24)*tone(vib,730,104,18))
    grip=g*bb(rough,275,1040)
    seal=.88*unit(dark)+.41*unit(grip)
    # Curved bend, a faster, less pitched second half with a short granular release.
    q=rise(t-5,16)*np.exp(-t/18)
    pinch=(tone(vib,355,554,17)+.47*tone(vib,495,610,11))*q
    curl=.8*unit(pinch)+.37*unit(q*bb(rough,390,1640))
    # Slow compression. The moving band gives a faint slide without a second strike.
    w=rise(t-5,40)*np.exp(-t/34)*rise(129-t,35)
    arc=w*(tone(vib,252,624,25)+.66*tone(vib,318,852,19,.41))
    suede=.56*unit(arc)+.68*unit(w*bb(rough,260,1560))
    # Carry a little of the old scoop inside a wider resonant pressure change.
    pinch2=rise(t-5.5,31)*np.exp(-t/25)
    swell=pinch2*(tone(vib,287,583,23)+.39*tone(vib,440,618,18,.4)+.27*tone(vib,323,427,14,.6))
    tuck=.82*unit(swell)+.38*unit(grip)+.19*unit(bb(grain,220,1080)*pinch2)
    tails={'fold':oldbend,'seal':seal,'curl':curl,'suede':suede,'tuck':tuck}
    for k,x in contacts.items():
        y=dry if k=='fold' else norm(trim(x[:len(dry)],.85,13),E)
        put(f'{k}-p{index}',y)
    for k,x in tails.items():
        y=oldbend if k=='fold' else norm(trim(x*rise(T-5,1.5),.45,12),E*10**(-3/10))
        put(f'{k}-b{index}',y)
def clip(face,tail,i,capture,amount=1):
    x=read(f'assets/{face}-p{i}.wav')
    if capture:x=layer(x,N)+read(f'assets/{tail}-b{i}.wav')*amount
    return x

Path("assets").mkdir(exist_ok=True)
for i in range(4): frame(i)
presets=[('Fold','fold','fold',1),('Velvet','velvet','seal',.94),('Shell','china','curl',1),('Honed','fired','tuck',.92)]
roll=np.zeros((sr*16,2))
for z,(label,f,b,amp) in enumerate(presets):
    p=Path(label);p.mkdir(exist_ok=True)
    count=2 if label=='Fold' else 4
    for i in range(count):
        for capture in [False, True]:
            x=clip(f,b,i,capture,amp)
            saveas=p/(('capture' if capture else 'place')+f'-{i+1}.wav')
            wavfile.write(saveas,sr,np.floor(x*32768+.5).astype("int16"))
            if label=='Fold':assert saveas.read_bytes()==(old/('fold'+('C' if capture else '')+str(i)+'.wav')).read_bytes()
    for at,v,c,pan in [(180,0,0,0),(780,0,1,0),(1530,1,0,-.1),(1930,2,0,.1),(2330,3,1,.04),(2880,0,0,.13),(3110,2,0,-.15),(3340,1,1,0)]:
        x=read(p/(('capture' if c else 'place')+f'-{1+v%count}.wav'))
        t=z*sr*4+at*24
        roll[t:t+len(x)]=x[:,None]*np.array([np.cos(np.pi*(1+pan)/4),np.sin(np.pi*(1+pan)/4)])
    print(label,'max variation in placement energy',np.ptp([db(energy(read(path))) for path in p.glob('place*')]))
write('Fold-comparison.wav',roll)
print('peak',db(np.max(abs(roll))**2))
