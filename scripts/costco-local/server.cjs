const http=require('node:http'),fs=require('node:fs'),path=require('node:path')
const {randomUUID}=require('node:crypto')
const {collector}=require('./catalog.cjs')
const port=41783,host='127.0.0.1:'+port,local='http://'+host
const folder=process.argv[2]||'G:/AIRStudio/WorkData/CostcoLocal'
const ticket=randomUUID()
const search=i=>'https://www.coupang.com/np/search?q='+encodeURIComponent(i.name)
function csv(items) {
    const rows=[['상품번호','상품명','매입가(원)','재고','비고','코스트코','쿠팡 검색'],...items.map(i=>
        [i.code,i.name,i.price??'',({unknown:'미확인',inStock:'구매 가능',outOfStock:'품절'})[i.stock],
            i.conflict?'가격 불일치':i.member?'회원 전용':'',i.url,search(i)])]
    return '\ufeff'+rows.map(row=>row.map(x=>'"'+String(x).replace(/^[\s]*[+=@-]/,"'$&").replace(/"/g,'""')+'"').join(',')).join('\r\n')
}
function handler(job){
    return (req,res)=>{
        const send=(code,type,data)=>{
            res.writeHead(code,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
                'Content-Security-Policy':"default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
                'Cross-Origin-Resource-Policy':'same-origin','Referrer-Policy':'no-referrer'})
            res.end(data)
        }
        const json=(data,status=200)=>send(status,'application/json',JSON.stringify(data))
        try{
            if(req.headers.host!==host||(req.headers.origin&&req.headers.origin!==local))return json({},403)
            if(req.method==='GET'){
                if(req.url==='/')return send(200,'text/html',fs.readFileSync(path.join(__dirname,'index.html'),'utf8').replace('__TICKET__',ticket))
                if(req.url==='/app.js')return send(200,'text/javascript',fs.readFileSync(path.join(__dirname,'app.js')))
                if(req.url==='/status')return json(job.status())
                if(req.url==='/items')return json(job.items())
                if(req.url==='/catalog.csv'){
                    res.setHeader('Content-Disposition','attachment; filename="costco.csv"')
                    return send(200,'text/csv',csv(job.items()))
                }
            }
            if(req.method==='POST'&&['/start','/pause','/resume','/retry'].includes(req.url)){
                if(req.headers.origin!==local||req.headers['x-local-request']!==ticket)return json({},403)
                if(req.url==='/pause')job.pause()
                else job.start(req.url.slice(1)).catch(e=>console.error(e.message))
                return json(job.status())
            }
            json({},404)
        }catch(e){json({error:e.message},409)}
    }
}
if(require.main===module){
    const server=http.createServer(handler(collector(folder)))
    server.listen(port,'127.0.0.1',()=>console.log(local))
}
module.exports={handler,csv}
