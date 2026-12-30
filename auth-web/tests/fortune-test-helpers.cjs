const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),load=require('./load-ts-module.cjs');
function mod(file,mocks={}){const out={},code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText;new Function('exports','require',code)(out,id=>Object.hasOwn(mocks,id)?mocks[id]:id.startsWith('.')?load(path.join(path.dirname(file),id+'.ts')):require(id));return out}
process.env.SOCIAL_PUBLISH_ENCRYPTION_KEY='english-fortune-fixture-key';
const fortune=load('lib/dailyFortune.ts'),contract=load('lib/englishFortuneContract.ts'),content=load('lib/englishFortune.ts'),social=load('lib/socialPublishing.ts');
const encryption=mod('lib/stdYoutubeChannelOAuth.ts',{'./supabaseAdmin':{},'./googleDriveConfig':{}}),storeModule=mod('lib/socialPublishingStore.ts',{'./supabaseAdmin':{},'./stdYoutubeChannelOAuth':encryption}),{socialKey:key,socialHash}=storeModule;
const scopedModule=mod('lib/englishFortuneStore.ts',{'./supabaseAdmin':{},'./socialPublishingStore':storeModule});
class Store extends scopedModule.EnglishFortuneStore{
 constructor(edition,shared){super(edition,{});this.data=shared||{rows:new Map(),counter:0}}
 async get(k){return this.data.rows.get(this.scope(k))||null}
 async insert(k,v){k=this.scope(k);if(this.data.rows.has(k))return null;const r={key:k,value:this.pack(k,v),updated_at:new Date(++this.data.counter).toISOString()};this.data.rows.set(k,r);return r}
 async cas(r,v){if(this.data.rows.get(r.key)?.updated_at!==r.updated_at)return null;const next={key:r.key,value:this.pack(r.key,v),updated_at:new Date(++this.data.counter).toISOString()};this.data.rows.set(r.key,next);return next}
 async list(p,n=50,desc=false){return[...this.data.rows.values()].filter(r=>r.key.startsWith(this.scope(p))).sort((a,b)=>a.updated_at.localeCompare(b.updated_at)*(desc?-1:1)).slice(0,n)}
 async dueFortuneSchedules(now,n){return[...this.data.rows.values()].filter(r=>r.key.startsWith(this.scope('air_fortune_schedule_v1:'))&&Number(r.key.split(':')[1])<=Math.floor(now/60000)).slice(0,n)}
 async remove(r){if(this.data.rows.get(r.key)?.updated_at===r.updated_at)this.data.rows.delete(r.key)}
}
const oauthBase=mod('lib/socialPublishingOAuth.ts',{'./socialPublishingStore':storeModule,'./socialGoogleApp':{socialGoogleApp:async()=>null}}),oauthModule=mod('lib/englishFortuneOAuth.ts',{'./socialPublishingOAuth':oauthBase,'./socialPublishingStore':storeModule,'./englishFortuneStore':scopedModule});
const base=mod('lib/dailyFortuneService.ts',{'./socialPublishingStore':storeModule,'./socialPublishingOAuth':oauthBase,'./socialPublishingTransport':{SocialTransport:class{}},'./dailyFortuneMedia':{},'./gcsStorage':{},'./stdShoppingMedia':{}});
const serviceModule=mod('lib/englishFortuneService.ts',{'./dailyFortuneService':base,'./socialPublishingStore':storeModule,'./englishFortuneStore':scopedModule,'./englishFortuneOAuth':oauthModule,'./englishFortuneMedia':{EnglishFortuneMedia:class{}}});

module.exports={mod,Store,storeModule,scopedModule,base,oauthModule,fortune,contract,serviceModule};
