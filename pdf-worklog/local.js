(() => {
  "use strict";
  // Locate repeated six-column borders before OCR. Coordinates refer to the original canvas.
  function detect(canvas) {
    const W=canvas.width,H=canvas.height;
    if(W<210 || H<160)return null;
    const rgba=canvas.getContext("2d").getImageData(0,0,W,H).data;
    const gray=new Uint8Array(W*H);
    for(let p=0,j=0;p<gray.length;p++,j+=4)
      gray[p]=rgba[j+3]<128?255:(rgba[j]*3+rgba[j+1]*6+rgba[j+2])/10;
    const cx=W/2,cy=H/2;
    const minH=Math.max(9,Math.round(H*.010)),thin=Math.max(1,Math.round(W*.0013));
    // Project sampled dark pixels along possible rulings. Reward narrow, long,
    // repeated peaks so dense text and solid heading bars do not steer deskew.
    const cols=[];
    for(let x=1;x<W-1;x+=Math.max(1,Math.floor(W/112))) {
      const ys=[];
      for(let y=0;y<H;y++)if(gray[y*W+x]<219)ys.push(y);
      if(ys.length<H*.55)cols.push({x,ys});
    }
    if(cols.length<60)return null;
    const profile=new Uint16Array(H),step=Math.max(1,Math.round(W*.0007));
    function score(slope) {
      profile.fill(0);
      for(const {x,ys} of cols) {
        const dy=Math.round((x-cx)*slope);
        for(let i=0;i<ys.length;i++){
          const y=ys[i]-dy;
          if(y>=0&&y<H)profile[y]++;
        }
      }
      const margin=Math.max(3,Math.round(minH*.46));
      let sum=0;
      for(let y=margin;y<H-margin;y++){
        if(profile[y]<cols.length*.39)continue;
        const peak=profile[y]-Math.max(profile[y-margin],profile[y+margin])*.72;
        if(peak>0)sum+=peak**3;
      }
      return sum;
    }
    let k=0,best=score(0);
    for(let d=step;d<=.042*W;d+=step)for(const slope of [d/W,-d/W]){
      const s=score(slope);
      if(s>best*1.025){best=s;k=slope;}
    }
    if(!best)return null;
    const base=k;
    for(let i=-3;i<=3;i++){
      const slope=base+i*step/(4*W),s=score(slope);
      if(s>best*1.01){best=s;k=slope;}
    }
    score(k);
    function bands(arr,cutoff,gap) {
      const bands=[];
      for(let i=0;i<arr.length;i++)if(arr[i]>=cutoff){
        const last=bands.at(-1);
        if(last&&i-last.b<=gap+1)last.b=i;
        else bands.push({a:i,b:i});
      }
      return bands;
    }
    const lines=bands(profile,cols.length*.49,thin);
    if(lines.length<3)return null;
    const X=(x,y)=>x-k*(y-cy),Y=(x,y)=>y+k*(x-cx);
    const runs=[];
    for(let i=1;i<lines.length;i++) {
      const top=lines[i-1].b+1,bottom=lines[i].a,height=bottom-top;
      if(height<minH||height>H*.16)continue;
      const pad=Math.max(1,Math.round(height*.075));
      const v=new Uint16Array(W);
      for(let y=top+pad;y<bottom-pad;y++){
        const dx=Math.round(k*(y-cy));
        for(let x=0;x<W;x++){
          const rawY=Math.round(Y(x,y)),rawX=x-dx;
          if(rawX>=0&&rawX<W&&gray[rawY*W+rawX]<222)v[x]++;
        }
      }
      const borders=bands(v,(height-2*pad)*.68,thin*2)
        .filter(b=>b.b-b.a<W*.022);
      if(borders.length!==7)continue;
      let ok=true;
      for(let j=1;j<7;j++)if(borders[j].a-borders[j-1].b<Math.max(7,W*.021))ok=false;
      if(!ok||borders[6].b-borders[0].a<W*.47)continue;
      const r={borders,i,top,bottom};
      const run=runs.find(g=>i-g.at(-1).i<=3&&g[0].borders.every((b,j)=>Math.abs(b.a-borders[j].a)<W*.009));
      if(run)run.push(r);else runs.push([r]);
    }
    const run=runs.sort((a,b)=>b.length-a.length)[0];
    if(!run||run.length<2)return null;
    const left=run[0].borders[0].a,right=run[0].borders[6].b;
    const firstLine=lines[run[0].i-1],lastLine=lines[run.at(-1).i];
    // Insets exclude ruling pixels entirely even on a slightly tilted page.
    function crop(x1,y1,x2,y2) {
      const x=Math.max(0,Math.ceil(Math.max(X(x1,y1),X(x1,y2))))+thin;
      const y=Math.max(0,Math.ceil(Math.max(Y(x1,y1),Y(x2,y1))))+thin;
      const w=Math.min(W,Math.floor(Math.min(X(x2,y1),X(x2,y2))))-thin-x;
      const h=Math.min(H,Math.floor(Math.min(Y(x1,y2),Y(x2,y2))))-thin-y;
      if(w<4||h<4)return null;
      const cell={x,y,w,h,ink:null};
      const rows=new Uint16Array(h),cols=new Uint16Array(w);
      let total=0;
      for(let j=0;j<h;j++)for(let i=0;i<w;i++){
        if(gray[(y+j)*W+x+i]<174){rows[j]++;cols[i]++;total++;}
      }
      if(total<Math.max(6,h*h*.0014))return cell;
      const atLeast=Math.max(1,Math.round(h*.018));
      const l=cols.findIndex(n=>n>=atLeast),r=cols.findLastIndex(n=>n>=atLeast);
      const t=rows.findIndex(n=>n>=atLeast),b=rows.findLastIndex(n=>n>=atLeast);
      if(l<0||t<0||b-t<h*.078||r-l<1)return cell;
      const pad=Math.max(2,Math.round((b-t+1)*.11));
      const u=Math.max(0,l-pad),v=Math.max(0,t-pad);
      cell.ink={x:x+u,y:y+v,w:Math.min(w,r+pad+1)-u,h:Math.min(h,b+pad+1)-v};
      return cell;
    }
    const rows=[];
    for(const {top,bottom,borders} of run){
      const cells=[];
      for(let j=0;j<6;j++){
        const cell=crop(borders[j].b+1,top,borders[j+1].a,bottom);
        if(!cell)return null;
        cells.push(cell);
      }
      if(cells.some(cell=>cell.ink))rows.push({cells,y:top,h:bottom-top});
    }
    return {rows,top:Math.max(0,Math.floor(Math.min(Y(left,firstLine.a),Y(right,firstLine.a)))),
      left:Math.max(0,Math.floor(Math.min(X(left,firstLine.a),X(left,lastLine.b)))),
      right:Math.min(W,Math.ceil(Math.max(X(right,firstLine.a),X(right,lastLine.b)))),
      bottom:Math.min(H,Math.ceil(Math.max(Y(left,lastLine.b),Y(right,lastLine.b))))};
  }
  globalThis.WorkGrid={detect};
})();

