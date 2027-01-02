import {domesticListingIssues,domesticDetailHtml,type DomesticListing} from './domesticMarketCatalog'
import type {CommerceProduct} from './commerceCatalog'
import {coupangItemAttributes} from './coupangProductIdentity'

// Pure conversion: never infer certificates, origin, stock, delivery fees or sales claims.
export function domesticPayload(product:CommerceProduct,c:DomesticListing,credentials:Record<string,string>,imageUrls?:string[],detailImages?:{asset_index:number;url:string}[]){
    const issues=domesticListingIssues(product,c);if(issues.length)throw Error(issues.join(' · '))
    if(imageUrls&&imageUrls.length!==product.assets.length)throw Error('업로드된 상품 사진 수가 원본과 다릅니다.')
    if(detailImages&&(detailImages.some(a=>!Number.isInteger(a.asset_index)||!product.assets[a.asset_index]||!/^https:\/\//.test(a.url))||product.assets.some((_,i)=>!detailImages.some(a=>a.asset_index===i))))throw Error('상세 이미지 원본 연결이 누락됐습니다.')
    const s=c.shipping,num=(k:string)=>Number(s[k]),photos=imageUrls||product.assets.map(a=>a.url),detail=domesticDetailHtml({...product,assets:detailImages?detailImages.map(a=>({...product.assets[a.asset_index],url:a.url})):product.assets.map((a,i)=>({...a,url:photos[i]||a.url}))}),first=c.market==='naver'?product.variants.find(v=>(v.stock||0)>0)||product.variants[0]:product.variants[0],base=Number(first.price),stock=product.variants.reduce((n,v)=>n+(v.stock||0),0)
    if(c.market==='naver'){
        const axes=first.options.map(o=>o.name),wear=Object.fromEntries(c.notices.map(n=>[n.name,n.value]))
        const combinations=product.variants.map(v=>({...Object.fromEntries(v.options.map((o,i)=>['optionName'+(i+1),o.value])),stockQuantity:v.stock,price:Number(v.price)-base,usable:true,sellerManagerCode:v.sku}))
        if(!axes.length&&product.variants.length!==1)throw Error('옵션명이 없는 여러 SKU는 별도 상품으로 나누세요.')
        return{originProduct:{statusType:'SALE',saleType:'NEW',leafCategoryId:c.category_id,name:c.title,detailContent:detail,
            images:{representativeImage:{url:photos[0]},optionalImages:photos.slice(1,10).map(url=>({url}))},salePrice:base,stockQuantity:stock,
            deliveryInfo:{deliveryType:'DELIVERY',deliveryAttributeType:'NORMAL',deliveryCompany:s.deliveryCompany,
                deliveryFee:{deliveryFeeType:num('deliveryFee')===0?'FREE':'PAID',baseFee:num('deliveryFee')},
                claimDeliveryInfo:{returnDeliveryCompanyPriorityType:'PRIMARY',returnDeliveryFee:num('returnDeliveryFee'),exchangeDeliveryFee:num('exchangeDeliveryFee'),shippingAddressId:num('outboundLocationId'),returnAddressId:num('returnLocationId'),freeReturnInsuranceYn:false}},
            detailAttribute:{afterServiceInfo:{afterServiceTelephoneNumber:c.as_phone,afterServiceGuideContent:c.as_description},originAreaInfo:{originAreaCode:'04',content:c.origin},
                naverShoppingSearchInfo:{manufacturerName:c.manufacturer,brandName:product.brand},sellerCodeInfo:{sellerManagementCode:product.external_id},
                ...(c.purchase_tax?{customsTaxType:c.purchase_tax,certificationTargetExcludeContent:{kcExemptionType:'OVERSEAS',kcCertifiedProductExclusionYn:'KC_EXEMPTION_OBJECT'}}:{}),
                productInfoProvidedNotice:c.notice_type==='ETC'?{productInfoProvidedNoticeType:'ETC',etc:wear}:{productInfoProvidedNoticeType:'WEAR',wear},
                ...(axes.length?{optionInfo:{useStockManagement:true,optionCombinationSortType:'CREATE',optionCombinationGroupNames:Object.fromEntries(axes.map((a,i)=>['optionGroupName'+(i+1),c.option_names[a]])),optionCombinations:combinations}}:{})}},
            smartstoreChannelProduct:{naverShoppingRegistration:true,channelProductDisplayStatusType:'ON'}}
    }
    if(c.market==='coupang'){
        const vendorId=credentials.vendor_id,vendorUserId=credentials.vendor_user_id;if(!vendorId||!vendorUserId)throw Error('쿠팡 판매자 코드·Wing 아이디를 확인하세요.')
        return{displayCategoryCode:Number(c.category_id),sellerProductName:c.title,displayProductName:c.title,brand:c.coupang?.brand_mode==='unbranded'?'GENERIC':c.coupang?.brand_name||product.brand,...(c.coupang?.brand_id?{brandId:c.coupang.brand_id}:{}),vendorId,vendorUserId,
            saleStartedAt:new Date().toISOString().slice(0,19),saleEndedAt:'2099-01-01T23:59:59',deliveryMethod:'SEQUENCIAL',deliveryCompanyCode:s.deliveryCompanyCode,
            deliveryChargeType:num('deliveryCharge')===0?'FREE':'NOT_FREE',deliveryCharge:num('deliveryCharge'),freeShipOverAmount:0,deliveryChargeOnReturn:num('deliveryChargeOnReturn'),remoteAreaDeliverable:'N',unionDeliveryType:'NOT_UNION_DELIVERY',
            outboundShippingPlaceCode:s.outboundShippingPlaceCode,returnCenterCode:s.returnCenterCode,returnChargeName:s.returnChargeName,companyContactNumber:s.companyContactNumber,returnZipCode:s.returnZipCode,returnAddress:s.returnAddress,returnAddressDetail:s.returnAddressDetail,returnCharge:num('returnCharge'),
            afterServiceInformation:c.as_description,afterServiceContactNumber:c.as_phone,requested:true,
            items:product.variants.map(v=>({itemName:v.options.map(o=>o.value).join(' / ')||c.title,originalPrice:Number(v.price),salePrice:Number(v.price),maximumBuyCount:v.stock,maximumBuyForPerson:0,maximumBuyForPersonPeriod:1,outboundShippingTimeDay:num('outboundShippingTimeDay'),unitCount:1,
                externalVendorSku:v.sku,adultOnly:'EVERYONE',taxType:'TAX',parallelImported:'NOT_PARALLEL_IMPORTED',overseasPurchased:'NOT_OVERSEAS_PURCHASED',pccNeeded:false,
                images:product.assets.filter(a=>a.variant_ids.includes(v.id)).slice(0,10).map((a,i)=>({imageOrder:i,imageType:i===0?'REPRESENTATION':'DETAIL',vendorPath:a.url})),
                notices:c.notices.map(n=>({noticeCategoryName:c.notice_type,noticeCategoryDetailName:n.name,content:n.value})),
                attributes:coupangItemAttributes(v,c),contents:[{contentsType:'HTML',contentDetails:[{content:detail,detailType:'TEXT'}]}]}))}
    }
    throw Error('이 마켓의 현행 상품등록 명세 확인 후 전송할 수 있습니다.')
}
