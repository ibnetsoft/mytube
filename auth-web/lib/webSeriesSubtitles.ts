import {copyFile,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {inflateSync} from 'node:zlib'

// libass in ffmpeg-static cannot read our WOFF1 web font. Restore the bundled
// OpenType tables in the render directory only. No user-supplied font data.
function japaneseFont(woff:Buffer) {
    if(woff.toString('ascii',0,8)!=='wOFFOTTO')throw Error('일본어 글꼴 형식 오류')
    const count=woff.readUInt16BE(12),log=Math.floor(Math.log2(count))
    const font=Buffer.alloc(woff.readUInt32BE(16))
    font.write('OTTO')
    font.writeUInt16BE(count,4)
    font.writeUInt16BE(16<<log,6)
    font.writeUInt16BE(log,8)
    font.writeUInt16BE(count*16-(16<<log),10)
    let offset=12+16*count, head=0
    for(let i=0;i<count;i++){
        const src=44+20*i,dst=12+16*i
        const start=woff.readUInt32BE(src+4),size=woff.readUInt32BE(src+8),length=woff.readUInt32BE(src+12)
        const bytes=woff.subarray(start,start+size)
        const table=size===length?bytes:inflateSync(bytes)
        if(table.length!==length)throw Error('일본어 글꼴 테이블 오류')
        if(woff.toString('ascii',src,src+4)==='head')head=offset
        woff.copy(font,dst,src,src+4)
        font.writeUInt32BE(woff.readUInt32BE(src+16),dst+4)
        font.writeUInt32BE(offset,dst+8)
        font.writeUInt32BE(length,dst+12)
        table.copy(font,offset)
        offset+=(length+3)&~3
    }
    if(offset!==font.length||!head)throw Error('일본어 글꼴 길이 오류')
    font.writeUInt32BE(0,head+8)
    let sum=0
    for(let i=0;i<font.length;i+=4)sum=(sum+font.readUInt32BE(i))>>>0
    font.writeUInt32BE((0xb1b0afba-sum)>>>0,head+8)
    return font
}

export async function subtitleStyle(dir:string,ja:boolean){
    if(ja){
        const woff=await readFile(join(process.cwd(),'public/fonts/NotoSansJP-Bold.woff'))
        await writeFile(join(dir,'NotoSansJP-Bold.otf'),japaneseFont(woff))
    }else{
        await copyFile(join(process.cwd(),'public/fonts/NotoSansKR-Bold.ttf'),join(dir,'NotoSansKR-Bold.ttf'))
    }
    return ":fontsdir=.:force_style='FontName="+(ja?'Noto Sans CJK JP':'Noto Sans KR')+",FontSize=19,Outline=2,MarginV=24,Alignment=2'"
}
