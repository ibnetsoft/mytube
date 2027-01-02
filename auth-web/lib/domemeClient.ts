import { z } from "zod"
class InvalidItem extends Error {}
import { idList, type DomeSettings } from "./domeme"

const endpoint = "https://product.domeggook.com/api/v1/product/_search"
const asInt = z
  .union([
    z.number().int(),
    z
      .string()
      .regex(/^-?\d+$/)
      .transform(Number),
  ])
  .pipe(z.number().int().min(-999999999).max(999999999))
const count = asInt.pipe(z.number().nonnegative())
const positive = count.pipe(z.number().positive())
const nonempty = z.string().trim().min(1).max(200)
const productNo = z
  .union([z.string(), z.number().int().transform(String)])
  .pipe(z.string().regex(/^[1-9]\d{0,13}$/))
const base = z.object({
  no: productNo,
  status: nonempty,
  seller: z.object({ id: nonempty }),
  channel: z.object({ supply: z.boolean() }),
  dateModify: z.string().regex(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/),
  adult: z.boolean().optional(),
  secretItem: z.object({ isSecret: z.boolean() }).optional(),
  etc: z.object({ denyMarketSupply: z.boolean().optional() }).optional(),
})
const record = z.object({
  title: nonempty,
  price: z.object({
    supply: z.union([z.string(), z.number()]),
    resale: z.object({ minimum: count.nullish() }).nullish(),
  }),
  qty: z.object({ inventory: count, supplyUnit: positive.optional() }),
  selectOpt: z.unknown(),
  desc: z
    .object({ license: z.object({ usable: z.boolean() }).nullish() })
    .nullish(),
  thumb: z
    .object({ large: z.string().nullish(), original: z.string().nullish() })
    .nullish(),
  detail: z
    .object({
      country: z.string().nullish(),
      manufacturer: z.string().nullish(),
    })
    .nullish(),
})
const combination = z.object({
  type: z.literal("combination"),
  data: z.record(
    z.string().min(1).max(80),
    z.object({
      name: nonempty,
      sup: count,
      hid: count,
      qty: count,
      supPrice: asInt,
    }),
  ),
})
export type DomeOption = {
  code: string
  name: string
  stock: number
  cost: number
  visible: boolean
}
export type DomeSource = {
  no: string
  seller: string
  modified: string
  title: string
  image: string
  facts: string
  options: DomeOption[]
  minimum: number
  unit: number
  licensed: boolean
  inactive: boolean
}
function invalid(message: string) {
  return new InvalidItem(message)
}
function priceAtUnit(price: unknown) {
  const flat = positive.safeParse(price)
  if (flat.success) return flat.data
  if (typeof price === "string" && /^1\+\d+(?:\|\d+\+\d+)*$/.test(price))
    return positive.parse(price.split("|")[0].split("+")[1])
  throw invalid("수량별 단가 확인 필요")
}
export function decodeDome(raw: unknown): DomeSource {
  const b = base.parse(raw)
  const common = { no: b.no, seller: b.seller.id, modified: b.dateModify }
  if (
    !b.channel.supply ||
    ["판매종료", "기간종료", "품절", "판매중지"].includes(
      b.status.replace(/\s/g, ""),
    ) ||
    b.etc?.denyMarketSupply ||
    b.secretItem?.isSecret ||
    b.adult
  )
    return {
      ...common,
      title: "",
      options: [],
      image: "",
      facts: "",
      minimum: 0,
      unit: 1,
      licensed: false,
      inactive: true,
    }
  if (b.status !== "판매중") throw invalid("판매 상태 확인 필요")
  const p = record.parse(raw)
  const cost = priceAtUnit(p.price.supply)
  const licensed = p.desc?.license?.usable === true
  const image = [p.thumb?.large, p.thumb?.original].find(
    (url) =>
      url &&
      url.length <= 1000 &&
      /^https:\/\//i.test(url) &&
      URL.canParse(url),
  )
  let options: DomeOption[]
  if (
    p.selectOpt === null ||
    p.selectOpt === "" ||
    p.selectOpt === "null" ||
    p.selectOpt === "{}" ||
    p.selectOpt === "[]"
  ) {
    options = [
      {
        code: "BASE",
        name: "기본",
        stock: p.qty.inventory,
        cost,
        visible: true,
      },
    ]
  } else {
    const opt = combination.parse(
      typeof p.selectOpt === "string" ? JSON.parse(p.selectOpt) : p.selectOpt,
    )
    const keys = Object.keys(opt.data)
    if (!keys.length || keys.length > 500) throw invalid("옵션 수 확인 필요")
    options = keys.map((code) => {
      const item = opt.data[code]
      const visible = item.sup === 1 && item.hid === 0
      return {
        code,
        name: item.name,
        visible,
        cost: positive.parse(cost + item.supPrice),
        stock: visible ? Math.min(p.qty.inventory, item.qty) : 0,
      }
    })
  }
  return {
    ...common,
    title: p.title,
    options,
    image: licensed && image ? image : "",
    licensed,
    minimum: p.price.resale?.minimum ?? 0,
    unit: p.qty.supplyUnit ?? 1,
    inactive: false,
    facts: p.detail?.country ? "원산지 " + p.detail.country : "",
  }
}

