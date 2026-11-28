const str=v=>String(v??'').trim();
const id=v=>v===null||v===undefined||v===''?'':String(v).trim();
const parse=v=>{try{return typeof v==='string'?JSON.parse(v||'{}'):(v||{});}catch{return{};}};
const rows=name=>{try{return $(name).all().map(i=>i.json||{}).filter(j=>Object.keys(j).length);}catch{return[];}};
const positive=v=>Number.isSafeInteger(Number(v))&&Number(v)>0?Number(v):null;
const AR_TEAMS={
  'Al-Nassr':'النصر','Al-Hilal Saudi FC':'الهلال','Al-Ittihad FC':'الاتحاد','Al-Ahli Jeddah':'الأهلي',
  'Al-Ettifaq':'الاتفاق','Al Shabab':'الشباب','Al-Shabab':'الشباب','Al Taawon':'التعاون',
  'Al-Fateh':'الفتح','Al-Fayha':'الفيحاء','Al Riyadh':'الرياض','Al-Riyadh':'الرياض',
  'Al-Qadisiyah FC':'القادسية','Al Kholood':'الخلود','Al-Kholood':'الخلود','Al Khaleej Saihat':'الخليج',
  'Al-Faisaly FC':'الفيصلي','Al-Hazm':'الحزم','Al Diriyah':'الدرعية','Abha':'أبها','NEOM':'نيوم',
  'Real Madrid':'ريال مدريد','Barcelona':'برشلونة','Atletico Madrid':'أتلتيكو مدريد','Sevilla':'إشبيلية',
  'Osasuna':'أوساسونا','Valencia':'فالنسيا','Villarreal':'فياريال','Athletic Club':'أتلتيك بلباو',
  'Real Sociedad':'ريال سوسيداد','Real Betis':'ريال بيتيس','Celta Vigo':'سيلتا فيغو','Getafe':'خيتافي',
  'Girona':'جيرونا','Rayo Vallecano':'رايو فايكانو','Espanyol':'إسبانيول','Alaves':'ألافيس',
  'Levante':'ليفانتي','Elche':'إلتشي','Mallorca':'مايوركا','Las Palmas':'لاس بالماس','Leganes':'ليغانيس','Valladolid':'بلد الوليد',
  'Arsenal':'أرسنال','Liverpool':'ليفربول','Manchester City':'مانشستر سيتي','Manchester United':'مانشستر يونايتد',
  'Chelsea':'تشيلسي','Tottenham':'توتنهام','Aston Villa':'أستون فيلا','Newcastle':'نيوكاسل',
  'Brighton':'برايتون','Fulham':'فولهام','Brentford':'برينتفورد','Crystal Palace':'كريستال بالاس',
  'Everton':'إيفرتون','Bournemouth':'بورنموث','Nottingham Forest':'نوتنغهام فورست','Ipswich':'إيبسويتش تاون',
  'Leeds':'ليدز يونايتد','Sunderland':'سندرلاند','Hull City':'هال سيتي','Coventry':'كوفنتري سيتي',
  'Inter':'إنتر ميلان','AC Milan':'ميلان','Juventus':'يوفنتوس','Napoli':'نابولي','AS Roma':'روما',
  'Lazio':'لاتسيو','Atalanta':'أتالانتا','Fiorentina':'فيورنتينا','Bologna':'بولونيا','Torino':'تورينو',
  'Udinese':'أودينيزي','Genoa':'جنوى','Como':'كومو','Parma':'بارما','Cagliari':'كالياري','Lecce':'ليتشي',
  'Sassuolo':'ساسولو','Venezia':'فينيتسيا','Monza':'مونزا','Frosinone':'فروزينوني',
  'Bayern München':'بايرن ميونخ','Borussia Dortmund':'بوروسيا دورتموند','Bayer Leverkusen':'باير ليفركوزن',
  'RB Leipzig':'لايبزيغ','VfB Stuttgart':'شتوتغارت','Eintracht Frankfurt':'آينتراخت فرانكفورت',
  'VfL Wolfsburg':'فولفسبورغ','SC Freiburg':'فرايبورغ','Borussia Mönchengladbach':'بوروسيا مونشنغلادباخ',
  'Union Berlin':'يونيون برلين','Werder Bremen':'فيردر بريمن','FC Augsburg':'أوغسبورغ',
  'FSV Mainz 05':'ماينتس','1899 Hoffenheim':'هوفنهايم','1. FC Köln':'كولن','Hamburger SV':'هامبورغ','FC Schalke 04':'شالكه',
  'Paris Saint Germain':'باريس سان جيرمان','Marseille':'مارسيليا','Monaco':'موناكو','Lyon':'ليون',
  'Lille':'ليل','Nice':'نيس','Lens':'لانس','Rennes':'رين','Strasbourg':'ستراسبورغ','Toulouse':'تولوز',
  'Stade Brestois 29':'بريست','Auxerre':'أوكسير','Angers':'أنجيه','Le Havre':'لوهافر','Lorient':'لوريان','Paris FC':'باريس إف سي',
  'Ajax':'أياكس','Feyenoord':'فينورد','AZ Alkmaar':'ألكمار','Twente':'تفينتي','Benfica':'بنفيكا',
  'Sporting CP':'سبورتينغ لشبونة','SC Braga':'براغا','Galatasaray':'غلطة سراي','Beşiktaş':'بشكتاش',
  'Trabzonspor':'طرابزون سبور','Celtic':'سيلتيك','Club Brugge KV':'كلوب بروج','Anderlecht':'أندرلخت',
  'Red Bull Salzburg':'ريد بول سالزبورغ','Shakhtar Donetsk':'شاختار دونيتسك','Dinamo Zagreb':'دينامو زغرب',
  'Olympiakos Piraeus':'أولمبياكوس','Panathinaikos':'باناثينايكوس'
};
const AR_COMP_TAGS={
  '307':'#دوري_روشن #الدوري_السعودي','39':'#الدوري_الإنجليزي #البريميرليغ',
  '140':'#الدوري_الإسباني #لاليغا','135':'#الدوري_الإيطالي #الكالتشيو',
  '78':'#الدوري_الألماني #بوندسليغا','61':'#الدوري_الفرنسي','2':'#دوري_أبطال_أوروبا',
  '3':'#الدوري_الأوروبي','848':'#دوري_المؤتمر_الأوروبي'
};
const EN_COMP_TAGS={
  '307':'#SaudiProLeague #RoshnSaudiLeague','39':'#PremierLeague #EPL',
  '140':'#LaLiga','135':'#SerieA','78':'#Bundesliga','61':'#Ligue1',
  '2':'#UCL #ChampionsLeague','3':'#UEL #EuropaLeague','848':'#UECL'
};
const COMP_NAME_EN={'5':'UEFA Nations League','36':'AFCON Qualifiers','536':'CONCACAF Nations League','10':'International Friendlies'};

