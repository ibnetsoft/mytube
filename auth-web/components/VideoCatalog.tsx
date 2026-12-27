import {useState} from 'react'
import {categoryArt,categoryPreset,type VideoCategory} from '@/lib/videoCategories'
import styles from './VideoCatalog.module.css'

export default function VideoCatalog({items,choose,error,notice}:{items:VideoCategory[];choose:(c:VideoCategory)=>void;error:string;notice:string}) {
    const [daily,setDaily]=useState(false)
    const scheduled=items.filter(c=>categoryPreset(c)?.daily)
    return <section className={styles.page} aria-label="영상 제작 카테고리">
        <div className={styles.crumb}>워크스페이스 <span>/</span> <b>새 영상</b></div>
        <div className={styles.body}>
            <header className={styles.header}><div><h1>새 영상 만들기</h1><p>제작할 카테고리를 선택하세요.</p></div>
                <div className={styles.filters} aria-label="제작 빈도">
                    <button aria-pressed={!daily} onClick={()=>setDaily(false)}>전체 {items.length}</button>
                    <button aria-pressed={daily} onClick={()=>setDaily(true)}>매일 자동 제작 {scheduled.length}</button>
                </div>
            </header>
            {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
            {(['longform','shorts'] as const).map(format=>{
                const group=(daily?scheduled:items).filter(c=>c.format===format)
                const long=format==='longform'
                return <section key={format} aria-label={long?'롱폼':'쇼츠'}>
                    <div className={styles.heading}><h2>{long?'롱폼':'쇼츠'}</h2><span>{long?'16:9':'9:16'}</span><small>{group.length}개 카테고리</small></div>
                    <div className={styles.grid}>{group.map(category=>{
                        const preset=categoryPreset(category),image=categoryArt(category)
                        return <button className={styles.card} key={category.name} onClick={()=>choose(category)}>
                            <span className={styles.art}>{image?<img src={image} alt="" style={preset?.asset==='amazon'&&!category.image?{objectFit:'contain'}:undefined}/>:<span aria-hidden="true">{long?'16:9':'9:16'}</span>}
                                {preset?.daily&&<small className={styles.daily}>매일 자동 제작</small>}</span>
                            <span className={styles.caption}><span><strong>{category.name}</strong>{preset?.summary&&<small>{preset.summary}</small>}</span><i aria-hidden="true">↗</i></span>
                        </button>
                    })}</div>
                </section>
            })}
        </div>
    </section>
}
