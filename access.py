exec(open("safe.py").read().split("assert run('enable'")[0])
codes=run('enable',password=pw,code=totp(-1))['codes']
ownerSecret=secret
operator=os.environ['RELAY_TEST_ADMIN']
review=new()
post(review,'signup',name='Operator',slug='review'+prefix,email=operator)
post(review,'accept',key=key(operator),password=pw)
rspace=get(review)['space']
def admin(op,**kw):return post(review,op,'/business',space=rspace,**kw)
secret=admin('prepare',password=pw)['secret']
admin('enable',password=pw,code=totp(-1))
g=new()
def recovery(op,**kw):return post(g,op,'/recovery',**kw)
def link(kind):
 return sql("select body from jobs where recipient='"+email+"' and body like '%#"+kind+"=%' order by due desc limit 1").split('#'+kind+'=')[1].splitlines()[0]
def begin():
 recovery('recover',email=email)
 v=link('verify')
 recovery('verifyRecovery',key=v)
 recovery('verifyRecovery',key=v,status=400)
 return next(i['id'] for i in get(review,'/business')['recovery'] if i['email']==email)
if __name__=='__main__':
 sql("insert into jobs(id,space,recipient,subject,body,kind,state,tries) values('inspect"+prefix+"','"+space+"','dana@example.com','How was it, Dana?','x','review','queued',1)")
 report=admin('inspect',target=space,reason='Support question')['report']
 assert report['errors']==[{'kind':'review','tries':1}] and 'Dana' not in str(report),report
 case=begin()
 recovery('cancelRecovery',key=link('cancel'))
 assert not any(i['id']==case for i in get(review,'/business')['recovery'])
 case=begin()
 run('approveRecovery',caseId=case,status=403)
 admin('denyRecovery',caseId=case,password=pw,code=totp(0),reference='CASE-001')
 case=begin()
 args=dict(caseId=case,password=pw,code=totp(1),reference='CASE-002',method='Existing verified callback')
 admin('approveRecovery',**args,status=409)
 h=admin('approveRecovery',verified='on',**args)['handoff']
 f=link('finish')
 assert recovery('beginRecovery',key=f,handoff='wrong')['error']
 result=recovery('beginRecovery',key=f,handoff=h)
 recovery('beginRecovery',key=f,handoff=h,status=400)
 secret=result['secret']
 params=dict(key=result['key'],password=pw+'new',code=totp(-1))
 recovery('finishRecovery',key=result['key'],password=pw+'new',code='bad',status=401)
 assert len(recovery('finishRecovery',**params)['codes'])==8
 recovery('finishRecovery',**params,status=400)
 assert a.get(url+'/team').status_code==401
 post(g,'login',email=email,password=pw+'new',code=codes[0],status=401)
 post(g,'login',email=email,password=pw+'new',code=totp(0))
 assert get(g)['space']==space
 print('Verified inspection without customers, proof link, cancel, denial, reviewer MFA, independent handoff, replacement, session and old-code revocation')
