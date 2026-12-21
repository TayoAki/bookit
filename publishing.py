exec(open("safe.py").read().split("assert run('plan'")[0])
run('publish',confirm=prefix,status=409)
write(a,'settings',name='Studio',open=False,minimum=1,lead=0,amount=0,deliveryFee=0,tax=0,email=email,accounts='Optional',registration=True,**{'day'+str(i):True for i in range(7)})
run('offline',enabled=True)
write(a,'trialOrder',start=str(start),end=str(start+datetime.timedelta(days=1)))
def publish(d,confirm=prefix,status=200):
 return run('publish',confirm=confirm,rev=d['rev'],version=d['version'],status=status)
d=run('preflight')
assert not d['preflight']
guest=new();path='/api?shop&store='+prefix
if __name__=='__main__':
 publish(d,'wrong',409)
 run('site',heading='New launch',accent='#cc0999')
 publish(d,prefix,409)
 assert guest.get(url+path).status_code==404
 try:
  publish(run('preflight'))
  data=get(guest,path)
  assert data['settings']['siteDesign']['heading']=='New launch' and data['settings']['open']
  assert guest.get(url+'/store?shop='+prefix).ok
  run('site',heading='Saved edit',accent='#cc0999')
  assert get(guest,path)['settings']['siteDesign']['heading']=='New launch'
  publish(run('preflight'))
  assert get(guest,path)['settings']['siteDesign']['heading']=='Saved edit'
  post(guest,'request',path,lines=[dict(data['products'][0],qty=1)],start=str(start),end=str(start+datetime.timedelta(days=1)),name='Rent',email='rent@example.com')
  assert len(get(a,'/api')['orders'])==1
 finally:run('unpublish')
 assert guest.get(url+path).status_code==404
 assert guest.get(url+'/store?shop='+prefix).status_code==404
 print('Verified incomplete and stale launch refusal, publish, private draft changes, republish, guest order and offline status')
