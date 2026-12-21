exec(open('safe.py').read().split("assert run('enable'")[0])
sql("update staff set pending_until=now()-interval '1 minute' where email='"+email+"'")
run('enable',password=pw,code=totp(0),status=409)
secret=run('prepare',password=pw)['secret']
b=new();post(b,'login',email=email,password=pw)
d=run('enable',password=pw,code=totp(-1))
codes=d['codes']
assert len(set(codes))==8 and d['remaining']==8 and b.get(url+'/team').status_code==401
assert 'codes' not in get(a,'/business')
post(b,'login',email=email,password=pw+'x',code=codes[0],status=401)
post(b,'login',email=email,password=pw,code=codes[0])
assert a.get(url+'/team').status_code==401
post(a,'login',email=email,password=pw,code=codes[0],status=401)
a=b
assert get(a,'/business')['remaining']==7
fresh=run('regenerate',password=pw,code=codes[1])['codes']
assert not set(codes)&set(fresh)
b=new();post(b,'login',email=email,password=pw,code=codes[2],status=401)
post(b,'login',email=email,password=pw,code=totp(0))
assert get(a,'/business')['sessionCount']==2
run('revokeOthers',password=pw,code=fresh[0])
assert b.get(url+'/team').status_code==401
assert not run('disable',password=pw,code=fresh[1])['mfa']
assert get(a,'/business')['remaining']==0
assert run('preflight')['preflight'] and not get(a,'/business')['config']['published']
print('Passed enrollment expiry, one-use recovery, wrong-password rollback, code replacement, session revocation and private preflight')
old=new();old.cookies.update(a.cookies)
run('password',password=pw,next=pw+'#2')
assert old.get(url+'/team').status_code==401 and get(a)['space']==space
assert a.get(url+'/console').headers['X-Frame-Options']=='DENY'
assert a.get(url+'/').headers['X-Frame-Options']=='DENY'
assert a.get(url+'/?store='+prefix).headers.get('X-Frame-Options')!='DENY'
post(a,'invite',email='viewer'+email,space=space,role='Viewer')
post(b,'accept',key=key('viewer'+email),password=pw)
run('help',topic='owner private')
viewer=get(b,'/business')
assert not viewer['config'] and not viewer['tickets'] and not viewer['history']
post(b,'plan','/business',space=space,plan='Starter',status=403)
assert get(a,'/business')['plan']=='Pro'
print('Session rotation, browser security headers, viewer privacy and billing permissions passed')
