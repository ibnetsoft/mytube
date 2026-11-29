export const SCRIPT_WORKER_EMAIL = 'ejsh0519@naver.com'
export function canUseScriptWorker(email: unknown): boolean {
    return typeof email === 'string' && email.trim().toLowerCase() === SCRIPT_WORKER_EMAIL
}
