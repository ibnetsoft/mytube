import {SocialStore,SocialCredentialReadError,socialKey,socialHash,type SocialRow} from './socialPublishingStore'
import {SocialError,socialDefaults} from './socialPublishing'
import {socialGoogleApp} from './socialGoogleApp'

// Inspect only the signed-in owner's three YouTube connection records. No key
// discovery or fallback decryption: unreadable originals remain archived intact.
export async function youtubeRecoverySnapshot(owner:string,store=new SocialStore()){
    const rows:SocialRow[]=[]
    for(const kind of ['apps','accounts','settings']){
        const row=await store.get(socialKey(owner,kind,'youtube'));if(!row)continue
        try{store.unpack(row)}catch(e){if(!(e instanceof SocialCredentialReadError))throw e;rows.push(row)}
    }
    return{rows,fingerprint:socialHash(rows.map(r=>[r.key,r.value,r.updated_at]))}
}
export async function prepareYoutubeReconnect(owner:string,body:any,store=new SocialStore(),managed=socialGoogleApp){
    if(body.channel!=='youtube')throw new SocialError('유튜브 재연결 경로를 확인하세요.')
    const snapshot=await youtubeRecoverySnapshot(owner,store)
    if(!snapshot.rows.length||body.expected_fingerprint!==snapshot.fingerprint)throw new SocialError('연결 자료가 바뀌었습니다. 새로 확인하세요.',409)
    const app=await managed();if(!app)throw new SocialError('운영 Google 앱 설정을 확인하세요.',503)
    const revision=Date.now()
    for(const row of snapshot.rows){
        const archiveKey=socialKey(owner,'recoveryarchive',socialHash([row.key,row.value,row.updated_at]))
        await store.insert(archiveKey,{original:row,reason:'owner_requested_youtube_reconnect',archived_at:new Date().toISOString()})
        const archive=await store.get(archiveKey)
        if(!archive||JSON.stringify(store.unpack(archive).original)!==JSON.stringify(row))throw new SocialError('이전 연결 자료의 보존을 확인하지 못했습니다.',503)
    }
    for(const row of snapshot.rows){
        const kind=row.key.split(':').at(-2)
        const next=kind==='apps'?{revision,client_id:app.client_id,client_secret:'',public_access:false,domain_verified:false,source:'air_managed'}:
            kind==='accounts'?{provider:'youtube',revoked:true,revision}:
            {revision,settings:socialDefaults('youtube'),enabled_since:null}
        if(!await store.cas(row,next))throw new SocialError('다른 화면에서 연결 자료가 바뀌었습니다. 새로 확인하세요.',409)
    }
    return{prepared:true,archived:snapshot.rows.length}
}
