createTriggers();

function createTriggers() {
  if (
    ScriptApp.getProjectTriggers().filter(
      (t) => t.getHandlerFunction() == "updateData"
    ).length === 0
  ) {
    ScriptApp.newTrigger("updateData").timeBased().everyDays(1).atHour(1).nearMinute(0).create();
    Logger.log("updateData trigger added (01:00 AM)");
  }

  if (
    ScriptApp.getProjectTriggers().filter(
      (t) => t.getHandlerFunction() == "findEscalationsAndCreateTickets"
    ).length === 0
  ) {
    ScriptApp.newTrigger("findEscalationsAndCreateTickets")
      .timeBased()
      .everyWeeks(1)
      .onWeekDay(ScriptApp.WeekDay.TUESDAY)
      .atHour(2)
      .nearMinute(30)
      .create();
    Logger.log("findEscalationsAndCreateTickets trigger added (02:30 AM)");
  }

  if (
    ScriptApp.getProjectTriggers().filter(
      (t) => t.getHandlerFunction() == "updatePreviousReestimations"
    ).length === 0
  ) {
    ScriptApp.newTrigger("updatePreviousReestimations")
      .timeBased()
      .everyWeeks(1)
      .onWeekDay(ScriptApp.WeekDay.TUESDAY)
      .atHour(4)
      .nearMinute(30)
      .create();
    Logger.log("updatePreviousReestimations trigger added (04:30 AM)");
  }

  if (
    ScriptApp.getProjectTriggers().filter(
      (t) => t.getHandlerFunction() == "sheetOpen"
    ).length === 0
  ) {
    const spreadSheet = SpreadsheetApp.getActive();
    ScriptApp.newTrigger("sheetOpen")
      .forSpreadsheet(spreadSheet)
      .onOpen()
      .create();
    Logger.log("sheetOpen trigger added");
  }
}

function sheetOpen(e) {
  const spreadSheet = SpreadsheetApp.getActive();
  const menuItems = [
    {
      name: "Refresh source data",
      functionName: "updateData",
    },
    {
      name: "Test escalation",
      functionName: "testEscalation",
    },
    {
      name: "Align Escalation Report",
      functionName: "processEscalationReport",
    },
  ];
  spreadSheet.addMenu("Reports", menuItems);

  // Auto-format Escalation Report with 60-second debounce (prevents 4x execution)
  const cache = CacheService.getScriptCache();
  const lastRun = cache.get('escalationReport_lastProcessed');
  const now = new Date().getTime();

  if (!lastRun || (now - parseInt(lastRun)) > 60000) {
    cache.put('escalationReport_lastProcessed', now.toString(), 300);
    try {
      processEscalationReport();
    } catch (error) {
      Logger.log('sheetOpen: processEscalationReport error: ' + error.toString());
    }
  }
}
