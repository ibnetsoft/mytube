import { isWuxiaMovingtoon } from './stdWuxiaPresentation'
import { isComicProject } from './stdComic'

/** Shared editor capabilities are independent of a story's rendering genre. */
export function isWebtoonDirectionProject(project:any):boolean {
    const p=project?.project_payload||{},s=p.structure||{}
    return p.direction_editor_profile==='webtoon/v1' || project?.category_name==='웹툰'
        || isWuxiaMovingtoon(project) || isComicProject(project)
        || ['webtoon','korean_webtoon'].includes(s.image_style||p.image_style||s.effective_user_settings?.image_style)
}
