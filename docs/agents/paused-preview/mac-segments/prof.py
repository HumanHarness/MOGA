import json,sys,glob,collections
sys.path.insert(0,'tools')
from pathlib import Path as P
from parse import read
d=P(sys.argv[1]);lo,hi=float(sys.argv[2]),float(sys.argv[3])
r,ev,m=read(d);a=m['open'];print(r['open'])
for t,w,n,q in ev:
 if 'project_cover' in q or ('http' in n and 'browse' in q and t-a<1800) : print(round(t-a,1),w,n,q)
for f in glob.glob(str(d/'*.cpuprofile')):
 p=json.load(open(f));nodes={n['id']:n for n in p['nodes']};par={c:n['id'] for n in p['nodes'] for c in n.get('children',[])}
 t=p['startTime']/1000;self_=collections.Counter();inc=collections.Counter();tot=0
 for s,dt in zip(p['samples'],p['timeDeltas']):
  t+=dt/1000
  if not lo<=t-a<hi:continue
  tot+=dt/1000;seen=set();x=s
  nm=lambda n:nodes[n]['callFrame']['functionName']+' '+nodes[n]['callFrame']['url'].split('/m/')[-1].split('Ad/')[-1][-60:]+':'+str(nodes[n]['callFrame']['lineNumber']+1)
  self_[nm(s)]+=dt/1000
  while x:
   k=nm(x)
   if k not in seen:seen.add(k);inc[k]+=dt/1000
   x=par.get(x)
 print('window',tot);print('SELF');[print(round(v,1),k) for k,v in self_.most_common(15)];print('INCLUSIVE');[print(round(v,1),k) for k,v in inc.most_common(45)]
