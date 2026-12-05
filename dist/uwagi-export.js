'use strict';
const UwagiExport=(()=>{
 const pdfURL='forms/official.pdf',docxURL='forms/official.docx',fontURL='vendor/GeoSans.ttf';
 const px=595.32/1024,py=841.92/1447;
 const bytes=async path=>{const r=await fetch(path,{cache:'no-store'});if(!r.ok)throw Error('Brak pliku '+path);return new Uint8Array(await r.arrayBuffer())};
 const plain=s=>String(s||'').replace(/[\r\n\t]+/g,' ').replace(/\s+/g,' ').trim();
 const otherNames=d=>'Zał. 1 – uzasadnienie'+(d.map?'; zał. 2 – mapa obszaru':'');
 const {PDFDocument,rgb}=PDFLib;
 async function font(doc){doc.registerFontkit(fontkit);return doc.embedFont(await bytes(fontURL),{subset:true})}
 function put(page,f,text,x,y,right,size=9.4){
   text=plain(text);if(!text)return;
   const width=(right-x)*px;let w=f.widthOfTextAtSize(text,size);
   if(w>width){size*=width/w;w=f.widthOfTextAtSize(text,size)}
   if(size<7.2)throw Error('Pole formularza zbyt długie: '+text.slice(0,20)+'… Skróć wpis lub skorzystaj z edytowalnego DOCX.');
   const X=x*px,Y=page.getHeight()-y*py;
   page.drawRectangle({x:X-1,y:Y-2,width:w+2,height:size+3,color:rgb(1,1,1)});
   page.drawText(text,{x:X,y:Y,size,font:f,color:rgb(0,0,0)});
 }
 function check(page,x,y){const X=x*px,Y=page.getHeight()-y*py;page.drawLine({start:{x:X-2.5,y:Y+2.5},end:{x:X+2.5,y:Y-2.5},thickness:1,color:rgb(0,0,0)});page.drawLine({start:{x:X-2.5,y:Y-2.5},end:{x:X+2.5,y:Y+2.5},thickness:1,color:rgb(0,0,0)})}
 function wrap(text,width,font,size){const lines=[];for(const paragraph of String(text).split('\n')){let line='';for(const word of paragraph.split(/\s+/).filter(Boolean)){const parts=[];let part='';for(const char of word){if(part&&font.widthOfTextAtSize(part+char,size)>width){parts.push(part);part=''}part+=char}if(part)parts.push(part);for(const w of parts){let candidate=line?line+' '+w:w;if(font.widthOfTextAtSize(candidate,size)>width&&line){lines.push(line);line=w}else line=candidate}}lines.push(line)}return lines}
 function shortLines(text,f){let s=plain(text);if(!s||s.length>1000)throw Error('Pkt 7.1 wymaga 1–1000 znaków.');for(let size of [9.5,9,8.5,8,7.5]){const rows=[],words=s.split(' ');let line='',i=0;for(const word of words){const w=(i===0?740:833)*px,c=line?line+' '+word:word;if(f.widthOfTextAtSize(c,size)>w&&line){rows.push(line);line=word;i++}else line=c}if(line)rows.push(line);if(rows.length<=8&&rows.every((r,i)=>f.widthOfTextAtSize(r,size)<=(i===0?740:833)*px))return {rows,size}}throw Error('Treść 7.1 nie mieści się w oryginalnym wzorze. Skróć ją, zachowując rozwinięcie w załączniku 1.')}
 function address(page,f,p,y){
   if(!p)return;
   put(page,f,p.country,137,y,358);put(page,f,p.region,484,y,925);
   put(page,f,p.county,155,y+24,435);put(page,f,p.gmina,506,y+24,925);
   put(page,f,p.street,143,y+48,514);put(page,f,p.house,600,y+48,632,8);put(page,f,p.flat,719,y+48,925);
   put(page,f,p.town,204,y+72,546);put(page,f,p.postal,670,y+72,925);
 }
 async function officialPdf(d){
   const doc=await PDFDocument.load(await bytes(pdfURL));if(doc.getPageCount()!==3)throw Error('Niezgodny wzór PDF');
   const f=await font(doc),[p,q]=doc.getPages();
   put(p,f,'Burmistrz Jelcza-Laskowic',157,199,927);
   check(p,467,256);check(p,101,348);
   put(p,f,d.a.name,306,581,925);address(p,f,d.a,605);
   put(p,f,d.a.email,598,701,925);put(p,f,d.a.tel,294,725,925);put(p,f,d.a.digital,571,749,925);
   check(p,d.owner==='yes'?101:177,818);
   if(d.c)address(p,f,d.c,907);
   if(d.p){check(p,d.proxyType==='delivery'?253:101,1057);put(p,f,d.p.name,219,1085,925);address(p,f,d.p,1109);put(p,f,d.p.email,598,1205,925);put(p,f,d.p.tel,294,1229,925);put(p,f,d.p.digital,571,1253,925)}
   const {rows,size}=shortLines(d.shortText,f);
   put(p,f,rows[0],185,1316,925,size);
   for(let i=1;i<rows.length;i++)put(q,f,rows[i],94,[100,120,140,159,179,199,221][i-1],925,size);
   check(q,d.consent==='yes'?310:542,908);
   if(d.proxyAttached)check(q,118,1038);
   if(d.feeAttached)check(q,118,1078);
   if(d.map&&d.partial)check(q,118,1118);
   check(q,118,1159);put(q,f,otherNames(d),150,1185,910,9);
   doc.setTitle('Pismo dotyczące aktu planowania przestrzennego');doc.setAuthor('');doc.setSubject('Uwaga do projektu planu ogólnego gminy Jelcz-Laskowice');
   return doc.save();
 }
 const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 function addrRows(a){return ['Kraj: '+a.country+'    Województwo: '+a.region,'Powiat: '+a.county+'    Gmina: '+a.gmina,'Ulica: '+a.street+'    Nr domu: '+a.house+'    Nr lokalu: '+a.flat,'Miejscowość: '+a.town+'    Kod pocztowy: '+a.postal]}
 async function officialDocx(d){
   const z=await JSZip.loadAsync(await bytes(docxURL));const raw=await z.file('word/document.xml').async('string');
   const xml=new DOMParser().parseFromString(raw,'application/xml');if(xml.querySelector('parsererror'))throw Error('Błąd wzoru DOCX');
   const ps=Array.from(xml.getElementsByTagNameNS(W,'p'));
   const content=p=>Array.from(p.getElementsByTagNameNS(W,'t')).map(e=>e.textContent).join('');
   if(ps.length!==99||!content(ps[42]).startsWith('7.1. Treść')||!content(ps[98]).startsWith('Podpis:'))throw Error('Niezgodny wzór DOCX');
   function set(i,text){
     const p=ps[i],refs=Array.from(p.getElementsByTagNameNS(W,'endnoteReference')).concat(Array.from(p.getElementsByTagNameNS(W,'footnoteReference'))).map(n=>n.parentNode.cloneNode(true));
     for(const c of Array.from(p.children))if(c.localName!=='pPr')c.remove();
     function run(value){const r=xml.createElementNS(W,'w:r'),pr=xml.createElementNS(W,'w:rPr'),rf=xml.createElementNS(W,'w:rFonts');rf.setAttributeNS(W,'w:ascii','DejaVu Sans');rf.setAttributeNS(W,'w:hAnsi','DejaVu Sans');pr.append(rf);const sz=xml.createElementNS(W,'w:sz');sz.setAttributeNS(W,'w:val','20');pr.append(sz);r.append(pr);const t=xml.createElementNS(W,'w:t');t.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');t.textContent=value;r.append(t);return r}
     // Retain every original note reference and its superscript styling.
     const colon=refs.length&&i!==5?text.indexOf(':'):-1;
     if(colon>=0){p.append(run(text.slice(0,colon)));for(const ref of refs)p.append(ref);p.append(run(')'+text.slice(colon)))}
     else{p.append(run(text));for(const ref of refs)p.append(ref);if(refs.length)p.append(run(')'))}
   }
   function keepNext(i){const p=ps[i];let pr=Array.from(p.children).find(n=>n.localName==='pPr');if(!pr){pr=xml.createElementNS(W,'w:pPr');p.prepend(pr)}let k=Array.from(pr.children).find(n=>n.localName==='keepNext');if(!k){k=xml.createElementNS(W,'w:keepNext');pr.prepend(k)}k.setAttributeNS(W,'w:val','1')}

   const mark=(b)=>b?'☒':'☐';
   set(3,'Nazwa: Burmistrz Jelcza-Laskowic');set(5,'☐ 2.1. wniosek do projektu aktu     ☒ 2.2. uwaga do konsultowanego projektu aktu');set(8,'☒ 3.1. plan ogólny gminy');
   set(14,'Imię i nazwisko lub nazwa: '+d.a.name);addrRows(d.a).forEach((v,i)=>set(15+i,v));set(19,'E-mail (w przypadku gdy składający pismo posiada adres e-mail): '+d.a.email);set(20,'Nr tel. (nieobowiązkowo): '+d.a.tel);set(21,'Adres skrytki ePUAP lub adres do doręczeń elektronicznych: '+d.a.digital);
   set(23,mark(d.owner==='yes')+' tak       '+mark(d.owner==='no')+' nie');
   if(d.c)addrRows(d.c).forEach((v,i)=>set(26+i,v));
   if(d.p){set(32,mark(d.proxyType!=='delivery')+' pełnomocnik     '+mark(d.proxyType==='delivery')+' pełnomocnik do doręczeń');set(33,'Imię i nazwisko: '+d.p.name);addrRows(d.p).forEach((v,i)=>set(34+i,v));set(38,'E-mail (w przypadku gdy pełnomocnik posiada adres e-mail): '+d.p.email);set(39,'Nr tel. (nieobowiązkowo): '+d.p.tel);set(40,'Adres skrytki ePUAP lub adres do doręczeń elektronicznych: '+d.p.digital)}
   set(42,'7.1. Treść: '+plain(d.shortText));set(43,'');set(44,'');set(82,mark(d.consent==='yes'));set(84,mark(d.consent==='no'));set(88,mark(d.proxyAttached));set(90,mark(d.feeAttached));set(92,mark(d.map&&d.partial));set(94,'☒');set(95,'(Nieobowiązkowo). Inne załączniki: '+otherNames(d));
   keepNext(96);keepNext(97);z.file('word/document.xml',new XMLSerializer().serializeToString(xml));return z.generateAsync({type:'uint8array',compression:'DEFLATE'});
 }
 async function justificationPdf(d){const doc=await PDFDocument.create(),f=await font(doc),size=10.5,margin=44;let p,y;
   function newPage(){p=doc.addPage([595.28,841.89]);y=795;p.drawText('Załącznik 1 – uzasadnienie uwagi do projektu POG',{x:margin,y,size:14,font:f});y-=24}
   newPage();for(const line of wrap(d.justification,595.28-2*margin,f,size)){if(y<60)newPage();if(line)p.drawText(line,{x:margin,y,size,font:f});y-=15}
   for(let i=0;i<doc.getPageCount();i++){const p=doc.getPage(i);p.drawText('GeoMonitor v1.1.0 · projekt pisma do weryfikacji · '+(i+1)+'/'+doc.getPageCount(),{x:margin,y:30,size:8.5,font:f})}
   doc.setTitle('Załącznik 1 – uzasadnienie');return doc.save()
 }
 async function mapPdf(img){const doc=await PDFDocument.create(),f=await font(doc),p=doc.addPage([841.89,595.28]),im=await doc.embedPng(img),w=760,h=w*im.height/im.width;
   p.drawText('Załącznik 2 – obszar objęty uwagą',{x:40,y:558,size:17,font:f});p.drawText('BETA – materiał poglądowy. Pomarańczowy obrys: wybrany obszar.',{x:40,y:536,size:11,font:f});
   const fit=Math.min(1,450/h);p.drawImage(im,{x:40,y:519-h*fit,width:w*fit,height:h*fit});
   p.drawText('POG: projekt 09.11.2026 · EGiB: dostępne działki obrębu Miłoszyce · MPZP: zasięgi APP (kreska).',{x:40,y:43,size:10,font:f});
   p.drawText('EPSG:2177 · dane 29.11.2026 · nie uwzględnia OUZ · nie jest mapą do celów prawnych.',{x:40,y:28,size:10,font:f});doc.setTitle('Załącznik 2 – mapa');return doc.save()
 }
 async function create(d,img,kind){if(!d.shortText||d.shortText.length>1000)throw Error('Nieprawidłowa treść pkt 7.1');if(kind==='pdf')return {bytes:await officialPdf(d),name:'01_Formularz_uwagi.pdf',type:'application/pdf'};if(kind==='docx')return {bytes:await officialDocx(d),name:'01_Formularz_uwagi.docx',type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};
   const zip=new JSZip();zip.file('01_Formularz_uwagi.pdf',await officialPdf(d));zip.file('01_Formularz_uwagi.docx',await officialDocx(d));zip.file('02_Uzasadnienie.pdf',await justificationPdf(d));if(d.map){if(!img)throw Error('Brak mapy wybranego obszaru');zip.file('03_Mapa_obszaru.pdf',await mapPdf(img))}
   zip.file('PRZECZYTAJ.txt','GeoMonitor – projekt pisma. Sprawdź formularz i załączniki. Wybierz PDF albo DOCX, nie oba. Załącznik 1: 02_Uzasadnienie.pdf.'+(d.map?' Załącznik 2: 03_Mapa_obszaru.pdf.':'')+' Podpis i data w pkt 10 przy składaniu papierowym. Sprawdź aktualność terminu oraz dopuszczalne kanały złożenia w BIP gminy.'+(d.p?' Dołącz pełnomocnictwo i dowód opłaty, jeśli wymagany.':'')+' Nie wysyłano żadnych danych z generatora. Nie udostępniaj plików zawierających dane osobowe.');
   return {bytes:await zip.generateAsync({type:'uint8array',compression:'DEFLATE'}),name:'GeoMonitor_uwaga_POG.zip',type:'application/zip'}
 }
 return {create};
})();
