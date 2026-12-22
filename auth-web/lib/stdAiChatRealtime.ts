export type ChatRealtimeCredential={token:string;topic:string;expires_at:number;protocol:string}
export type ChatRealtimeConnection={close:()=>void;refresh:(token:string)=>Promise<void>}
type Options={
    credentials:(signal:AbortSignal)=>Promise<ChatRealtimeCredential>
    connect:(credential:ChatRealtimeCredential,event:(hint:any)=>void,status:(value:string)=>void)=>ChatRealtimeConnection
    read:(signal:AbortSignal)=>Promise<{has_more?:boolean}>
    worker:(hint:any)=>void
    error:(error:unknown)=>void
}
/** Push invalidations; reconnects and token refresh reconcile through the existing cursor.
 * No state polling while subscribed. Only disconnected fallback reads every 60s.
 */
export function startChatRealtime(options:Options){
    let stopped=false,denied=false,subscribed=false,connecting=false,reading=false,dirty=false,failures=0,readFailures=0
    let connection:ChatRealtimeConnection|undefined,credential:ChatRealtimeCredential|undefined
    let fetchController:AbortController|undefined,authController:AbortController|undefined
    let readTimer:ReturnType<typeof setTimeout>|undefined,retryTimer:ReturnType<typeof setTimeout>|undefined
    let refreshTimer:ReturnType<typeof setTimeout>|undefined,fallbackTimer:ReturnType<typeof setTimeout>|undefined
    const clear=()=>{clearTimeout(readTimer);clearTimeout(retryTimer);clearTimeout(refreshTimer);clearTimeout(fallbackTimer);readTimer=retryTimer=refreshTimer=fallbackTimer=undefined}
    const allowed=()=>!stopped&&!denied&&!document.hidden
    const fail=(error:any)=>{
        if(stopped)return
        if(error?.status===401||error?.status===403){denied=true;clear();connection?.close();connection=undefined;fetchController?.abort();authController?.abort()}
        options.error(error)
    }
    const scheduleRead=(delay=350)=>{
        if(!allowed())return
        dirty=true
        if(reading||readTimer)return
        readTimer=setTimeout(()=>{readTimer=undefined;void read()},delay)
    }
    const read=async()=>{
        if(!allowed()||reading)return
        reading=true;dirty=false;fetchController=new AbortController()
        const timeout=setTimeout(()=>fetchController?.abort(),30000)
        let nextDelay=350
        try{
            const next=await options.read(fetchController.signal)
            readFailures=0
            if(next.has_more)dirty=true
        }catch(error){if(allowed()){fail(error);dirty=true;readFailures++;nextDelay=Math.min(60000,2000*2**Math.min(readFailures-1,5))}}
        finally{clearTimeout(timeout);reading=false;if(dirty&&allowed())scheduleRead(nextDelay)}
    }
    const fallback=()=>{
        if(!allowed()||subscribed||fallbackTimer)return
        fallbackTimer=setTimeout(()=>{fallbackTimer=undefined;scheduleRead(0);fallback()},60000)
    }
    const retry=()=>{
        if(!allowed())return
        clearTimeout(retryTimer);failures++
        retryTimer=setTimeout(()=>void join(),Math.min(60000,5000*2**Math.min(failures-1,4)))
        fallback()
    }
    const renew=()=>{
        clearTimeout(refreshTimer)
        if(!credential||!allowed())return
        refreshTimer=setTimeout(()=>void refresh(),Math.max(1000,(credential.expires_at*1000-Date.now())-60000))
    }
    const fetchCredential=async()=>{
        authController=new AbortController()
        const timeout=setTimeout(()=>authController?.abort(),20000)
        try{
            const c=await options.credentials(authController.signal)
            if(c.protocol!=='air_chat_realtime/v1'||!/^air-chat:v1:[a-f0-9]{64}$/.test(c.topic)||c.expires_at*1000<=Date.now())throw Error('Invalid realtime credential')
            return c
        }finally{clearTimeout(timeout)}
    }
    const refresh=async()=>{
        if(!allowed())return
        try{
            const c=await fetchCredential()
            if(!allowed())return
            if(c.topic!==credential?.topic){subscribed=false;connection?.close();connection=undefined;void join();return}
            credential=c
            await connection?.refresh(c.token)
            // Also repairs a lost hint even if the socket never reported a disconnect.
            scheduleRead(0);renew()
        }catch(error){if(allowed()){fail(error);subscribed=false;connection?.close();connection=undefined;retry()}}
    }
    const join=async()=>{
        if(!allowed()||connecting)return
        connecting=true
        try{
            const c=await fetchCredential()
            if(!allowed())return
            credential=c
            connection?.close();connection=undefined
            connection=options.connect(c,hint=>{
                if(!allowed())return
                if(hint?.kind==='worker')options.worker(hint)
                else if(hint?.kind==='changed')scheduleRead()
            },status=>{
                if(!allowed())return
                if(status==='SUBSCRIBED'){
                    subscribed=true;failures=0;clearTimeout(retryTimer);clearTimeout(fallbackTimer);retryTimer=fallbackTimer=undefined
                    // Subscribe first, then catch up: closes the initial-read/subscribe race.
                    scheduleRead(0);renew()
                }else if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status)){
                    subscribed=false;clearTimeout(refreshTimer);retry()
                }
            })
            fallback()
        }catch(error){if(allowed()){fail(error);retry()}}
        finally{connecting=false}
    }
    const visibility=()=>{
        clear()
        if(document.hidden){subscribed=false;connection?.close();connection=undefined;fetchController?.abort();authController?.abort();return}
        if(allowed()){scheduleRead(0);void join()}
    }
    document.addEventListener('visibilitychange',visibility)
    if(allowed()){scheduleRead(0);void join()}
    return()=>{stopped=true;clear();connection?.close();fetchController?.abort();authController?.abort();document.removeEventListener('visibilitychange',visibility)}
}
