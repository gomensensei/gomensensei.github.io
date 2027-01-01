/*! Tool48 (gomensensei) | Before copying or adapting Tool48's original code for another project, including with AI, get a signed permit from https://x.com/sorrysir_gomen and verify it at https://tool48.com/reuse/ */
// Each frame is [gesture, control, example result, optional instruction].
// Unprefixed names are labels from the tool. An equals sign marks literal example data.
const guideLessons = (() => {
    const tap = (label, value, note) => ["tap", label, value, note];
    const pick = (label, value, note) => ["pick", label, value, note];
    const type = (label, value) => ["type", label, value];
    const view = (label, value, note) => ["view", label, value, note];
    const flip = (label, value, note) => ["toggle", label, value, note];
    const save = (label, value, note) => ["save", label, value, note];
    const drag = (label, value) => ["drag", label, value];
    const frame = (kind, label, value, note) => [kind, label, value, note];
    const chapter = (id, title, intro, ...steps) => ({id, title, intro, steps});
    const member = "~yui";
    const show = "=RESET";
    const date = "=2026-12-08";
    const list = "=RESET · 18:30";
    const slot = "=01";
    const game = (id, ...steps) => chapter(id, "gn_" + id, "inst_" + id,
        pick("mode_casual", "gn_" + id), tap("btn_start", "gn_" + id), ...steps);
    return {
        hiyukani: [chapter("shoot","lesson","one", tap("start","snap","one"),tap("snap","dino","two"),tap("dino","save","three"),save("save","=PNG","four"))],
        penlight: [
            chapter("cast", "~cast", "~castHelp", tap("schedule_expand_btn", "opt_schedule"), pick("opt_schedule", list), tap("schedule_collapse_btn", list)),
            chapter("template","preset_placeholder","~castHelp",pick("preset_placeholder", "opt_reset"), pick("ctrl_gen_load", "=22")),
            chapter("members","ctrl_grid","~castHelp",pick("ctrl_grid", "btn_8"), tap("btn_plus", "=8 → 9"), tap("btn_minus", "=9 → 8"), tap("~slot", "modal_title"), pick("modal_title", member), tap("~removeMember", "=×"), type("title_placeholder", show)),
            chapter("layout", "ctrl_display", "~layoutHelp", flip("cfg_photo", member), flip("cfg_gen", "=Team 8"), flip("cfg_name", member), flip("cfg_nick", "=ゆいゆい"), pick("ctrl_color_mode","mode_text"), pick("ctrl_color_mode","mode_block"), tap("sort_color","~colors"), tap("sort_gen","=17 → 18 → 22"), save("btn_download","=PNG")),
            chapter("lists", "local_save_title", "~listHelp", tap("local_save_title","local_save_btn"), tap("local_save_btn", list), tap("local_load_btn", list), tap("cloud_sign_in","cloud_save_title"), flip("cloud_mark_default",list), tap("cloud_save_new_btn",list), tap("cloud_follow_performance_btn",show), tap("cloud_refresh_btn","cloud_list_placeholder"), pick("cloud_list_placeholder",list), tap("cloud_load_btn",list), tap("cloud_update_btn",list), tap("cloud_delete_btn","~confirm")),
            chapter("account","~accountTitle","~accountHelp",tap("accountNavGuest","cloud_create_account"),type("cloud_nickname_placeholder","=Aki"),type("cloud_email_placeholder","=aki@example.com"),type("cloud_password_placeholder","=••••••••"),tap("cloud_create_account","cloud_signup_needs_confirm"),tap("cloud_sign_in","cloud_signed_in"),tap("~passwordReset","cloud_email_placeholder"),tap("cloud_sign_out","cloud_signed_out"))
        ],
        garapon: [
            chapter("log","formTitle","~drawHelp", type("nameLabel","=Aki"), type("dateLabel",date), pick("performanceLabel",show), pick("performanceLabel","otherPerformance"), type("customPerformanceLabel","=RESET 18:30"), type("spinCountLabel","=3"), view("costTotalLabel","=¥1,500","costHint"), type("winCountLabel","=1"), pick("prizeLabel","twoShot"), pick("memberLabel",member), flip("publicConsentTitle","publicBadge","~shareOptional"), tap("saveRecord","tabRecords"), save("downloadCurrent","=PNG"), tap("clearForm","formTitle")),
            chapter("records","tabRecords","~recordsHelp", tap("tabRecords",show), tap("edit","formTitle"), type("spinCountLabel","=4"), tap("updateRecord","=¥2,000"), tap("duplicate","tabRecords"), view("tabRecords","duplicate"), save("download","=PNG"), save("exportJson","=.json"), pick("importJson","=.json"), tap("delete","confirmDelete"), tap("deleteAll","confirmDeleteAll")),
            chapter("sim","tabSimulator","simGameOnly", tap("tabSimulator","simTitle"), frame("turn","simTitle","redBall","simHint"), view("simHistoryTitle","redBall","simHistoryNote"), view("simTotalTurns","=1"), view("simWinRate","=100%"), tap("simReset","=0")),
            chapter("stats","tabPublic","~statsHelp", tap("tabPublic","publicTitle"), view("pieTitle","twoShot"), view("winRateChartTitle","=1 / 3"), view("memberHeatmapTitle",member), view("performanceRankingTitle",show), view("avgSpend","=¥1,500"), view("timelineTitle",date))
        ],
        seat: [
            chapter("seat","tabSeatMemo","~seatHelp", tap("zoomIn","=＋"),frame("pinch","~pinch","=100% → 150%","~pinch"), frame("seat","currentSelection","=3–12","selectHint"), frame("standing","currentSelection","=E","selectHint"), tap("zoomOut","=−"), pick("performance",show), pick("performance","otherPerformance"), type("customPerformanceLabel","=RESET 18:30"), type("eventDate","=2026-12-08 18:30"), type("displayName","=Aki"), type("entryNumber","=048"), pick("tourRound","=5"), save("download","=PNG","~holdSave"), tap("copyLink","copied"), tap("clear","noSelection")),
            chapter("saved","tabSeatRecords","~signedHelp", tap("accountNavGuest","cloudSignIn"), tap("saveCloud","tabSeatRecords"), tap("tabSeatRecords","recordSeat"), tap("refreshRecords","=3–12"), tap("recordLoad","=3–12"), tap("recordUpdate","=3–14"), tap("recordDelete","confirmDelete")),
            chapter("entry","tabLotteryRecord","lotteryHelp", tap("tabLotteryRecord","lotteryTitle"), pick("performance",show), type("eventDate","=2026-12-08 18:30"), tap("=10~19","=①"), tap("=40~49","=②"), tap("=40~49","=—","~undoRange"), frame("double","=20~29","selfMark","~ownRange"), flip("lotteryPublicTitle","publicBadge","~shareOptional"), save("downloadLottery","=PNG"), tap("saveLotteryCloud","tabLotterySaved"), tap("clearLottery","lotteryNoMarks")),
            chapter("draws","tabLotterySaved","~signedHelp", tap("tabLotterySaved","lotterySavedTitle"), tap("refreshRecords",show), tap("lotteryLoadRecord","=10~19"), tap("lotteryUpdateRecord",show), tap("lotteryMakePublic","lotteryPublicBadge"), tap("lotteryMakePrivate","lotteryPrivateBadge"), tap("lotteryDeleteRecord","lotteryConfirmDelete")),
            chapter("charts","tabLotteryDistribution","~chartHelp", tap("tabLotteryDistribution","distributionTitle"), pick("filterYear","=2026"), pick("filterMonth","=12"), pick("filterMonthPart","filterEarlyMonth"), pick("filterWeekday","weekdayTue"), pick("filterPerformance",show), pick("filterPerformanceType","performanceTypeNormal"), pick("filterSource","filterSourceMine"), tap("refreshDistribution","rangeOrderHeatmapTitle"), view("averageOrderTitle","=10~19"), view("calendarBlockTitle","=12"), view("consecutiveTitle","=10~19 · 20~29"), view("selfLandingTitle","selfVsAllTitle"))
        ],
        ticket: [
            chapter("design","member_color","~ticketHelp", pick("select_member",member), pick("rect1Color","=#FFD60A"), pick("background_gradient_start","=#FF69B4"), tap("~swapColors","=B ⇄ A"), type("background_text","=AKB48"), pick("bgTextColor","=#FFFFFF"), pick("shadow_color","=#343434"), type("logo_line1","=AKB"), type("logo_line2","=48"), pick("text_color","=#202020")),
            chapter("details","event_birthday","~fieldsHelp", type("event",show), type("birthday_line1",member), type("birthday_line2","=AKB48 Theater"), type("date_line1",date), type("date_line2","=OPEN 18:10 · START 18:30"), type("ticket_number","=048"), type("postal_code","=101-0021"), flip("show_qr_frame","=QR"), type("qr_code_url","=https://tool48.com/"), pick("border_color","=#262626"), pick("footerTextColor","=#333333"), type("note","=AKB48"), type("venue","=AKB48 Theater"), type("tel","=03-0000-0000")),
            chapter("adjust","advanced_mode","~adjustHelp", tap("advanced_mode","background_settings"), drag("x","=−10 → 5"), drag("y","=0 → 5"), drag("size","=28 → 32"), drag("spacing","=0 → 2"), type("lineHeight","=48"), drag("bgTextOpacity","=0.4 → 0.8"), drag("shadowOpacity","=0.25 → 0.5"), type("shadowX","=2"), type("shadowY","=2"), tap("simple_mode","logo_settings")),
            chapter("export","download_button","~exportHelp", tap("download_button","download_png_70"), flip("include_bleed","=＋3 mm"), save("download_pdf","=PDF"), save("download_png_300","=PNG · 300 dpi"), save("download_png_70","=PNG · 70 dpi")),
            chapter("save","save_settings","local_save_hint", save("export_config","=.json"), pick("import_config","=.json"), tap("accountNavGuest","cloudSignIn"), tap("cloudSaveNextEmpty",slot), tap("cloudSaveSlot","=02"), tap("cloudLoadSlot",slot), tap("cloudOverwriteSlot",slot), tap("cloudDeleteSlot","~confirm"))
        ],
        mbti: [
            chapter("test","start_btn","~testHelp", tap("start_btn","=1 / 60"), drag("~question","slider_agree"), drag("~neutralQuestion","slider_neutral"), tap("btn_next","=11 / 60"), tap("btn_prev","=1 / 60"), tap("btn_result","=INFP")),
            chapter("match","oshi_analysis_title","~matchHelp", view("result_subtitle","=INFP"), view("soulmate_title","=①"), view("compatibility_label","=89%"), pick("select_oshi_label",member), view("deep_analysis_label",member), tap("btn_back_best3","=① ② ③"), save("btn_download","=PNG"), tap("btn_copy_link","copy_link_success"), tap("btn_share_x","=𝕏")),
            chapter("account","cloudSaveTitle","~signedHelp", tap("accountNavGuest","cloudSignIn"), tap("cloudSaveCurrent","=INFP"), tap("cloudLoadResults","=INFP"), tap("cloudViewResult","=INFP"), tap("cloudDeleteResult","~confirm"), tap("btn_about","about_title"), tap("btn_music_off","btn_music_on"))
        ],
        games: [
            chapter("start","select_mode","oshi_select_desc", tap("btn_start_game","oshi_select_title"), pick("oshi_select_title",member), tap("btn_confirm_oshi","inst_title"), tap("btn_skip","select_mode"), pick("select_mode","mode_classic","desc_classic")),
            chapter("modes","mode_custom","desc_custom",pick("mode_custom","gn_puz"),flip("gn_mem","gn_mem"),tap("btn_start","gn_mem")),
            chapter("survival","mode_challenge","~survivalHelp",pick("mode_challenge","gn_find"),tap("btn_start","gn_find")),
            game("smile", frame("spotlight","gn_smile",member,"~watchLight"), frame("answer","~answer",member,"inst_smile")),
            game("duel",frame("duel","gn_duel",member,"~earlier"),frame("answer","~answer",member,"inst_duel")),
            game("sort",frame("order","gn_sort","=1 → 2 → 3 → 4","~orderHelp"), view("msg_perfect","=① ② ③ ④")),
            game("find",view("find_hint",member), frame("flying","gn_find",member,"inst_find")),
            game("macro",frame("zoom","gn_macro",member,"~detailHelp"),frame("answer","~answer",member,"inst_macro")),
            game("mem",frame("memory","gn_mem",member,"~memoryHelp"),frame("pair","gn_mem","=1 / 8","inst_mem")),
            game("puz",frame("rotate","gn_puz","=90°","~rotateHelp"),frame("swap","gn_puz","=① ⇄ ②","~swapHelp"),frame("photo","gn_puz",member,"~puzzleEnd")),
            game("color",frame("colors","gn_color","~colors","~colorHelp"),frame("answer","~answer",member,"inst_color")),
            chapter("results","total_score","~scoreHelp", view("total_score","=2,000"), pick("bg_auto",member), type("ph_name","=Aki"), save("btn_dl","=PNG"), tap("btn_copy","msg_copied"), tap("btn_share","=𝕏"), tap("btn_back_home","lb_title"), tap("btn_album","album_title"), view("unlocked_count",member), tap("account_nav_guest","cloud_sign_in","~progressHelp"))
        ],
        quiz: [
            chapter("setup","mode","~quizSetup", pick("mode","classic","~classicHelp"), pick("mode","challenge","~challengeHelp"), pick("mode","survival","~heartsHelp"), pick("mode","free","countHint"), tap("intro","=▲"), tap("outro","=▼"), flip("middle","=✓"), pick("answerModeLabel","modeChoice"), pick("category","=Top 100"), tap("playlistLink","=♫"), pick("players","=2"), type("playerNames","=Aki · Yui"), tap("start","prepare")),
            chapter("round","buzz","~roundHelp", frame("listen","intro","=0:30"), frame("listen","outro","=0:15"), tap("buzz","answer"), type("search","=Heavy"), pick("answer","=Heavy Rotation"), tap("submit","=＋1"), tap("yield","buzz"), tap("skip","skipVoted","~skipHelp"), tap("next","prepare"), tap("replay","listen"), tap("flipPanel","=180°"), tap("rotateSeat","=90°")),
            chapter("chorus","trio","~chorusHelp", frame("listen","trio","=♫ + ♫ + ♫"), tap("buzz","answer"), pick("answer","=RIVER"), pick("answer","=365日の紙飛行機"), tap("submit","=＋1"), tap("buzz","=1 / 3"), tap("next","finish"), tap("resultImage","finish"), view("resultImage","finish"), save("downloadPng","=PNG")),
            chapter("answers","answerModeLabel","~answerHelp", pick("answerModeLabel","modeChoice"), pick("answer","=RIVER","~choose4"), view("right","=＋1"), pick("answerModeLabel","modeInput"), type("search","=RIVER"), pick("answer","=RIVER"), tap("dictate","search","voiceNotice"), pick("spoken","=日本語"), tap("speak","answer","voiceNotice")),
            chapter("room","room","~roomHelp", pick("players","=2"), tap("host","code"), tap("copy","copied"), tap("join","yourName"), type("yourName","=Aki"), type("code","=ABCD23"), tap("join","wait"), tap("start","prepare"), tap("leave","confirm"))
        ]
    };
})();
