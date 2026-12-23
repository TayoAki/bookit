exec(open('qa_helpers.py').read().split("a=new();")[0])
a=new();post(a,'signup',email=email,name='Commercial',slug=prefix);post(a,'accept',key=key(email),password=pw)
space=get(a)['space']
def run(op,**kw):return post(a,op,'/business',space=space,**kw)
assert get(a,'/business')['demo']
run('business',name='Commercial',industry='Camera',zone='America/New_York',tax='8')
write(a,'product',name='Tripod',rate=2000,stock=1,visible=True)
d=get(a,'/business');start=datetime.date.today()+datetime.timedelta(days=7)
r=write(a,'trialOrder',start=str(start),end=str(start+datetime.timedelta(days=1)))
assert r['test']['rate']==2160 and not get(a,'/api')['orders']
assert r['test']['parts']==[['1 × Tripod',2000],['Tax',160]],r['test']
run('site',heading='Lens store',accent='#cc0999',privacy='Example notice')
assert run('plan',plan='Starter')['state']=='active'
write(a,'rules',status=402)
assert run('failPlan')['valid']
assert not run('cancelPlan')['valid']
write(a,'product',name='Blocked',status=402)
assert run('plan',plan='Pro')['valid']
assert len(get(a,'/business')['history'])==2
assert run('help',topic='Example')['tickets'][0]['topic']=='Example'
run('inspect',target=space,reason='test',status=403)
print('Verified local plan changes, feature limit, grace, cancellation, restore, invoices, support and platform access denial')
secret=run('prepare',password=pw)['secret']
import hmac,struct,base64,time
def totp(i):
 n=int(time.time()/30)+i
 h=hmac.new(base64.b32decode(secret+'='*((8-len(secret)%8)%8)),struct.pack('>Q',n),'sha1').digest()
 return str((int.from_bytes(h[h[-1]&15:][:4],'big')&0x7fffffff)%1000000).zfill(6)
assert run('enable',password=pw,code=totp(-1))['mfa']
post(a,'logout');post(a,'login',email=email,password=pw,status=401)
post(a,'login',email=email,password=pw,code=totp(0))
assert not run('disable',password=pw,code=totp(1))['mfa']
print('Verified MFA enrollment, missing-code rejection, password + authenticator sign-in and deactivation')
run('delete',confirm='wrong',password=pw,status=409)
run('delete',confirm=prefix,password=pw)
assert a.get(url+'/api').status_code==401
print('Verified business deletion guard and session cleanup')
