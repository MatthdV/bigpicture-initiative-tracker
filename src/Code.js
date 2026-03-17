const AUTOMATION_ID = 'BPM';

const notificationEmails = ["redacted@example.com", "redacted@example.com", "redacted@example.com"];
const spreadSheet = SpreadsheetApp.getActive();

function heartbeat() {
  AutomationCatalogue.heartbeat(AUTOMATION_ID);
}

function updateData() {
  const startTime = new Date();
  const jobId = 'UpdateData';
  AutomationCatalogue.notifyJobStart(AUTOMATION_ID, jobId, null, AutomationCatalogue.getJobSeverity().HIGH, AutomationCatalogue.getJobFrequency().DAILY);

  try {
    const settings = getSettingsFromSheet();

    try {
      copySheetData(
        "1OffY4PFgO5VZuHOYtPWnGmURQJBkq2UGPFmIDgNAR-w",
        "Report Raw",
        "Report Raw"
      );
      Logger.log('Report Raw data refreshed successfully');
    } catch (copyError) {
      Logger.log(`Warning: Could not refresh Report Raw data: ${copyError.message}`);
      Logger.log('Continuing with existing Report Raw data...');
    }

    const rawReportData = ReportRaw.getRawReportData();

    // Validate data before processing
    if (!rawReportData || !Array.isArray(rawReportData)) {
      const error = new Error(`ReportRaw.getRawReportData() returned invalid data. Type: ${typeof rawReportData}, Value: ${rawReportData}`);
      Logger.log(error.toString());
      throw error;
    }

    Logger.log(`Processing ${rawReportData.length} rows from Report Raw`);
    generateReport(rawReportData, settings.averageMD);

    // @ts-ignore
    console.log(`Updating reports took ${Math.floor((new Date() - startTime) / 1000 / 60)} minutes`);
  } catch (e) {
    sendEmailNotifications(e, notificationEmails);
    AutomationCatalogue.notifyJobError(AUTOMATION_ID, jobId, e, new Date() - startTime);
    throw e;
  }

  AutomationCatalogue.notifyJobFinish(AUTOMATION_ID, jobId, new Date() - startTime);
}

function showInputDialog() {
  const ui = SpreadsheetApp.getUi();
  const result = ui.prompt("Enter initiative key", ui.ButtonSet.OK_CANCEL);

  // Process the user's response.
  const button = result.getSelectedButton();
  const text = result.getResponseText();
  if (button == ui.Button.OK) {
    return text;
  } else if (button == ui.Button.CANCEL) {
    // User clicked "Cancel".
  } else if (button == ui.Button.CLOSE) {
    // User clicked X in the title bar.
  }
}

function findEscalationsAndCreateTickets() {
  const startTime = new Date();
  const jobId = 'FindEscalationsAndCreateTickets';
  AutomationCatalogue.notifyJobStart(AUTOMATION_ID, jobId, null, AutomationCatalogue.getJobSeverity().HIGH, AutomationCatalogue.getJobFrequency().WEEKLY);

  // STEP 0: Ensure Report Raw data is fresh
  Logger.log('Refreshing Report Raw data...');
  const settings = getSettingsFromSheet();
  try {
    copySheetData(
      "1OffY4PFgO5VZuHOYtPWnGmURQJBkq2UGPFmIDgNAR-w",
      "Report Raw",
      "Report Raw"
    );
    Logger.log('Report Raw data refreshed successfully');
  } catch (copyError) {
    Logger.log(`Warning: Could not refresh Report Raw data: ${copyError.message}`);
    Logger.log('Continuing with existing Report Raw data...');
  }

  // PHASE 0: Build cache once (~28 seconds)
  Logger.log('Building escalation cache...');
  const cache = EscalationCache.build();

  // PHASE 1: Determine candidates (in-memory, ~0.5 seconds)
  Logger.log('Checking initiatives for escalations...');
  const escalatedInitiatives = EscalationInitiatives.checkAllInitiatives(cache);
  Logger.log(`Found ${escalatedInitiatives.length} escalation candidates`);

  if (escalatedInitiatives.length === 0) {
    Logger.log('No escalations to create. Proceeding to sync...');
  } else {
    // PHASE 2: Execute in batches of 10
    const BATCH_SIZE = 10;
    const weeklyTasks = EscalationInitiatives.getOrCreateWeeklyTask();
    Logger.log(`Found ${weeklyTasks.name} weekly tasks`);

    for (let start = 0; start < escalatedInitiatives.length; start += BATCH_SIZE) {
      const batch = escalatedInitiatives.slice(start, start + BATCH_SIZE);
      const batchNum = Math.floor(start / BATCH_SIZE) + 1;
      Logger.log(`=== Batch ${batchNum}: Processing ${batch.length} escalations ===`);

      for (const initiative of batch) {
        try {
          // Create ticket (n8n webhook)
          const response = EscalationInitiatives.createEscalationTicket(initiative, weeklyTasks);
          
          // Temporary debug - remove after confirming response format
          Logger.log(`[DEBUG] createEscalationTicket response: ${JSON.stringify(response)}`);
          
          // Task 6: Close superseded (cache-backed, no refetch)
          EscalationLogic.closeSupersededEscalations(
            initiative.data.featureKey,
            initiative.escalationLevel.level,
            cache
          );
          
          Utilities.sleep(3000); // Keep proven pacing
        } catch (e) {
          Logger.log(`ERROR creating escalation for ${initiative.data.featureKey}: ${e.message}`);
          Logger.log(`Stack: ${e.stack}`);
          // Continue with next initiative instead of aborting entire batch
          // Option: Could persist resume index here for retry capability
        }
      }

      Logger.log(`Batch ${batchNum} complete`);
      if (start + BATCH_SIZE < escalatedInitiatives.length) {
        Utilities.sleep(5000); // Longer pause between batches
      }
    }
  }
  EscalationInitiatives.syncAsanaWithGSheet();
  
  // Task 6: Sync tracking sheet from Asana
  EscalationLogic.syncTrackingFromAsana();
  
  // Post-process Escalation Report: Update hyperlinks and sort by ID (newest first)
  processEscalationReport();

  AutomationCatalogue.notifyJobFinish(AUTOMATION_ID, jobId, new Date() - startTime);
}

