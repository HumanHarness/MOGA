import re,sys,subprocess,json,collections
log=open(sys.argv[1]).read().split('\n')
out=[]
for i,l in enumerate(log):
    if 'a signal was written in' in l:
        place='effect' if 'an effect' in l else 'body'
        frames=[]
        for k in range(i+1,min(i+30,len(log))):
            m=re.search(r'at (\S+) \(bundle\.js:(\d+):(\d+)\)',log[k])
            if m: frames.append((m.group(1),m.group(2),m.group(3)))
            elif 'a signal was written' in log[k]: break
        # first frame not in scope.ts run
        out.append((place,frames[:4]))
text='\n'.join(f"    at {f[0]} (bundle.js:{f[1]}:{f[2]})" for p,fr in out for f in fr)
r=subprocess.run(['/home/user/nsh/target/debug/nsh','symbolicate','/tmp/nb/bundle.js.map'],input=text,capture_output=True,text=True).stdout.strip().split('\n')
k=0
for p,fr in out:
    lines=r[k:k+len(fr)]; k+=len(fr)
    print(p,' | '.join(x.strip().replace('at ','').replace('/home/user/MOGA/studio/','') for x in lines[:3]))
