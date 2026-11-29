import { createHash } from 'crypto'
// Preserve number spelling from the database. Re-serializing 1.0 as 1 would
// invalidate the Python worker's source hashes for unrelated approved stages.
class JsonNumber { constructor(readonly raw: string) {} }
export function parseDocument(text: string): any {
    let i = 0
    const value = (): any => {
        while (/\s/.test(text[i] || '') && i < text.length) i++
        const c = text[i]
        if (c === '"') { const start = i++; while (i < text.length) { if (text[i] === '\\') { i += 2; continue } if (text[i++] === '"') return JSON.parse(text.slice(start, i)) } }
        if (c === '[') { i++; const a = []; while (true) { while (/\s/.test(text[i] || '') && i < text.length) i++; if (text[i] === ']') { i++; return a } a.push(value()); while (/\s/.test(text[i] || '') && i < text.length) i++; if (text[i] === ',') { i++; continue } if (text[i] !== ']') throw new Error('Invalid JSON array') } }
        if (c === '{') { i++; const o: Record<string, any> = Object.create(null); while (true) { while (/\s/.test(text[i] || '') && i < text.length) i++; if (text[i] === '}') { i++; return o } const k = value(); while (/\s/.test(text[i] || '') && i < text.length) i++; if (typeof k !== 'string' || text[i++] !== ':') throw new Error('Invalid JSON object'); o[k] = value(); while (/\s/.test(text[i] || '') && i < text.length) i++; if (text[i] === ',') { i++; continue } if (text[i] !== '}') throw new Error('Invalid JSON object') } }
        for (const [word, result] of [['true', true], ['false', false], ['null', null]] as const) if (text.startsWith(word, i)) { i += word.length; return result }
        const number = text.slice(i).match(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/)
        if (number) { i += number[0].length; return new JsonNumber(number[0]) }
        throw new Error('Invalid JSON value')
    }
    const result = value(); if (text.slice(i).trim()) throw new Error('Invalid JSON suffix'); return result
}
export const documentNumber = (v: any) => Number(v instanceof JsonNumber ? v.raw : v)
function pythonFloat(n: number): string {
    if (!Number.isFinite(n)) throw new Error('유효한 숫자가 필요합니다.')
    const a = Math.abs(n)
    let s = a !== 0 && (a < 1e-4 || a >= 1e16) ? n.toExponential() : String(n)
    s = s.replace(/e([+-])(\d)$/, 'e$10$2')
    return !s.includes('.') && !s.includes('e') ? s + '.0' : s
}
export function stringifyDocument(v: any, python = false): string {
    if (v instanceof JsonNumber) {
        if (!python) return v.raw
        return /[.eE]/.test(v.raw) ? pythonFloat(Number(v.raw)) : v.raw
    }
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return JSON.stringify(v)
    if (typeof v === 'number') {
        if (!Number.isFinite(v) || Math.abs(v) > Number.MAX_SAFE_INTEGER) throw new Error('숫자 범위를 확인하세요.')
        return python && !Number.isInteger(v) ? pythonFloat(v) : JSON.stringify(v)
    }
    if (Array.isArray(v)) return '[' + v.map(x => stringifyDocument(x, python)).join(python ? ', ' : ',') + ']'
    if (typeof v !== 'object') throw new Error('지원하지 않는 문서 값입니다.')
    const keys = Object.keys(v); if (python) keys.sort()
    return '{' + keys.map(k => JSON.stringify(k) + (python ? ': ' : ':') + stringifyDocument(v[k], python)).join(python ? ', ' : ',') + '}'
}
export const documentDigest = (v: any) => createHash('sha256').update(stringifyDocument(v, true)).digest('hex')
export const plainDocument = (v: any) => JSON.parse(stringifyDocument(v))
