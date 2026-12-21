'use client'
import {useState} from 'react'

type AppValue={app_key:string;app_secret:string}
export default function SupplierAppCredentials({provider,label,configured,value,onChange}:{provider:'aliexpress'|'ali1688';label:string;configured:boolean;value:AppValue;onChange:(next:AppValue)=>void}){
    const [editing,setEditing]=useState(false)
    const field='mt-2 w-full rounded-lg border border-white/15 bg-[#161821] p-3 text-sm'
    // Do not mount a username/password-shaped form on page load: Chrome may fill
    // the AIR login there even when autocomplete=off. Supplier keys are separate.
    if(!editing)return<div className="space-y-2"><button type="button" className="rounded-lg border border-white/20 px-4 py-2.5 text-sm" onClick={()=>setEditing(true)}>{configured?'App Key·Secret 변경':'App Key·Secret 입력'}</button><p className="text-xs leading-6 text-gray-400">공급처에서 발급받은 앱 키를 입력하세요. AIR 로그인 이메일·비밀번호를 사용하지 않습니다.</p></div>
    return<div className="space-y-4" data-lpignore="true" data-1p-ignore="true">
        <label className="block text-sm">App Key<input aria-label={`${label} App Key`} name={`air_supplier_${provider}_app_key`} className={field} autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={64} value={value.app_key} placeholder={configured?'기존 앱 유지 시 비워 두세요':'발급받은 App Key'} onChange={e=>onChange({...value,app_key:e.target.value.trim()})}/></label>
        <label className="block text-sm">App Secret<input aria-label={`${label} App Secret`} name={`air_supplier_${provider}_app_secret`} className={field} type="password" autoComplete="new-password" spellCheck={false} maxLength={256} value={value.app_secret} placeholder={configured?'변경할 때만 입력':'발급받은 App Secret'} onChange={e=>onChange({...value,app_secret:e.target.value.trim()})}/></label>
        <p className="text-xs leading-6 text-gray-400">입력란은 공급처 앱 전용입니다. 로그인 자동완성이나 생성 비밀번호를 선택하지 말고 발급된 값을 입력하세요.</p>
    </div>
}
