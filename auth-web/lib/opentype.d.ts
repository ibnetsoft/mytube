declare module 'opentype.js' {
    type Command =
        | { type: 'M' | 'L'; x: number; y: number }
        | { type: 'Q'; x: number; y: number; x1: number; y1: number }
        | { type: 'C'; x: number; y: number; x1: number; y1: number; x2: number; y2: number }
        | { type: 'Z' }
    export function parse(buffer: ArrayBuffer): {
        charToGlyphIndex(text: string): number
        getAdvanceWidth(text: string, size: number): number
        getPath(text: string, x: number, y: number, size: number): {
            commands: Command[]
            getBoundingBox(): { x1: number; y1: number; x2: number; y2: number }
        }
    }
}
