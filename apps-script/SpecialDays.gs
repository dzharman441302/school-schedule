// One published programme per date. No draft text is stored in the public sheet.
function specialRow_(date) {
  const sh = getSpreadsheet_().getSheetByName('Особые_дни');
  const rows = sh ? sh.getDataRange().getDisplayValues() : [];
  const i = rows.findIndex((r,k) => k && normalizeDate_(r[0]) === date);
  const [,title='',text='',classes='',revision='',queued=''] = rows[i] || [];
  return {sh, row:i+1, data:{date,title,text,classes:classes.split(',').filter(Boolean),revision,queued:!!queued}};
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
      if (row && title===data.title && text===data.text && classes.join()===data.classes.join()) return data;
      if (!sh) {
        sh=getSpreadsheet_().insertSheet('Особые_дни');
        sh.appendRow(['Дата','Заголовок','Текст','Классы','Версия','Очередь MAX']);
      }
      sh.getRange(row||sh.getLastRow()+1,1,1,6).setNumberFormat('@').setValues([
        [date,"'"+title,"'"+text,classes.join(','),Utilities.getUuid(),'']
      ]);
    } else throw new Error('Публикация не найдена.');
    SpreadsheetApp.flush();
    return specialRow_(date).data;
  } finally {lock.releaseLock();}
}
