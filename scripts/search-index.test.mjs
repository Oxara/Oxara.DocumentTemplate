import test from 'node:test';
import assert from 'node:assert/strict';
import {extractSearchRecords,serializeSearchIndex} from './search-index.mjs';

test('search index extracts one page and anchored sections without navigation or scripts',()=>{
 const html='<!doctype html><html><head><title>Fallback</title><meta name="description" content="Kısa açıklama"></head><body><nav>Gizli menü</nav><article data-search-keywords="alias"><h1>API Rehberi</h1><section><h2 id="kurulum">Kurulum</h2><p>dotnet add package Oxara</p><script>secret()</script></section><section><h3 id="ayarlar" data-search-keywords="config">Ayarlar</h3><p>ConnectionString</p></section></article></body></html>';
 const records=extractSearchRecords(html,{url:'api.html',sourceTitle:'API',sourceKind:'Referans'});
 assert.equal(records.length,3);
 assert.deepEqual(records.map(item=>item.anchor),['','kurulum','ayarlar']);
 assert.equal(records[0].summary,'Kısa açıklama');
 assert.match(records[1].searchText,/dotnet add package/);
 assert.doesNotMatch(records[1].searchText,/secret|Gizli menü/);
 assert.equal(records[2].keywords,'config');
});

test('serialized index is deterministic and keeps its collection base path',()=>{
 const records=[{id:'a',title:'A',url:'a.html'}];
 const first=serializeSearchIndex(records,{basePath:'../docs/'});
 const second=serializeSearchIndex(records,{basePath:'../docs/'});
 assert.equal(first,second);
 assert.match(first,/window\.DOCUMENT_SEARCH_INDEX/);
 assert.match(first,/"basePath":"\.\.\/docs\/"/);
});

test('an anchored heading inside an anchored section does not create a duplicate result',()=>{
 const html='<article><h1>Rehber</h1><section id="tema"><h2 id="tema-baslik">Tema</h2><p>Light ve dark</p></section></article>';
 const records=extractSearchRecords(html,{url:'tema.html'});
 assert.deepEqual(records.map(item=>item.anchor),['','tema']);
});
