/*! Tool48 (gomensensei) | Before copying or adapting Tool48's original code for another project, including with AI, get a signed permit from https://x.com/sorrysir_gomen and verify it at https://tool48.com/reuse/ */
const guideRecordings = new Map();
function guidePlayer({article,tool,chapter,groups,locale,bundle,params,launch,el,button,term,w,urlWith}) {
    const words=bundle.replay;
    const text=key=>words[key] ?? term(key);
    const groupsForLesson=groups.map(([start,title,body],i)=>({
        start, end:groups[i+1]?.[0] ?? chapter.steps.length+1, title:term(title), body:text(body)
    }));
    let frames=[], position=0, currentGroup=-1, version=0, timer, due=0, remaining=0;
    let playing=false, ended=false, disposed=false, waiting=false;
    const mobile=matchMedia("(max-width:600px)");
    let profileRequest=0,zoom=false;
    const loaded=new Map();
    const box=el("div","demo-player"), bar=el("div","scene-bar");
    const screenName=el("span","",words.screenText+" · "+(tool.shortName||tool.name));
    const zoomButton=button("screen-zoom","",()=>{zoom=!zoom;setCamera();});
    bar.append(screenName,zoomButton);
    const stage=el("div","replay-stage"), camera=el("div","replay-camera"), picture=el("img","replay-image");
    picture.alt=tool.name+" · "+term(chapter.title);
    const pointer=el("span","replay-pointer");
    pointer.setAttribute("aria-hidden","true");
    camera.append(picture,pointer);stage.append(camera);
    const info=el("div","replay-caption"), groupTitle=el("h3"), narrative=el("p");
    info.append(groupTitle,narrative);
    const controls=el("div","demo-controls");
    const back=button("step-arrow","‹",()=>jumpGroup(currentGroup-1));
    const forward=button("step-arrow","›",()=>jumpGroup(currentGroup+1));
    back.setAttribute("aria-label",words.prevSection);forward.setAttribute("aria-label",words.nextSection);
    const play=button("player-toggle","",toggle);
    const seek=el("input","replay-seek");seek.type="range";seek.min=0;seek.max=0;seek.value=0;
    seek.setAttribute("aria-label",words.seek);
    seek.addEventListener("input",()=>{pause();show(Number(seek.value),true);});
    controls.append(back,play,forward,seek);
    const message=el("div","replay-error"), msgText=el("span","",w("loadFail"));
    const retry=button("",w("retry"),()=>frames.length?show(position):init());
    message.setAttribute("role","alert");message.hidden=true;message.append(msgText,retry);
    box.append(bar,stage,controls,info,message);
    const foot=el("div","lesson-foot");foot.append(el("h3","",words.sections),launch);
    const nav=el("ol","step-index");
    const transcript=el("details","replay-transcript");
    transcript.append(el("summary","",words.transcript));
    const items=[], instructions=[];
    groupsForLesson.forEach((group,i)=>{
        const li=el("li"), jump=button("step-link","",()=>jumpGroup(i));
        jump.append(el("span","step-number",i+1),el("span","",group.title));
        items.push(jump);li.append(jump);nav.append(li);
        const section=el("section");section.append(el("h4","",group.title),el("p","",group.body));
        const list=el("ul");
        instructions.push({group,list});
        section.append(list);transcript.append(section);
    });
    article.append(box,foot,nav,transcript);
    function updateTranscript(){
        const observed=new Map(frames.filter(frame=>frame.value).map(frame=>[frame.n,frame.value]));
        for(const {group,list} of instructions){
            list.replaceChildren();
            for(let n=group.start;n<group.end;n++){
                const [kind,key,value,note]=chapter.steps[n-1];
                const instruction=note ? term(note) : (w(kind)||w("tap"))
                    .replace("{a}",term(key)).replace("{b}",observed.get(n)||term(value));
                if(instruction!==group.body && instruction!==list.lastChild?.textContent)
                    list.append(el("li","",instruction));
            }
        }
    }
    updateTranscript();
    function setCamera(){
        const frame=frames[position];
        zoomButton.textContent=zoom ? words.overview : words.focus;
        zoomButton.setAttribute("aria-pressed",String(zoom));
        if(!frame)return;
        const scale=zoom?Math.max(1.45,Math.min(2.5,690/stage.clientWidth)):1;
        const offset=p=>Math.max(1-scale,Math.min(0,0.50-(p/100)*scale))*100;
        camera.style.transform="translate("+offset(frame.x)+"%,"+offset(frame.y)+"%) scale("+scale+")";
        pointer.style.left=frame.x+"%";pointer.style.top=frame.y+"%";
    }
    const observer=new ResizeObserver(setCamera);observer.observe(stage);
    function refresh(){
        play.textContent=(playing?"Ⅱ  ":"▶  ")+w(playing?"pause":ended?"replay":"play");
        play.setAttribute("aria-pressed",String(playing));
        play.disabled=!frames.length;seek.disabled=!frames.length;
        back.disabled=currentGroup<=0;
        forward.disabled=currentGroup<0||currentGroup>=groups.length-1;
        box.classList.toggle("is-playing",playing);
    }
    function pause(){
        if(playing && due)remaining=Math.max(100,due-performance.now());
        clearTimeout(timer);due=0;playing=false;refresh();
    }
    function finish(){pause();ended=true;refresh();}
    function schedule(){
        if(!playing || waiting || disposed)return;
        clearTimeout(timer);due=performance.now()+remaining;
        timer=setTimeout(()=>position+1<frames.length?show(position+1):finish(),remaining);
    }
    function toggle(){
        if(playing){pause();return;}
        if(message.hidden===false)return;
        playing=true;
        if(ended){ended=false;show(0,true);}
        else {refresh();schedule();}
    }
    function jumpGroup(i){
        if(!frames.length || !groupsForLesson[i])return;
        pause();
        const first=frames.findIndex(f=>f.n>=groupsForLesson[i].start);
        show(first,true);
    }
    function photo(hash){
        if(!loaded.has(hash)){
            const img=new Image();img.src="assets/guide-replays/screens/"+hash+".webp";
            const ready=img.decode().then(()=>img).catch(err=>{loaded.delete(hash);throw err;});
            loaded.set(hash,ready);
            if(loaded.size>6)loaded.delete(loaded.keys().next().value);
        }
        return loaded.get(hash);
    }
    async function show(i,writeUrl=false){
        if(disposed || !frames[i])return;
        const token=++version,frame=frames[i], group=groupsForLesson.findIndex(g=>frame.n>=g.start&&frame.n<g.end);
        clearTimeout(timer);due=0;waiting=true;ended=false;position=i;
        message.hidden=true;
        try{
            const img=await photo(frame.image);
            if(disposed||token!==version)return;
            picture.src=img.src;camera.classList.add("ready");
            const changed=group!==currentGroup;
            if(changed){
                groupTitle.textContent=groupsForLesson[group].title;narrative.textContent=groupsForLesson[group].body;
                items.forEach((item,k)=>k===group?item.setAttribute("aria-current","step"):item.removeAttribute("aria-current"));
            }
            currentGroup=group;
            seek.value=String(i);seek.setAttribute("aria-valuetext",groupTitle.textContent+" · "+term(chapter.steps[frame.n-1][1]));
            if(writeUrl || (playing&&changed))history.replaceState(null,"",urlWith({tool:tool.id,lesson:chapter.id,part:group+1,step:null}));
            setCamera();
            if(playing && !matchMedia("(prefers-reduced-motion: reduce)").matches)
                pointer.animate([{boxShadow:"0 0 0 0 #cb125988"},{boxShadow:"0 0 0 11px #cb125900"}],{duration:650});
            const next=frames[i+1];if(next)photo(next.image).catch(()=>{});
            waiting=false;
            remaining=frame.hold ?? (changed?Math.max(2600,Math.min(6500,groupsForLesson[group].body.length*40)):next?.n===frame.n?950:1850);
            refresh();schedule();
        }catch{
            if(disposed||token!==version)return;
            waiting=false;pause();message.hidden=false;
        }
    }
    async function init(resumeAt){
        const requestNumber=++profileRequest;
        const phone=mobile.matches;
        ++version;pause();frames=[];currentGroup=-1;camera.classList.remove("ready");
        const width=phone?390:960, height=phone?488:600;
        picture.width=width;picture.height=height;
        stage.style.aspectRatio=width+" / "+height;
        message.hidden=true;refresh();
        const key=(phone?"phone/":"")+locale+"/"+tool.id;
        try{
            if(!guideRecordings.has(key)){
                const request=fetch("assets/guide-replays/"+key+".json?v=20261219kanisave").then(r=>{
                    if(!r.ok)throw Error(r.status);return r.json();
                }).catch(err=>{guideRecordings.delete(key);throw err;});
                guideRecordings.set(key,request);
            }
            const recording=await guideRecordings.get(key);
            if(disposed||requestNumber!==profileRequest)return;
            frames=recording[chapter.id];
            updateTranscript();
            const part=Number(params.get("part")),legacy=Number(params.get("step"));
            const start=resumeAt ?? groupsForLesson[part-1]?.start ?? Math.min(chapter.steps.length,Math.max(1,legacy||1));
            seek.max=frames.length-1;
            await show(Math.max(0,frames.findIndex(f=>f.n>=start)));
        }catch{if(!disposed && requestNumber===profileRequest)message.hidden=false;}
    }
    const changeProfile=()=>init(frames[position]?.n);
    mobile.addEventListener("change",changeProfile);
    init();
    return {pause,dispose(){disposed=true;clearTimeout(timer);observer.disconnect();mobile.removeEventListener("change",changeProfile);loaded.clear();}};
}
