/** Shared browser/API bounds for original review sources; bytes upload directly to GCS. */
export const REVIEW_SOURCE_SIZE_MESSAGE = '이미지는 30MB, PSD는 500MB 이하로 등록하세요.'
export function validReviewSourceUpload(name: string, size: number): boolean {
    const extension = name.split('.').at(-1)?.toLowerCase()
    return Boolean(extension && ['png', 'jpg', 'jpeg', 'webp', 'psd'].includes(extension)
        && Number.isSafeInteger(size) && size > 0 && size <= (extension === 'psd' ? 500 : 30) * 1024 * 1024)
}
