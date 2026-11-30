import { isWuxiaMovingtoon } from './stdWuxiaPresentation'

export function sceneAeEditingEnabled(project: any): boolean {
    return isWuxiaMovingtoon(project) || project?.scene_ae_editing === true
}