const response = z.object({
  result: z.literal(true),
  data: z.object({
    list: z.array(z.unknown()).max(100),
    searchAfter: z.array(z.union([z.string(), z.number()])).nullish(),
    totalCount: z.number().optional(),
  }),
})
export class DomeFailure extends Error {
  constructor(readonly reason: string) {
    super(reason)
  }
}
export async function queryDome(body: object) {
  const key = process.env.DOMEME_API_KEY?.trim()
  if (!key) throw new DomeFailure("서버에 도매매 API 키가 없습니다.")
  try {
    const r = await fetch(endpoint, {
      method: "POST",
      redirect: "error",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12000),
    })
    if (r.status === 401 || r.status === 403)
      throw new DomeFailure(
        "도매매 API 키, 동기화 권한 및 승인 IP를 확인하세요.",
      )
    if (r.status === 429)
      throw new DomeFailure("도매매 호출 제한 · 다음 주기에 재시도합니다.")
    if (!r.ok) throw new DomeFailure("도매매 조회 실패 · HTTP " + r.status)
    const parsed = response.safeParse(await r.json())
    if (!parsed.success)
      throw new DomeFailure("도매매 응답 형식 또는 API 승인 상태를 확인하세요.")
    return parsed.data.data
  } catch (e) {
    if (e instanceof DomeFailure) throw e
    throw new DomeFailure(
      "도매매 응답을 받지 못했습니다. 기존 재고를 유지합니다.",
    )
  }
}

export async function fetchDome(rule: DomeSettings, tracked: string[], skipSearch:string[] = []) {
  const selected = idList(rule.product_ids)
  const ids = [...new Set([...tracked, ...selected])]
  const known = new Set(ids)
  const found = new Map<string, unknown>()
  const duplicate = new Set<string>()
  let more = false
  function collect(raw: unknown, allow?: Set<string>) {
    const no = productNo.safeParse((raw as { no?: unknown } | null)?.no)
    if (!no.success)
      throw new DomeFailure("상품번호가 없는 응답입니다. 수집을 보류합니다.")
    if (allow && !allow.has(no.data))
      throw new DomeFailure("요청과 다른 상품번호가 포함되어 있습니다.")
    if (!allow && (known.has(no.data)||skipSearch.includes(no.data))) return
    if (found.has(no.data)) duplicate.add(no.data)
    found.set(no.data, raw)
  }
  // Refresh linked products without a channel filter so explicit delistings are visible.
  for (let i = 0; i < ids.length; i += 100) {
    const group = ids.slice(i, i + 100)
    const page = await queryDome({
      size: group.length,
      query: { terms: { no: group.map(Number) } },
    })
    const allow = new Set(group)
    for (const raw of page.list) collect(raw, allow)
  }
  const remaining = rule.limit - ids.length
  if (rule.keyword && remaining > 0) {
    const filter = [
      { term: { "channel.supply": true } },
      { match: { keywords: rule.keyword } },
      { match: { "seller.id": rule.seller } },
    ]
    let after: (number | string)[] | null | undefined
    for (let index = 0; index < 5; index++) {
      const page = await queryDome({
        size: 100,
        query: { bool: { filter } },
        sort: [{ no: { order: "desc" } }],
        ...(after ? { search_after: after } : {}),
      })
      for (const raw of page.list) collect(raw)
      if (!page.list.length || !page.searchAfter?.length) break
      if (JSON.stringify(after) === JSON.stringify(page.searchAfter))
        throw new DomeFailure(
          "도매매 페이지 응답이 반복되어 수집을 중단했습니다.",
        )
      after = page.searchAfter
      if (index === 4 || found.size >= rule.limit) {
        more = true
        break
      }
    }
  } else if (rule.keyword) more = true
  const products: DomeSource[] = [],
    errors = new Map<string, string>()
  for (const no of ids) if (!found.has(no)) errors.set(no, "응답 누락")
  for (const [no, raw] of found) {
    try {
      if (duplicate.has(no)) throw invalid("중복 응답")
      const product = decodeDome(raw)
      if (product.seller !== rule.seller) throw invalid("판매자 ID 불일치")
      if (!known.has(no) && product.inactive) continue
      if (
        !known.has(no) &&
        products.filter((p) => !known.has(p.no)).length >= remaining
      ) {
        more = true
        continue
      }
      products.push(product)
    } catch (e) {
      errors.set(
        no,
        e instanceof InvalidItem
          ? e.message
          : "단가·재고·조합형 옵션 형식 확인 필요",
      )
    }
  }
  return { products, errors, more }
}
