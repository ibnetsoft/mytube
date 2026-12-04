'use client'
import { productionArchiveRef, productionAssetUrl } from '@/lib/stdProductionArchive'

export default function StdProductionDownloads({project}:{project:any}) {
    const ref=productionArchiveRef(project)
    if(!ref)return null
    return <div className="mt-2 space-y-1 border-t border-white/10 px-3 py-2 text-[11px] text-cyan-200">
        <a className="block underline" href={productionAssetUrl(project.id,ref.asset_id)!} target="_blank" rel="noreferrer">기록 JSON</a>
        {ref.bundle_asset_id&&<a className="block underline" href={productionAssetUrl(project.id,ref.bundle_asset_id)!} target="_blank" rel="noreferrer">전체 원본 묶음 다운로드</a>}
    </div>
}
