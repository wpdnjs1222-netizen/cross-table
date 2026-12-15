
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const keys = ["worker","zone","task","grade","units","checker"];
  const fields = {worker:"작업자",zone:"담당 구간",task:"실제 작업",grade:"인정등급",units:"공수",checker:"확인자"};
  const grades = ["", "조공","준기공","기공"];
  const stages = {waiting:"대기", running:"인식 중", done:"완료", failed:"인식 실패"};
  const state = () => ({pages:[], fileIds:new Set(), selected:"", conflicts:[], result:null, sequence:0});
  const work = state();
  let book = work;
  let running=false, loading=false, controller=null, previewVersion=0, zoomLevel=1, currentCanvas=null;
  const inDemo=()=>book!==work;
  const selected=()=>book.pages.find(p=>p.id===book.selected);
  const info=text=>{$("info").textContent=text;};
  const lineMessage=text=>{$("editStatus").textContent=text;};
  const numberText=n=>n.toLocaleString("ko-KR");
  const hasText=p=>p.status==="done" && !!p.data?.text;
  const invalidChars=/[?？□�]|판독\s*불가|식별\s*불가|읽기\s*불가/;
  const normalize=LogLedger.nameKey;
  function newElement(tag,text,style){
    const el=document.createElement(tag);
    if(text!==undefined)el.textContent=text;
    if(style)el.className=style;
    return el;
  }
  function option(select,value,text){
    const el=newElement("option",text);el.value=String(value);select.append(el);
  }
  for(let n=1;n<=30;n++){
    option($("baseNo"),n,"팀"+n);option($("sheetNo"),n,"팀"+n);
  }
  $("baseNo").value="1";
  const onceOnly='전체 키를 따로 보관하지 않고 창을 닫았다면 새 키를 발급하세요.';
  const services={
    local:{name:'내 기기'},
    openai:{name:'OpenAI',url:'https://platform.openai.com/api-keys',host:'api.openai.com',
      source:'생성 직후 ‘Save your key’ 창에서 Secret key 옆 Copy를 누르세요. sk-로 시작하는 긴 문자열을 처음부터 끝까지 붙여 넣으세요.',
      skip:'Tracking ID(추적 ID), 프로젝트 ID, 키 이름, 목록에서 일부가 가려진 값, Bearer 문구',
      steps:['OpenAI Platform에서 사용할 프로젝트를 선택한 뒤 API Keys를 엽니다.',
        '우측 상단의 + Create new secret key(새 비밀 키 생성)를 누릅니다.',
        '본인 계정과 프로젝트를 확인하고 키 이름을 정한 뒤 Create secret key를 누릅니다.',
        '‘Save your key’ 창에서 비밀 키 옆 Copy(복사)를 누르세요. 봇으로 돌아와 API 키 입력칸에 붙여 넣고 ‘API 연결 테스트’를 누릅니다.'],
      note:'ChatGPT 구독과 API 요금은 별도입니다. Admin keys 화면이라면 위의 API 키 관리 페이지에서 프로젝트 키를 만드세요.'},
    gemini:{name:'Google Gemini',url:'https://aistudio.google.com/api-keys',host:'generativelanguage.googleapis.com',
      source:'Google AI Studio의 API Keys 목록에서 해당 프로젝트의 키를 열고 복사 아이콘으로 전체 키를 복사하세요.',
      skip:'프로젝트 이름·번호·ID, 키 이름, Key ID, 일부만 표시된 키',
      again:'권한이 있으면 다시 복사 가능',
      steps:['Google AI Studio에 로그인해 Dashboard → API Keys를 엽니다.',
        '기존 키가 있으면 사용할 프로젝트를 확인하고 키를 복사합니다.',
        '키가 없으면 Create API key를 누르고 사용할 프로젝트를 선택한 뒤 생성합니다.',
        '전체 키를 복사해 위의 API 키 입력칸에 붙여 넣으세요.'],
      note:'기존 프로젝트가 보이지 않으면 Dashboard → Projects → Import projects에서 프로젝트를 불러오세요.'},
    anthropic:{name:'Anthropic Claude',url:'https://platform.claude.com/keys/api-keys',host:'api.anthropic.com',
      source:'Claude Console에서 키를 만든 직후 표시되는 전체 API 키를 복사하세요. 일반적인 예시는 sk-ant-로 시작합니다.',
      skip:'Key ID, 워크스페이스 ID, 키 이름, 목록에 짧게 표시된 키',
      steps:['Claude Console에서 Keys → API keys → Create key를 선택합니다.',
        '연결 방식을 묻는다면 Somewhere else 또는 Continue with an API key를 선택합니다.',
        '이름과 만료일을 설정하고 Linked account에서 본인(you), Scope에서 사용할 워크스페이스 한 곳을 선택합니다.',
        '키를 만든 뒤 전체 키를 바로 복사하고 위의 입력칸에 붙여 넣으세요.'],
      note:'Create key 버튼이 없거나 비활성화되어 있으면 관리자에게 키 생성 권한을 확인하세요.'},
    xai:{name:'xAI Grok',url:'https://console.x.ai/team/default/api-keys',host:'api.x.ai',keyOnly:true,
      source:'Create API Key 직후 표시된 비밀 키 전체를 복사하세요. 일반적인 예시는 xai-로 시작합니다.',
      skip:'API Key ID, Team ID, 키 이름, 일부만 표시된 키',
      steps:['Grok 개발자 콘솔에 로그인한 뒤 사용할 팀을 확인합니다.',
        'API Keys를 열고 Create API Key를 누릅니다.',
        '이름과 모델 접근 권한을 설정해 키를 만듭니다.',
        '발급 직후 표시된 전체 키를 복사하고 위의 입력칸에 붙여 넣으세요.']},
    openrouter:{name:'OpenRouter',url:'https://openrouter.ai/settings/keys',host:'openrouter.ai',keyOnly:true,
      source:'워크스페이스에서 Create를 누른 직후 표시되는 sk-or-로 시작하는 전체 키를 복사하세요.',
      skip:'관리용 키(Management key), 워크스페이스 ID, 키 이름, 일부만 표시된 키',
      steps:['OpenRouter에 로그인하고 사용할 워크스페이스(예시 Default)를 선택합니다.',
        '왼쪽 메뉴에서 API keys → Create를 누릅니다.',
        'Name에 이름을 입력하고 개인용이면 Owner에서 Me를 선택합니다. 필요한 경우 만료일과 사용 한도를 설정합니다.',
        'Create를 누르고 전체 키를 바로 복사해 위의 입력칸에 붙여 넣으세요.']},
    custom:{name:'사용자 지정 API',again:'발급처마다 다름',
      source:'제공사가 API 호출용으로 발급한 전체 비밀 키 한 줄을 입력하세요. 먼저 고급 설정에서 제공사 주소를 확인하세요.',
      skip:'키 이름, Tracking ID, 모델 ID, URL, Bearer 문구, 따옴표',
      steps:['사용할 제공사의 공식 개발자 콘솔에서 API Keys 또는 인증 설정을 엽니다.',
        '이미지 입력 권한이 있는 API 키를 만들고 전체 값을 안전하게 보관합니다.',
        '고급 설정에 제공사가 안내한 요청 주소와 모델 ID를 넣고, 발급한 키를 위의 입력칸에 붙여 넣으세요.'],
      note:'키 재확인 가능 여부는 제공사 문서에서 확인하세요. 주소를 임의로 추측하거나 다른 서비스의 키를 보내지 마세요.'}
  };
  let keyRequest=null,needsAddress=false;
  function syncKeyControls(){
   const provider=$('provider').value;
   const busy=loading||running||inDemo();
   $('key').disabled=busy||needsAddress;
   $('testKey').disabled=busy||!!keyRequest||provider==='local'||needsAddress||
    !$('key').value.trim()||!!LogAI.keyProblem(provider,$('key').value)||
    provider==='custom'&&$('probeURL').getAttribute('aria-invalid')==='true';
  }
  function showTip(visible){
   $('keyTip').hidden=!visible;
   $('how').setAttribute('aria-expanded',String(visible));
  }
  $('how').onclick=()=>showTip($('keyTip').hidden);
  $('pdfAI').addEventListener('keydown',event=>{
   if(event.key==='Escape'&&!$('keyTip').hidden){showTip(false);$('how').focus()}
  });
  function setTest(state,message){
   const out=$('testResult');
   out.dataset.state=state;out.textContent=message;
   $('testKey').setAttribute('aria-busy',String(state==='loading'));
  }
  function resetProbe(){
   if(keyRequest){keyRequest.abort();keyRequest=null}
   setTest('idle','');
   const provider=$('provider').value,custom=provider==='custom';
   const raw=$('key').value,local=custom&&!$('probeURL').value.trim();
   const issue=raw?LogAI.keyProblem(provider,raw):'';
   $('keyAlert').hidden=!issue;$('keyAlert').textContent=issue;
   $('key').setAttribute('aria-invalid',String(!!issue));
   $('clearKey').hidden=!raw;
   $('testKey').textContent=local?'입력 형식 확인':'API 연결 테스트';
   syncKeyControls();
   $('modelBadge').textContent=$('model').value.trim()?'모델 직접 지정':custom?'요청 주소 · 모델 ID':'기본 모델 · '+(LogAI.defaults[provider]||'');
  }
  function clearApiKey(){
   $('key').value='';resetProbe();
  }
  function updateEndpoint(){
   const provider=$('provider').value,custom=provider==='custom',svc=services[provider];
   let destination='',error='';
   if(custom){
    const endpoint=$('endpoint').value.trim(),probe=$('probeURL').value.trim();
    try{destination=new URL(LogAI.customURL(endpoint)).origin}catch{}
    $('endpoint').setAttribute('aria-invalid',String(!!endpoint&&!destination));
    if(destination&&probe)try{LogAI.modelListURL(endpoint,probe)}catch(err){error=err.message}
    $('probeURL').setAttribute('aria-invalid',String(!!error));
    $('testHint').textContent=!destination?'고급 설정에서 손글씨 인식 요청 주소를 입력하세요.':error||
      (probe?'입력한 키로 '+destination+'의 모델 목록만 조회합니다. PDF와 쪽 이미지는 보내지 않습니다.':'외부 전송 없이 입력 형식만 확인합니다. 실제 연결을 확인하려면 모델 목록 주소를 입력하세요.');
   }else if(provider!=='local'){
    $('testHint').textContent='버튼을 누르면 입력한 키로 '+svc.host+'에서 '+(svc.keyOnly?'키 상태':'모델 정보')+'만 조회합니다. PDF와 쪽 이미지는 보내지 않으며 손글씨 인식도 실행하지 않습니다.';
   }
   needsAddress=custom&&!destination;
   $('key').placeholder=custom&&!destination?'주소 설정 후 키 입력':provider==='openai'?'Secret key 전체 붙여넣기':'발급된 전체 키 붙여넣기';
   clearApiKey();
  }
  async function testConnection(){
   if(keyRequest||$('testKey').disabled||$('provider').value==='local'||$('key').disabled)return;
   const provider=$('provider').value,raw=$('key').value.trim(),url=$('probeURL').value.trim();
   const req=new AbortController();keyRequest=req;
   const timeout=setTimeout(()=>req.abort(),15000);
   $('testKey').disabled=true;
   try{
    const issue=LogAI.keyProblem(provider,raw);
    if(issue)throw new Error(issue);
    const config=LogAI.configure(provider,raw,$('model').value,$('endpoint').value.trim());
    if(provider==='custom'&&!url){
      setTest('local','입력 형식 확인 완료 · 키 인증과 연결은 확인하지 않았습니다.');
      return;
    }
    setTest('loading','연결 확인 중…');
    const message=await LogAI.probe(config,raw,url,req.signal);
    if(req!==keyRequest)return;
    if(req.signal.aborted)throw new Error('조회 시간이 초과됐습니다. 잠시 후 다시 시도하세요.');
    setTest('success','연결 성공 · '+message);
   }catch(err){
    if(req===keyRequest){
      setTest('error','확인 필요 · '+err.message);
    }
   }finally{
    clearTimeout(timeout);
    if(req===keyRequest){keyRequest=null;syncKeyControls()}
   }
  }
  $('testKey').onclick=testConnection;
  function configure(){
   const choice=$('provider').value,service=services[choice],local=choice==='local',custom=choice==='custom';
   showTip(false);$('endpoint').value='';$('probeURL').value='';$('model').value='';
   $('apiBox').hidden=$('apiTools').hidden=local;
   $('selectRow').classList.toggle('external',!local);
   $('advanced').open=custom;$('customURL').hidden=!custom;
   $('model').placeholder=LogAI.defaults[choice]||'이미지 입력을 지원하는 모델 ID';
   $('modelHint').textContent=custom?'제공사의 이미지 입력용 모델 ID를 입력하세요.':'비워 두면 기본 모델을 사용합니다. 모델 ID는 손글씨 인식에 쓸 모델의 이름입니다. 이 칸에는 키를 넣지 마세요.';
   $('tipTitle').textContent=service.name+' API 키 발급 방법';
   $('tipPath').replaceChildren(...(service.steps||[]).map(step=>newElement('li',step)));
   $('tipNote').textContent=[service.note,!service.again?onceOnly:''].filter(Boolean).join(' ');
   $('keyAgain').textContent='기존 키 전체 재확인 · '+(service.again||'불가 (발급 시 한 번만 표시)');
   $('keySource').textContent=service.source||'';$('keySkip').textContent=service.skip||'';
   $('issueKey').hidden=!service.url;
   if(service.url){
    $('issueKey').href=service.url;
    $('issueKey').textContent=service.name+' API 키 관리 ↗';
   }else $('issueKey').removeAttribute('href');
   const dest=custom?'고급 설정에 입력한 주소':choice==='openrouter'?'OpenRouter와 해당 모델 제공사':service.name;
   $('usage').classList.toggle('external',!local);
   $('usage').textContent=local?'PDF는 이 기기에서만 처리합니다. 첫 인식 시 한국어 인식 파일 약 11 MB를 내려받습니다. 외부 AI를 선택하면 키 발급 방법과 연결 테스트가 표시됩니다.':
     '인식 시작 후 전송을 승인하면 선택한 쪽의 이미지가 '+dest+'에 전달됩니다. API 이용료가 발생할 수 있습니다.';
   $('privacy').hidden=local;
   updateEndpoint();
  }
  $('provider').onchange=()=>{configure();info('');buttons()};
  $('endpoint').oninput=$('probeURL').oninput=updateEndpoint;
  $('key').oninput=$('model').oninput=()=>{resetProbe()};
  $('clearKey').onclick=()=>{clearApiKey();$('key').focus()};
  window.addEventListener('pagehide',clearApiKey);

  // 안내 링크는 제공사만 선택한다. 주소나 키를 URL로 받지 않으며 인식을 실행하지 않는다.
  const guide=window.location?.hash==='#pdfAI'?new URLSearchParams(window.location.search).get('guide'):'';
  const helpOpen=['openai','gemini','anthropic','xai','openrouter','custom'].includes(guide);
  $('provider').value=helpOpen?guide:'local';
  configure();
  if(helpOpen)showTip(true);
  function authorize(queue,provider,key,model,endpoint,replace) {
    if(provider==="local")return !replace||window.confirm("이 쪽을 기기에서 다시 인식하면 기존 수정 결과를 대체합니다. 계속할까요?");
    const issue=LogAI.keyProblem(provider,key);
    if(issue){info(issue);$("key").focus();return false;}
    let target;
    try{target=LogAI.configure(provider,key,model,endpoint).url;}
    catch(error){$("advanced").open=true;info(error.message);return false;}
    const destination=provider==="custom"?target:new URL(target).hostname;
    const note=provider==="openrouter"?"모델 제공사에도 이미지가 전달됩니다. ":provider==="custom"?"주소와 키 발급처가 일치하는지 확인하세요. ":"";
    return window.confirm(services[provider].name+"로 "+queue.length+"쪽의 이미지와 API 키를 보낼까요?\n\n전송 주소  "+destination+"\n사용 모델  "+model+"\n\n"+note+"외부 전송이 허용된 문서만 사용하세요. API 이용료가 발생할 수 있습니다."+(replace?"\n다시 인식하면 이 쪽의 기존 수정 결과가 바뀝니다.":""));
  }
  $("manual").onclick=()=>{
    const p=selected();
    if(!p||p.skip||p.data||running||loading||inDemo())return;
    p.status="done";p.error="";
    p.data={date:"",number:Number($("baseNo").value),team:$("baseName").value.trim(),manual:true,uncertain:["date"],reason:"날짜를 입력하고 팀을 확인하세요.",text:"",workers:[{...Object.fromEntries(keys.map(k=>[k,""])),uncertain:["worker"],reason:"직접 입력"}]};
    showAll();$("sheetDate").focus();
  };
  $("unfilter").onclick=()=>{$("onlyIssues").checked=false;showAll();};
  $("reread").onclick=()=>processBatch("single");
  $("tryLocal").onclick=()=>processBatch("example");

  function download(name,content,type="text/plain"){
    const url=URL.createObjectURL(new Blob(["\uFEFF",content],{type:type+";charset=utf-8"}));
    const link=document.createElement("a");
    link.href=url;link.download=name;document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),15000);
  }
  function saveCsv(kind){
    if(!book.result?.workers.length)return;
    const title={daily:"날짜별_팀인원",period:"팀별_누계",workers:"작업자별_작업일보"}[kind];
    const days=book.result.days;
    download(title+"_"+days[0].date+"_"+days.at(-1).date+".csv",LogLedger.csv(book.result,kind)+"\r\n","text/csv");
  }
  function textOriginal(list){
    return list.filter(hasText).map(p=>"["+p.source+"]\r\n"+p.data.text).join("\r\n\r\n");
  }
  $("allText").onclick=()=>download("작업일보_전체_인식원문.txt",textOriginal(book.pages));
  $("textOne").onclick=()=>{
    const page=selected();if(hasText(page))download(page.file.name.replace(/\.pdf$/i,"")+"_"+page.index+"쪽.txt",textOriginal([page]));
  };
  for(const kind of ["daily","period","workers"])$(kind+"Csv").onclick=()=>saveCsv(kind);

  function headerIssues(page){
    if(page.status!=="done"||page.skip)return [];
    const d=page.data, checks=new Set(d.uncertain);
    if(!LogLedger.validDate(d.date))checks.add("date");
    if(!d.number||invalidChars.test(d.team))checks.add("team");
    return [...checks];
  }
  function rowIssues(row){
    const issues=new Set(row.uncertain);
    if(!row.worker.trim())issues.add("worker");
    for(const key of keys)if(invalidChars.test(row[key]))issues.add(key);
    if(!LogLedger.validUnits(row.units))issues.add("units");
    if(!grades.includes(row.grade))issues.add("grade");
    return [...issues];
  }
  function collision(page,row){
    return !row.skip && book.conflicts.some(item=>item.pageIds.includes(page.id)&&normalize(item.worker)===normalize(row.worker));
  }
  function hasIssue(page,row){
    return !row.skip && (rowIssues(row).length>0||collision(page,row));
  }
  function activeIssues(page){
    if(page.skip||page.status!=="done")return false;
    return !!(headerIssues(page).length || page.data.emptyReview || page.data.workers.some(r=>hasIssue(page,r)));
  }
  function statusText(page){
    if(page.skip)return "제외";
    if(activeIssues(page))return "확인 필요";
    return stages[page.status];
  }
  function eligible(){
    return book.pages.filter(p=>!p.skip&&p.status==="done"&&!headerIssues(p).length).map(p=>({
      id:p.id,source:p.source,date:p.data.date,team:p.data.team,number:p.data.number,
      workers:p.data.workers.filter(row=>!row.skip&&!rowIssues(row).length)
    }));
  }
  function editPending(page){
    return !!(page?.headerEdit||page?.data?.workers.some(r=>r.draft));
  }
  function refreshNumbers(){
    const approved=eligible();
    const complete=LogLedger.build(approved);
    book.conflicts=complete.conflicts;
    const start=$("startDate").value,end=$("endDate").value;
    let result=null;
    try{result=start||end?LogLedger.build(approved,{start,end}):complete;}
    catch(error){$("statsMessage").textContent=error.message;}
    book.result=result;
    const pending=book.pages.reduce((n,p)=>{
      if(p.status!=="done"||p.skip)return n;
      return n+p.data.workers.filter(r=>!r.skip&&(headerIssues(p).length||hasIssue(p,r))).length;
    },0);
    $("pending").textContent=numberText(pending);
    $("days").textContent=numberText(result?.days.length||0);
    $("heads").textContent=numberText(result?.total.count||0);
    $("units").textContent=unitsText(result?.total);
    $("dailyRows").replaceChildren();$("periodRows").replaceChildren();
    const empty=!result?.total.count;
    $("emptyStats").hidden=!empty;$("statsTables").hidden=empty;
    $("workersCsv").disabled=empty;
    $("allText").disabled=!book.pages.some(hasText);
    if(!result)return;
    const notices=[];
    if(pending)notices.push("확인 대기 행은 반영 후 집계됩니다.");
    if(result.duplicates)notices.push("같은 날짜의 동일 기록 "+result.duplicates+"행은 중복 집계에서 제외했습니다.");
    if(result.total.missingUnits)notices.push("공수가 빈 작업자 "+result.total.missingUnits+"명은 인원에만 포함했습니다.");
    if(book.pages.some(editPending))notices.push("편집 중인 값은 ‘반영’을 누른 뒤 적용됩니다.");
    $("statsMessage").textContent=notices.join(" ");
    for(const day of result.days){
      for(const t of day.teams)addStat("dailyRows",[day.date,"팀"+t.number,t.team],t);
      addStat("dailyRows",[day.date,"소계",""],day.total,"subtotal");
    }
    for(const t of result.teams)addStat("periodRows",["팀"+t.number,t.team],t);
    if(!empty)addStat("periodRows",["전체 합계",""],result.total,"total");
    $("unitsHelp").textContent="팀 번호별로 합산합니다. 미분류는 등급이 비어 있는 인원이며, 공수가 전부 비어 있으면 ‘—’로 표시합니다.";
  }
  function unitsText(t){return !t||t.count===t.missingUnits?"—":t.units.toLocaleString("ko-KR",{maximumFractionDigits:10});}
  function addStat(id,labels,t,css){
    const tr=newElement("tr",undefined,css);
    labels.forEach(s=>tr.append(newElement("td",s,"left")));
    for(const n of [t.count,t.helper,t.semi,t.skilled,t.unknown])tr.append(newElement("td",numberText(n)));
    tr.append(newElement("td",unitsText(t)));$(id).append(tr);
  }
  $("allDates").onclick=()=>{$("startDate").value="";$("endDate").value="";refreshNumbers();};
  $("startDate").onchange=$("endDate").onchange=refreshNumbers;

  function visiblePages(){return $("onlyIssues").checked?book.pages.filter(activeIssues):book.pages;}
  function selectPage(id){
    book.selected=id;showAll();
  }
  function buttons(){
    const pages=book.pages,processable=pages.filter(p=>!p.skip);
    const pending=processable.filter(p=>p.status==="waiting").length;
    const failed=processable.filter(p=>p.status==="failed").length;
    const done=processable.filter(p=>p.status==="done").length;
    const review=pages.filter(activeIssues).length;
    const busy=running||loading;
    for(const id of ["pick","files","demo","reset","provider","clearKey","endpoint","probeURL","model","baseNo","baseName"])$(id).disabled=busy||inDemo();
    syncKeyControls();
    $("exitDemo").disabled=busy;$("tryLocal").disabled=busy;
    $("manual").disabled=busy;$("reread").disabled=busy;
    $("progress").hidden=!pages.length;
    $("demo").hidden=inDemo();$("demoBox").hidden=!inDemo();
    $("reset").disabled=busy||inDemo()||!pages.length;
    $("start").disabled=busy||!pending||inDemo();
    $("start").textContent=pending?"대기 "+pending+"쪽 인식 시작":"인식 시작";
    $("stop").hidden=!running;$("stop").disabled=!!controller?.signal.aborted;
    $("retry").hidden=!failed||running;$("retry").disabled=busy;
    $("retry").textContent="실패 "+failed+"쪽 재시도";
    $("jump").hidden=!review;$("jump").textContent="확인 필요 "+review+"쪽 보기";
    $("progress").max=processable.length||1;$("progress").value=done+failed;
    $("progressText").textContent=pages.length?
      book.fileIds.size+"개 파일 · 전체 "+pages.length+"쪽 · 인식 완료 "+done+"쪽 · 확인 필요 "+review+"쪽"+(failed?" · 인식 실패 "+failed+"쪽":"")+(pages.length!==processable.length?" · 제외 "+(pages.length-processable.length)+"쪽":"")
      :"PDF를 추가해 주세요.";
    $("queue").hidden=!pages.length;$("queueSummary").textContent="파일별 진행 상황 · "+pages.length+"쪽";
    $("queueList").replaceChildren();
    for(const p of pages){
      const btn=newElement("button",undefined,p.id===book.selected?"activeRow":"");
      btn.append(newElement("span",p.source+(p.data?.date?" · "+p.data.date:"")));
      btn.append(newElement("b",statusText(p),activeIssues(p)||p.status==="failed"?"danger":""));
      btn.onclick=()=>{$("onlyIssues").checked=false;selectPage(p.id);};
      $("queueList").append(btn);
    }
  }
  function scale(factor){
    zoomLevel=Math.max(0.6,Math.min(4,Math.round(factor*100)/100));
    $("zoom").textContent=Math.round(zoomLevel*100)+"%";
    if(currentCanvas)currentCanvas.style.width=Math.round(zoomLevel*100)+"%";
  }
  $("fit").onclick=()=>scale(1);$("less").onclick=()=>scale(zoomLevel-0.25);$("more").onclick=()=>scale(zoomLevel+0.25);
  let imageID="";
  async function preview(p){
    if(p?.id===imageID&&p)return;
    imageID=p?.id||"";const token=++previewVersion;
    $("viewer").replaceChildren();currentCanvas=null;scale(1);$("viewStatus").textContent="";
    if(!p)return;
    $("viewStatus").textContent="원본을 여는 중입니다.";
    let handle;
    try{
      handle=await PdfEngine.open(p.file);
      if(token!==previewVersion)return;
      const canvas=await handle.render(p.index,2000);
      if(token!==previewVersion)return;
      currentCanvas=canvas;canvas.setAttribute("aria-label",p.source);
      $("viewer").replaceChildren(canvas);$("viewStatus").textContent=p.source;
      $("viewer").scrollTop=0;$("viewer").scrollLeft=0;
    }catch(error){if(token===previewVersion){imageID="";$("viewStatus").textContent="원본 표시 실패 · "+error.message;}}
    finally{if(handle)await handle.close().catch(()=>{});}
  }
  function navigate(amount){
    const shown=visiblePages(),index=shown.findIndex(p=>p.id===book.selected);
    if(shown[index+amount])selectPage(shown[index+amount].id);
  }
  $("prev").onclick=()=>navigate(-1);$("next").onclick=()=>navigate(1);
  $("pageSelect").onchange=()=>selectPage($("pageSelect").value);
  $("onlyIssues").onchange=()=>showAll();
  $("jump").onclick=()=>{$("onlyIssues").checked=true;selectPage(book.pages.find(activeIssues)?.id||"");$("review").scrollIntoView({block:"start"});};
  $("wide").onclick=()=>{
    const compact=$("review").classList.toggle("compact");$("wide").textContent=compact?"원본 함께 보기":"표 넓게 보기";
  };
  function showAll(){
    refreshNumbers();
    const shown=visiblePages();
    const page=shown.find(p=>p.id===book.selected)||shown[0];
    book.selected=page?.id||"";buttons();
    $("review").hidden=!book.pages.length;
    $("pageSelect").replaceChildren();
    for(const p of shown)option($("pageSelect"),p.id,p.source+" · "+statusText(p));
    $("pageSelect").value=book.selected;$("pageSelect").disabled=!page;
    const index=shown.indexOf(page);
    $("prev").disabled=index<=0;$("next").disabled=!page||index>=shown.length-1;
    $("pane").hidden=!page;$("allClear").hidden=!!page;
    $("reviewRows").replaceChildren();$("rowMessage").textContent="";
    lineMessage("");preview(page);
    if(!page)return;
    $("textView").textContent=page.data?.text||"인식한 원문이 없습니다.";
    $("textOne").disabled=!hasText(page);
    $("skipPage").disabled=page.status==="running"||running;
    $("manual").hidden=!!page.data||page.skip||inDemo()||running;
    $("reread").hidden=!page.data||page.skip||inDemo()||running;
    $("applyHeader").classList.toggle("primary",!!headerIssues(page).length);
    $("skipPage").textContent=page.skip?"이 쪽 복원":"이 쪽 제외";
    $("formArea").hidden=page.status!=="done"||page.skip;
    $("stageNote").textContent=page.skip?"이 쪽은 집계에서 제외했습니다.":page.error||({
      waiting:"인식 시작을 누르거나 원본을 보면서 직접 입력할 수 있습니다.",running:"이 쪽의 손글씨를 읽고 있습니다.",done:""
    }[page.status]||"");
    if($("formArea").hidden)return;
    drawForm(page);
  }
  function drawForm(page){
    const data=page.data,header=page.headerEdit||data,errors=headerIssues(page);
    $("sheetDate").value=header.date;$("sheetName").value=header.team;$("sheetNo").value=String(header.number||"");
    $("sheetDate").className=errors.includes("date")?"unclear":"";
    $("sheetName").className=errors.includes("team")?"unclear":"";
    $("sheetNo").className=(!header.number)?"unclear":"";
    const notes=[];
    if(errors.length)notes.push("작업일 또는 팀 확인 후 이 쪽을 반영해 주세요. "+data.reason);
    if(data.emptyReview)notes.push("작업자 행을 찾지 못했습니다. 원본을 보고 행을 추가하거나 이 쪽을 제외해 주세요.");
    const conflicts=book.conflicts.filter(c=>c.pageIds.includes(page.id));
    for(const c of conflicts)notes.push(c.message+" 같은 사람의 다른 기록은 한 행으로 정리한 후 나머지 행을 제외하세요.");
    const allRows=$("onlyIssues").checked&&!errors.length&&!data.emptyReview;
    data.workers.forEach((row,i)=>{
      const marked=rowIssues(row);
      if(allRows&&!hasIssue(page,row)&&!row.draft)return;
      if(!row.skip && marked.length&&(!data.local||row.reason!=="이름·등급·공수 대조"))notes.push((i+1)+"행 · "+marked.map(k=>fields[k]).join(", ")+" 확인 "+(row.reason||""));
      drawWorker(page,row,i,marked,collision(page,row));
    });
    $("rowMessage").textContent=notes.join("\n");
    if(!errors.length && data.defaultTeam)$("stageNote").textContent="원문에 팀 이름이 없어 기본 팀을 적용했습니다.";
    if(data.local&&errors.length)$("stageNote").textContent="날짜·팀 반영 후 각 행의 ‘확인’을 누르세요.";
    if(errors.length)$("sheetDate").title="원본의 작업일을 확인해 주세요.";
    if(editPending(page))lineMessage("편집한 값은 반영 버튼으로 저장하세요.");
  }
  function drawWorker(page,row,index,marked,conflict){
    const tr=newElement("tr",undefined,row.skip?"muted":marked.length||conflict?"flagged":"");
    tr.append(newElement("td",String(index+1)));
    const inputs={};
    for(const key of keys){
      const td=newElement("td");
      const input=newElement(key==="grade"?"select":["zone","task"].includes(key)?"textarea":"input");
      if(key==="grade"){
        for(const g of grades)option(input,g,g||"미기재");
        if(row.grade&&!grades.includes(row.grade))option(input,row.grade,row.grade);
      }
      if(key==="units")input.inputMode="decimal";
      if(key==="task"||key==="zone")input.rows=2;
      input.value=(row.draft||row)[key]||"";input.disabled=!!row.skip;
      input.setAttribute("aria-label",(index+1)+"행 "+fields[key]);
      if(marked.includes(key)||key==="worker"&&conflict)input.className="unclear";
      inputs[key]=input;td.append(input);tr.append(td);
    }
    const td=newElement("td"),apply=newElement("button",row.draft?"반영":marked.length?"확인":"반영");
    apply.disabled=!!row.skip;apply.hidden=!!row.skip;
    if(marked.length||row.draft)apply.className="primary";
    function change(){
      row.draft=Object.fromEntries(keys.map(key=>[key,inputs[key].value]));
      apply.className="primary";apply.textContent="반영";lineMessage((index+1)+"행을 편집했습니다. ‘반영’을 눌러 집계를 갱신하세요.");
    }
    for(const input of Object.values(inputs))input.oninput=change;
    inputs.worker.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing&&e.keyCode!==229){e.preventDefault();apply.click();}};
    apply.onclick=()=>{
      const next=Object.fromEntries(keys.map(k=>[k,inputs[k].value.trim()]));
      next.grade=normalize(next.grade);next.units=next.units.normalize("NFKC");
      const missing=rowIssues({...next,uncertain:[]});
      if(missing.length){lineMessage("다음 값을 원본과 대조해 수정해 주세요. "+missing.map(k=>fields[k]).join(", "));inputs[missing[0]].focus();return;}
      Object.assign(row,next,{uncertain:[],reason:"",draft:null});page.data.emptyReview=false;
      showAll();lineMessage((index+1)+"행을 반영했습니다.");
    };
    const skip=newElement("button",row.skip?"복원":"제외","quiet");
    skip.onclick=()=>{row.skip=!row.skip;showAll();};
    td.append(apply,skip);tr.append(td);$("reviewRows").append(tr);
  }
  $("skipPage").onclick=()=>{const p=selected();if(!p||running||p.status==="running")return;p.skip=!p.skip;showAll();};
  function getHeader(){return {date:$("sheetDate").value,team:$("sheetName").value.trim(),number:Number($("sheetNo").value)};}
  for(const field of ["sheetNo","sheetName","sheetDate"])$(field).oninput=()=>{
    const page=selected();if(page){page.headerEdit=getHeader();lineMessage("변경한 작업일과 팀은 ‘날짜·팀 반영’을 눌러 저장하세요.");}
  };
  $("applyHeader").onclick=()=>{
    const p=selected();if(!p?.data)return;
    const header=getHeader();
    if(!LogLedger.validDate(header.date)||!header.number||invalidChars.test(header.team))return lineMessage("유효한 작업일과 팀 번호, 팀 이름을 확인해 주세요.");
    Object.assign(p.data,header,{uncertain:[],reason:"",defaultTeam:false});p.headerEdit=null;showAll();
  };
  $("addRow").onclick=()=>{
    const p=selected();if(!p?.data)return;
    p.data.workers.push({...Object.fromEntries(keys.map(k=>[k,""])),uncertain:["worker"],reason:"직접 입력"});
    p.data.emptyReview=false;showAll();
  };
  function sourcePage(file,digest,index){
    return {id:"p"+(++book.sequence),file,digest,index,source:file.name+" · "+index+"쪽",status:"waiting",skip:false,data:null,error:""};
  }
  async function signature(file){
    const hash=await crypto.subtle.digest("SHA-256",await file.arrayBuffer());
    return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,"0")).join("");
  }
  async function addFiles(list){
    if(!list.length||running||loading||inDemo())return;
    const rejected=[];let duplicated=0,added=0;
    loading=true;buttons();$("loadWarning").textContent="";$("onlyIssues").checked=false;
    try {
      for(const [i,file] of list.entries()){
        let handle;
        info("PDF 여는 중 · "+(i+1)+" / "+list.length+" · "+file.name);
        try{
          if(!/\.pdf$/i.test(file.name)&&file.type!=="application/pdf")throw Error("PDF 파일을 선택해 주세요.");
          const digest=await signature(file);
          if(book.fileIds.has(digest)){duplicated++;continue;}
          handle=await PdfEngine.open(file);
          if(!handle.pages)throw Error("읽을 쪽이 없습니다.");
          for(let n=1;n<=handle.pages;n++)book.pages.push(sourcePage(file,digest,n));
          book.fileIds.add(digest);added+=handle.pages;
        }catch(error){rejected.push(file.name+" · "+error.message);}
        finally{if(handle)await handle.close().catch(()=>{});}
      }
    }finally{
      loading=false;
      $("loadWarning").textContent=rejected.join(" / ");
      info(added+"쪽을 추가했습니다."+(duplicated?" 같은 PDF "+duplicated+"개는 건너뛰었습니다.":""));
      showAll();
    }
  }
  $("pick").onclick=()=>$("files").click();
  $("files").onchange=()=>{
    const files=Array.from($("files").files);$("files").value="";return addFiles(files);
  };
  for(const event of ["dragover","dragleave","drop"]){
    $("drop").addEventListener(event,e=>{
      e.preventDefault();$("drop").classList.toggle("over",event==="dragover");
      if(event==="drop")addFiles(Array.from(e.dataTransfer.files));
    });
  }
  function teamFor(name,base){
    const target=normalize(name);
    if(!target)return base.number;
    const explicit=target.match(/^(?:팀(\d+)|(\d+)팀)(?:\(.*\))?$/);
    if(explicit){
      const number=Number(explicit[1]||explicit[2]);
      return number>0&&number<=30?number:0;
    }
    const occupied=new Set();
    for(const page of book.pages){
      if(!page.data||page.skip)continue;
      if(normalize(page.data.team)===target)return page.data.number;
      occupied.add(page.data.number);
    }
    if(target===normalize(base.team))return base.number;
    if(base.team)occupied.add(base.number);
    if(!occupied.has(base.number))return base.number;
    for(let i=1;i<=30;i++)if(!occupied.has(i))return i;
    return 0;
  }
  function acceptRecognition(page,source,base){
    const data=source;
    data.defaultTeam=!data.team;
    data.number=teamFor(data.team,base);
    if(!data.team)data.team=base.team;
    const prior=book.pages.find(p=>!p.skip && p.data && p.data.number===data.number && normalize(p.data.team)!==normalize(data.team));
    if(prior || data.number===0){
      if(!data.uncertain.includes("team"))data.uncertain.push("team");
      const note=prior ? "팀 번호가 같은 다른 일보와 팀 이름이 다릅니다. 번호를 확인하세요." : "팀 번호를 1~30 중에서 선택하세요.";
      data.reason=[data.reason,note].filter(Boolean).join(" ");
    }
    data.emptyReview=!data.workers.length;
    const text=normalize(data.text);
    for(const row of data.workers){
      row.grade=normalize(row.grade);row.units=row.units.normalize("NFKC");
      if(row.worker && text && !text.includes(normalize(row.worker))&&!row.uncertain.includes("worker")){
        row.uncertain.push("worker");row.reason="인식한 원문에서 같은 이름을 찾지 못했습니다.";
      }
    }
    page.status="done";page.error="";page.data=data;
  }
  function batchRefresh(){
    if(document.activeElement && $("formArea").contains?.(document.activeElement)){
      refreshNumbers();buttons();
    }else showAll();
  }
  async function processBatch(phase){
    const trial=phase==="example",single=phase==="single";
    if(running||loading||inDemo()!==trial)return;
    const provider=trial?"local":$("provider").value;
    const local=provider==="local";
    const key=local?"":$("key").value.trim(),model=local?"":($("model").value.trim()||LogAI.defaults[provider]),endpoint=$("endpoint").value.trim();
    const queue=trial?book.pages:single?[selected()].filter(p=>p&&!p.skip&&p.data):book.pages.filter(p=>p.status===phase&&!p.skip);
    if(!queue.length||!authorize(queue,provider,key,model,endpoint,single))return;
    if(trial){$("demoNote").textContent="예시 PDF 2쪽을 이 기기에서 직접 읽습니다. 날짜와 팀을 반영한 다음 각 행을 확인하세요.";$("tryLocal").hidden=true;resetViews();}
    const base=trial?{number:1,team:"가온배관팀"}:{number:Number($("baseNo").value)||1,team:$("baseName").value.trim()};
    running=true;controller=new AbortController();
    const signal=controller.signal;
    let handle=null,digest="",pause="",completed=0;
    $("onlyIssues").checked=false;
    buttons();
    try{
      for(const [i,page] of queue.entries()){
        if(signal.aborted)break;
        if(page.skip)continue;
        const previous=page.status;page.status="running";page.error="";
        info("손글씨 인식 중 · "+(i+1)+" / "+queue.length+" · "+page.source);
        batchRefresh();
        try {
          if(digest!==page.digest||!handle){
            if(handle)await handle.close().catch(()=>{});
            handle=null;digest=page.digest;
            handle=await PdfEngine.open(page.file);
          }
          if(signal.aborted)throw new DOMException("중지","AbortError");
          const canvas=await handle.render(page.index,2500);
          if(signal.aborted)throw new DOMException("중지","AbortError");
          let result;
          try {
            if(local){
              result=await LocalOCR.recognize({canvas,signal,progress:text=>info((i+1)+" / "+queue.length+"쪽 · "+text)});
            }else{
              const image=canvas.toDataURL("image/jpeg",0.94);
              result=await LogAI.recognize({image,key,model,provider,endpoint,signal});
            }
          } finally {canvas.width=canvas.height=1;}
          if(signal.aborted)throw new DOMException("중지","AbortError");
          page.headerEdit=null;acceptRecognition(page,result,base);completed++;
        }catch(error){
          if(signal.aborted||error.name==="AbortError"){page.status=previous;break;}
          if(previous==="done"){page.status=previous;pause=(error.message||"인식 실패")+" 기존 결과를 유지했습니다.";break;}
          page.status="failed";page.error=error.message||"이 쪽을 읽지 못했습니다.";
          if(local||[400,401,402,403,404,422,429].includes(error.status)||error.status===0&&/연결/.test(page.error)){
            pause=page.error;break;
          }
        }
        batchRefresh();
      }
    }catch(error){
      pause=error.message||"인식을 계속할 수 없습니다.";
      for(const p of queue)if(p.status==="running")p.status="waiting";
    }finally{
      if(handle)await handle.close().catch(()=>{});
      running=false;controller=null;refreshNumbers();
      const check=book.pages.find(activeIssues);
      if(!single && !book.pages.some(editPending) && check){
        book.selected=check.id;$("onlyIssues").checked=true;
      }
      const firstFailed=book.pages.find(p=>p.status==="failed"&&!p.skip);
      if(!single&&!check&&firstFailed&&!book.pages.some(editPending))book.selected=firstFailed.id;
      showAll();
      const note=signal.aborted?"인식을 중지했습니다.":pause||"인식을 마쳤습니다.";
      info(note+" 이번에 "+completed+"쪽을 읽었습니다."+(firstFailed&&!pause?" 실패한 쪽은 따로 재시도할 수 있습니다.":""));
    }
  }
  $("start").onclick=()=>processBatch("waiting");
  $("retry").onclick=()=>processBatch("failed");
  $("stop").onclick=()=>{controller?.abort();$("stop").disabled=true;info("인식을 중지하는 중입니다.");};
  function resetViews(){
    imageID="";$("onlyIssues").checked=false;$("startDate").value="";$("endDate").value="";
    $("loadWarning").textContent="";$("review").classList.remove("compact");$("wide").textContent="표 넓게 보기";
  }
  let priorView=null;
  $("demo").onclick=async()=>{
    if(loading||running||inDemo())return;
    $("tryLocal").hidden=false;$("demoNote").textContent="가상 일보와 미리 준비한 결과입니다. 2쪽의 ‘이수□’를 원본과 대조해 보세요.";
    priorView={only:$("onlyIssues").checked,start:$("startDate").value,end:$("endDate").value,warning:$("loadWarning").textContent};
    const example=JSON.parse($("demoData").textContent);
    const bytes=Uint8Array.from(atob($("demoPdf").textContent.trim()),c=>c.charCodeAt(0));
    const file=new File([bytes],"예시_작업일보.pdf",{type:"application/pdf"});
    resetViews();book=state();book.fileIds.add("demo");
    example.forEach((data,i)=>{
      const p=sourcePage(file,"demo",i+1);book.pages.push(p);
      acceptRecognition(p,data,{number:1,team:"가온배관팀"});
    });
    $("onlyIssues").checked=true;
    showAll();info("예시 체험 중 · 이름 한 글자를 확인해 주세요.");
  };
  $("exitDemo").onclick=()=>{
    if(!inDemo()||running)return;
    resetViews();book=work;$("onlyIssues").checked=priorView.only;
    $("startDate").value=priorView.start;$("endDate").value=priorView.end;$("loadWarning").textContent=priorView.warning;
    showAll();info("내 작업으로 돌아왔습니다.");
  };
  $("reset").onclick=()=>{
    if(loading||running||inDemo()||!work.pages.length)return;
    if(!window.confirm("열린 작업일보와 인식 결과, 입력한 API 키를 모두 지울까요? 필요한 결과는 먼저 저장하세요."))return;
    clearApiKey();Object.assign(work,state());resetViews();info("목록과 API 키를 지웠습니다.");showAll();
  };
  window.addEventListener("beforeunload",event=>{
    if(running||work.pages.some(p=>p.status==="done")){
      event.preventDefault();event.returnValue="";
    }
  });
  showAll();
})();

