import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js'
import {z} from 'zod'
import {listVideoCategories} from './videoCategoryStore'
import {webSeriesAccountState} from './webSeriesAccountState'
import {categoryId,ownerPrefix,getRow,decode,reserved,saveSchedule,type Schedule} from './webSeriesStore'
import {enqueueSeriesDay} from './webSeriesQueue'
import {koreanDay,dailySlot} from './dailySeriesRun'
import {bearer,metadata,read,write,OAuthError} from './studioMcpOAuth'

const category={name:z.string().min(1).max(60),format:z.enum(['longform','shorts'])}
const revision=z.string().min(1).max(80).describe('Current schedule revision from get_studio_state, or initial for a new schedule.')
const clock=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const readOnly={readOnlyHint:true,destructiveHint:false,openWorldHint:false,idempotentHint:true}
const mutation={readOnlyHint:false,destructiveHint:true,openWorldHint:true,idempotentHint:false}
const security=(scopes:string[])=>({securitySchemes:[{type:'oauth2',scopes}]})
async function findCategory(c:{name:string;format:string}){
    const category=(await listVideoCategories()).find(item=>item.name===c.name&&item.format===c.format)
    if(!category)throw Error('카테고리를 다시 조회하세요.')
    return category
}
export function studioMcpServer(token:string){
    const server=new McpServer({name:'air-studio',version:'1.0.0'})
    async function scoped(scope:string,run:(owner:string)=>Promise<unknown>){
        try{
            const owner=await bearer(token,scope)
            return {content:[{type:'text' as const,text:JSON.stringify(await run(owner))}]}
        }catch(e){
            if(e instanceof OAuthError){
                const scopes=scope===write?[read,write]:[read]
                return {isError:true,content:[{type:'text' as const,text:'AIR Studio 계정 연결과 권한을 확인하세요.'}],_meta:{'mcp/www_authenticate':['Bearer resource_metadata="'+metadata+'", scope="'+scopes.join(' ')+'", error="'+(e.message==='insufficient_scope'?'insufficient_scope':'invalid_token')+'"']}}
            }
            return {isError:true,content:[{type:'text' as const,text:e instanceof Error?e.message:'예약 처리 실패'}]}
        }
    }
    server.registerTool('get_studio_state',{title:'내 카테고리·채널·예약 조회',description:'Read your connected YouTube channel, available video categories and their current form and revision, your web schedules, and recent runs. Longform lengths are minutes, shorts lengths are seconds. All schedule times are Korea time.',inputSchema:{},annotations:readOnly,_meta:security([read])},()=>scoped(read,async owner=>webSeriesAccountState(owner,await listVideoCategories())))

    server.registerTool('save_video_schedule',{title:'매일 영상 제작·유튜브 업로드 예약',description:'Create or change a daily recurring video production and YouTube upload. Confirm the category, terms, connected channel, production and publication times with the user before enabling. Use current values from get_studio_state.',inputSchema:{
        selection:z.object({...category,revision:z.string().optional().describe('Category revision, omit if absent from the catalog.'),style:z.string(),length:z.number().int(),answers:z.array(z.string().max(300)).max(10).describe('One answer per category field in order, empty string for an omitted optional field.')}),
        dialogue:z.boolean().optional().describe('Drama review only. Preserve the existing dialogue setting when updating.'),
        revision,channel:z.string().regex(/^UC[\w-]{22}$/),brief:z.string().min(1).max(1800),language:z.enum(['ko','en','ja']),production:clock,publication:clock.nullable().describe('Korean public release time. Null means public immediately after upload.'),days:z.union([z.literal(0),z.literal(1)]).describe('0 for production day or 1 for following day.')
    },annotations:mutation,_meta:security([read,write])},b=>scoped(write,async owner=>{
        await saveSchedule(owner,await findCategory(b.selection),{...b,enabled:true})
        return {saved:true}
    }))

    server.registerTool('pause_video_schedule',{title:'웹 제작 예약 중지',description:'Pause the selected web production schedule. Does not remove previously uploaded videos.',inputSchema:{...category,revision},annotations:mutation,_meta:security([read,write])},b=>scoped(write,async owner=>{
        const c=await findCategory(b)
        await saveSchedule(owner,c,{revision:b.revision,pause:true,enabled:false})
        return {paused:true}
    }))
    server.registerTool('run_video_schedule_today',{title:'오늘 회차 제작 시작',description:'Queue today’s episode of an enabled web schedule with its saved production and YouTube release settings. Confirm with the user. Repeated requests share the same daily episode.',inputSchema:{...category,revision},annotations:{...mutation,idempotentHint:true},_meta:security([read,write])},b=>scoped(write,async owner=>{
        const c=await findCategory(b),row=await getRow(ownerPrefix(owner)+categoryId(c))
        const schedule=row&&decode<Schedule>(row)
        if(!schedule?.enabled||schedule.owner!==owner||schedule.revision!==b.revision||await reserved(schedule))throw Error('내 웹 예약을 조회하고 활성 예약을 선택하세요.')
        const now=new Date(),slot=dailySlot(schedule,koreanDay(now))
        if(slot.publishAt&&Date.parse(slot.publishAt)<=+now)throw Error('오늘 회차의 지정 공개 시각이 지났습니다.')
        return enqueueSeriesDay(schedule,now)
    }))
    return server
}
