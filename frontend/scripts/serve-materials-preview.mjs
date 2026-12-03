// Production-build browser checks with the existing CSP; ONLY the verified local API is accepted.
import http from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,dirname,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
const project=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const root=resolve(project,'frontend/dist');
const config=JSON.parse(await readFile(resolve(project,'vercel.json'),'utf8'));
const security=config.headers.find(h=>h.source==='/(.*)').headers;
const probe=await fetch('http://127.0.0.1:8001/health');
if(probe.headers.get('x-attendly-isolated-local')!=='55439')throw new Error('Start the identity-verified Materials local backend first.');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.json':'application/json'};
http.createServer(async(req,res)=>{
  for(const h of security)res.setHeader(h.key,h.value);
  res.setHeader('Cache-Control','no-store');
  if(req.url==='/api'||req.url.startsWith('/api/')){
    const proxy=http.request({hostname:'127.0.0.1',port:8001,path:req.url,method:req.method,headers:req.headers},upstream=>{
      res.writeHead(upstream.statusCode,{...upstream.headers,'cache-control':'no-store'});upstream.pipe(res);
    });
    proxy.on('error',()=>{res.writeHead(503,{'content-type':'application/json'});res.end(JSON.stringify({detail:'The isolated local server is unavailable. Retry when connected.'}));});
    req.pipe(proxy);return;
  }
  try{
    let file=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname));
    if(file!==root&&!file.startsWith(root+'/')){res.writeHead(400);res.end();return;}
    try{if(!(await stat(file)).isFile())file=resolve(root,'index.html');}catch{file=resolve(root,'index.html');}
    res.setHeader('Content-Type',types[extname(file)]||'application/octet-stream');res.end(await readFile(file));
  }catch{res.writeHead(500);res.end('Local preview could not serve this file.');}
}).listen(4173,'127.0.0.1',()=>process.stdout.write('CSP preview: http://127.0.0.1:4173 (verified isolated API only)\n'));
