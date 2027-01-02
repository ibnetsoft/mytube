process.env.NEXT_PUBLIC_SUPABASE_URL='https://fixture.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY='fixture-service-key-no-network'
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),crypto=require('node:crypto'),load=require('./load-ts-module.cjs')
function mod(file,mocks={}){const out={},code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText;new Function('exports','require',code)(out,id=>Object.hasOwn(mocks,id)?mocks[id]:id.startsWith('.')?load(path.join(path.dirname(file),id+'.ts')):require(id));return out}
const model=load('lib/commerceOrders.ts'),hash=v=>crypto.createHash('sha256').update(typeof v==='string'?v:JSON.stringify(v)).digest('hex'),prefix=(o,k)=>`domestic_market_v1:${hash(o.toLowerCase())}:${k}:`,TransportError=class extends Error{constructor(code,uncertain=false){super(code);this.code=code;this.uncertain=uncertain}}
const transportModule=mod('lib/commerceOrderTransport.ts',{'./domesticMarketTransport':{DomesticMarketTransport:class{async naverToken(){return'fixture'}},DomesticTransportError:TransportError,coupangAuthorization:()=> 'test-only'}}),Transport=transportModule.CommerceOrderTransport
const encryption=mod('lib/stdYoutubeChannelOAuth.ts',{'./supabaseAdmin':{},'./googleDriveConfig':{}})
process.env.DOMESTIC_MARKET_ENCRYPTION_KEY='qa-orders-only-key-no-real-secret'
const receiver=()=>({name:'테스트수취인',phone:'01000000000',postcode:'00000',address1:'QA 테스트 주소',address2:'배송하지 않음',message:'QA only'})
function snapshot(m='naver'){return{market:m,remote_id:m==='naver'?'2026122100000001':'123456789012345678',order_id:'400000000001',status:m==='naver'?'PAYED':'ACCEPT',placed_at:new Date(Date.now()-3600000).toISOString(),acknowledged:false,claim:false,unsupported:[],items:[{id:m==='naver'?'2026122100000001':'1234567890',sku:'QA-SKU',name:'QA 티셔츠',option:'BLACK M',quantity:2,cancelled:0,held:0,tracking:'',carrier:''}],receiver:receiver()}}
function rawNaver(s=snapshot()){return{order:{orderId:s.order_id,orderDate:s.placed_at},productOrder:{productOrderId:s.remote_id,productOrderStatus:s.status,placeOrderStatus:s.acknowledged?'OK':'NOT_YET',productName:'QA 티셔츠',productOption:'BLACK M',quantity:2,shippingAddress:{name:'QA',tel1:'01000000000',baseAddress:'QA 주소'},deliveryMethod:'DELIVERY'},delivery:{deliveryCompany:s.items[0].carrier,trackingNumber:s.items[0].tracking}}}
function rawCoupang(s=snapshot('coupang')){return{shipmentBoxId:s.remote_id,orderId:s.order_id,status:s.status,orderedAt:s.placed_at,receiver:{name:'QA',safeNumber:'01000000000',addr1:'QA 주소'},splitShipping:false,shipmentType:'THIRD_PARTY',invoiceNumber:s.items[0].tracking,deliveryCompanyName:s.items[0].carrier,orderItems:s.items.map(i=>({vendorItemId:i.id,shippingCount:i.quantity,cancelCount:i.cancelled,holdCountForCancel:i.held,externalVendorSkuCode:i.sku,sellerProductName:i.name,sellerProductItemName:i.option}))}}
function memory(){const rows=new Map();let t=0;return{rows,removeOrderPointer:async row=>{if(rows.get(row.key)?.value===row.value)rows.delete(row.key)},get:async k=>rows.get(k)||null,list:async pre=>[...rows.values()].filter(r=>r.key.startsWith(pre)),orderListPage:async(pre,after,limit=26)=>[...rows.values()].filter(r=>r.key.startsWith(pre)).sort((a,b)=>Number(b.updated_at)-Number(a.updated_at)).slice(0,limit),orderPage:async(pre,after='',limit=25)=>[...rows.values()].filter(r=>r.key.startsWith(pre)&&r.key>after).sort((a,b)=>a.key.localeCompare(b.key)).slice(0,limit),insert:async(k,v)=>{if(rows.has(k))return null;const r={key:k,value:JSON.stringify(v),updated_at:String(++t)};rows.set(k,r);return r},cas:async(b,v)=>{if(rows.get(b.key)?.updated_at!==b.updated_at)return null;const r={key:b.key,value:JSON.stringify(v),updated_at:String(++t)};rows.set(b.key,r);return r}}}
function fixture(market='naver'){const p={owner:'owner@example.invalid',external:false},account='11111111-1111-4111-a111-111111111111',store=memory(),remote=snapshot(market),calls=[];let rev=1,revoked=false,lose=false,apply=true,readFail=false,stop=false,page=0;const domestic={accounts:async pr=>({items:pr.owner===p.owner?[{id:account,market,state:revoked?'revoked':'authenticated',revoked_at:revoked?'now':null}]:[]}),inventoryAccess:async(pr,id,m)=>{assert.equal(pr.owner,p.owner);assert.equal(id,account);assert.equal(m,market);if(revoked)throw Error('판매자 연결 해제');return{revision:rev,values:{}}}},transport={detail:async(m,c,id)=>{calls.push('read');if(readFail)throw new TransportError('order_connection_or_timeout');assert.equal(id,remote.remote_id);return structuredClone(remote)},page:async(m,c,cursor)=>{calls.push('page');page++;return{items:[structuredClone(remote)],next:page===1?{...cursor,token:'next'}:null}},dispatchGuard:async()=>{calls.push('guard');if(stop)throw new TransportError('order_stop_or_return_requested')},change:async(c,s,i)=>{calls.push(i.kind);if(apply){if(i.kind==='ack'){remote.acknowledged=true;remote.status=market==='naver'?'PAYED':'INSTRUCT'}else{remote.status=market==='naver'?'DELIVERING':'DEPARTURE';for(const v of remote.items){v.tracking=i.tracking;v.carrier=i.carrier}}}if(lose)throw new TransportError('order_connection_or_timeout',true)}}
const module=mod('lib/commerceOrderService.ts',{'./supabaseAdmin':{},'./domesticMarketStore':{DomesticRecordStore:class{},domesticHash:hash,domesticPrefix:prefix},'./domesticMarketService':{DomesticMarketService:class{}},'./domesticMarketTransport':{DomesticTransportError:TransportError},'./commerceOrderTransport':{},'./stdYoutubeChannelOAuth':encryption});return{p,account,store,remote,calls,domestic,transport,svc:new module.CommerceOrderService(store,transport,domestic),module,setRev:()=>rev++,setRevoke:()=>revoked=true,setLose:v=>lose=v,setApply:v=>apply=v,setReadFail:v=>readFail=v,setStop:v=>stop=v}}
async function saved(s){return(await s.svc.lookup(s.p,{account_id:s.account,remote_id:s.remote.remote_id})).item}
async function queued(s,id,kind='ack'){const r=await s.svc.preview(s.p,{account_id:s.account,id,input:kind==='ack'?{kind}:{kind,carrier:'CJGLS',tracking:'123456789012',dispatch_at:new Date().toISOString()}});assert(r.ready,r.issues.join(','));await s.svc.start(s.p,{account_id:s.account,id,expected_revision:r.item.revision,preview_hash:r.preview_hash,confirmed:true});return r}
test('18-digit order IDs remain exact through JSON parsing and numeric request serialization',()=>{const parsed=model.parseOrderJson('{"id":123456789012345678,"n":2}');assert.equal(parsed.id,'123456789012345678');assert.equal(parsed.n,2);assert.equal(JSON.stringify({id:model.orderJsonNumber(parsed.id)}),'{"id":123456789012345678}');assert.throws(()=>model.orderId(123456789012345678));assert.throws(()=>model.orderId('../1'));assert.equal(model.orderId('000123'),'000123')})
test('normalization maps official top-level waybill/carrier and detects cancellation/partial/split/fulfillment',()=>{let r=rawCoupang();r.invoiceNumber='001234567890';r.deliveryCompanyName='CJ 대한통운';let s=model.coupangOrder(r);assert.equal(s.items[0].tracking,r.invoiceNumber);assert.equal(s.items[0].carrier,'CJGLS');r.orderItems[0].canceled=true;r.splitShipping=true;s=model.coupangOrder(r);assert(s.claim);assert(s.unsupported.length);let n=rawNaver();n.productOrder.fulfillment=true;n.currentClaim={cancel:{claimStatus:'CANCEL_REQUEST'}};s=model.naverOrder(n);assert(s.claim);assert(s.unsupported.length);assert(!JSON.stringify(model.publicOrder(s)).includes('01000000000'))})
test('shipping validation requires exact issued carrier number, acknowledged state and current shipping address',()=>{const s=snapshot(),i=model.shipmentInput({kind:'dispatch',carrier:'CJGLS',tracking:'001234567890',dispatch_at:new Date().toISOString()});assert.equal(i.tracking,'001234567890');assert(model.shipmentIssues(s,i).length);s.acknowledged=true;assert.deepEqual(model.shipmentIssues(s,i),[]);for(const patch of [{tracking:'123'},{carrier:'DIRECT'},{tracking:'a'.repeat(12)},{dispatch_at:'2099-01-01'}])assert.throws(()=>model.shipmentInput({...i,...patch}));s.claim=true;assert(model.shipmentIssues(s,i).length);s.claim=false;s.items[0].held=1;assert(model.shipmentIssues(s,i).length)})
test('Naver current initial/remain quantities work without deprecated quantity; partial claims and direct contracts block',()=>{const raw=rawNaver();delete raw.productOrder.quantity;Object.assign(raw.productOrder,{initialQuantity:3,remainQuantity:3});let s=model.naverOrder(raw);assert.equal(s.items[0].quantity,3);assert.equal(s.claim,false);raw.productOrder.remainQuantity=1;raw.completedClaims=[{claimType:'CANCEL',requestQuantity:2}];s=model.naverOrder(raw);assert.equal(s.items[0].quantity,1);assert.equal(s.items[0].cancelled,2);assert(s.claim);assert(model.shipmentIssues(s,{kind:'ack'}).length);raw.productOrder.logisticsDirectContracted=true;s=model.naverOrder(raw);assert(s.unsupported.some(x=>x.includes('풀필먼트')));raw.productOrder.remainQuantity=4;assert.throws(()=>model.naverOrder(raw),/잔여/)})
test('Naver changed-order pagination carries exact official moreFrom/moreSequence and queries all requested IDs',async()=>{const calls=[],r=rawNaver(),api=new Transport(async(url,init)=>{calls.push({url,init});return Response.json(url.includes('last-changed')?{data:{lastChangeStatuses:[{productOrderId:r.productOrder.productOrderId}],more:{moreFrom:'2026-12-21T01:00:00Z',moreSequence:'001'}}}:{data:[r]})});const result=await api.page('naver',{}, {from:'2026-12-21T00:00:00Z',to:'2026-12-21T23:00:00Z',status_index:0});assert.equal(result.items.length,1);assert.equal(result.next.more_sequence,'001');assert.equal(JSON.parse(calls[1].init.body).quantityClaimCompatibility,true);assert(calls[0].url.includes('limitCount=50'));const invalid=new Transport(async()=>Response.json({data:[]}));await assert.rejects(invalid.detail('naver',{},'123'),e=>e.code==='order_detail_missing')})
test('Coupang pages all six statuses and exact continuation tokens without defaulting to only paid',async()=>{const urls=[],api=new Transport(async url=>{urls.push(url);return new Response('{"code":200,"data":[],"nextToken":null}')});let cursor={from:'2026-12-20',to:'2026-12-21',status_index:0};while(cursor)cursor=(await api.page('coupang',{vendor_id:'A00012345'},cursor)).next;assert.equal(urls.length,6);assert(urls[0].includes('status=ACCEPT'));assert(urls[5].includes('status=NONE_TRACKING'));assert(urls[0].includes('%2B09%3A00'));const looping=new Transport(async()=>Response.json({code:200,data:[],nextToken:'same'}));await assert.rejects(looping.page('coupang',{vendor_id:'A00012345'},{...cursor,from:'2026-12-20',to:'2026-12-21',status_index:0,token:'same'}),e=>e.code==='order_cursor_invalid')})
test('Coupang invoice sends every item in a box and preserves numeric IDs; rejects partial API success',async()=>{const s=snapshot('coupang');s.items.push({...s.items[0],id:'9999999999'});let body;const api=new Transport(async(url,init)=>{body=init.body;return new Response('{"code":"200","data":{"responseCode":0,"responseList":[{"shipmentBoxId":123456789012345678,"succeed":true}]}}')});await api.change({vendor_id:'A00012345'},s,{kind:'dispatch',carrier:'CJGLS',tracking:'001234567890',dispatch_at:new Date().toISOString()});assert(body.includes('"shipmentBoxId":123456789012345678'));assert(!body.includes('"shipmentBoxId":"'));const rows=model.parseOrderJson(body).orderSheetInvoiceApplyDtos;assert.equal(rows.length,2);assert(rows.every(r=>r.splitShipping===false&&r.preSplitShipped===false));const partial=new Transport(async()=>Response.json({code:200,data:{responseCode:1,responseList:[{shipmentBoxId:'123456789012345678',succeed:false}]}}));await assert.rejects(partial.change({vendor_id:'A00012345'},s,{kind:'ack'}),e=>e.code==='order_action_rejected'&&e.uncertain===false)})
test('Naver confirm uses its distinct successProductOrderInfos schema; dispatch uses successProductOrderIds',async()=>{const s=snapshot(),calls=[],api=new Transport(async(url,init)=>{calls.push(JSON.parse(init.body));return Response.json({data:url.endsWith('/confirm')?{successProductOrderInfos:[{productOrderId:s.remote_id,isReceiverAddressChanged:true}],failProductOrderInfos:[]}:{successProductOrderIds:[s.remote_id],failProductOrderInfos:[]}})});await api.change({},s,{kind:'ack'});await api.change({},s,{kind:'dispatch',carrier:'CJGLS',tracking:'001234567890',dispatch_at:new Date().toISOString()});assert.deepEqual(calls[0],{productOrderIds:[s.remote_id]});assert.equal(calls[1].dispatchProductOrders[0].deliveryMethod,'DELIVERY')})
test('Coupang dispatch checks both RU/UC stop requests and fails closed on incomplete claims response',async()=>{let n=0;const api=new Transport(async url=>{n++;assert(url.includes('returnRequests'));return Response.json({code:200,data:[]})});await api.dispatchGuard({vendor_id:'A00012345'},snapshot('coupang'));assert.equal(n,2);const block=new Transport(async()=>Response.json({code:200,data:[{receiptId:'1'}]}));await assert.rejects(block.dispatchGuard({vendor_id:'A00012345'},snapshot('coupang')),e=>e.code==='order_stop_or_return_requested')})
for(const market of ['naver','coupang'])test(`${market} owned import→ack→invoice→actual delivery readback without touching catalog/media`,async()=>{const s=fixture(market),a=await saved(s);await queued(s,a.id);let r=await s.svc.process(s.p,{account_id:s.account,id:a.id});assert.equal(r.item.action.state,'completed');assert(s.remote.acknowledged);await queued(s,a.id,'dispatch');r=await s.svc.process(s.p,{account_id:s.account,id:a.id});assert.equal(r.item.action.state,'completed');assert.equal(s.calls.filter(c=>c==='dispatch').length,1);s.remote.status=market==='naver'?'DELIVERED':'FINAL_DELIVERY';r=await s.svc.refresh(s.p,{account_id:s.account,id:a.id});assert.equal(r.item.status_name,'배송 완료');const list=await s.svc.list(s.p,{account_id:s.account});assert.equal(list.items.length,1);const raw=[...s.store.rows.values()].map(r=>r.value).join('');for(const privateValue of ['01000000000','QA 테스트 주소','123456789012'])assert(!raw.includes(privateValue));assert(!JSON.stringify(list).includes('address1'));assert.equal(list.items[0].items[0].tracking,'••••9012');assert([...s.store.rows.keys()].every(k=>!k.includes('project')));assert.equal(s.calls.filter(c=>c==='ack').length,1)})
test('owner isolation and external-token callers cannot read stored orders or configure automation',async()=>{const s=fixture(),a=await saved(s);await assert.rejects(s.svc.list({...s.p,external:true},{account_id:s.account}),/AIR/);await assert.rejects(s.svc.list({owner:'another@example.invalid',external:false},{account_id:s.account}),/내 주문/);await assert.rejects(s.svc.process(s.p,{account_id:'22222222-2222-4222-a222-222222222222',id:a.id}),/내 주문/);assert.equal(s.calls.filter(c=>c==='ack').length,0)})
test('double clicks and concurrent workers perform at most one actual mutation',async()=>{const s=fixture(),a=await saved(s),q=await queued(s,a.id);await s.svc.start(s.p,{account_id:s.account,id:a.id,expected_revision:q.item.revision,preview_hash:q.preview_hash,confirmed:true});await Promise.all([s.svc.process(s.p,{account_id:s.account,id:a.id}),s.svc.process(s.p,{account_id:s.account,id:a.id})]);assert.equal(s.calls.filter(c=>c==='ack').length,1);assert.equal((await s.svc.list(s.p,{account_id:s.account})).items[0].action.state,'completed')})
test('timeout after remote success recovers by GET; timeout before remote apply never blind resends',async()=>{for(const apply of [true,false]){const s=fixture(),a=await saved(s);await queued(s,a.id);s.setLose(true);s.setApply(apply);let r=await s.svc.process(s.p,{account_id:s.account,id:a.id});assert.equal(r.item.action.state,'verify_unknown');r=await s.svc.process(s.p,{account_id:s.account,id:a.id});assert.equal(r.item.action.state,apply?'completed':'needs_review');assert.equal(s.calls.filter(c=>c==='ack').length,1)}})
test('changed address, quantity, account revision or stop request blocks a reviewed shipment before mutation',async()=>{for(const change of ['address','quantity','revision','stop','revoke']){const s=fixture('coupang'),a=await saved(s);s.remote.acknowledged=true;s.remote.status='INSTRUCT';await queued(s,a.id,'dispatch');if(change==='address')s.remote.receiver.address1='다른 주소';if(change==='quantity')s.remote.items[0].quantity=3;if(change==='revision')s.setRev();if(change==='stop')s.setStop(true);if(change==='revoke')s.setRevoke();const r=await s.svc.process(s.p,{account_id:s.account,id:a.id});assert.equal(r.item.action.state,'needs_review',change);assert.equal(s.calls.filter(c=>c==='dispatch').length,0,change)}})
test('collection checkpoints only after full page persistence and re-imports deduplicate source orders',async()=>{const s=fixture(),range={from:new Date(Date.now()-3600000).toISOString(),to:new Date().toISOString()},b={account_id:s.account};let r=await s.svc.collect(s.p,{...b,...range,start:true,expected_revision:0});assert(r.collect.pending);assert.equal(r.collect.pages,1);r=await s.svc.collect(s.p,b);assert(!r.collect.pending);assert.equal(r.collect.pages,2);assert.equal((await s.svc.list(s.p,b)).items.length,1);assert.equal(s.calls.filter(c=>c==='ack'||c==='dispatch').length,0)})
test('failed partial page resumes exact cursor with saved orders retained, never reports successful completion',async()=>{const s=fixture(),b={account_id:s.account},range={from:new Date(Date.now()-3600000).toISOString(),to:new Date().toISOString()};let failed=true;const page=s.transport.page;s.transport.page=async(...args)=>{if(failed)throw new TransportError('order_http_429');return page(...args)};let r=await s.svc.collect(s.p,{...b,...range,start:true,expected_revision:0});assert(r.collect.pending);assert.equal(r.collect.pages,0);assert(r.error);failed=false;r=await s.svc.collect(s.p,b);assert.equal(r.collect.pages,1);assert.equal(r.collect.processed,1)})
test('automatic settings require explicit version/confirmation; stop disables new collection without invoice writes',async()=>{const s=fixture(),b={account_id:s.account};await assert.rejects(s.svc.configure(s.p,{...b,enabled:true,expected_revision:0}),/확인/);let r=await s.svc.configure(s.p,{...b,enabled:true,expected_revision:0,confirmed:true});assert(r.enabled);await assert.rejects(s.svc.configure(s.p,{...b,enabled:false,expected_revision:0,confirmed:true}),/버전/);r=await s.svc.stop(s.p,{...b,expected_revision:r.revision});assert(!r.enabled);assert.equal(s.calls.filter(c=>c==='dispatch'||c==='ack').length,0)})
test('terminal old recipients are redacted; stored ciphertext remains owner/account bound',async()=>{const s=fixture();s.remote.status='DELIVERED';s.remote.placed_at=new Date(Date.now()-40*86400000).toISOString();const a=await saved(s),r=await s.svc.refresh(s.p,{account_id:s.account,id:a.id},true);assert.equal(r.snapshot.receiver.phone,'');assert.equal(r.snapshot.receiver.address1,'');const row=[...s.store.rows.values()].find(r=>r.key.includes(':orderrows:'));const v=JSON.parse(row.value);const payload=encryption.readYoutubeCredentials(v.private,process.env.DOMESTIC_MARKET_ENCRYPTION_KEY);assert.equal(payload.account,s.account);assert.equal(payload.owner,s.p.owner)})
test('uncertain prior shipment blocks a new submission until actual matching result is read back',async()=>{const s=fixture(),a=await saved(s);await queued(s,a.id);s.setLose(true);s.setApply(false);await s.svc.process(s.p,{account_id:s.account,id:a.id});await s.svc.process(s.p,{account_id:s.account,id:a.id});await assert.rejects(s.svc.preview(s.p,{account_id:s.account,id:a.id,input:{kind:'ack'}}),/불확실/);s.remote.acknowledged=true;let r=await s.svc.refresh(s.p,{account_id:s.account,id:a.id});assert.equal(r.item.action.state,'completed');assert.equal(s.calls.filter(c=>c==='ack').length,1)})
test('cancelled queued request cannot send and a stale preview cannot replace intervening work',async()=>{const s=fixture(),a=await saved(s),q=await queued(s,a.id);const current=(await s.svc.list(s.p,{account_id:s.account})).items[0];await assert.rejects(s.svc.cancelAction(s.p,{account_id:s.account,id:a.id,expected_revision:q.item.revision}),/대기/);const r=await s.svc.cancelAction(s.p,{account_id:s.account,id:a.id,expected_revision:current.revision});assert.equal(r.item.action.state,'cancelled');await s.svc.process(s.p,{account_id:s.account,id:a.id});assert.equal(s.calls.filter(c=>c==='ack').length,0)})
test('a storage failure mid-page keeps checkpoint and already saved source orders; retry cannot duplicate',async()=>{const s=fixture(),b={account_id:s.account},other={...structuredClone(s.remote),remote_id:'2026122100000002'},key=prefix(s.p.owner,'orderrows')+s.account+':'+hash(other.remote_id);s.transport.page=async()=>({items:[structuredClone(s.remote),other],next:null});const insert=s.store.insert;let fail=true;s.store.insert=async(k,v)=>{if(k===key&&fail)throw Error('storage unavailable');return insert(k,v)};let r=await s.svc.collect(s.p,{...b,start:true,expected_revision:0,from:new Date(Date.now()-3600000).toISOString(),to:new Date().toISOString()});assert(r.collect.pending);assert.equal(r.collect.pages,0);assert.equal((await s.svc.list(s.p,b)).items.length,1);fail=false;r=await s.svc.collect(s.p,b);assert(!r.collect.pending);assert.equal((await s.svc.list(s.p,b)).items.length,2)})
test('automatic Naver catch-up advances bounded daily windows rather than skipping multi-day downtime',async()=>{const s=fixture(),b={account_id:s.account};await s.svc.configure(s.p,{...b,expected_revision:0,enabled:true,confirmed:true});const key=prefix(s.p.owner,'ordersettings')+s.account,row=await s.store.get(key),v=JSON.parse(row.value),priv=encryption.readYoutubeCredentials(v.private,process.env.DOMESTIC_MARKET_ENCRYPTION_KEY);priv.data.watermark=new Date(Date.now()-3*86400000).toISOString();v.private=encryption.protectYoutubeCredentials(priv,process.env.DOMESTIC_MARKET_ENCRYPTION_KEY);await s.store.cas(row,v);let captured;s.transport.page=async(m,c,cursor)=>{captured=cursor;return{items:[],next:null}};await s.svc.tick(s.p,b);assert(Date.parse(captured.from)<Date.now()-2*86400000);assert(Date.parse(captured.to)-Date.parse(captured.from)<=86400000)})
test('privacy sweep expires stale recipient data even with automatic API reads disabled',async()=>{const s=fixture(),a=await saved(s),key=prefix(s.p.owner,'orderrows')+s.account+':'+a.id,row=await s.store.get(key),v=JSON.parse(row.value);v.observed_at=new Date(Date.now()-31*86400000).toISOString();await s.store.cas(row,v);const before=s.calls.length,result=await s.svc.tick(s.p,{account_id:s.account});assert.equal(s.calls.length,before);assert.equal(result.state,'retention');const stored=encryption.readYoutubeCredentials(JSON.parse((await s.store.get(key)).value).private,process.env.DOMESTIC_MARKET_ENCRYPTION_KEY);assert.equal(stored.data.snapshot.receiver.phone,'');assert.equal(stored.data.snapshot.receiver.address1,'')})
test('order coordinator requires its existing cron bearer secret before reading any records',async()=>{let called=0;const cron=mod('app/api/cron/commerce-orders/route.ts',{'@/lib/stdCronQueues':{runJapanPurchases:async()=>{called++;return[]},runCommerceOrders:async()=>{called++;return{processed:[]}}}});process.env.CRON_SECRET='fixture-cron';assert.equal((await cron.GET(new Request('https://studio.airing.work/api/cron/commerce-orders'))).status,401);assert.equal(called,0);assert.equal((await cron.GET(new Request('https://studio.airing.work/api/cron/commerce-orders',{headers:{authorization:'Bearer fixture-cron'}}))).status,200);assert.equal(called,2)})
test('confirmed shipment queue has priority over collection pages or collection backoff',async()=>{const prefixes=[];const db={from:()=>{let prefix='',mutation=false;const q={select:()=>q,like:(col,value)=>{prefix=value;prefixes.push(value);return q},order:()=>q,limit:()=>q,delete:()=>{mutation=true;return q},update:()=>{mutation=true;return q},eq:()=>q,abortSignal:async()=>({error:null,data:mutation?[]:[{key:'commerce_order_action_v1:test',value:JSON.stringify({owner:'owner@example.invalid',account_id:'a',id:'b'})}]})};return q}},module=mod('lib/commerceOrderService.ts',{'./supabaseAdmin':{supabaseAdmin:db},'./domesticMarketStore':{DomesticRecordStore:class{}},'./domesticMarketService':{DomesticMarketService:class{}},'./domesticMarketTransport':{DomesticTransportError:TransportError},'./commerceOrderTransport':{CommerceOrderTransport:class{}},'./stdYoutubeChannelOAuth':encryption});module.CommerceOrderService.prototype.process=async()=>({item:{action:{state:'completed'}}});const r=await module.processCommerceOrderQueue();assert.equal(r.processed[0].state,'completed');assert.deepEqual(prefixes,['commerce_order_action_v1:%'])})
test('order pagination rejects malformed cross-scope cursors and stale preview cannot be replayed',async()=>{const s=fixture(),a=await saved(s);for(const cursor of ['not-json',Buffer.from(JSON.stringify({at:new Date().toISOString(),id:'other_owner'})).toString('base64url'),Buffer.from(JSON.stringify({at:'now),owner.eq.other',id:'a'.repeat(64)})).toString('base64url')])await assert.rejects(s.svc.list(s.p,{account_id:s.account,after:cursor}),/페이지/);const q=await s.svc.preview(s.p,{account_id:s.account,id:a.id,input:{kind:'ack'}});await s.svc.refresh(s.p,{account_id:s.account,id:a.id});await assert.rejects(s.svc.start(s.p,{account_id:s.account,id:a.id,expected_revision:q.item.revision,preview_hash:q.preview_hash,confirmed:true}),/최신/);assert.equal(s.calls.filter(c=>c==='ack').length,0)})
test('order API rejects external integration tokens/cross-origin mutation and redacts remote error bodies',async()=>{let calls=0;const route=external=>mod('app/api/commerce/orders/[[...path]]/route.ts',{'@/lib/stdCommerceIntegration':{commercePrincipal:async()=>({owner:'owner@example.invalid',external}),commerceBody:r=>r.json()},'@/lib/commerceRequestOrigin':{commerceSameOrigin:r=>r.headers.get('origin')!=='https://other.invalid'},'@/lib/commerceOrderService':{CommerceOrderService:class{async accounts(){calls++;return{items:[]}}}}});assert.equal((await route(true).GET(new Request('https://studio.airing.work/api/commerce/orders/accounts'),{params:{path:['accounts']}})).status,403);assert.equal((await route(false).POST(new Request('https://studio.airing.work/api/commerce/orders/start',{method:'POST',headers:{origin:'https://other.invalid'},body:'{}'}),{params:{path:['start']}})).status,403);assert.equal(calls,0)})
test('supplier approvals stay encrypted on the existing order and cannot replay or bypass claims',async()=>{
 const f=fixture(),first=await saved(f)
 const request={account_id:f.account,id:first.id,expected_revision:first.revision,state:'approved',supplier:'TEST-SUPPLIER',gross:23000,confirmed:true}
 const {item}=await f.svc.purchase(f.p,request)
 assert.equal(item.purchase.state,'approved')
 assert.equal(item.revision,first.revision+1)
 await assert.rejects(f.svc.purchase(f.p,request))
 assert.equal(JSON.stringify([...f.store.rows.values()]).includes('TEST-SUPPLIER'),false)
 const refreshed=await saved(f)
 assert.equal(refreshed.purchase.supplier,'TEST-SUPPLIER')
 f.remote.claim=true
 const changed=await saved(f)
 await assert.rejects(f.svc.purchase(f.p,{...request,expected_revision:changed.revision,state:'sent'}))
})
test('scheduled poll collects international waybills without a second inbound or manual sync',async t=>{
 const s=await warehouseFixture(t,{newOrder:true})
 await s.svc.japanTick(s.pointer())
 const before=await saved(s)
 assert.equal(before.jp.forward.shipment,undefined)
 const later=Date.now()+3600001
 t.mock.method(Date,'now',()=>later)
 for(let i=0;i<3;i++)await s.svc.japanTick(s.pointer())
 const after=await saved(s)
 assert.deepEqual(after.jp.forward.shipment.numbers,['JP1234567'])
 assert.equal(s.posts.length,1)
 assert.equal(s.calls.includes('dispatch'),false)
})
async function pendingClearance(t){
 const s=await warehouseFixture(t)
 s.remote.acknowledged=true
 let r=await s.run('forwardSync',await s.run('inbound',s.row))
 s.control.customs='PENDING'
 r=await s.run('customs',r,{customs:{hbl:'HB123456',year:new Date().getFullYear()}})
 const summary=await s.svc.preview(s.p,{account_id:s.account,id:r.id,input:{kind:'dispatch',carrier:'CJGLS',tracking:'123456789012',dispatch_at:new Date().toISOString()}})
 assert.equal(summary.ready,true)
 const preview_hash=summary.preview_hash
 await assert.rejects(s.run('waitForCustoms',summary.item,{preview_hash}))
 r=await s.run('waitForCustoms',summary.item,{preview_hash,domesticConfirmed:true})
 assert.equal(r.jp.forward.release,'waiting')
 assert.ok(!JSON.stringify(r).includes('123456789012'))
 return {s,r}
}
test('approved domestic waybill only queues after current matching customs release and sends once',async t=>{
 const {s,r}=await pendingClearance(t)
 const waiting=await s.run('forwardSync',r)
 assert.equal(waiting.action,null)
 s.control.customs='HB123456'
 const sent=await s.run('forwardSync',waiting)
 assert.equal(sent.action.state,'queued')
 assert.equal(sent.jp.forward.release,'queued')
 const id=r.id,account_id=s.account
 await s.svc.process(s.p,{id,account_id});await s.svc.process(s.p,{id,account_id})
 assert.equal(s.calls.filter(x=>x==='dispatch').length,1)
 assert.equal(s.remote.items[0].tracking,'123456789012')
})
for(const stop of ['claim','rescind'])test('stop pending customs dispatch on '+stop,async t=>{
 const {s,r}=await pendingClearance(t)
 s.control.customs='HB123456'
 if(stop==='claim')s.remote.claim=true
 const row=await s.run('forwardSync',stop==='claim'?r:await s.run('stopWaiting',r))
 assert.equal(row.jp.forward.release,'stopped');assert.equal(row.action,null)
 assert.equal(s.calls.includes('dispatch'),false)
})
const jpModel=load('lib/japanBuying.ts')
const asin='B012345678', buyer={clientId:'client-id',clientSecret:'private-string',refreshToken:'refresh-fixture',email:'buyer@example.invalid',group:'group-id',fullName:'Japan warehouse',phoneNumber:'0312345678',postalCode:'1000001',stateOrRegion:'Tokyo',city:'Chiyoda',addressLine1:'test warehouse',addressLine2:'',easyKey:'EZFAKE'}
const limits={asin,maxQty:3,minPayment:20000,unit:1800,tax:100,shipping:200}
function amazonResult(groups=1){
 const artifacts=[{acceptanceArtifactType:'OrderIdentifier',identifier:'123-1234567-7654321'}]
 const acceptanceArtifacts=[{acceptanceArtifactType:'Charge',category:'SUBTOTAL',amount:{currencyCode:'JPY',amount:3500}}]
 for(let i=1;i<=groups;i++){
    const identifier='ship-'+i,ref={packageReferenceType:'CarrierTrackingNumber',value:'TBA000'+i}
    artifacts.push({acceptanceArtifactType:'ShipmentGroup',identifier,quantity:2/groups,packageReferences:[ref]})
    acceptanceArtifacts.push({acceptanceArtifactType:'Shipment',identifier,packages:[{packageReference:ref,packageAttributes:[{packageAttributeType:'PackageTrackingAttribute',packageId:String(i),carrierName:'test'}]}]})
 }
 return {lineItems:[{externalId:'1',acceptedItems:[{quantity:2,artifacts}],rejectedItems:[]}],acceptanceArtifacts,rejectionArtifacts:[]}
}
function buyFixture(t){
 const s=fixture(),requests=[],posted=[],switches={lose:false}
 s.remote.gross=45000;s.remote.jpEligible=true;s.remote.items[0].sku='amazon-jp-'+asin;s.remote.items[0].option=''
 const act=(mode,extra={})=>s.svc.japan(s.p,{account_id:s.account,mode,...extra})
 t.mock.method(global,'fetch',async(url,options)=>{
    const u=new URL(url)
    requests.push(u.pathname)
    assert.equal(options.redirect,'error')
    if(u.hostname==='api.openlogi.com'||u.hostname==='unipass.customs.go.kr')return switches.warehouse(u,options)
    if(u.hostname==='api.amazon.com')return Response.json({access_token:'mock-token'})
    if(u.hostname==='api.easypost.com'){
        const post=options.method==='POST'
        if(post)assert.deepEqual(JSON.parse(options.body),{tracker:{tracking_code:'JP1234567',carrier:'DHLExpress'}})
        return Response.json({mode:'production',carrier:'DHLExpress',tracking_code:'JP1234567',id:'trk_1234',status:post?'in_transit':'delivered'})
    }
    assert.equal(u.hostname,'jp.business-api.amazon.com')
    assert.equal(options.headers['x-amz-user-email'],buyer.email)
    if(options.method==='POST'){
        posted.push(JSON.parse(options.body))
        if(switches.lose)throw Error('network failure')
        return Response.json(amazonResult(0))
    }
    if(u.pathname.startsWith('/ab-tracking/')){
        assert.equal(u.searchParams.get('region'),'JP')
        return Response.json({packageTrackingDetails:{trackingStatus:'DELIVERED',carrierDetails:{localizedCarrierName:'Amazon',carrierTrackingId:'TBA000'+u.pathname.at(-1)}}})
    }
    return Response.json(amazonResult(2))
 })
 const connect=()=>act('connect',{revision:0,buyer,confirmed:true,safeguards:true})
 const command=row=>({id:row.id,expected_revision:row.revision,confirmed:true,safeguards:true,revision:1,limits})
 const pointer=()=>[...s.store.rows.values()].find(r=>r.key.startsWith('jp_buy_watch_v1:'))
 return {...s,act,posted,requests,switches,connect,command,pointer}
}
test('Amazon JP settings and purchase protect addresses, scope and zero tolerance expectations',async t=>{
 const s=buyFixture(t)
 await assert.rejects(s.act('connect',{buyer,revision:0,confirmed:true,safeguards:false}))
 assert.equal(s.requests.length,0)
 const connected=await s.connect()
 const row=await saved(s),r=await s.act('buy',s.command(row))
 assert.equal(r.item.purchase.state,'accepted');assert.equal(r.item.purchase.gross,45000)
 assert.equal(s.posted.length,1)
 const body=s.posted[0],address=body.attributes.find(a=>a.attributeType==='ShippingAddress').address
 assert.equal(address.countryCode,'JP');assert.equal(address.fullName,buyer.fullName)
 assert.ok(!JSON.stringify(body).includes(receiver().name))
 assert.deepEqual(body.expectations.map(x=>x.amount.amount),[3600,100,200])
 assert.equal(body.lineItems[0].attributes[0].productReference.id,asin)
 assert.equal(body.externalId.length<=30,true)
 assert.ok(!JSON.stringify([connected,...s.store.rows.values()]).includes(buyer.clientSecret))
 await assert.rejects(s.act('buy',s.command(r.item)))
 assert.equal(s.posted.length,1)
})
test('ambiguous POST stays single across concurrent requests, recovery and split shipment delivery',async t=>{
 const s=buyFixture(t);await s.connect()
 const row=await saved(s);s.switches.lose=true
 const results=await Promise.allSettled([s.act('buy',s.command(row)),s.act('buy',s.command(row))])
 assert.equal(s.posted.length,1)
 const pending=results.find(r=>r.status==='fulfilled').value.item
 assert.equal(pending.jp.buy.state,'unknown')
 const read=(await s.act('sync',s.command(pending))).item
 assert.equal(read.jp.buy.boxes.length,2)
 assert.ok(read.jp.buy.boxes.every(x=>x.status==='DELIVERED'))
 assert.equal(read.jp.buy.next,null);assert.equal(s.posted.length,1);assert.equal(read.purchase.state,'accepted')
 assert.equal(s.calls.includes('dispatch'),false)
})
test('Naver fresh read blocks claim and stale quantity before Amazon POST, scope cannot cross owners',async t=>{
 const s=buyFixture(t);await s.connect()
 const row=await saved(s)
 s.remote.claim=true;await assert.rejects(s.act('buy',s.command(row)))
 s.remote.claim=false;s.remote.items[0].quantity=1;await assert.rejects(s.act('buy',s.command(row)))
 await assert.rejects(s.svc.japan({...s.p,owner:'other'},{account_id:s.account,mode:'state'}))
 assert.equal(s.posted.length,0)
})
test('new orders only, capped rule, replay and disconnect',async t=>{
 const s=buyFixture(t);await s.connect()
 const state=await s.act('enable',{limits,revision:1,count:1,confirmed:true,safeguards:true})
 assert.equal(state.rules.length,1)
 await saved(s);await s.svc.japanTick(s.pointer());assert.equal(s.posted.length,0)
 await new Promise(r=>setTimeout(r,3));s.remote.placed_at=new Date().toISOString()
 s.remote.remote_id=s.remote.items[0].id='2026122100000071'
 await saved(s);await s.svc.japanTick(s.pointer());assert.equal(s.posted.length,1)
 const next=await s.act('state')
 assert.equal(next.rules[0].remaining,0)
 s.remote.remote_id=s.remote.items[0].id='2026122100000091'
 await saved(s);await s.svc.japanTick(s.pointer());await s.svc.japanTick(s.pointer());assert.equal(s.posted.length,1)
 assert.equal((await s.act('disconnect',{revision:next.revision,confirmed:true})).connected,false)
})
test('forwarding tracking uses separate ID; no order, label purchase or SmartStore dispatch',async t=>{
 const s=buyFixture(t);await s.connect()
 const r=await saved(s),parcel={number:'JP1234567',carrier:'DHLExpress'}
 const paired=(await s.act('parcel',{...s.command(r),parcel})).item
 assert.equal(paired.jp.parcel.status,'in_transit')
 const updated=(await s.act('sync',s.command(paired))).item
 assert.equal(updated.jp.parcel.status,'delivered');assert.equal(updated.jp.parcel.next,null)
 assert.equal(s.posted.length,0);assert.ok(!s.calls.includes('dispatch'))
})
test('rejections and partial responses cannot mark a full purchase',()=>{
 const r=amazonResult(0);r.lineItems[0].rejectedItems=[{quantity:1}]
 assert.equal(jpModel.parseBuyingResult(r,3).state,'partial')
 r.lineItems[0].acceptedItems=[]
 assert.equal(jpModel.parseBuyingResult(r,3).state,'rejected')
})

