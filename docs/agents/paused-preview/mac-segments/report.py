import sys,statistics as st,itertools,csv,json
from pathlib import Path as P
from parse import read
med=st.median
f=lambda v:f'{med(v):7.1f} [{min(v):.1f},{max(v):.1f}]'
def perm(d):
 o=abs(sum(d));n=len(d);return sum(abs(sum(a*b for a,b in zip(s,d)))>=o-1e-9 for s in itertools.product((1,-1),repeat=n))/2**n
def load(out):
 return {(r['tag'],r['tree'][0],r['cache']):(r,ev,m) for d in sorted((P(out)).glob('r[0-9]*_*')) for r,ev,m in [read(d)]}
def table(out):
 R=load(out);print('==',out,len(R),'runs; bad draws',sum(r['bad'] for r,_,_ in R.values()),'of',sum(r['played'] for r,_,_ in R.values()),'surface',all(r['surface'] for r,_,_ in R.values()),'load max',max(r['load'] for r,_,_ in R.values()),'after max',max(r['after'] for r,_,_ in R.values()))
 rows=[]
 for c in ('warm','idle','cold'):
  tags=sorted({k[0] for k in R if k[2]==c})
  for name,get in (('open',lambda r:r['open']),('reopen',lambda r:r['reopen']),('resume',lambda r:med(r['resume']))):
   a=[get(R[t,'A',c][0]) for t in tags];b=[get(R[t,'B',c][0]) for t in tags];d=[y-x for x,y in zip(a,b)]
   print(f'{c:5} {name:7} A {f(a)}  B {f(b)}  d {f(d)} slower {sum(x>0 for x in d)}/{len(d)} p={perm(d):.3f}')
   rows+=[(out,c,name,t,x,y,y-x) for t,x,y in zip(tags,a,b)]
 a=[x for (t,s,c),(r,_,_) in R.items() if s=='A' for x in r['resume']];b=[x for (t,s,c),(r,_,_) in R.items() if s=='B' for x in r['resume']]
 print('resume, every one: A',len(a),f(a),'B',len(b),f(b));return R,rows
if __name__=='__main__':
 R,r1=table('diag');F,r2=table('formal')
 csv.writer(open('results.csv','w')).writerows([('set','cond','metric','pair','A','B','delta')]+r1+r2)
 def seg(v,who='open'):
  r,ev,m=v;a=m['open'];e=[x for x in ev if x[0]>=a-1]
  t=lambda n,last=False,q='':[x[0]-a for x in e if x[2]==n and q in x[3] and x[0]<=a+r['open']+1][-1 if last else 0]
  return {'click→stage attach (services, project load)':t('attach'),'attach→source fetched+compiled':t('compile.end')-t('attach'),'compile→session open':t('session.opened')-t('compile.end'),'audio output':t('sounds.done')-t('session.opened'),'open: AVAsset+tracks':t('av.tracks',True)-t('cue.begin')+t('cue.begin')-t('sounds.done'),'open: read frame times':t('av.times.end',True)-t('av.tracks',True),'open: probe pixel format':t('av.open.end',True)-t('av.times.end',True),'first picture decoded (both)':max(x[0]-a for x in e if x[2]=='frame.end' and x[3].endswith(' 0') and x[0]<a+r['open'])-t('av.open.end',True),'waiting for 3 read-ahead frames':t('cue.end')-max(x[0]-a for x in e if x[2]=='frame.end' and x[3].endswith(' 0') and x[0]<a+r['open']),'draw+submit':r['open']-t('cue.end'),'TOTAL':r['open'],'(server busy before 1st reply)':next(x[0]-a for x in e if x[2]=='rpc.end'),'(renderer)':t('renderer.end')-t('renderer.begin')}
 for c in ('warm','idle','cold'):
  tags=sorted({k[0] for k in R if k[2]==c});A=[seg(R[t,'A',c]) for t in tags];B=[seg(R[t,'B',c]) for t in tags];print('--',c)
  for k in A[0]:
   a=[x[k] for x in A];b=[x[k] for x in B];print(f'{k:45} A {f(a):26} B {f(b):26} d {f([y-x for x,y in zip(a,b)])}')
 print('-- resume segments')
 for s in 'AB':
  S=[]
  for (t,x,c),(r,ev,m) in R.items():
   if x!=s:continue
   for k,total in zip(range(2,11),r['resume']):
    a=m[f'resume{k}'];w=[e for e in ev if a<=e[0]<=a+total+.5];g=lambda n,q='':next(e[0]-a for e in w if e[2]==n and e[3].endswith(q))
    S.append((g('play.firstrender'),g('cue.end')-g('cue.begin'),g('draw.begin',str(30*k+1))-g('play.firstrender'),total-g('draw.begin',str(30*k+1)),total))
  print(s,len(S),*[n+' '+f([x[i] for x in S]) for i,n in enumerate(('click→first render','cue wait','→181 starts','181 draw','total'))],sep='\n  ')
