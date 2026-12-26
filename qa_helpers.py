import json,os,requests,subprocess,uuid,datetime,concurrent.futures
url=os.environ.get('TEST_ORIGIN','http://127.0.0.1:3181')
assert url in ('http://127.0.0.1:3181','http://127.0.0.1:3188')
prefix='beta'+uuid.uuid4().hex[:7]
email=prefix+'@example.com'
pw='test-password-123'
def sql(q):return subprocess.check_output(['psql','-XAt','-d','relaycoretest','-c',q],text=True).strip()
def key(e):return sql("select body from jobs where recipient='"+e+"' and body like '%#key=%' order by due desc limit 1").split('#key=')[1]
def new():
 s=requests.Session();s.headers['Origin']=url;return s
def post(s,op,path='/team',status=200,**kw):
 r=s.post(url+path,json=dict(op=op,**kw));assert r.status_code==status,(op,r.status_code,r.text[:140]);return r.json()
def get(s,p='/team'):
 r=s.get(url+p);assert r.ok,r.text[:100];return r.json()
def attention(s,kinds=('refund','deposit')):
 """The rows of "Needs attention" of these kinds (all with None), as Overview makes them for this login: [order, words]."""
 js="import {attention} from './app/attention.js';const d=JSON.parse(await new Response(process.stdin).text());console.log(JSON.stringify(attention(d).map((r)=>[r.o?.id,r.kind,r.title,r.line])))"
 r=subprocess.run(['node','--disable-warning=MODULE_TYPELESS_PACKAGE_JSON','--input-type=module','-e',js],input=json.dumps(get(s,'/api')),capture_output=True,text=True);assert r.returncode==0,r.stderr[-300:]
 return [(i,f'{title} | {line}'.replace('\u00a0',' ')) for i,kind,title,line in json.loads(r.stdout) if kinds is None or kind in kinds]
def write(s,op,**kw):
 d=get(s,'/api');return post(s,op,'/api',workspace=d['workspace']['space'],rev=d['rev'],**kw)
def signed(s):return [{"name":c.name,"value":c.value,"url":url} for c in s.cookies]
def browse(part,s,**kw):
 """What connections-walk.mjs saw on a phone of one connected service, signed in as this login."""
 r=subprocess.run(['node','connections-walk.mjs',part,json.dumps({'url':url,'store':prefix,'cookies':signed(s),**kw})],capture_output=True,text=True,timeout=240)
 return json.loads(r.stdout) if r.stdout else {'stopped':r.stderr[-600:],'problems':[]}
