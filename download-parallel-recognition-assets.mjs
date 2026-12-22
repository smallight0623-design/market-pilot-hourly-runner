import fs from 'node:fs/promises';import path from 'node:path';import {downloadBundle} from './bootstrap.mjs';import {prepareRecognitionAssets} from './bootstrap-recognition.mjs';
await prepareRecognitionAssets({...process.env,RECOGNITION_ASSETS_REQUIRED:'1'});
for(const[name,hash]of [['reference-bank.json','a751255afc927a19a7c1e4532636b7e86ce70be78517678677a0c00aee7b2c12'],['reference-bank.npz','394ddd9cd59eeeaec4844f195c9a50096d90944b91c3fdf699e50c2176ea9eba']]){
 const temporary='parallel-'+name;await downloadBundle({...process.env,APPROVED_PACKAGE_SHA:hash},{output:temporary});await fs.rename(temporary,path.join('app/visual-pattern/engine',name));
}
console.log(JSON.stringify({status:'exact_existing_learned_assets_and_active_bank_ready',productionWrites:0}));
