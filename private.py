exec(open('safe.py').read().split("assert run('plan'")[0])
store='/api?shop&store='+prefix
guest=new()
assert get(a,'/business')['config']['published'] is False
for path in [store,store+'&preview','/store?shop='+prefix,'/policies?store='+prefix]:
 assert guest.get(url+path).status_code==404,path
assert get(a,store+'&preview')['settings']['siteDesign']['heading']=='Lens store'
assert a.post(url+store+'&preview',json={'op':'request'}).status_code==403
assert a.post(url+'/business',headers={'Origin':'https://example.invalid'},json={'op':'plan','space':space,'plan':'Pro'}).status_code==403
assert get(a,'/business')['state']=='trialing'
print('Draft inaccessible by public URLs, private preview read-only, foreign origin refused')
