import {createClient} from '@supabase/supabase-js'
import type {ChatRealtimeCredential,ChatRealtimeConnection} from './stdAiChatRealtime'
/** A separate client prevents scoped chat tokens from replacing the user's Auth session. */
export function connectChatRealtime(credential:ChatRealtimeCredential,event:(hint:any)=>void,status:(value:string)=>void):ChatRealtimeConnection{
    let token=credential.token,closed=false
    const client=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{
        accessToken:async()=>token,
        auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    })
    let channel:ReturnType<typeof client.channel>|undefined
    // subscribe() snapshots accessTokenValue into its join payload synchronously.
    // Await setAuth first so a PIN-backed token cannot race the anonymous join.
    void client.realtime.setAuth(token).then(()=>{
        if(closed)return
        channel=client.channel(credential.topic,{config:{private:true,broadcast:{ack:false,self:false}}})
            .on('broadcast',{event:'chat-change'},({payload}:any)=>{if(!closed)event(payload)})
            .subscribe(value=>{if(!closed)status(value)})
    }).catch(()=>{if(!closed)status('CHANNEL_ERROR')})
    return {close(){closed=true;if(channel)void client.removeChannel(channel);client.realtime.disconnect()},async refresh(next){token=next;await client.realtime.setAuth(next)}}
}
