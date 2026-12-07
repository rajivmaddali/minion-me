const fs=require('node:fs');const vm=require('node:vm');const {execFileSync}=require('node:child_process');
for(const folder of ['api','lib','scripts','tests'])for(const f of fs.readdirSync(folder))if(f.endsWith('.js'))execFileSync(process.execPath,['--check',folder+'/'+f]);
const html=fs.readFileSync('index.html','utf8');
for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi))if(!m[1].includes('src='))new vm.Script(m[2]);
const config=JSON.parse(fs.readFileSync('vercel.json'));
for(const file of ['api/worker.js','api/dispatch.js','api/delivery.js','api/health.js'])if(!config.functions[file])throw Error('Missing function configuration');
console.log('Server, frontend inline scripts and configuration syntax passed.');