/**
 * Independent cleanup job: Closes escalation tasks for initiatives with status "Done" or "Won't Do"
 * Can be scheduled separately via trigger
 */
function cleanupClosedInitiatives() {
  const startTime = new Date();
  const jobId = 'CleanupClosedInitiatives';
  AutomationCatalogue.notifyJobStart(AUTOMATION_ID, jobId, null, AutomationCatalogue.getJobSeverity().MEDIUM, AutomationCatalogue.getJobFrequency().WEEKLY);

  try {
    // Refresh Report Raw data to ensure we have current initiative statuses
    Logger.log('Refreshing Report Raw data...');
    const settings = getSettingsFromSheet();
    try {
      copySheetData(
        "1OffY4PFgO5VZuHOYtPWnGmURQJBkq2UGPFmIDgNAR-w",
        "Report Raw",
        "Report Raw"
      );
      Logger.log('Report Raw data refreshed successfully');
    } catch (copyError) {
      Logger.log(`Warning: Could not refresh Report Raw data: ${copyError.message}`);
      Logger.log('Continuing with existing Report Raw data...');
    }

    // Close tasks for closed initiatives
    const closedCount = EscalationCleanup.closeTasksForClosedInitiatives();
    Logger.log(`Cleanup complete: Closed ${closedCount} tasks for closed initiatives`);

    AutomationCatalogue.notifyJobFinish(AUTOMATION_ID, jobId, new Date() - startTime);
  } catch (e) {
    sendEmailNotifications(e, notificationEmails);
    AutomationCatalogue.notifyJobError(AUTOMATION_ID, jobId, e, new Date() - startTime);
    throw e;
  }
}

/**
 * Independent cleanup job: Closes superseded escalation tasks (keeps only highest level)
 * Can be scheduled separately via trigger
 */
function cleanupSupersededEscalations() {
  const startTime = new Date();
  const jobId = 'CleanupSupersededEscalations';
  AutomationCatalogue.notifyJobStart(AUTOMATION_ID, jobId, null, AutomationCatalogue.getJobSeverity().MEDIUM, AutomationCatalogue.getJobFrequency().WEEKLY);

  try {
    // Close superseded escalations (doesn't need Report Raw refresh)
    const closedCount = EscalationCleanup.closeSupersededEscalations();
    Logger.log(`Cleanup complete: Closed ${closedCount} superseded escalation tasks`);

    AutomationCatalogue.notifyJobFinish(AUTOMATION_ID, jobId, new Date() - startTime);
  } catch (e) {
    sendEmailNotifications(e, notificationEmails);
    AutomationCatalogue.notifyJobError(AUTOMATION_ID, jobId, e, new Date() - startTime);
    throw e;
  }
}