/* Text-line proposals for upright scans. Rectangles are in source canvas pixels.
   Remove long printed rules only in the detection mask, never in the source. */
(() => {
  "use strict";
  function detect(canvas, region = {}) {
    region ||= {};
    const W=canvas.width,H=canvas.height;
    const X=Math.max(0,Math.floor(region.x||0)),Y=Math.max(0,Math.floor(region.y||0));
    const w=Math.min(W-X,Math.ceil(region.w??W)),h=Math.min(H-Y,Math.ceil(region.h??H));
    if(w<6||h<6)return [];
    const pixels=canvas.getContext("2d").getImageData(X,Y,w,h).data;
    const mask=new Uint8Array(w*h),hist=new Uint32Array(256);
    const base=Math.min(W,H),limit=Math.max(6,Math.round(base/230));
    for(let i=0,p=0;i<mask.length;i++,p+=4){
      const c=(pixels[p]+pixels[p+1]*2+pixels[p+2])>>2;
      const gray=255-Math.round((255-c)*pixels[p+3]/255);
      mask[i]=gray;hist[gray]++;
    }
    let light=255,n=0;
    for(;light>0;light--)if((n+=hist[light])>=mask.length*0.16)break;
    const threshold=Math.min(157,Math.round(light*0.68));
    for(let i=0;i<mask.length;i++)mask[i]=+(mask[i]<threshold);
    // Handle wide solid header strips with reverse type. Use the unchanged
    // source image for the eventual crop, keeping only the mask inverted.
    const dense=new Uint8Array(h);
    for(let y=0;y<h;y++){
      let edge=0,amount=0;
      for(let i=y*w;i<(y+1)*w;i++){
        amount+=mask[i];
        if(mask[i])edge++;
        else edge=0;
        if(edge>w*.55){dense[y]=2;break;}
      }
      if(!dense[y]&&amount>w*.49)dense[y]=1;
    }
    for(let y=0;y<h;){
      if(!dense[y]){y++;continue;}
      const start=y;
      while(y<h&&dense[y])y++;
      if(y-start<limit||y-start>base*.13||dense[start]!==2||dense[y-1]!==2)continue;
      for(let line=start;line<y;line++){
        let a=line*w,b=a+w-1;
        while(!mask[a])a++;
        while(!mask[b])b--;
        for(let i=a;i<=b;i++)mask[i]^=1;
      }
    }
    const hRule=Math.max(35,Math.round(base*.06)),vRule=Math.max(24,Math.round(base*.048));
    for(let y=0;y<h;y++){
      const offset=y*w;
      let start=0;
      for(let x=0;x<=w;x++)if(x===w||!mask[offset+x]){
        if(x-start>=hRule)mask.fill(0,offset+start,offset+x);
        start=x+1;
      }
    }
    for(let x=0;x<w;x++){
      let start=0;
      for(let y=0;y<=h;y++)if(y===h||!mask[y*w+x]){
        if(y-start>=vRule)for(let i=start;i<y;i++)mask[i*w+x]=0;
        start=y+1;
      }
    }
    const ys=new Uint32Array(h),xs=new Uint32Array(w);
    for(let y=0;y<h;y++)for(let i=y*w+1;i<(y+1)*w-1;i++)if(mask[i]){
      // Ignore isolated speckles without altering the input.
      if(mask[i-1]+mask[i+1]+(mask[i-w]||0)+(mask[i+w]||0)<2)mask[i]=0;
      else ys[y]++;
    }
    const boxes=[];
    function spans(counts,minCount,gap) {
      const list=[];let a=-1,b=-1;
      for(let i=0;i<counts.length;i++)if(counts[i]>=minCount){
        if(a<0)a=i;
        else if(i-b>gap+1){list.push([a,b]);a=i;}
        b=i;
      }
      if(a>=0)list.push([a,b]);
      return list;
    }
    const rowThreshold=Math.max(2,Math.round(base/680));
    for(const [y0,y1] of spans(ys,rowThreshold,Math.max(2,Math.round(base/340)))){
      const height=y1-y0+1;
      if(height<limit||height>base*.14)continue;
      xs.fill(0);
      for(let y=y0;y<=y1;y++)for(let x=0;x<w;x++)xs[x]+=mask[y*w+x];
      const gap=Math.max(5,Math.round(Math.min(base*.026,height*.80)));
      for(const [x0,x1] of spans(xs,Math.max(1,Math.round(height*.045)),gap)){
        if(x1-x0+1<limit*.55)continue;
        let t=y1,b=y0,dark=0;
        for(let y=y0;y<=y1;y++){
          let k=0;
          for(let x=x0;x<=x1;x++)k+=mask[y*w+x];
          if(k>=2){t=Math.min(t,y);b=y;}
          dark+=k;
        }
        const bh=b-t+1,bw=x1-x0+1;
        if(bh<limit||bw<bh*.14||dark<Math.max(14,bh*bw*.025)||dark>bh*bw*.83)continue;
        const pad=Math.max(2,Math.round(bh*.10));
        const x=Math.max(0,x0-pad),y=Math.max(0,t-pad);
        boxes.push({x:X+x,y:Y+y,w:Math.min(w,x1+1+pad)-x,h:Math.min(h,b+1+pad)-y});
        if(boxes.length>=120)return boxes;
      }
    }
    return boxes;
  }
  globalThis.LogLines={detect};
})();

