"""Timeline of each run on CLOCK_UPTIME_RAW. JS performance.now and node performance.now are put on it through the wall
clock: their wall offset is max(Date.now - perf) over the run (Date.now floors), native gives wall and mono together."""
import re,sys,json,statistics as st
from pathlib import Path as P
def read(d):
 s=(d/'log').read_text();assert s.count('1 passed, 0 failed')==1,d
 ev=[]
 nat=[(int(a),int(b),c,q) for a,b,c,q in re.findall(r'SPAN (\d+) (\d+) native (\S+) ([^\n]*)',s)]
 for a,b,c,q in nat:ev.append((a/1000,'native',c,q))
 py=[l.split(None,3) for l in (d/'py').read_text().splitlines()]
 for _,a,b,q in py:ev.append((int(a)/1000,'py',q,''))
 off=st.median([int(b)/1000-int(a)/1000 for _,a,b,_ in py]+[b/1000-a/1000 for a,b,_,_ in nat]) # wall-mono ms
 js=[(float(a),int(b),q) for a,b,q in re.findall(r'(?:MARK|SPANJS) ([\d.]+) (\d+) ([^\n]*)',s)]
 # the test's JS and the app's are two contexts, each with its own performance origin
 own=lambda q:q.split()[0] in ('launch','home','settle','open','ready-test','played','end')
 jo={k:max([b-a for a,b,q in js if own(q)==k]) for k in (True,False)}
 marks={}
 for a,b,q in js:
  t=a+jo[own(q)]-off;n,_,rest=q.partition(' ');ev.append((t,'js',n,rest));marks.setdefault(n,t)
 nd=[(float(a)+float(o),int(b),q) for a,o,b,q in re.findall(r'SPANNODE ([\d.]+) ([\d.]+) (\d+) ([^\n]*)',(d/'server.log').read_text())]
 if nd:
  no=max(b-a for a,b,_ in nd)
  for a,b,q in nd:n,_,rest=q.partition(' ');ev.append((a+no-off,'node',n,rest))
 draws=[]
 for t,f,p,c,w in re.findall(r'TRACE (\d+) (\d+) ([01]) ([01])([^\n]*)',s):
  pics=sorted(x.split(':') for x in w.split())
  draws.append((int(t)/1000-off,int(f),int(p),int(c),tuple(int(x[1]) for x in pics),all(x[3]=='1' for x in pics)))
  ev.append((int(t)/1000-off,'draw','TRACE',f'{f} play={p} cached={c} {[x[1] for x in pics]}'))
 ev.sort();ok=lambda x,f:x[1]==f and x[4]==(f,f)
 r=dict(tag=d.name.split('_')[0],tree=d.name.split('_')[1],cache=d.name.split('_')[2],load=float((d/'load').read_text()),after=float((d/'after').read_text()),
  open=next(x[0] for x in draws if x[0]>marks['open'] and ok(x,0))-marks['open'],
  reopen=next(x[0] for x in draws if x[0]>marks['reopen'] and ok(x,x[1]))-marks['reopen'],
  surface=all(x[5] for x in draws))
 res=[]
 for k in range(2,11):
  a,b=marks[f'resume{k}'],marks.get(f'pause{k+1}',marks['stop'])
  pl=[x for x in draws if a<=x[0]<b and x[2]]
  hit=next((x[0] for x in pl if ok(x,30*k+1)),None);assert hit,(d,k)
  res.append(hit-a)
  paused=[x for x in draws if marks[f'pause{k}']<=x[0]<a][-1];assert ok(paused,30*k),(d,k,paused)
 r['resume']=res
 pl=[x for k in range(2,11) for x in draws if marks[f'resume{k}']<=x[0]<marks.get(f'pause{k+1}',marks['stop']) and x[2]]
 if r['cache']=='cold':assert next(t for t,w,n,_ in ev if n=='evicted')<marks['open'],d
 r['bad']=sum(not ok(x,x[1]) for x in pl);r['played']=len(pl)
 return r,ev,marks
if __name__=='__main__':
 r,ev,m=read(P(sys.argv[1]));print(r)
 a,b=(m[sys.argv[2]],m[sys.argv[2]]+float(sys.argv[3])) if len(sys.argv)>2 else (0,1e18)
 for t,w,n,q in ev:
  if a-5<=t<=b:print(f'{t-a:9.2f} {w:6} {n:20} {q[:110]}')
