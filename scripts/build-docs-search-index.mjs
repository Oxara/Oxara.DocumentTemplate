import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {extractSearchRecords,serializeSearchIndex} from './search-index.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');

export async function buildDocsSearchIndex({check=false}={}){
 const {pages}=JSON.parse(await readFile(path.join(root,'docs/pages.json'),'utf8'));
 const records=[];
 let order=0;
 for(const page of pages){
  const html=await readFile(path.join(root,'docs',page.file),'utf8');
  const pageRecords=extractSearchRecords(html,{url:page.file,sourceTitle:page.title,sourceKind:page.group,order});
  records.push(...pageRecords);
  order+=pageRecords.length;
 }
 const output=serializeSearchIndex(records,{basePath:'../docs/'});
 const file=path.join(root,'assets/docs-search-index.js');
 if(check){
  const current=await readFile(file,'utf8').catch(()=>null);
  if(current!==output)throw Error('Stale documentation search index: assets/docs-search-index.js');
 }else await writeFile(file,output);
 const result={pages:pages.length,records:records.length,file};
 return result;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const result=await buildDocsSearchIndex({check:process.argv.includes('--check')});
 console.log(`${process.argv.includes('--check')?'Verified':'Generated'} ${result.records} search records from ${result.pages} documentation pages.`);
}