/**
 * Independent job: Updates all open escalation tasks with Previous Re-estimation values
 * Parses "Approved Re-Estimate" from each task's description and updates the custom field
 * Runs separately from ticket creation (typically 2 hours after) to ensure reliability
 * Can be scheduled separately via trigger
 */
function updatePreviousReestimations() {
  const startTime = new Date();
  const jobId = 'UpdatePreviousReestimations';
  AutomationCatalogue.notifyJobStart(AUTOMATION_ID, jobId, null, AutomationCatalogue.getJobSeverity().MEDIUM, AutomationCatalogue.getJobFrequency().WEEKLY);

  try {
    const result = PreviousReestimationUpdate.runUpdateJob();
    Logger.log(`Update complete: Updated ${result.updated} tasks, skipped ${result.skipped}, failed ${result.failed}`);

    AutomationCatalogue.notifyJobFinish(AUTOMATION_ID, jobId, new Date() - startTime);
  } catch (e) {
    sendEmailNotifications(e, notificationEmails);
    AutomationCatalogue.notifyJobError(AUTOMATION_ID, jobId, e, new Date() - startTime);
    throw e;
  }
}

function testEscalation() {
  const initiativeKey = showInputDialog();
  Logger.log(initiativeKey);
  const escalatedInitiative =
    EscalationInitiatives.checkInitiative(initiativeKey);
  Logger.log(escalatedInitiative);
  if (!escalatedInitiative) {
    return;
  }
  const weeklyTasks = EscalationInitiatives.getOrCreateWeeklyTask();
  EscalationInitiatives.createEscalationTicket(
    escalatedInitiative,
    weeklyTasks
  );
  EscalationInitiatives.syncAsanaWithGSheet();
  processEscalationReport();
  Logger.log("Escalation ticket created");
}

function debugEscalation() {
  const escalatedInitiative = EscalationInitiatives.checkInitiative("QR-1048");
  const weeklyTasks = EscalationInitiatives.getOrCreateWeeklyTask(true);
  EscalationInitiatives.createEscalationTicket(
    escalatedInitiative,
    weeklyTasks,
    true
  );
}

/**
 * Test version of updateData without notifications
 * Use this in sandbox to test without sending emails or AutomationCatalogue notifications
 */
function testUpdateData() {
  const startTime = new Date();

  try {
    const settings = getSettingsFromSheet();

    try {
      copySheetData(
        "1OffY4PFgO5VZuHOYtPWnGmURQJBkq2UGPFmIDgNAR-w",
        "Report Raw",
        "Report Raw"
      );
      Logger.log('Report Raw data refreshed successfully');
    } catch (copyError) {
      Logger.log(`Warning: Could not refresh Report Raw data: ${copyError.message}`);
      Logger.log('Continuing with existing Report Raw data...');
    }

    const rawReportData = ReportRaw.getRawReportData();

    // Validate data before processing
    if (!rawReportData || !Array.isArray(rawReportData)) {
      const error = new Error(`ReportRaw.getRawReportData() returned invalid data. Type: ${typeof rawReportData}, Value: ${rawReportData}`);
      Logger.log(error.toString());
      throw error;
    }

    Logger.log(`Processing ${rawReportData.length} rows from Report Raw`);
    generateReport(rawReportData, settings.averageMD);

    Logger.log(`Updating reports took ${Math.floor((new Date() - startTime) / 1000 / 60)} minutes`);
    Logger.log("testUpdateData completed successfully - NO notifications sent");
  } catch (e) {
    Logger.log("Error in testUpdateData: " + e.toString());
    Logger.log("Stack: " + e.stack);
    // NO email notifications, NO AutomationCatalogue notifications
    throw e;
  }
}

/**
 * Dry-run test: Verifies PM/EM filter relaxation - QR-756 (both PM/EM N/A) reaches escalation candidates.
 * READ-ONLY: No tickets created, no n8n calls, no side effects.
 * Run from Script Editor, check View > Logs for result.
 */
function testPMEMFilterRelaxed() {
  const cache = EscalationCache.build();
  const result = EscalationInitiatives.checkAllInitiatives(cache);
  const qr756 = result.find(function (r) { return r.data.featureKey === "QR-756"; });
  if (qr756) {
    Logger.log("PASS: QR-756 is in escalation candidates (PM/EM filter relaxed)");
    Logger.log("Initiative: " + (qr756.data.feature || ""));
  } else {
    Logger.log("FAIL: QR-756 not found in escalation candidates");
  }
}
