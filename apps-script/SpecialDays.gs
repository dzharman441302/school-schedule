// One published programme per date. No draft text is stored in the public sheet.
function specialRow_(date) {
  const sh = getSpreadsheet_().getSheetByName('Особые_дни');
  const rows = sh ? sh.getDataRange().getDisplayValues() : [];
  const i = rows.findIndex((r,k) => k && normalizeDate_(r[0]) === date);
  const [,title='',text='',classes='',revision='',queued=''] = rows[i] || [];
  return {sh, row:i+1, data:{date,title,text,classes:classes.split(',').filter(Boolean),revision,queued:!!queued,design:rows[i]?.[6]?JSON.parse(rows[i][6]):null,photo:specialPhoto_(rows[i]||[],7)}};
}

function getSpecialDay(token,date) {
  assertSession_(token);
  validateIsoDate_(date);
  return specialRow_(date).data;
}

function changeSpecialDay(token,date,revision,action,input) {
  assertSession_(token);
  validateIsoDate_(date);
  const lock=LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    let {sh,row,data}=specialRow_(date);
    if (revision !== data.revision) throw new Error('Публикация изменилась. Откройте окно заново.');
    if (action==='remove' && row) sh.deleteRow(row);
    else if (action==='notify' && row) {
      if (date<isoToday_()) throw new Error('Дата уже прошла.');
      if (!data.queued) sh.getRange(row,6).setValue(revision);
    } else if (action==='publish') {
      const title=String(input.title||'').trim(), text=String(input.text||'').trim();
      if (!title || !text || title.length>100 || text.length>1200) throw new Error('Укажите заголовок до 100 знаков и текст до 1200 знаков.');
      const classes=[...new Set(input.classes)];
      const valid=new Set(getScheduleTable_().rows.map(r=>normalizeClass_(r[0])));
      if (classes.some(c=>!c || !valid.has(c))) throw new Error('Проверьте выбранные классы.');
      const {design,photo}=specialDesign_(input);
      if (row && JSON.stringify(design)===JSON.stringify(data.design) && photo===data.photo && title===data.title && text===data.text && classes.join()===data.classes.join()) return data;
      if (!sh) {
        sh=getSpreadsheet_().insertSheet('Особые_дни');
        sh.appendRow(['Дата','Заголовок','Текст','Классы','Версия','Очередь MAX']);
      }
      if(sh.getMaxColumns()<13)sh.insertColumnsAfter(sh.getMaxColumns(),13-sh.getMaxColumns());
      sh.getRange(1,7,1,7).setValues([['Оформление','Фото 1','Фото 2','Фото 3','Фото 4','Фото 5','Фото 6']]);
      sh.getRange(row||sh.getLastRow()+1,1,1,13).setNumberFormat('@').setValues([
        [date,"'"+title,"'"+text,classes.join(','),Utilities.getUuid(),'',JSON.stringify(design),...specialChunks_(photo)]
      ]);
    } else throw new Error('Публикация не найдена.');
    SpreadsheetApp.flush();
    return specialRow_(date).data;
  } finally {lock.releaseLock();}
}

function specialDesign_(input) {
  const d=input.design||{}, theme=d.theme||'plain';
  if (!['winter','bell','books','flag','spring','sport','lenina','school','custom','plain'].includes(theme)) throw new Error('Выберите оформление.');
  const photo=theme==='custom'?String(input.photo||''):'';
  if (theme==='custom' && (photo.length>240000 || !/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/=]+$/.test(photo))) throw new Error('Загрузите изображение заново.');
  if ((d.events||[]).length>8) throw new Error('Можно добавить до восьми мероприятий.');
  const events=(d.events||[]).map(e=>{
    const time=String(e.time||''), name=String(e.name||'').trim(), place=String(e.place||'').trim();
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)||!name||name.length>80||place.length>64) throw new Error('Для каждого мероприятия укажите время и название.');
    const date=String(e.date||'');
    if(date)validateIsoDate_(date);
    return {date,time,name,place};
  }).sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));
  return {design:{advance:d.advance!==false,theme,position:d.position==='background'?'background':'cover',shade:Math.min(90,Math.max(30,Number(d.shade)||60)),
    effect:['snow','lights','confetti'].includes(d.effect)?d.effect:'none',countdown:!!d.countdown,events},photo};
}
function specialChunks_(photo) {
  return Array.from({length:6},(_,i)=>photo.slice(i*40000,(i+1)*40000)).map(x=>x?'~'+x:'');
}
function specialPhoto_(row,start) {
  return row.slice(start,start+6).map(s=>String(s).replace(/^~/,'')).join('');
}
function specialTemplates(token,action,name,input) {
  assertSession_(token);
  const lock=LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh=daySheet_(dayPrivateSpreadsheet_(),'Шаблоны_особых_дней',['Имя','Макет','Фото 1','Фото 2','Фото 3','Фото 4','Фото 5','Фото 6']);
    const rows=sh.getDataRange().getDisplayValues().slice(1);
    const i=rows.findIndex(r=>r[0]===name);
    if(action==='load'){
      if(i<0)throw new Error('Шаблон не найден.');
      return {...JSON.parse(rows[i][1]),photo:specialPhoto_(rows[i],2)};
    }
    if(action==='save'){
      if(!name||name.length>60||/^[=+\-@']/.test(name))throw new Error('Введите название шаблона до 60 знаков.');
      const {design,photo}=specialDesign_(input);
      if(input.sourceDate)validateIsoDate_(input.sourceDate);
      const data={sourceDate:input.sourceDate||'',title:String(input.title||'').slice(0,100),text:String(input.text||'').slice(0,1200),design,classes:input.classes||[]};
      sh.getRange(i<0?sh.getLastRow()+1:i+2,1,1,8).setNumberFormat('@').setValues([[name,JSON.stringify(data),...specialChunks_(photo)]]);
      if(i<0)rows.push([name]);
    } else if(action==='delete'&&i>=0){sh.deleteRow(i+2);rows.splice(i,1);}
    return rows.map(r=>r[0]).filter(Boolean);
  } finally {lock.releaseLock();}
}
