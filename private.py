exec(open('safe.py').read().split("assert run('plan'")[0])
store='/api?shop&store='+prefix
guest=new()
assert get(a,'/business')['config']['published'] is False
for path in [store,store+'&preview','/store?shop='+prefix,'/policies?store='+prefix]:
 assert guest.get(url+path).status_code==404,path
assert get(a,store+'&preview')['settings']['siteDesign']['heading']=='Lens store'
assert a.post(url+store+'&preview',json={'op':'request'}).status_code==403
sql("update spaces set plan='Pro' where id='"+space+"'")
for role,code in [('Viewer',200),('Crew',404)]:
 post(a,'invite',email=role+email,space=space,role=role)
 s=new();post(s,'accept',key=key((role+email).lower()),password=pw)
 assert s.get(url+store+'&preview').status_code==code,role
 assert s.post(url+store+'&preview',json={'op':'distance','zip':'33701'}).status_code==code,role
assert a.post(url+'/business',headers={'Origin':'https://example.invalid'},json={'op':'plan','space':space,'plan':'Pro'}).status_code==403
assert get(a,'/business')['state']=='trialing'
print('Draft inaccessible by public URLs and by a crew, private preview read-only, foreign origin refused')
