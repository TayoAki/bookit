exec(open('safe.py').read().split("assert run('plan'")[0])
assert run('offline',enabled=True)['config']['offline']
for name in ['first','second']:post(a,'invite',space=space,email=name+email,role='Viewer')
run('plan',plan='Starter',status=409)
sql("update tickets set expires=now() where space='"+space+"' and email='second"+email+"'")
run('plan',plan='Starter')
post(a,'invite',space=space,email='third'+email,role='Clerk',status=409)
run('domain',domain='example.invalid',status=403)
sql("update spaces set data=jsonb_set(core_load(id,data),'{products}',(select jsonb_agg(jsonb_build_object('id',x,'name','Tripod','stock',1,'rate',2000)) from generate_series(1,100)x)) where id='"+space+"'")
write(a,'product',name='Extra',stock=1,rate=20,status=409)
assert get(a,'/business')['count']==100
run('plan',plan='Growth')
write(a,'product',name='Extra',stock=1,rate=20)
run('plan',plan='Starter',status=409)
run('failPlan')
run('failPlan',status=409)
sql("update spaces set grace=now()-interval '1 day' where id='"+space+"'")
write(a,'product',name='Extra',stock=1,rate=20,status=402)
run('site',heading='blocked',status=402)
assert run('plan',plan='Pro')['valid']
sql("update spaces set state='trialing',trial=now()-interval '1 day' where id='"+space+"'")
assert not get(a,'/business')['valid']
run('offline',enabled=False,status=402)
assert run('plan',plan='Growth')['valid']
print('Passed pending invites, expiry, inventory cap, upgrade, downgrade, domain, grace expiry, trial expiry and restoration')
