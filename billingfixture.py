exec(open('qa_helpers.py').read().split('a=new();')[0])
url='http://127.0.0.1:3187'
from http.server import BaseHTTPRequestHandler,HTTPServer
from threading import Thread
import json,hmac,hashlib,time
customer='cus_'+prefix;ending={}
class Provider(BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_GET(self):self.do_POST()
 def do_POST(self):
  self.rfile.read(int(self.headers.get('Content-Length','0')))
  v=dict(id=customer)
  if 'checkout' in self.path:v=dict(url="https://example.invalid/checkout")
  if 'billing_portal' in self.path:v=dict(url="https://example.invalid/portal")
  if 'subscriptions' in self.path:v=dict(items={'data':[{'price':{'id':'price_growth'}}]},status=state,**ending)
  if 'invoices' in self.path:v=dict(id='in_'+prefix,status='paid',amount_paid=6900,hosted_invoice_url='https://example.invalid/invoice')
  out=json.dumps(v).encode();self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(out)));self.end_headers();self.wfile.write(out)
server=HTTPServer(('127.0.0.1',3192),Provider);Thread(target=server.serve_forever,daemon=True).start()
a=new();post(a,'signup',email=email,name='Subscription test',slug=prefix);post(a,'accept',key=key(email),password=pw)
w=get(a)['space']
assert post(a,'plan','/business',space=w,plan='Growth')['url'].endswith('checkout')
def event(kind):
 body=json.dumps(dict(id='evt_'+uuid.uuid4().hex,type=kind,data=dict(object=dict(id='sub_'+prefix,customer=customer))))
 stamp=str(int(time.time()));sig=hmac.new(b'whsec_test',(stamp+'.'+body).encode(),hashlib.sha256).hexdigest()
 for _ in range(2):
  r=requests.post(url+'/plans-hook',data=body,headers={'stripe-signature':'t='+stamp+',v1='+sig});assert r.ok,r.text
for state in ['active','past_due','active','canceled']:
 event('customer.subscription.updated');assert get(a,'/business')['state']==state
assert get(a,'/business')['standing']['title']=='Your Relay plan ended'
state='active';soon=int(time.time())+5*86400;ending=dict(cancel_at=soon)
event('customer.subscription.updated');v=get(a,'/business')['standing']
assert not v['over'] and v['soon'] and v['title'].startswith('Your Relay plan ends on '),v
ending={}
event('customer.subscription.updated');assert get(a,'/business')['standing'] is None
event('invoice.paid');assert get(a,'/business')['history'][0]['amount']==6900
assert post(a,'portal','/business',space=w)['url'].endswith('portal')
server.shutdown()
print('Simulated Stripe Billing API passed checkout, subscription, grace, recovery, cancellation, invoice, duplicate delivery and billing portal checks')