async function warehouseFixture(t,{newOrder=false,settings={}}={}){
 const s=buyFixture(t),posts=[],control={received:2,shipment:{},customs:'HB123456'}
 const forward={account:'TS001',warehouse:'TOK',token:'private-openlogi',customsKey:'private-customs',
    auto:true,sameAddress:true,inspection:'BARCODE',days:2,items:[{asin,id:'TS001-I00001'}],...settings}
 let record
 s.switches.warehouse=(u,o)=>{
   if(u.hostname==='unipass.customs.go.kr'){
      assert.equal(u.searchParams.get('crkyCn'),forward.customsKey)
      return new Response('<root><tCnt>1</tCnt><cargCsclPrgsInfoQryVo><hblNo>'+control.customs+'</hblNo><prgsStts>반출완료</prgsStts></cargCsclPrgsInfoQryVo></root>')
   }
   assert.equal(o.headers.Authorization,'Bearer '+forward.token)
   assert.equal(o.headers['X-Api-Version'],'1.6')
   if(o.method==='POST'){
      assert.equal(u.pathname,'/api/warehousings')
      const body=JSON.parse(o.body);posts.push(body)
      record={...body,id:'TS001-W0001',status:'waiting'}
      if(control.lose)throw Error('timeout')
      return Response.json(record,{status:201})
   }
   if(u.pathname==='/api/warehousings')return Response.json({warehousings:record?[record]:[]})
   if(u.pathname==='/api/warehousings/TS001-W0001')return Response.json({...record,items:[{...record.items[0],received:control.received}]})
   assert.equal(u.pathname,'/api/shipments/TS001/'+record.identifier)
   return Response.json({id:'TS001-S0001',identifier:record.identifier,items:record.items,warehouse:'TOK',status:'shipped',
        international:true,country:'KR',tracking_code:'JP1234567',...control.shipment})
 }
 await s.connect()
 const state=await s.act('forwardConnect',{forward,confirmed:true,safeguards:true,allowTracking:true,revision:1})
 assert.doesNotMatch(JSON.stringify(state),/private-|customsKey|token/)
 if(newOrder){await new Promise(r=>setTimeout(r,4));s.remote.placed_at=new Date().toISOString()}
 const run=async(mode,row,extra={})=>(await s.act(mode,{...s.command(row),revision:2,...extra})).item
 const bought=await run('buy',await saved(s))
 const row=await run('sync',bought)
 return {...s,control,run,posts,row}
}
test('OPENLOGI auto-books new paid orders only, once with two boxes and no recipient',async t=>{
 const s=await warehouseFixture(t,{newOrder:true})
 await s.svc.japanTick(s.pointer());await s.svc.japanTick(s.pointer())
 assert.equal(s.posts.length,1)
 assert.deepEqual(s.posts[0],{identifier:s.row.jp.buy.ref,items:[{id:'TS001-I00001',quantity:2}],
    warehouse:'TOK',transport_mode:'HOME_DELIVERY',identity_type:'TRACKING_CODE',inspection_type:'BARCODE',
    tracking_codes:['TBA0001','TBA0002'],arrival_date:new Date(Date.now()+57*3600000).toISOString().slice(0,10)})
 const row=await saved(s)
 assert.equal(row.jp.forward.receipt.id,'TS001-W0001')
 await assert.rejects(s.run('inbound',row))
 assert.equal(s.posts.length,1)
})
test('OPENLOGI timeout and concurrent submits reconcile with GET and never resubmit',async t=>{
 const s=await warehouseFixture(t)
 await s.svc.japanTick(s.pointer());assert.equal(s.posts.length,0)
 s.control.lose=true
 const r=await Promise.allSettled([s.run('inbound',s.row),s.run('inbound',s.row)])
 const row=r.find(x=>x.status==='fulfilled').value
 assert.equal(row.jp.forward.attempted,true);assert.equal(row.jp.forward.receipt,undefined)
 const found=await s.run('forwardSync',row)
 assert.equal(found.jp.forward.receipt.id,'TS001-W0001');assert.equal(s.posts.length,1)
})
test('OPENLOGI pauses changed orders and claims before transmission',async t=>{
 const s=await warehouseFixture(t)
 s.remote.claim=true
 const r=await s.run('inbound',s.row)
 assert.equal(r.jp.forward.hold,true);assert.equal(r.jp.forward.next,null)
 assert.equal(s.posts.length,0)
 s.remote.claim=false;s.remote.items[0].quantity=1
 assert.equal((await s.run('inbound',r)).jp.forward.hold,true)
 assert.equal(s.posts.length,0)
})
test('OPENLOGI separate transfer, partial receipt, conflicting and multiple international labels',async t=>{
 const s=await warehouseFixture(t,{settings:{auto:false,sameAddress:false}})
 await assert.rejects(s.run('inbound',s.row))
 await assert.rejects(s.run('inbound',s.row,{numbers:['TBA0002']}))
 let r=await s.run('inbound',s.row,{numbers:['JK123456']})
 assert.deepEqual(s.posts[0].tracking_codes,['JK123456'])
 s.control.received=1;r=await s.run('forwardSync',r)
 assert.equal(s.requests.some(x=>x.includes('/api/shipments/')),false)
 s.control.received=2
 for(const shipment of [{identifier:'OTHER'},{country:'US'},{status:'waiting'},{tracking_code:'TBA0002'},
   {items:[{id:'TS001-I00001',quantity:1}]},{international:false},{tracking_numbers:['XY12345']}]){
   s.control.shipment=shipment;r=await s.run('forwardSync',r);assert.equal(r.jp.forward.shipment,undefined)
 }
 s.control.shipment={tracking_code:null,tracking_codes:['XY12345','XY23456']}
 r=await s.run('forwardSync',r)
 assert.deepEqual(r.jp.forward.shipment.numbers,['XY12345','XY23456'])
 assert.equal(r.jp.parcel,undefined);assert.equal(s.calls.includes('dispatch'),false)
})
test('OPENLOGI collects a single waybill with opt-in tracking and verifies customs HBL',async t=>{
 const s=await warehouseFixture(t,{settings:{carrier:'DHLExpress'}})
 let r=await s.run('forwardSync',await s.run('inbound',s.row))
 assert.equal(r.jp.parcel.number,'JP1234567')
 r=await s.run('customs',r,{customs:{hbl:'HB123456',year:new Date().getFullYear()}})
 assert.equal(r.jp.forward.customs.status,'반출완료')
 s.control.customs='HB999999'
 r=await s.run('forwardSync',r)
 assert.ok(r.jp.forward.customs.error)
 assert.equal(s.requests.filter(x=>x.endsWith('/trackers')).length,1)
 assert.doesNotMatch(JSON.stringify(r),/private-|customsKey|token/)
 assert.equal(s.calls.includes('dispatch'),false)
 s.remote.claim=true
 r=await s.run('forwardSync',r)
 assert.equal(r.jp.forward.hold,true)
 await s.act('forwardDisconnect',{revision:2,confirmed:true})
 await assert.rejects(s.run('forwardSync',r,{revision:3}))
})
