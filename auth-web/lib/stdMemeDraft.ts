import type { MemeProject } from './stdMemeAnimation'
export type MemeDraft = { project: MemeProject; music: File | null; voice: File | null }
function database(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('air-meme-animation', 1)
        request.onupgradeneeded = () => { request.result.createObjectStore('drafts') }
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(Error('브라우저 저장소를 열지 못했습니다. JSON으로 편집본을 저장하세요.'))
    })
}
export async function readMemeDraft(): Promise<MemeDraft | null> {
    const db = await database()
    try {
        return await new Promise((resolve, reject) => {
            const tx = db.transaction('drafts', 'readonly'), req = tx.objectStore('drafts').get('current')
            tx.oncomplete = () => resolve(req.result || null)
            tx.onerror = () => reject(tx.error)
        })
    } finally { db.close() }
}
export async function saveMemeDraft(draft: MemeDraft): Promise<void> {
    const db = await database()
    try {
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction('drafts', 'readwrite'); tx.objectStore('drafts').put(draft, 'current')
            tx.oncomplete = () => resolve(); tx.onerror = () => reject(Error('브라우저 저장 공간이 부족합니다. 편집본 JSON을 저장하세요.')); tx.onabort = () => reject(tx.error)
        })
    } finally { db.close() }
}