(() => {
  "use strict";
  // PaddleOCR Korean PP-OCRv5 mobile recognition, CTC decoding. Apache-2.0; see NOTICES.txt.
  async function init({ort, model, dictionary}) {
    const vocab = ["", ...dictionary.replace(/\r/g, "").replace(/\n$/, "").split("\n"), " "];
    if (vocab.length !== 11947) throw Error("한국어 인식 사전을 불러오지 못했습니다.");
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    const session = await ort.InferenceSession.create(model, {
      executionProviders: ["wasm"], logSeverityLevel: 3, graphOptimizationLevel: "all"
    });
    const input = session.inputNames[0], output = session.outputNames[0];
    const pad = document.createElement("canvas");
    pad.height = 48;
    const ctx = pad.getContext("2d", {willReadFrequently:true});
    // Rectangles are single lines with a small white margin. Re-trim excess
    // whitespace in oversized date/name cells, preserve punctuation and tiny digits.
    function prepare(canvas, r, index) {
      let x = Math.max(0, Math.floor(r.x)), y = Math.max(0, Math.floor(r.y));
      let w = Math.min(canvas.width - x, Math.ceil(r.x+r.w) - x);
      let h = Math.min(canvas.height - y, Math.ceil(r.y+r.h) - y);
      if (!(w > 0 && h > 0)) return null;
      pad.width = w; pad.height = h;
      ctx.drawImage(canvas,x,y,w,h,0,0,w,h);
      const rgba = ctx.getImageData(0,0,w,h).data;
      let lo=255,hi=0,sum=0;
      const grays=new Uint8Array(w*h);
      for(let i=0,j=0;i<grays.length;i++,j+=4){
        const g=(77*rgba[j]+150*rgba[j+1]+29*rgba[j+2])>>8;
        lo=Math.min(lo,g); hi=Math.max(hi,g); sum+=g; grays[i]=g;
      }
      if(hi-lo<25) return null;
      const invert=sum/(w*h)<115;
      const t=lo+(hi-lo)*(invert ? 0.48:0.55);
      let l=w,b=-1,u=h,f=-1;
      for(let j=0;j<w*h;j++){
        if (invert ? grays[j]<=t : grays[j]>=t) continue;
        const a=j%w, k=(j/w)|0;
        l=Math.min(l,a); f=Math.max(f,a); u=Math.min(u,k); b=Math.max(b,k);
      }
      if(f<l || b<u) return null;
      const margin = Math.max(1, Math.round((b-u)*0.15));
      const dx = Math.max(0,l-margin),dy = Math.max(0,u-margin);
      w = Math.min(w,f+margin+1)-dx; h = Math.min(h,b+margin+1)-dy;
      const width=Math.max(8,Math.min(1280,Math.ceil(w*48/h)));
      pad.width=width; pad.height=48;
      ctx.imageSmoothingEnabled=true;
      ctx.drawImage(canvas,x+dx,y+dy,w,h,0,0,width,48);
      return {index, width, pixels:ctx.getImageData(0,0,width,48).data, invert};
    }
    function decode(buffer, start, steps){
      let prev=-1, sum=0, count=0, text="";
      for(let t=0;t<steps;t++,start+=vocab.length){
        let best=0,prob=buffer[start];
        for(let j=1;j<vocab.length;j++){
          if(buffer[start+j]>prob){ best=j; prob=buffer[start+j]; }
        }
        if(best && best!==prev){text+=vocab[best];sum+=prob;count++;}
        prev=best;
      }
      return {text:text.trim(),confidence:count ? sum/count : 0};
    }
    async function read(canvas,rects,signal){
      const result=rects.map(()=>({text:"",confidence:0}));
      const list=rects.map((r,i)=>prepare(canvas,r,i)).filter(Boolean).sort((a,b)=>a.width-b.width);
      for(let i=0;i<list.length;){
        signal?.throwIfAborted?.();
        let end=i+1;
        while(end<list.length && end-i<4 && list[end].width<=list[i].width*1.35 && (end-i+1)*list[end].width<=1024) end++;
        const width=Math.max(48, Math.ceil(list[end-1].width/8)*8), size=48*width;
        const data=new Float32Array((end-i)*size*3);
        for(let n=i;n<end;n++){
          const cell=list[n], src=cell.pixels, s=cell.invert ? -1 : 1;
          const base=(n-i)*3*size;
          for(let y=0,p=0;y<48;y++){
            for(let x=0;x<cell.width;x++,p+=4){
              const j=base+y*width+x;
              data[j]=s*(src[p+2]/127.5-1);
              data[j+size]=s*(src[p+1]/127.5-1);
              data[j+2*size]=s*(src[p]/127.5-1);
            }
          }
        }
        const tensor = new ort.Tensor("float32",data,[end-i,3,48,width]);
        let out;
        try {
          out=(await session.run({[input]:tensor}))[output];
          const [batch,steps,classes]=out.dims;
          if(classes!==vocab.length || batch!==end-i) throw Error("인식 모델과 한국어 사전이 일치하지 않습니다.");
          for(let n=i;n<end;n++) result[list[n].index]=decode(out.data,(n-i)*steps*classes,steps);
        } finally { tensor.dispose(); out?.dispose(); }
        i=end;
        if(i<list.length)await new Promise(resolve=>setTimeout(resolve,0));
      }
      return result;
    }
    return {read,close:async()=>{pad.width=1;await session.release();}};
  }
  globalThis.KorOCR={init};
})();

