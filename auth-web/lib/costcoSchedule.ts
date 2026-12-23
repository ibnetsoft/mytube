import {DomesticRecordStore} from './domesticMarketStore'

export const costcoControlKey='commerce_costco_control_v1'

// A dormant installation should only read the small control record.
export async function runCostcoSchedule(store=new DomesticRecordStore()){
    const row=await store.get(costcoControlKey)
    if(!row)return {active:false}
    const c=JSON.parse(row.value),now=Date.now()
    if(!c.enabled||!c.approvedAt||now<c.wake||now<c.lease)return {active:false}
    return (await import('./costcoService')).tick(store,row)
}
