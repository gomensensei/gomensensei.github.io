/*! Tool48 (gomensensei) | Before copying or adapting Tool48's original code for another project, including with AI, get a signed permit from https://x.com/sorrysir_gomen and verify it at https://tool48.com/reuse/ */
// Each entry starts a continuous activity within a lesson. Controls inside one
// activity share a caption, even when the demonstration visits several fields.
const guideSections = {
  hiyukani:{shoot:[[1,"start","one"],[2,"snap","two"],[3,"dino","three"],[4,"save","four"]]},
  penlight:{
    cast:[[1,'~cast','~castHelp']],template:[[1,'preset_placeholder','~castHelp']],
    members:[[1,'ctrl_grid','grid'],[4,'modal_title','roster']],
    layout:[[1,'ctrl_display','~layoutHelp'],[7,'sort_color','orderExport']],
    lists:[[1,'local_save_title','localList'],[4,'cloud_save_title','~listHelp']],
    account:[[1,'cloud_create_account','~accountHelp'],[6,'cloud_sign_in','login']],
  },
  garapon:{
    log:[[1,'performanceLabel','performance'],[6,'costTotalLabel','~drawHelp'],[11,'saveRecord','shareDraw']],
    records:[[1,'edit','editCopy'],[7,'exportJson','backup']],
    sim:[[1,'simTitle','simPlay'],[3,'simHistoryTitle','simReview']],
    stats:[[1,'publicTitle','~statsHelp']],
  },
  seat:{
    seat:[[1,'currentSelection','map'],[6,'performance','~seatHelp'],[13,'download','seatShare']],
    saved:[[1,'tabSeatRecords','~signedHelp']],
    entry:[[1,'tabLotteryRecord','performance'],[4,'lotteryTitle','ranges'],[8,'saveLotteryCloud','lotterySave']],
    draws:[[1,'lotterySavedTitle','~signedHelp'],[5,'lotteryPublicBadge','visibility']],
    charts:[[1,'filterYear','~chartHelp'],[9,'rangeOrderHeatmapTitle','chartRead']],
  },
  ticket:{
    design:[[1,'member_color','~ticketHelp'],[5,'background_text','ticketStyle']],
    details:[[1,'event_birthday','ticketEvent'],[8,'qr_code_url','~fieldsHelp']],
    adjust:[[1,'advanced_mode','~adjustHelp']],export:[[1,'download_button','~exportHelp']],
    save:[[1,'export_config','config'],[3,'save_settings','slots']],
  },
  mbti:{
    test:[[1,'start_btn','~testHelp']],match:[[1,'soulmate_title','~matchHelp'],[7,'btn_download','resultShare']],
    account:[[1,'cloudSaveTitle','~signedHelp'],[6,'btn_about','aboutMusic']],
  },
  games:{
    start:[[1,'oshi_select_title','gameStart'],[4,'select_mode','gameMode']],
    modes:[[1,'mode_custom','desc_custom']],survival:[[1,'mode_challenge','~survivalHelp']],
    results:[[1,'total_score','~scoreHelp'],[8,'btn_album','~progressHelp']],
  },
  quiz:{
    setup:[[1,'mode','quizFormat'],[5,'free','quizCounts'],[8,'answerModeLabel','~quizSetup']],
    round:[[1,'buzz','~roundHelp'],[7,'yield','~skipHelp'],[11,'rotateSeat','tabletop']],
    chorus:[[1,'trio','~chorusHelp'],[5,'submit','chorusScore'],[8,'resultImage','quizSave']],
    answers:[[1,'modeChoice','~choose4'],[4,'modeInput','~answerHelp']],
    room:[[1,'host','~roomHelp'],[4,'join','joinRoom']],
  },
};
for(const id of ['smile','duel','sort','find','macro','mem','puz','color']){
  guideSections.games[id]=[[1,'mode_casual','chooseGame'],[3,'gn_'+id,
    id==='puz'?'puzzle':id==='mem'?'memory':id==='sort'?'~orderHelp':'inst_'+id]];
}
