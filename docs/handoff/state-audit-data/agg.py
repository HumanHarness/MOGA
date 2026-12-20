import re,sys,subprocess,collections
rows=[l.rstrip('\n').split('\t') for l in open(sys.argv[1])]
frames=[]
for kind,ch,site in rows:
    fr=re.findall(r'at (\S+) \(bundle\.js:(\d+):(\d+)\)',site)
    # skip scope run frames to get first app frame
    frames.append(fr[:2])
text='\n'.join(f"    at {a} (bundle.js:{b}:{c})" for fr in frames for a,b,c in fr)
r=subprocess.run(['/home/user/nsh/target/debug/nsh','symbolicate','/tmp/nb/bundle.js.map'],input=text,capture_output=True,text=True).stdout.strip().split('\n')
k=0;cnt=collections.Counter();chg=collections.Counter()
for (kind,ch,site),fr in zip(rows,frames):
    ls=[x.strip().replace('at ','').replace('../','') for x in r[k:k+len(fr)]]; k+=len(fr)
    key=kind+' '+(' < '.join(ls) if ls else '(native)')
    cnt[key]+=1; chg[key]+=int(ch)
for key,n in cnt.most_common(): print(f"{n:4d} {chg[key]:4d}  {key}")
