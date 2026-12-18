"""run.py <out> <tag> <tree> <warm|idle|cold>  warm: click as soon as the card shows (the old method); idle: 8 s later, the server quiet; cold: idle, the media evicted from the file cache 1 s before the click [shot]: one Host, one server, own project copy. Stops only what it started."""
import os,time,sys,json,subprocess as sp,shutil,pathlib,signal
P=pathlib.Path;root=P(__file__).resolve().parent.parent
out,tag,tree,cache=sys.argv[1:5];shot=len(sys.argv)>5
m=root/'x'/tree;d=root/out/f'{tag}_{tree}_{cache}';d.mkdir(parents=True)
mono=lambda:time.clock_gettime_ns(time.CLOCK_UPTIME_RAW)//1000
hosts=lambda:'nsh-app-moga-native-macos-host' in sp.check_output(['ps','-axo','comm=']).decode()
load=lambda:float(sp.check_output(['sysctl','-n','vm.loadavg']).split()[1])
LIM=3.0
t0=time.time()
while load()>=LIM or hosts():
 if time.time()-t0>3000:sys.exit('busy too long')
 time.sleep(5)
p=d/'Tobs';shutil.copytree(root/'tobs',p,ignore=shutil.ignore_patterns('history'))
cfg=json.loads((p/'moga.json').read_text())
for f in (p/'compositions').glob('*.tsx'):f.unlink()
(p/'media').mkdir()
src='<Composition id="video" width={3840} height={2160} fps={30} duration={12}>'
media=[]
for i in (1,2):
 f=f'2160-{i}.mp4';os.link(root/'media'/f,p/'media'/f);media.append(str(root/'media'/f))
 src+='<Video id="%s" src="media/%s" x={%d} y={1080} w={%d} h={2160} fit="fill" />'%(('clip','over')[i-1],f,(1920,2880)[i-1],3840//i)
(p/'compositions/video.tsx').write_text('export default ('+src+'</Composition>);')
cfg['compositionFiles']=True;cfg['openingComposition']='video';(p/'moga.json').write_text(json.dumps(cfg))
os.environ['MOGA_HOME']=str(d/'home')
sp.run(['node','--input-type=module','-e',"import {savePreferences} from './ops/proxy-settings.ts';savePreferences(process.argv[1],{mode:'original',size:'auto',format:'h264'})",str(p)],cwd=m,check=True)
say=open(d/'py','w')
def mark(s):say.write(f'SPANPY {mono()} {time.time_ns()//1000} {s}\n');say.flush()
mark('server.spawn')
server=sp.Popen(['node']+(['--cpu-prof','--cpu-prof-dir',str(d),'-r',str(root/'tools/term.cjs')] if os.environ.get('PROF') else [])+['cli/moga.ts','serve','--project',p,'--port','39867'],cwd=m,stdout=open(d/'server.log','w'),stderr=sp.STDOUT)
proc=None
try:
 for _ in range(1500):
  if str(p) in (d/'server.log').read_text():break
  if server.poll()!=None:raise Exception('serve failed')
  time.sleep(.01)
 mark('server.ready')
 id=json.loads((d/'home/projects.json').read_text())['projects'][0]['id']
 shutil.copy(root/'tools/entry.tsx',m/'studio/test/mem-entry.tsx')
 (m/'studio/test/mem.test.tsx').write_text((root/'tools/test.template').read_text().replace('SHOT',f"await a.screenshot('{d}/'+s+'.png')" if shot else '').replace('WAIT','' if cache=='warm' else "await a.wait(8000);mark('settle');await a.wait(1000)").replace('PROJECT',id))
 time.sleep(1)
 pages=sp.check_output([root/'tools/evict','warm',*media]).decode()
 (d/'cache').write_text(pages)
 frac=[float(l.split()[-1]) for l in pages.splitlines()];assert all(f>.99 for f in frac),pages
 (d/'top').write_bytes(b'\n'.join(sp.check_output(['ps','-Arcwww','-o','pid,pcpu,comm']).splitlines()[:12]));(d/'load').write_text(str(load()))
 mark('test.spawn')
 proc=sp.Popen(['heavy','nsh','test','--release','--target','macos','--fps','-v','test/mem.test.tsx'],cwd=m/'studio',stdout=open(d/'log','w'),stderr=sp.STDOUT,start_new_session=True)
 host=None;start=time.time()
 while proc.poll()==None:
  if time.time()-start>1500:raise Exception('timeout')
  if not host:
   for l in sp.check_output(['ps','-axo','pid=,comm=']).decode().splitlines():
    a,c=l.strip().split(None,1)
    if c.endswith('nsh-app-moga-native-macos-host'):
     assert c==str(m/'studio/.nsh/rust/target/release/nsh-app-moga-native-macos-host'),c
     host=int(a);mark('host.seen');(d/'binary').write_bytes(sp.check_output(['shasum','-a','256',c]));break
  if cache=='cold' and not (d/'evicted').exists() and ' settle\n' in (d/'log').read_text():
   pages=sp.check_output([root/'tools/evict','evict',*media]).decode();mark('evicted');(d/'evicted').write_text(pages)
   assert all(float(l.split()[-1])<.01 for l in pages.splitlines()),pages
  if shot and host and 'resume3' in (d/'log').read_text() and not (d/'sample.txt').exists():
   av=sp.check_output(['ioreg','-l','-w0','-r','-c','AppleAVD']).decode()
   (d/'avd').write_text('\n'.join(l for l in av.splitlines() if '"ClientPID" = '+str(host) in l))
   sp.run(['sample',str(host),'1','-file',str(d/'sample.txt')],stdout=sp.DEVNULL)
  time.sleep(.2)
 (d/'after').write_text(str(load()))
 print(d.name,proc.returncode,'load',(d/'load').read_text(),flush=True)
 if proc.returncode or not host:raise Exception('check '+str(d))
finally:
 if proc and proc.poll()==None:os.killpg(proc.pid,signal.SIGTERM);proc.wait()
 server.terminate();server.wait()
 for f in (p/'media').glob('*'):f.unlink()
