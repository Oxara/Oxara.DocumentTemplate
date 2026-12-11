import {parse} from 'parse5';

const excludedTags=new Set(['script','style','template','nav','aside','svg','noscript']);
const headingTags=new Set(['h2','h3','h4']);
const whitespace=/\s+/g;

function attribute(node,name){
 const item=node?.attrs?.find(value=>value.name===name);
 const result=item?.value??'';
 return result;
}

function hasAttribute(node,name){
 const result=node.attrs?.some(value=>value.name===name)??false;
 return result;
}

function isHidden(node){
 const classes=attribute(node,'class').split(whitespace);
 const result=hasAttribute(node,'hidden')||attribute(node,'aria-hidden')==='true'||classes.includes('sr-only');
 return result;
}

function collectText(node){
 if(node.nodeName==='#text')return node.value;
 if(excludedTags.has(node.tagName)||isHidden(node))return '';
 const result=(node.childNodes??[]).map(collectText).join(' ').replace(whitespace,' ').trim();
 return result;
}

function findAll(node,predicate,items=[]){
 if(excludedTags.has(node.tagName)||isHidden(node))return items;
 if(predicate(node))items.push(node);
 for(const child of node.childNodes??[])findAll(child,predicate,items);
 return items;
}

function first(node,predicate){
 const result=findAll(node,predicate,[])[0];
 return result;
}

function closest(node,tagName){
 let current=node?.parentNode;
 while(current&&current.tagName!==tagName)current=current.parentNode;
 return current;
}

function clip(value,limit){
 const normalized=(value??'').replace(whitespace,' ').trim();
 const result=normalized.length>limit?normalized.slice(0,limit-1).trimEnd()+'…':normalized;
 return result;
}

function sectionType(node){
 const configured=attribute(node,'data-search-type');
 if(configured)return configured;
 const result=node.tagName==='h2'?'Bölüm':node.tagName==='h3'?'Alt bölüm':'Başlık';
 return result;
}

export function extractSearchRecords(html,{url='',sourceTitle='',sourceKind='Doküman',order=0}={}){
 const tree=parse(html);
 const titleNode=first(tree,node=>node.tagName==='h1')??first(tree,node=>node.tagName==='title');
 const meta=first(tree,node=>node.tagName==='meta'&&attribute(node,'name')==='description');
 const article=first(tree,node=>node.tagName==='article')??first(tree,node=>node.tagName==='main')??tree;
 const pageTitle=clip(collectText(titleNode),180)||sourceTitle||url;
 const pageSource=sourceTitle||pageTitle;
 const description=clip(attribute(meta,'content')||collectText(article),320);
 const records=[];
 records.push({
  id:url||pageTitle,
  sourceTitle:pageSource,
  sourceKind,
  sectionType:'Sayfa',
  title:pageTitle,
  summary:description,
  keywords:attribute(article,'data-search-keywords'),
  searchText:clip(collectText(article),6000),
  url,
  anchor:'',
  order
 });
 const anchoredSections=findAll(article,node=>node.tagName==='section'&&attribute(node,'id')&&attribute(node,'data-search-index')!=='false').map(section=>({anchor:attribute(section,'id'),heading:first(section,node=>headingTags.has(node.tagName)),body:section}));
 const anchoredHeadings=findAll(article,node=>headingTags.has(node.tagName)&&attribute(node,'id')&&attribute(node,'data-search-index')!=='false'&&!attribute(closest(node,'section'),'id')).map(heading=>({anchor:attribute(heading,'id'),heading,body:closest(heading,'section')||heading}));
 const sections=[...anchoredSections,...anchoredHeadings];
 for(const [headingIndex,section] of sections.entries()){
  if(!section.heading)continue;
  const body=collectText(section.body);
  const title=clip(collectText(section.heading),180);
  if(!title)continue;
  records.push({
   id:(url||pageTitle)+'#'+section.anchor,
   sourceTitle:pageSource,
   sourceKind,
   sectionType:sectionType(section.heading),
   title,
   summary:clip(body,320),
   keywords:attribute(section.heading,'data-search-keywords')||attribute(section.body,'data-search-keywords'),
   searchText:clip(body,3000),
   url,
   anchor:section.anchor,
   order:order+headingIndex+1
  });
 }
 return records;
}

export function serializeSearchIndex(records,{basePath=''}={}){
 const payload=JSON.stringify({basePath,items:records});
 const result='window.DOCUMENT_SEARCH_INDEX = '+payload+';\n';
 return result;
}
