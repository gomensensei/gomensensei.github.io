/*! Tool48 (gomensensei) | Before copying or adapting Tool48's original code for another project, including with AI, get a signed permit from https://x.com/sorrysir_gomen and verify it at https://tool48.com/reuse/ */
(() => {
    const root = document.getElementById("book");
    const page = document.documentElement.dataset.page;
    const failure = document.querySelector(".book-error");
    const retry = document.getElementById("bookRetry");
    const cache = new Map();
    let context, bundle, loadNumber = 0;
    let tool, chapters, chapter, player;

    function el(tag, cls = "", text) {
        const node = document.createElement(tag);
        node.className = cls;
        if (text !== undefined) node.textContent = text;
        return node;
    }
    const w = key => bundle.words[key];
    function term(key) {
        if (key.startsWith("=")) return key.slice(1);
        return key.startsWith("~") ? w(key.slice(1)) : bundle.labels[tool.id][key];
    }
    function button(cls, text, onClick) {
        const btn = el("button",cls,text);
        btn.type = "button";
        btn.addEventListener("click",onClick);
        return btn;
    }
    function chooser(title, options, value, onChange) {
        const wrap = el("label","book-select");
        const select = el("select");
        for (const [key, label] of options) select.add(new Option(label,key));
        select.value = value;
        select.addEventListener("change",()=>onChange(select.value));
        wrap.append(el("span","",title),select);
        return wrap;
    }
    function urlWith(values) {
        const url = new URL(location.href);
        for (const [k,v] of Object.entries(values)) {
            if (v) url.searchParams.set(k,v);
            else url.searchParams.delete(k);
        }
        return url;
    }
    function link(cls, title, url) {
        const a = el("a",cls,title);
        a.href = url;
        return a;
    }
    async function load(detail) {
        context = detail;
        const token = ++loadNumber;
        player?.dispose();
        player = null;
        failure.hidden = true;
        root.setAttribute("aria-busy","true");
        try {
            let data = cache.get(detail.lang);
            if (!data) {
                const res = await fetch("assets/data/handbook/" + detail.lang + ".json?v=20270101-sync");
                if (!res.ok) throw new Error(String(res.status));
                data = await res.json();
                cache.set(detail.lang,data);
            }
            if (token !== loadNumber) return;
            bundle = data;
            render();
        } catch {
            if (token !== loadNumber) return;
            root.replaceChildren();
            failure.hidden = false;
        } finally {
            if (token === loadNumber) root.removeAttribute("aria-busy");
        }
    }
    function render() {
        player?.dispose();
        player = null;
        root.replaceChildren();
        if (page === "guide") renderGuide();
        else renderDiary();
    }
    function renderGuide() {
        const params = new URL(location.href).searchParams;
        tool = context.tools.find(t => t.id === params.get("tool")) || context.tools[0];
        chapters = guideLessons[tool.id];
        chapter = chapters.find(c => c.id === params.get("lesson")) || chapters[0];
        const layout = el("div","guide-layout");
        const aside = el("aside","book-index");
        aside.append(chooser(w("tool"),context.tools.map(t=>[t.id,t.shortName || t.name]),tool.id,id=>{
            history.pushState(null,"",urlWith({tool:id,lesson:null,step:null,part:null}));
            render();
            root.querySelector(".book-select select").focus({preventScroll:true});
        }));
        const nav = el("nav","lesson-links");
        nav.setAttribute("aria-label",w("lesson"));
        const lessonTitle = c => term(c.title).replace(/^--\s*|\s*--$/g, "");
        chapters.forEach(c => {
            const a = link("lesson-link",lessonTitle(c),urlWith({tool:tool.id,lesson:c.id,step:null,part:null}));
            if (c === chapter) a.setAttribute("aria-current","page");
            a.addEventListener("click",ev=>{
                if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return;
                ev.preventDefault();
                history.pushState(null,"",a.href);
                render();
                const heading=root.querySelector(".lesson-heading");
                heading.focus({preventScroll:true});
                if (matchMedia("(max-width: 720px)").matches) heading.scrollIntoView({block:"start",behavior:"instant"});
            });
            nav.append(a);
        });
        aside.append(el("h2","index-title",w("lesson")),nav);
        const article = el("article","lesson-sheet");
        const head = el("div","lesson-top");
        const heading = el("h2","lesson-heading",lessonTitle(chapter));
        heading.tabIndex = -1;
        head.append(el("p","tool-name",tool.name),heading);
        const groups = guideSections[tool.id][chapter.id];
        if (!groups.some(g => g[2] === chapter.intro)) head.append(el("p","lesson-intro",term(chapter.intro)));
        const launch = link("open-tool",w("open") + " ↗",tool.url);
        const art = {penlight:"light",garapon:"garapon",seat:"seat",ticket:"ticket",mbti:"data"};
        if (art[tool.id]) {
            const icon = el("img","lesson-icon");
            icon.alt = "";
            icon.src = "assets/img/stage-" + art[tool.id] + ".svg";
            head.prepend(icon);
        }
        article.append(head);
        layout.append(aside,article);
        root.append(layout);
        player = guidePlayer({article,tool,chapter,groups,locale:context.lang,bundle,params,launch,
            el,button,term,w,urlWith});
    }
    function renderDiary() {
        const url=new URL(location.href);
        const topics=[["hub",w("hub")],...context.tools.map(t=>[t.id,t.shortName || t.name])];
        const names=new Map(topics);
        const entries=[...bundle.entries].sort((a,b)=>b.date.localeCompare(a.date));
        const dates=new Intl.DateTimeFormat(context.lang,{year:"numeric",month:"short",day:"numeric",timeZone:"UTC"});
        const monthName=new Intl.DateTimeFormat(context.lang,{year:"numeric",month:"long",timeZone:"UTC"});
        const months=[...new Set(entries.map(e=>e.date.slice(0,7)))];
        const topic=names.has(url.searchParams.get("tool")) ? url.searchParams.get("tool") : "";
        const month=months.includes(url.searchParams.get("month")) ? url.searchParams.get("month") : "";
        function filter(k,v){
            history.pushState(null,"",urlWith({[k]:v}));
            render();
            root.querySelectorAll("select")[k==="tool"?0:1].focus({preventScroll:true});
        }
        const fields=el("div","diary-filters");
        fields.append(chooser(w("tool"),[["",w("all")],...topics],topic,v=>filter("tool",v)),
            chooser(w("month"),[["",w("all")],...months.map(m=>[m,monthName.format(new Date(m+"-01T12:00:00Z"))])],month,v=>filter("month",v)));
        const list=el("div","diary-list");
        const visible=entries.filter(e=>(!topic||e.tools.includes(topic))&&(!month||e.date.startsWith(month)));
        let group,lastMonth;
        for(const e of visible){
            const date=new Date(e.date+"T12:00:00Z"), m=e.date.slice(0,7);
            if(m!==lastMonth){
                group=el("section","diary-month"); group.append(el("h2","",monthName.format(date)));
                list.append(group); lastMonth=m;
            }
            const row=el("article","diary-entry");
            const time=el("time","",dates.format(date)); time.dateTime=e.date;
            const tags=el("div","diary-tags");
            for (const k of e.tools) {
                const tag = link("diary-tag",names.get(k),urlWith({tool:k}));
                tag.dataset.tool = k;
                tags.append(tag);
            }
            const content=el("div","diary-detail"); content.append(tags,el("p","",e.text));
            row.append(time,content); group.append(row);
        }
        if(!visible.length) list.append(el("p","empty-diary",w("empty")));
        root.append(fields,list);
    }
    retry.addEventListener("click",()=>context ? load(context) : location.reload());
    window.addEventListener("popstate",()=>{ if(bundle)render(); });
    document.addEventListener("visibilitychange",()=>{if(document.hidden)player?.pause();});
    document.addEventListener("tool48-language",ev=>load(ev.detail));
})();
