export type DomeSettings = {
  seller: string
  keyword: string
  product_ids: string
  safety: number
  limit: number
  minutes: number
  enabled: boolean
}
export const domeDefaults: DomeSettings = {
  seller: "",
  keyword: "",
  product_ids: "",
  safety: 2,
  limit: 100,
  minutes: 30,
  enabled: false,
}
export function idList(text: string) {
  return [
    ...new Set(
      text
        .trim()
        .split(/[,\s]+/)
        .filter(Boolean),
    ),
  ]
}