(() => {
  "use strict";
  const resources = {"model": {"files": ["model-92f0b778-1.bin", "model-92f0b778-2.bin", "model-92f0b778-3.bin", "model-92f0b778-4.bin", "model-92f0b778-5.bin"], "hash": "92f0b7785e64fc9090106a241cf4c1eb97472824558272751b88a2a4476d3a08"}, "runtime": {"files": ["runtime-71aef049-1.bin", "runtime-71aef049-2.bin"], "hash": "71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4"}};
  const fields = ["worker","zone","task","grade","units","checker"];
  const compact = s => s.normalize('NFKC').replace(/\s+/g,'');
  let session;
  async function asset(name) {
    const response = await fetch(new URL('./engine/'+name, document.baseURI), {credentials:'omit', redirect:'error'});
    if(!response.ok) throw Error('인식 파일을 열 수 없습니다.');
    return response;
  }
  async function bytes(spec) {
    const parts=await Promise.all(spec.files.map(async name=>(await asset(name)).arrayBuffer()));
    const unzipped=new Blob(parts).stream().pipeThrough(new DecompressionStream('gzip'));
    const data=await new Response(unzipped).arrayBuffer();
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),v=>v.toString(16).padStart(2,'0')).join('');
    if(hash!==spec.hash)throw Error('인식 파일을 확인할 수 없습니다.');
    return new Uint8Array(data);
  }
  async function initialize() {
    const [ort,model,runtime,dictionary]=await Promise.all([
      import('./engine/ort.wasm.min.mjs'), bytes(resources.model),bytes(resources.runtime),asset('korean.txt').then(r=>r.text())
    ]);
    ort.env.wasm.wasmBinary=runtime;
    ort.env.wasm.wasmPaths={mjs:new URL('./engine/ort-wasm-simd-threaded.mjs',document.baseURI).href};
    return KorOCR.init({ort,model,dictionary});
  }
  function readHeader(texts) {
    const joined = texts.map(compact);
    let date='',team='';
    for(let i=0;i<joined.length;i++) {
      const s=joined[i];
      if(!date){
        const match=s.match(/(?:^|[^0-9])((?:19|20)\d{2})[년./-](\d{1,2})[월./-](\d{1,2})(?!\d)/);
        if(match)date=match[1]+'-'+match[2].padStart(2,'0')+'-'+match[3].padStart(2,'0');
      }
      const m=s.match(/^(?:작업팀|팀이름|팀명|작업조)[:：]?(.*)$/);
      if(m&&!team) {
        const v=m[1]||texts[i+1]||'';
        if(v.length<=40&&!/보고|인원|날짜|작업자|작업일/.test(v))team=v;
      }
    }
    return {date,team};
  }
  function asWorker(cells) {
    const row={uncertain:['worker','grade','units'],reason:'이름·등급·공수 대조'};
    fields.forEach((key,i)=>{
      let s=cells[i]?.text||'';
      if(key==='units'||key==='grade'||key==='worker')s=compact(s);
      if(cells[i]&&cells[i].confidence<.84&&!row.uncertain.includes(key))row.uncertain.push(key);
      row[key]=s;
    });
    if(row.units&&!/^\d+(?:\.\d+)?$/.test(row.units))row.reason='숫자와 소수점 확인';
    return row;
  }
  async function recognize({canvas,signal,progress}) {
    const say=s=>{signal?.throwIfAborted();progress?.(s);};
    say(session?'표 찾는 중':'한국어 인식 준비 중 · 첫 실행 시 약 11 MB');
    session??=initialize().catch(err=>{
      session=null;console.warn('OCR load failed',err?.name);
      throw Error('기기 인식 파일을 불러오지 못했습니다. 최신 Chrome 또는 Edge에서 인터넷 연결을 확인한 뒤 재시도하거나 직접 입력해 주세요.');
    });
    const engine=await session;
    say('표 찾는 중');
    const grid=WorkGrid.detect(canvas);
    const rects=LogLines.detect(canvas,grid?{x:0,y:0,w:canvas.width,h:grid.top}:undefined);
    const lines=[];
    for(let i=0;i<rects.length;i+=12){
      say(grid?'작업일·팀 읽는 중':'문서 읽는 중 · '+Math.min(i+12,rects.length)+' / '+rects.length);
      lines.push(...(await engine.read(canvas,rects.slice(i,i+12),signal)).map(v=>v.text));
    }
    const {date,team}=readHeader(lines);
    const workers=[], text=lines.filter(Boolean);
    if(grid){
      for(let j=0;j<grid.rows.length;j++) {
        say('표 읽는 중 · '+(j+1)+' / '+grid.rows.length+'행');
        const cells=grid.rows[j].cells;
        const found=await engine.read(canvas,cells.filter(c=>c.ink).map(c=>c.ink),signal);
        const row=cells.map(c=>c.ink?found.shift():null);
        const list=row.map(c=>c?.text||'');
        text.push(list.join('\t'));
        if(/^(작업자|성명|성함|이름|작업자명|소계|합계|총계|총원)$/.test(compact(list[0])))continue;
        workers.push(asWorker(row));
      }
      const foot=LogLines.detect(canvas,{x:0,y:grid.bottom,w:canvas.width,h:canvas.height-grid.bottom});
      if(foot.length) {
        say('하단 메모 읽는 중');
        text.push(...(await engine.read(canvas,foot,signal)).map(x=>x.text).filter(Boolean));
      }
    }
    return {date,team,workers,text:text.join('\n'),uncertain:['date','team'],local:true,
      reason:workers.length?'기기 인식 결과입니다. 표의 열 순서와 행 수를 원본과 비교하세요.':'6열 작업자 표를 확인하지 못했습니다. 원문 텍스트를 참고해 직접 입력해 주세요.'};
  }
  globalThis.LocalOCR={recognize};
})();