const arTeam=name=>{const n=str(name);return AR_TEAMS[n]||n;};
const arTag=name=>'#'+arTeam(name).replace(/[^\p{L}\p{N}_]+/gu,'_').replace(/^_+|_+$/g,'');
const enTag=name=>'#'+str(name).replace(/[^A-Za-z0-9]+/g,'');
const clamp=(s,max)=>{const t=str(s);return t.length<=max?t:t.slice(0,Math.max(1,max-3)).trim()+'...';};
const validateDraft=(hl,cp,ht,maxH,maxC,allowedNums)=>{
  if(!hl||hl.length>maxH||!cp||cp.length>maxC||!ht||!ht.includes('#'))return false;
  const nums=(hl+' '+cp).match(/\d+/g)||[];
  for(const n of nums){if(!allowedNums.has(String(Number(n))))return false;}
  return true;
};
const addNums=(set,txt)=>{for(const m of String(txt??'').match(/\d+/g)||[])set.add(String(Number(m)));};
const enabled=new Set(rows('Load Selected Competition Seasons').filter(r=>r.is_enabled!==false).map(r=>id(r.competition_id)).filter(Boolean));
const fixtures=new Map(rows('Read Stored Fixtures').filter(r=>id(r.fixture_id)).map(r=>[id(r.fixture_id),r]));
const existing=new Map(rows('Read Existing Drafts').filter(r=>str(r.draft_key)).map(r=>[str(r.draft_key),r]));
const lineupsByFixture=new Map();
for(const l of rows('Read Stored Lineups')){const fid=id(l.fixture_id);if(!fid)continue;if(!lineupsByFixture.has(fid))lineupsByFixture.set(fid,[]);lineupsByFixture.get(fid).push(l);}
const standingsByComp=new Map();
for(const s of rows('Read Stored Standings')){const cid=id(s.competition_id);if(!cid)continue;if(!standingsByComp.has(cid))standingsByComp.set(cid,[]);standingsByComp.get(cid).push(s);}
const eventsByFixture=new Map();
for(const e of rows('Read Stored Match Events')){if(e.is_current===false)continue;const fid=id(e.fixture_id);if(!fid)continue;if(!eventsByFixture.has(fid))eventsByFixture.set(fid,[]);eventsByFixture.get(fid).push(e);}
const statsByFixture=new Map();
for(const s of rows('Read Stored Statistics')){const fid=id(s.fixture_id);if(!fid)continue;if(!statsByFixture.has(fid))statsByFixture.set(fid,[]);statsByFixture.get(fid).push(s);}
const typeOrder={'PRE_MATCH_ANALYSIS':1,'FULLTIME_ANALYSIS':2,'HALFTIME_ANALYSIS':3,'GOAL_IMPACT':4,'RED_CARD_IMPACT':5};
const pending=rows('Read Pending Insights').filter(r=>str(r.insight_key)&&r.insight_status==='PENDING').sort((a,b)=>(typeOrder[str(a.insight_type)]||9)-(typeOrder[str(b.insight_type)]||9)||str(b.generated_at).localeCompare(str(a.generated_at))||str(a.insight_key).localeCompare(str(b.insight_key)));
const limit=20;
const records=[],ack=[];
let eligible=0,skipped=0,deferred=0;
for(const i of pending){
  const rowId=positive(i.id),fid=id(i.fixture_id),cid=id(i.competition_id),f=fixtures.get(fid),d=parse(i.details_json);
  const srcChange=parse(d.source_change),srcFacts=parse(d.source_facts);
  const srcSnap=parse(srcChange.snapshot||srcFacts.snapshot);
  const srcEvent=parse(srcChange.event||srcFacts.event);
  const home=str(i.home_team_name||f?.home_team_name),away=str(i.away_team_name||f?.away_team_name);
  const validScore=v=>v===null||v===undefined||v===''||(Number.isInteger(Number(v))&&Number(v)>=0);
  const validMinute=i.match_minute===null||i.match_minute===undefined||i.match_minute===''||(Number.isFinite(Number(i.match_minute))&&Number(i.match_minute)>=0&&Number(i.match_minute)<=130);
  if(!rowId||!f||!enabled.has(cid)||cid!==id(f.competition_id)||!home||!away||!validScore(i.home_goals)||!validScore(i.away_goals)||!validMinute){skipped++;continue;}
  eligible++;
  const hg=i.home_goals===null||i.home_goals===undefined||i.home_goals===''?null:Number(i.home_goals);
  const ag=i.away_goals===null||i.away_goals===undefined||i.away_goals===''?null:Number(i.away_goals);
  const known=hg!==null&&ag!==null;
  const score=known?`${hg}–${ag}`:'غير متاحة';
  const scoreEn=known?`${hg}-${ag}`:'unavailable';
  const rawExtra=d.added_time_minutes??srcEvent.added_time_minutes;
  const extra=rawExtra===null||rawExtra===undefined||rawExtra===''?null:Number(rawExtra);
  const minVal=i.match_minute===null||i.match_minute===undefined||i.match_minute===''?null:Number(i.match_minute);
  const min=str(d.display_minute||(minVal!==null?`${minVal}${extra!==null&&extra>0?`+${extra}`:''}`:''));
  const team=str(d.team_name||srcEvent.team_name||'');
  const player=str(d.player_name||srcEvent.player_name||'');
  const assist=str(d.assist_player_name||srcEvent.assist_player_name||'');
  const eventDetail=str(d.event_detail||srcEvent.event_detail||'').toLowerCase();
  const isPenalty=eventDetail.includes('penalty');
  const isOwnGoal=eventDetail.includes('own goal');
  const homeAr=arTeam(home),awayAr=arTeam(away),teamAr=team?arTeam(team):'';
  const type=str(i.insight_type||'MATCH_UPDATE');
  const ph=srcSnap.penalty_home_goals===null||srcSnap.penalty_home_goals===undefined||srcSnap.penalty_home_goals===''?null:Number(srcSnap.penalty_home_goals);
  const pa=srcSnap.penalty_away_goals===null||srcSnap.penalty_away_goals===undefined||srcSnap.penalty_away_goals===''?null:Number(srcSnap.penalty_away_goals);
  const cCtx=parse(d.carousel_context),rawFix=parse(f.raw_json);
  const venueName=str(f.venue_name||rawFix.fixture?.venue?.name||cCtx.venue_name||''); // fixture table first (source of truth); context last
  const venueCity=(c=>({daman:'Dammam','ad-dammam':'Dammam','ad dammam':'Dammam','er-riyadh':'Riyadh','ar-riyadh':'Riyadh',jiddah:'Jeddah',jedda:'Jeddah'})[c.toLowerCase()]||c)(str(f.venue_city||rawFix.fixture?.venue?.city||cCtx.venue_city||''));
  const refereeName=str(cCtx.referee||rawFix.fixture?.referee||'');
  const roundName=str(cCtx.round||rawFix.league?.round||'');
  const compName=str(COMP_NAME_EN[cid]||cCtx.competition_name||rawFix.league?.name||'');
  const kickoffIso=str(f.kickoff_at||rawFix.fixture?.date||'');
  const kickoffRiyadh=(kickoffIso&&Number.isFinite(Date.parse(kickoffIso)))?(new Date(Date.parse(kickoffIso)+3*3600000).toISOString().slice(0,16).replace('T',' ')+' (UTC+3)'):'';
  const compStandings=(standingsByComp.get(cid)||[]).sort((a,b)=>Number(a.rank_position||999)-Number(b.rank_position||999));
  const homeSt=compStandings.find(s=>id(s.team_id)===id(f.home_team_id)||str(s.team_name).toLowerCase()===home.toLowerCase())||null;
  const awaySt=compStandings.find(s=>id(s.team_id)===id(f.away_team_id)||str(s.team_name).toLowerCase()===away.toLowerCase())||null;
  const top5St=compStandings.slice(0,5);
  const fLineups=lineupsByFixture.get(fid)||[];
  const homeLineupRows=fLineups.filter(l=>id(l.team_id)===id(f.home_team_id)||str(l.team_name).toLowerCase()===home.toLowerCase());
  const awayLineupRows=fLineups.filter(l=>id(l.team_id)===id(f.away_team_id)||str(l.team_name).toLowerCase()===away.toLowerCase());
  const homeXI=homeLineupRows.filter(l=>l.is_starting===true||l.is_starting==='true').map(l=>`${l.player_number?l.player_number+' ':''}${l.player_name}`);
  const awayXI=awayLineupRows.filter(l=>l.is_starting===true||l.is_starting==='true').map(l=>`${l.player_number?l.player_number+' ':''}${l.player_name}`);
  const homeSubs=homeLineupRows.filter(l=>l.is_starting===false||l.is_starting==='false').slice(0,7).map(l=>str(l.player_name));
  const awaySubs=awayLineupRows.filter(l=>l.is_starting===false||l.is_starting==='false').slice(0,7).map(l=>str(l.player_name));
  const homeFormation=str(homeLineupRows[0]?.formation||''),awayFormation=str(awayLineupRows[0]?.formation||'');
  const homeCoach=str(homeLineupRows[0]?.coach_name||''),awayCoach=str(awayLineupRows[0]?.coach_name||'');
  const fEvents=(eventsByFixture.get(fid)||[]).sort((a,b)=>(Number(a.match_minute||0)-Number(b.match_minute||0))||(Number(a.added_time_minutes||0)-Number(b.added_time_minutes||0)));
  // CAPTIONFIX 2026-10-30: skip events with no real player name (never print blank/Unknown), drop shootout kicks, dedupe feed duplicates
  const okName=v=>{const t=str(v).replace(/\s+/g,' ');return t&&!/^(unknown|null|undefined|n\/a|na|tbd|-+)$/i.test(t)?t:'';};
  const evMin=e=>`${Number(e.match_minute||0)}${Number(e.added_time_minutes||0)>0?'+'+Number(e.added_time_minutes):''}`;
  const evAbs=e=>Number(e.match_minute||0)+Number(e.added_time_minutes||0);
  const dedupeEvents=(list,sameTeamMinute)=>{const out=[];for(const e of [...list].sort((a,b)=>(okName(b.player_id)?1:0)-(okName(a.player_id)?1:0))){const dup=out.find(o=>str(o.team_name)===str(e.team_name)&&str(o.event_detail)===str(e.event_detail)&&((sameTeamMinute&&evMin(o)===evMin(e))||(evMin(o)===evMin(e)&&okName(o.player_id)&&!okName(e.player_id))||(okName(o.player_name).toLowerCase()===okName(e.player_name).toLowerCase()&&Math.abs(evAbs(o)-evAbs(e))<=3)));if(!dup)out.push(e);}return out.sort((a,b)=>evAbs(a)-evAbs(b));};
  const goalEvents=dedupeEvents(fEvents.filter(e=>str(e.event_type).toLowerCase()==='goal'&&okName(e.player_name)&&!/missed|cancel|disallow/.test(str(e.event_detail).toLowerCase())&&!/shoot-?out/i.test(str(e.comments))),true);
  const cardEvents=dedupeEvents(fEvents.filter(e=>str(e.event_type).toLowerCase()==='card'&&okName(e.player_name)),false);
  const rawGoalCount=fEvents.filter(e=>str(e.event_type).toLowerCase()==='goal'&&!/missed|cancel|disallow/.test(str(e.event_detail).toLowerCase())&&!/shoot-?out/i.test(str(e.comments))).length;
  const rawCardCount=fEvents.filter(e=>str(e.event_type).toLowerCase()==='card').length;
  const fStats=statsByFixture.get(fid)||[];
  const getStat=(tName,sType)=>{const r=fStats.find(s=>str(s.team_name).toLowerCase()===tName.toLowerCase()&&str(s.statistic_type).toLowerCase()===sType.toLowerCase());return r&&r.statistic_value!=null&&str(r.statistic_value)!==''?str(r.statistic_value):null;};
  const keyStatPairs=[];
  for(const [labelEn,labelAr,sType] of [['Possession','الاستحواذ','Ball Possession'],['Total Shots','التسديدات','Total Shots'],['Shots on Target','على المرمى','Shots on Goal'],['xG','الأهداف المتوقعة xG','expected_goals'],['Corners','الركنيات','Corner Kicks'],['Fouls','الأخطاء','Fouls']]){
    const hVal=getStat(home,sType),aVal=getStat(away,sType);if(hVal!==null&&aVal!==null)keyStatPairs.push({labelEn,labelAr,hVal,aVal});
  }
  const standingsArLine=()=>{const p=[];if(homeSt)p.push(`${homeAr}: المركز ${homeSt.rank_position} (${homeSt.points} نقطة من ${homeSt.played} جولات)`);if(awaySt)p.push(`${awayAr}: المركز ${awaySt.rank_position} (${awaySt.points} نقطة من ${awaySt.played} جولات)`);if(top5St.length)p.push('أعلى الترتيب: '+top5St.map(s=>`${s.rank_position}.${arTeam(s.team_name)} (${s.points})`).join(' | '));return p.length?p.join(' — '):'جدول الترتيب محدث وفق آخر جولة معتمدة.';};
  const standingsEnLine=()=>{const p=[];if(homeSt)p.push(`${home}: #${homeSt.rank_position} (${homeSt.points} pts, ${homeSt.played} GP)`);if(awaySt)p.push(`${away}: #${awaySt.rank_position} (${awaySt.points} pts, ${awaySt.played} GP)`);if(top5St.length)p.push('Top 5: '+top5St.map(s=>`${s.rank_position}.${s.team_name} (${s.points})`).join(' | '));return p.length?p.join(' — '):'Standings updated per official competition table.';};
  const allowedNums=new Set(['1','2','3','4','5']);
  for(const n of [hg,ag,minVal,extra,ph,pa]){if(n!==null&&Number.isFinite(n))allowedNums.add(String(Number(n)));}
  for(const txt of [home,away,homeAr,awayAr,player,assist,venueName,refereeName,roundName,kickoffRiyadh,homeFormation,awayFormation,standingsArLine(),standingsEnLine()])addNums(allowedNums,txt);
  for(const x of [...homeXI,...awayXI])addNums(allowedNums,x);
  for(const e of [...goalEvents,...cardEvents]){addNums(allowedNums,e.match_minute);addNums(allowedNums,e.added_time_minutes);addNums(allowedNums,e.player_name);}
  for(const sp of keyStatPairs){addNums(allowedNums,sp.hVal);addNums(allowedNums,sp.aVal);}
  const variants=[];
  for(const platform of ['INSTAGRAM']){
    for(const language of ['en']){
      const draft_key=`DRAFT_${str(i.insight_key)}_${platform}_${language}`;
      const old=existing.get(draft_key); const oldKick=str(old?.caption).match(/Kickoff:\s*(\d{4}-\d{2}-\d{2} \d{2}:\d{2})/); const changed=type==='PRE_MATCH_ANALYSIS'&&oldKick&&kickoffRiyadh&&!kickoffRiyadh.startsWith(oldKick[1]); if(!old||changed||old.generation_status==='SUPERSEDED')variants.push({platform,language,draft_key});
    }
  }
  if(!variants.length){
    ack.push({source_row_id:rowId,insight_key:str(i.insight_key),insight_status:'COMPLETED'});
    continue;
  }
  if(ack.length>=limit){deferred++;continue;}
  const now=new Date().toISOString();
  const batchRecords=[];
  let allValid=true;
  for(const v of variants){
    const ar=v.language==='ar';
    const isTikTok=v.platform==='TIKTOK';
    let baseHeadline='',baseCaption='',baseHashtags='';
    if(ar){
      const matchPair=known?`${homeAr} ${score} ${awayAr}`:`${homeAr} ضد ${awayAr}`;
      const teamTags=`${arTag(home)} ${arTag(away)}`;
      if(type==='GOAL_IMPACT'){
        if(isPenalty){
          baseHeadline=`هدف من ركلة جزاء! ${matchPair}${min?` (د ${min}')`:''}`;
          baseCaption=`تم تسجيل هدف من ركلة جزاء${min?` في الدقيقة ${min}`:''}${teamAr?` لصالح ${teamAr}`:''}${player?` عن طريق ${player}`:''} في مواجهة ${homeAr} ضد ${awayAr}. النتيجة المسجلة عند الرصد: ${score}.`;
        }else if(isOwnGoal){
          baseHeadline=`هدف عكسي! ${matchPair}${min?` (د ${min}')`:''}`;
          baseCaption=`تم تسجيل هدف عكسي بالخطأ في مرماه${teamAr?` لصالح ${teamAr}`:''}${min?` في الدقيقة ${min}`:''}${player?` (سجله ${player} بالخطأ في مرماه)`:''} في مواجهة ${homeAr} ضد ${awayAr}. النتيجة المسجلة عند الرصد: ${score}.`;
        }else{
          baseHeadline=`هدف! ${matchPair}${min?` (د ${min}')`:''}`;
          baseCaption=`تم تسجيل هدف${min?` في الدقيقة ${min}`:''}${teamAr?` لصالح ${teamAr}`:''}${player?` عن طريق ${player}`:''}${assist?` (بصناعة ${assist})`:''} في مواجهة ${homeAr} ضد ${awayAr}. النتيجة المسجلة عند الرصد: ${score}.`;
        }
        baseHashtags=`#هدف #كرة_القدم #مباريات ${teamTags}${AR_COMP_TAGS[cid]?' '+AR_COMP_TAGS[cid]:' #نتائج'}`;
      }else if(type==='RED_CARD_IMPACT'){
        baseHeadline=`بطاقة حمراء: ${matchPair}${min?` (د ${min}')`:''}`;
        baseCaption=`تم إشهار بطاقة حمراء${min?` في الدقيقة ${min}`:''}${teamAr?` على فريق ${teamAr}`:''}${player?` للاعب ${player}`:''} خلال لقاء ${homeAr} ضد ${awayAr}. النتيجة عند الرصد: ${score}.`;
        baseHashtags=`#بطاقة_حمراء #كرة_القدم #مباريات ${teamTags}${AR_COMP_TAGS[cid]?' '+AR_COMP_TAGS[cid]:' #نتائج'}`;
      }else if(type==='HALFTIME_ANALYSIS'){
        baseHeadline=`نهاية الشوط الأول: ${matchPair}`;
        baseCaption=known?`استراحة ما بين الشوطين في مواجهة ${homeAr} ضد ${awayAr}، والنتيجة المسجلة: ${score}.`:`نهاية الشوط الأول من مواجهة ${homeAr} ضد ${awayAr}. نتيجة الشوط الأول غير متاحة.`;
        baseHashtags=`#الشوط_الأول #كرة_القدم #مباريات ${teamTags}${AR_COMP_TAGS[cid]?' '+AR_COMP_TAGS[cid]:' #نتائج'}`;
      }else if(type==='PRE_MATCH_ANALYSIS'){
        baseHeadline=`بطاقة ما قبل المباراة والتشكيلة: ${homeAr} ضد ${awayAr}`;
        const s1=`[شريحة 1 — بطاقة اللقاء] ${homeAr} ضد ${awayAr}${compName?` | ${compName}`:''}${roundName?` (${roundName})`:''}${kickoffRiyadh?` | الموعد: ${kickoffRiyadh}`:''}${venueName?` | الملعب: ${venueName}${venueCity?' - '+venueCity:''}`:''}${refereeName?` | الحكم: ${refereeName}`:''}.`;
        const s2=homeXI.length&&awayXI.length?`[شريحة 2 و3 — التشكيلة والاحتياط] ${homeAr}${homeFormation?` (${homeFormation})`:''}${homeCoach?` المدرب ${homeCoach}`:''}: ${homeXI.join('، ')}${homeSubs.length?` | الاحتياط: ${homeSubs.join('، ')}`:''}. ${awayAr}${awayFormation?` (${awayFormation})`:''}${awayCoach?` المدرب ${awayCoach}`:''}: ${awayXI.join('، ')}${awaySubs.length?` | الاحتياط: ${awaySubs.join('، ')}`:''}.`:`[شريحة 2 و3 — التشكيلة والبدلاء] تُعتمد التشكيلة الأساسية والاحتياط لمواجهة ${homeAr} ضد ${awayAr} فور صدورها رسمياً قبل انطلاق اللقاء.`;
        const s4=`[شريحة 4 — جدول الترتيب] ${standingsArLine()}`;
        baseCaption=isTikTok?`${s1} ${s4}`:`${s1}\n${s2}\n${s4}`;
        baseHashtags=`#ما_قبل_المباراة #تشكيلة_المباراة #كرة_القدم ${teamTags}${AR_COMP_TAGS[cid]?' '+AR_COMP_TAGS[cid]:' #مباريات'}`;
      }else if(type==='FULLTIME_ANALYSIS'){
        baseHeadline=`نهاية المباراة والحصيلة الكاملة: ${matchPair}`;
        let stageTxt='';
        if(srcSnap.match_status==='AET')stageTxt=' (بعد الأشواط الإضافية)';
        if(srcSnap.match_status==='PEN')stageTxt=ph!==null&&pa!==null?` (بركلات الترجيح ${ph}–${pa})`:' (بركلات الترجيح)';
        const s1=`[شريحة 1 — النتيجة النهائية] صافرة النهاية: ${homeAr} ${score} ${awayAr}${stageTxt}${venueName?` | الملعب: ${venueName}`:''}${refereeName?` | الحكم: ${refereeName}`:''}.`;
        const goalsAr=goalEvents.length?goalEvents.map(g=>`${arTeam(g.team_name)}: ${okName(g.player_name)} (${evMin(g)}'${okName(g.assist_player_name)?' صناعة '+okName(g.assist_player_name):''})`).join('، '):((known&&(Number(hg)+Number(ag))===0&&rawGoalCount===0)?'بدون أهداف مسجلة':'');
        const cardsAr=cardEvents.length?cardEvents.map(c=>`${okName(c.player_name)} (${str(c.event_detail)} ${evMin(c)}')`).join('، '):(rawCardCount===0?'بدون بطاقات بارزة':'');
        const s2=`[شريحة 2 — الأهداف والبطاقات والأحداث] ${[goalsAr?`الأهداف: ${goalsAr}`:'',cardsAr?`البطاقات: ${cardsAr}`:''].filter(Boolean).join(' | ')}.`;
        const statsAr=keyStatPairs.length?keyStatPairs.map(sp=>`${sp.labelAr}: ${homeAr} ${sp.hVal} - ${sp.aVal} ${awayAr}`).join(' | '):'الإحصائيات الرسمية مسجلة';
        const s3=`[شريحة 3 — إحصائيات المباراة] ${statsAr}.`;
        const s4=`[شريحة 4 — جدول الترتيب المحدث] ${standingsArLine()}`;
        baseCaption=isTikTok?`${s1}${goalsAr?` الأهداف: ${goalsAr}.`:''} ${s4}`:`${s1}\n${s2}\n${s3}\n${s4}`;
        baseHashtags=`#نهاية_المباراة #إحصائيات #كرة_القدم #نتائج ${teamTags}${AR_COMP_TAGS[cid]?' '+AR_COMP_TAGS[cid]:' #مباريات'}`;
      }else{
        baseHeadline=`تحديث مباراة: ${matchPair}`;
        baseCaption=`تحديث مسجل لمواجهة ${homeAr} ضد ${awayAr}. النتيجة المسجلة: ${score}.`;
        baseHashtags=`#كرة_القدم #مباريات #نتائج ${teamTags}${AR_COMP_TAGS[cid]?' '+AR_COMP_TAGS[cid]:''}`;
      }
    }else{
      const teamTags=`${enTag(home)} ${enTag(away)}`;
      baseHeadline=str(i.headline);
      let cleanSummary=str(i.summary)
        .replace(/\bA Own Goal\b/gi,'An Own Goal')
        .replace(/\ba own goal\b/g,'an own goal')
        .replace(/\b1-goal margin\b/gi,'single-goal margin')
    .replace(/(\d+\s*[-–]\s*\d+)\.\s*after penalties\.?\s*Penalties:\s*(\d+\s*[-–]\s*\d+)\.?/gi,'$1 ($2 on penalties).')
    .replace(/(\d+\s*[-–]\s*\d+)\.\s*(after extra time|after penalties)\.?/gi,'$1 ($2).')
    .replace(/\.{2,}/g,'.')
    .replace(/\s{2,}/g,' ')
    .trim();
      for(const m of cleanSummary.match(/\d+/g)||[])allowedNums.add(String(Number(m)));
      if(type==='GOAL_IMPACT'){
        if(isOwnGoal&&player&&cleanSummary.includes(`(${player})`)&&!cleanSummary.toLowerCase().includes('own goal by')){
          cleanSummary=cleanSummary.replace(`(${player})`,`(own goal by ${player})`);
        }else if(assist&&!isOwnGoal&&!isPenalty&&!cleanSummary.includes(assist)){
          if(player&&cleanSummary.includes(`(${player})`)){
            cleanSummary=cleanSummary.replace(`(${player})`,`(${player}, assisted by ${assist})`);
          }else if(player&&cleanSummary.includes(`by ${player}`)){
            cleanSummary=cleanSummary.replace(`by ${player}`,`by ${player} (assisted by ${assist})`);
          }else{
            cleanSummary+=` Assist: ${assist}.`;
          }
        }
        baseCaption=cleanSummary;
        baseHashtags=`#Goal #Football #MatchUpdate ${teamTags}${EN_COMP_TAGS[cid]?' '+EN_COMP_TAGS[cid]:' #FootballResults'}`;
      }else if(type==='PRE_MATCH_ANALYSIS'){
        baseHeadline=`Pre-Match Preview & Lineups: ${home} vs ${away}`;
        const s1=`${home} vs ${away}${compName?` | ${compName}`:''}${roundName?` (${roundName})`:''}${kickoffRiyadh?` | Kickoff: ${kickoffRiyadh}`:''}${venueName?` | Venue: ${venueName}${venueCity?' - '+venueCity:''}`:''}${refereeName?` | Referee: ${refereeName}`:''}.`;
        const s2=homeXI.length&&awayXI.length?`${home}${homeFormation?` (${homeFormation})`:''}${homeCoach?` Coach ${homeCoach}`:''}: ${homeXI.join(', ')}${homeSubs.length?` | Bench: ${homeSubs.join(', ')}`:''}. ${away}${awayFormation?` (${awayFormation})`:''}${awayCoach?` Coach ${awayCoach}`:''}: ${awayXI.join(', ')}${awaySubs.length?` | Bench: ${awaySubs.join(', ')}`:''}.`:`Official starting XI and bench for ${home} vs ${away} are updated upon official pre-match release.`;
        const s4=`${standingsEnLine()}`;
        baseCaption=isTikTok?`${s1} ${s4}`:`${s1}\n${s2}\n${s4}`;
        baseHashtags=`#PreMatch #Lineups #Football ${teamTags}${EN_COMP_TAGS[cid]?' '+EN_COMP_TAGS[cid]:' #MatchPreview'}`;
      }else if(type==='FULLTIME_ANALYSIS'&&known){
        baseHeadline=`Full-Time Report & Standings: ${home} ${scoreEn} ${away}`;
        const s1=`Full-Time: ${home} ${scoreEn} ${away}. ${cleanSummary}${venueName?` Venue: ${venueName}.`:''}${refereeName?` Referee: ${refereeName}.`:''}`;
        const goalsEn=goalEvents.length?goalEvents.map(g=>`${str(g.team_name)}: ${okName(g.player_name)} (${evMin(g)}'${okName(g.assist_player_name)?' ast. '+okName(g.assist_player_name):''})`).join(', '):((known&&(Number(hg)+Number(ag))===0&&rawGoalCount===0)?'No goals scored':'');
        const cardsEn=cardEvents.length?cardEvents.map(c=>`${okName(c.player_name)} (${str(c.event_detail)} ${evMin(c)}')`).join(', '):(rawCardCount===0?'No major cards':'');
        const s2=[goalsEn?`Goals: ${goalsEn}`:'',cardsEn?`Cards: ${cardsEn}`:''].filter(Boolean).join(' | ')+'.';
        const statsEn=keyStatPairs.length?keyStatPairs.map(sp=>`${sp.labelEn}: ${home} ${sp.hVal} - ${sp.aVal} ${away}`).join(' | '):'Official match statistics recorded';
        const s3=`${statsEn}.`;
        const s4=`${standingsEnLine()}`;
        baseCaption=isTikTok?`${s1}${goalsEn?` Goals: ${goalsEn}.`:''} ${s4}`:[s1,s2==='.'?'':s2,s3,s4].filter(Boolean).join('\n');
        baseHashtags=`#FullTime #MatchStats #Football #FootballResults ${teamTags}${EN_COMP_TAGS[cid]?' '+EN_COMP_TAGS[cid]:' #MatchUpdate'}`;
      }else if(type==='HALFTIME_ANALYSIS'&&known){
        baseCaption=`Half-time update: ${home} ${scoreEn} ${away}. ${cleanSummary}`;
        baseHashtags=`#HalfTime #Football #MatchUpdate ${teamTags}${EN_COMP_TAGS[cid]?' '+EN_COMP_TAGS[cid]:' #FootballResults'}`;
      }else if(type==='RED_CARD_IMPACT'){
        baseCaption=cleanSummary;
        baseHashtags=`#RedCard #Football #MatchUpdate ${teamTags}${EN_COMP_TAGS[cid]?' '+EN_COMP_TAGS[cid]:' #FootballResults'}`;
      }else{
        baseCaption=cleanSummary;
        baseHashtags=`#Football #MatchUpdate #FootballResults ${teamTags}${EN_COMP_TAGS[cid]?' '+EN_COMP_TAGS[cid]:''}`;
      }
    }
    const maxHeadline=180;
    const maxCaption=isTikTok?950:2200;
    for(const m of (baseHeadline+' '+baseCaption).match(/\d+/g)||[])allowedNums.add(String(Number(m)));
    const headline=clamp(isTikTok?`⚡ ${baseHeadline}`:baseHeadline,maxHeadline);
    const caption=clamp(
      ar
        ?(isTikTok?`لقطة سريعة | ${baseCaption} تابعنا للحظات الكروية السريعة!`:`${baseCaption} شاركنا قراءتك للمباراة في التعليقات.`)
        :(isTikTok?`Quick Match Flash | ${baseCaption} Follow for rapid match updates!`:`${baseCaption} Share your match takeaway in the comments.`),
      maxCaption
    );
    const hashtags=ar
      ?(isTikTok?`${baseHashtags} #تيك_توك_رياضي #ملخصات_كروية`:`${baseHashtags} #انستغرام_رياضي`)
      :(isTikTok?`${baseHashtags} #TikTokFootball #FootballShorts`:`${baseHashtags} #InstaFootball`);
    const visual_prompt=ar
      ?'تصميم أصلي بخلفية ملعب تجريدية ونص واضح لأسماء الفريقين والحقائق المسجلة فقط. لا تستخدم لقطات بث أو شعارات غير مرخصة.'
      :'Original abstract football background with clear typography for supplied team names and recorded facts only. No broadcast footage or unlicensed club logos.';
    if(!validateDraft(headline,caption,hashtags,maxHeadline,maxCaption,allowedNums)){
      allValid=false;
      break;
    }
    batchRecords.push({
      draft_key:v.draft_key,
      insight_key:str(i.insight_key),
      fixture_id:Number(fid),
      competition_id:Number(cid),
      content_type:type,
      platform:v.platform,
      language:v.language,
      headline,
      caption,
      hashtags,
      visual_prompt,
      media_type:isTikTok?'VIDEO':'IMAGE',
      generation_model:'RULE_TEMPLATE_V2',
      generation_status:'COMPLETED',
      approval_status:'PENDING',
      created_at:existing.get(v.draft_key)?.created_at||now,
      updated_at:now,
      // Regeneration of an existing draft is a new revision of the same draft_key (approval binds to the version).
      content_version:existing.get(v.draft_key)?Number(existing.get(v.draft_key).content_version||1)+1:1,
      details_json:JSON.stringify({
        source:'WF-13',
        generation_mode:'FREE_RULE_TEMPLATE_V3_CAROUSEL',
        post_format:['PRE_MATCH_ANALYSIS','FULLTIME_ANALYSIS'].includes(type)?'CAROUSEL_4_SLIDES':'SINGLE_CARD',
        ai_gateway_used:false,
        guardrails:{facts_only:true,no_broadcast_footage:true,no_unlicensed_logos:true,requires_manual_approval:true},
        validation:{passed:true,headline_len:headline.length,caption_len:caption.length,max_headline:maxHeadline,max_caption:maxCaption,numbers_verified:true},
        script_text:isTikTok?`${headline}\n${caption}`:'',
        source_insight:{
          insight_key:str(i.insight_key),
          change_key:str(i.change_key),
          classification_key:str(i.classification_key),
          fixture_id:Number(fid),
          competition_id:Number(cid),
          insight_type:type,
          home_team_name:home,
          away_team_name:away,
          home_team_name_ar:homeAr,
          away_team_name_ar:awayAr,
          home_goals:hg,
          away_goals:ag,
          match_minute:minVal,
          assist_player_name:assist||null,
          event_detail:str(d.event_detail||srcEvent.event_detail||'')||null
        }
      })
    });
  }
  if(!allValid){skipped++;continue;}
  records.push(...batchRecords);
  ack.push({source_row_id:rowId,insight_key:str(i.insight_key),insight_status:'COMPLETED'});
}
return[{json:{records,ack,new_count:records.length,completed_insights:ack.length,eligible_count:eligible,skipped_count:skipped,deferred_count:deferred,batch_limit:limit,generation_mode:'TEMPLATE',ai_used:false}}];
