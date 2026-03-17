/**
 * TestEscalationPreview.js
 * 
 * ═══════════════════════════════════════════════════════════════════════════
 * FULLY INDEPENDENT TEST SCRIPT - NO DEPENDENCIES ON ESCALATION FOLDER
 * ═══════════════════════════════════════════════════════════════════════════
 * 
 * DRY-RUN test script that simulates the full findEscalationsAndCreateTickets workflow
 * Shows exactly what escalations WOULD be created without actually creating them.
 * 
 * This script is completely self-contained and does not depend on:
 * - EscalationLogic.js
 * - Cleanup.js
 * - EscalationCache.js
 * - Or any other file in the Escalation/ folder
 * 
 * It only depends on:
 * - ReportRaw (Sheet/ReportRaw.js) - for getting initiative data
 * - AsanaAPI (API/Asana.js) - for fetching Asana tasks
 * - TaskDTO (Utils/DTO.js) - for parsing task data
 * - retrieveTokens (Utils/Authentication.js) - for API tokens
 * - getEscalationLevels (Escalation/Rules.js) - for escalation thresholds
 * 
 * ═══════════════════════════════════════════════════════════════════════════
 * AVAILABLE FUNCTIONS:
 * ═══════════════════════════════════════════════════════════════════════════
 * 
 * 1. quickEscalationSummary()
 *    ► RECOMMENDED: Run this first!
 *    ► Fast overview in 1-2 minutes
 *    ► Shows count, breakdown by level, and complete list
 *    ► Perfect for daily checks before the actual job runs
 * 
 * 2. testEscalationPreview()
 *    ► Full detailed preview with all information
 *    ► Takes 3-5 minutes to complete
 *    ► Shows step-by-step filter application
 *    ► Displays detailed information for each escalation
 *    ► Includes Task 4/5/6 details and webhook payloads
 * 
 * 3. testSpecificInitiative('QR-XXXX')
 *    ► Test a single initiative in detail
 *    ► Shows which filters it passes/fails
 *    ► Displays full escalation preview if it would be created
 * 
 * ═══════════════════════════════════════════════════════════════════════════
 * TYPICAL WORKFLOW:
 * ═══════════════════════════════════════════════════════════════════════════
 * 
 * Monday morning (before automated job runs):
 *   1. Run quickEscalationSummary() - see how many will be created
 *   2. Review the list and note any concerns
 *   3. (Optional) Run testSpecificInitiative('QR-XXXX') for any specific ones
 *   4. (Optional) Run testEscalationPreview() for full details if needed
 * 
 * ═══════════════════════════════════════════════════════════════════════════
 */

// ============================================================================
// CONFIGURATION (duplicated here to be independent)
// ============================================================================
const _TEST_ESCALATION_SECTION_GID = '1209055390087062';
const _TEST_TRACKING_SHEET_NAME = 'Escalation_Tracking';

// ============================================================================
// INTERNAL HELPER FUNCTIONS (all prefixed with _test_ to avoid conflicts)
// ============================================================================

/**
 * Gets or creates the Escalation_Tracking sheet
 * @private
 */
function _test_getOrCreateTrackingSheet() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = spreadsheet.getSheetByName(_TEST_TRACKING_SHEET_NAME);
  
  if (!sheet) {
    sheet = spreadsheet.insertSheet(_TEST_TRACKING_SHEET_NAME);
    
    // Set headers
    const headers = [
      'Jira Key',
      'Last Alert Level',
      'Last Alert Date',
      'Max Approved Level',
      'Approved Reestimate',
      'Last Sync'
    ];
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    
    // Freeze header row
    sheet.setFrozenRows(1);
  }
  
  return sheet;
}

/**
 * Gets escalation level from burn rate percentage (independent implementation)
 * @private
 */
function _test_getEscalationLevel(burnRate) {
  const escalationLevels = getEscalationLevels(); // From Rules.js - this is the only dependency we keep
  for (let i = escalationLevels.length - 1; i >= 0; i--) {
    if (burnRate >= escalationLevels[i].threshold) {
      return escalationLevels[i].level;
    }
  }
  return 0;
}

/**
 * Finds escalated initiatives (independent implementation)
 * @private
 */
function _test_findEscalatedInitiatives(initiatives) {
  const escalationLevels = getEscalationLevels();
  const result = [];

  initiatives.forEach((initiative) => {
    // Convert MDs to hours (8 hours per MD)
    const hoursSpent = initiative.totalMDs * 8;
    const originalEstimate = initiative.manualOriginalEstimate;
    const approvedReEstimate = initiative.approvedReEstimate;
    const estimate =
      approvedReEstimate && approvedReEstimate > 0
        ? approvedReEstimate
        : originalEstimate;

    // Skip if no estimate available
    if (!estimate) return;

    // Calculate percentage spent relative to estimate
    const percentageSpent = (hoursSpent / estimate) * 100;

    // Find highest applicable escalation level
    let escalationLevel = null;
    for (let i = escalationLevels.length - 1; i >= 0; i--) {
      if (percentageSpent >= escalationLevels[i].threshold) {
        escalationLevel = escalationLevels[i];
        break;
      }
    }

    // Add to result if escalation needed
    if (escalationLevel) {
      result.push({
        data: initiative,
        percentageSpent: percentageSpent,
        escalationLevel: escalationLevel,
        hoursSpent: hoursSpent,
        originalEstimate: estimate,
      });
    }
  });

  return result;
}

/**
 * Gets Asana escalation tasks (independent implementation)
 * @private
 */
function _test_getAsanaEscalationTasks() {
  const { asanaApiToken } = retrieveTokens();
  const asana = AsanaAPI(asanaApiToken);
  const sectionTasks = asana.getSectionTasks(_TEST_ESCALATION_SECTION_GID);
  const tasks = [];
  for (const sectionTask of sectionTasks) {
    const subtasks = asana.getSubtasks(sectionTask.gid);
    tasks.push(...subtasks.map((subtask) => TaskDTO(subtask)));
  }
  return tasks;
}

/**
 * Checks if escalation should be created (independent implementation of Task 4 logic)
 * @private
 */
function _test_shouldCreateEscalation(jiraKey, currentLevel, hasApprovedReestimate, maxApprovedMap, openEscalationsMap) {
  // Check 1: Level regression - has this level already been approved?
  const maxApproved = maxApprovedMap.get(jiraKey) || 0;
  if (currentLevel <= maxApproved) {
    return { pass: false, reason: 'level_regression', maxApproved };
  }
  
  // Check 2: Duplicate - is there already an open task at this exact level?
  const openTaskKey = `${jiraKey}_${currentLevel}`;
  if (openEscalationsMap.has(openTaskKey)) {
    return { pass: false, reason: 'duplicate', maxApproved };
  }
  
  // Check 3: Skip Level 1 if re-estimated (wait for 80%)
  if (hasApprovedReestimate && currentLevel === 1) {
    return { pass: false, reason: 'reestimate_skip_level1', maxApproved };
  }
  
  return { pass: true, reason: 'ok', maxApproved };
}

/**
 * Gets max approved level for an initiative (independent implementation)
 * @private
 */
function _test_getMaxApprovedLevel(jiraKey, trackingData) {
  for (let i = 1; i < trackingData.length; i++) {
    if (trackingData[i][0] === jiraKey) {
      return trackingData[i][3] || 0; // Column D: Max Approved Level
    }
  }
  return 0;
}

/**
 * Gets previous re-estimation for an initiative (independent implementation)
 * @private
 */
function _test_getPreviousReestimation(jiraKey, trackingData) {
  for (let i = 1; i < trackingData.length; i++) {
    if (trackingData[i][0] === jiraKey) {
      return trackingData[i][4] || null; // Column E: Approved Reestimate
    }
  }
  return null;
}

/**
 * Finds tasks that would be closed (superseded) - independent implementation
 * @private
 */
function _test_findSupersededTasks(jiraKey, newLevel, asanaTasks) {
  // Find open tasks for this initiative at lower levels
  const tasksToClose = asanaTasks.filter(task => {
    if (task.completed) return false;
    if (task.JIRA_KEY !== jiraKey) return false;
    
    const taskLevel = task.escalationLevel?.level || 0;
    return taskLevel < newLevel;
  });
  
  return tasksToClose.map(task => ({
    gid: task.gid,
    name: task.name,
    level: task.escalationLevel?.level || 0
  }));
}

/**
 * Builds detailed information about what would be created
 * @private
 */
function _test_buildEscalationDetail(initiative, index, asanaTasksMap, asanaTasks, trackingData) {
  const jiraKey = initiative.data.featureKey;
  const level = initiative.escalationLevel.level;
  const percentage = Math.round(initiative.percentageSpent);
  
  // Get previous re-estimation from tracking sheet
  const previousReest = _test_getPreviousReestimation(jiraKey, trackingData);
  
  // Get max approved level from tracking sheet
  const maxApprovedLevel = _test_getMaxApprovedLevel(jiraKey, trackingData);
  
  // Get existing tasks
  const existingTask = asanaTasksMap.get(jiraKey);
  
  // Check what superseded tasks would be closed
  const supersededTasks = _test_findSupersededTasks(jiraKey, level, asanaTasks);
  
  return {
    index: index,
    jiraKey: jiraKey,
    initiativeTitle: initiative.data.feature,
    status: initiative.data.status,
    level: level,
    percentage: percentage,
    thresholdDescription: initiative.escalationLevel.description,
    hoursSpent: Math.round(initiative.hoursSpent),
    estimate: Math.round(initiative.originalEstimate),
    productManager: initiative.data.productManager,
    engineeringManager: initiative.data.engineeringManager,
    labels: initiative.data.labels,
    previousReestimation: previousReest,
    maxApprovedLevel: maxApprovedLevel,
    existingHighestTask: existingTask ? {
      gid: existingTask.gid,
      level: existingTask.escalationLevel?.level || 0,
      completed: existingTask.completed
    } : null,
    supersededTasksToClose: supersededTasks,
    webhookPayload: {
      data: initiative.data,
      percentageSpent: initiative.percentageSpent,
      escalationLevel: initiative.escalationLevel,
      hoursSpent: initiative.hoursSpent,
      originalEstimate: initiative.originalEstimate
    }
  };
}

/**
 * Prints formatted escalation detail
 * @private
 */
function _test_printEscalationDetail(detail) {
  console.log(`┌─ Escalation #${detail.index} ─────────────────────────────────────────────────`);
  console.log(`│`);
  console.log(`│ Initiative:  ${detail.jiraKey} - ${detail.initiativeTitle}`);
  console.log(`│ Status:      ${detail.status}`);
  console.log(`│ PM:          ${detail.productManager}`);
  console.log(`│ EM:          ${detail.engineeringManager}`);
  console.log(`│ Labels:      ${detail.labels || 'N/A'}`);
  console.log(`│`);
  console.log(`│ ESCALATION DETAILS:`);
  console.log(`│   Level:              ${detail.level} (${detail.percentage}%)`);
  console.log(`│   Threshold:          ${detail.thresholdDescription}`);
  console.log(`│   Hours Spent:        ${detail.hoursSpent}h`);
  console.log(`│   Estimate:           ${detail.estimate}h`);
  console.log(`│`);
  console.log(`│ TASK 4 CHECKS:`);
  console.log(`│   Max Approved Level: ${detail.maxApprovedLevel}`);
  console.log(`│   Existing Task:      ${detail.existingHighestTask ? `Level ${detail.existingHighestTask.level} (${detail.existingHighestTask.completed ? 'Completed' : 'Open'})` : 'None'}`);
  console.log(`│   ✓ Passes: New level ${detail.level} > max approved ${detail.maxApprovedLevel}`);
  console.log(`│`);
  console.log(`│ TASK 5 (Previous Re-estimation):`);
  console.log(`│   Previous Re-est:    ${detail.previousReestimation ? detail.previousReestimation + 'h' : 'N/A'}`);
  console.log(`│   ${detail.previousReestimation ? '→ Would update task with this value' : '→ No previous re-estimation to set'}`);
  console.log(`│`);
  console.log(`│ TASK 6 (Superseded Tasks):`);
  if (detail.supersededTasksToClose.length === 0) {
    console.log(`│   No lower-level tasks to close`);
  } else {
    console.log(`│   Would close ${detail.supersededTasksToClose.length} lower-level task(s):`);
    detail.supersededTasksToClose.forEach(task => {
      console.log(`│     - Level ${task.level}: ${task.name}`);
    });
  }
  console.log(`│`);
  console.log(`│ N8N WEBHOOK:`);
  console.log(`│   Endpoint:  /f379282f-f3bf-4149-9001-48418a2f5cd0`);
  console.log(`│   Method:    POST`);
  console.log(`│   Payload:   ${JSON.stringify(detail.webhookPayload).length} bytes`);
  console.log(`│`);
  console.log(`└────────────────────────────────────────────────────────────────`);
  console.log('');
}

// ============================================================================
// PUBLIC FUNCTIONS
// ============================================================================

/**
 * Full detailed escalation preview test
 */
function testEscalationPreview() {
  console.log('');
  console.log('════════════════════════════════════════════════════════════════');
  console.log('   ESCALATION PREVIEW TEST - DRY RUN MODE');
  console.log('   No actual escalations will be created');
  console.log('════════════════════════════════════════════════════════════════');
  console.log('');
  
  const testResults = {
    timestamp: new Date(),
    totalInitiativesChecked: 0,
    totalEscalationsFound: 0,
    escalationsPassedFilters: 0,
    escalationsBlocked: 0,
    escalationDetails: [],
    filterReasons: {
      allowedQuarters: 0,
      allowedStatuses: 0,
      hasPMorEM: 0,
      newEscalationLevel: 0,
      task4_duplicatePrevention: 0,
      task4_levelRegression: 0,
      task4_reestimateSkipLevel1: 0,
      qr899Special: 0
    }
  };
  
  try {
    // STEP 0: Report current date and time
    console.log(`Test Run Date: ${testResults.timestamp.toLocaleString()}`);
    console.log('');
    
    // STEP 1: Get fresh Report Raw data (read-only, no copying)
    console.log('━━━ STEP 1: Loading Report Raw Data ━━━');
    const rawReportData = ReportRaw.getRawReportData();
    testResults.totalInitiativesChecked = rawReportData.length;
    console.log(`✓ Loaded ${rawReportData.length} initiatives from Report Raw`);
    console.log('');
    
    // STEP 2: Find escalated initiatives (before filters)
    console.log('━━━ STEP 2: Finding Escalated Initiatives (Raw) ━━━');
    const allEscalatedInitiatives = _test_findEscalatedInitiatives(rawReportData);
    testResults.totalEscalationsFound = allEscalatedInitiatives.length;
    console.log(`✓ Found ${allEscalatedInitiatives.length} initiatives that crossed escalation thresholds`);
    console.log('');
    
    if (allEscalatedInitiatives.length === 0) {
      console.log('✓ No escalations found. Test complete.');
      return testResults;
    }
    
    // STEP 3: Get Asana escalation tasks (for filtering)
    console.log('━━━ STEP 3: Loading Existing Asana Escalation Tasks ━━━');
    const asanaTasks = _test_getAsanaEscalationTasks();
    console.log(`✓ Loaded ${asanaTasks.length} existing escalation tasks from Asana`);
    
    // Build map of highest level per initiative
    const asanaTasksMap = new Map();
    asanaTasks.forEach((task) => {
      if (!task.JIRA_KEY) return;
      const existingTask = asanaTasksMap.get(task.JIRA_KEY);
      if (
        !existingTask ||
        task.escalationLevel.level > existingTask.escalationLevel.level
      ) {
        asanaTasksMap.set(task.JIRA_KEY, task);
      }
    });
    console.log(`✓ Mapped ${asanaTasksMap.size} unique initiatives with existing tasks`);
    console.log('');
    
    // STEP 4: Apply filters (mimicking checkAllInitiatives logic)
    console.log('━━━ STEP 4: Applying Filters ━━━');
    console.log('');
    
    let currentFiltered = allEscalatedInitiatives;
    
    // Filter 1: Allowed Quarters
    console.log('Filter 1: Allowed Quarters (permanent, 24q4, 25q1, 25q2, 25q3, 25q4)');
    const afterQuarters = currentFiltered.filter((initiative) => {
      const haystack = `${initiative.data.feature ?? ''} ${initiative.data.labels ?? ''}`.toLowerCase();
      const allowed = ["permanent", "24q4", "25q1", "25q2", "25q3", "25q4"];
      const passes = allowed.some(q => haystack.includes(q));
      if (!passes) testResults.filterReasons.allowedQuarters++;
      return passes;
    });
    console.log(`  Before: ${currentFiltered.length} | After: ${afterQuarters.length} | Blocked: ${currentFiltered.length - afterQuarters.length}`);
    currentFiltered = afterQuarters;
    
    // Filter 2: Allowed Statuses
    console.log('Filter 2: Allowed Statuses (To Do, In Progress)');
    const afterStatuses = currentFiltered.filter((initiative) => {
      const passes = ["to do", "in progress"].includes(initiative.data.status.toLowerCase());
      if (!passes) testResults.filterReasons.allowedStatuses++;
      return passes;
    });
    console.log(`  Before: ${currentFiltered.length} | After: ${afterStatuses.length} | Blocked: ${currentFiltered.length - afterStatuses.length}`);
    currentFiltered = afterStatuses;
    
    // Filter 3: Has PM or EM
    console.log('Filter 3: Has PM or EM assigned');
    const afterPMEM = currentFiltered.filter((initiative) => {
      const passes = initiative.data.productManager !== "N/A" || initiative.data.engineeringManager !== "N/A";
      if (!passes) testResults.filterReasons.hasPMorEM++;
      return passes;
    });
    console.log(`  Before: ${currentFiltered.length} | After: ${afterPMEM.length} | Blocked: ${currentFiltered.length - afterPMEM.length}`);
    currentFiltered = afterPMEM;
    
    // Filter 4: New Escalation Level (higher than existing)
    console.log('Filter 4: New Escalation Level (must be higher than existing)');
    const afterNewLevel = currentFiltered.filter((initiative) => {
      const asanaTask = asanaTasksMap.get(initiative.data.featureKey);
      if (!asanaTask) return true; // No existing task = passes
      const passes = initiative.escalationLevel.level > asanaTask.escalationLevel.level;
      if (!passes) testResults.filterReasons.newEscalationLevel++;
      return passes;
    });
    console.log(`  Before: ${currentFiltered.length} | After: ${afterNewLevel.length} | Blocked: ${currentFiltered.length - afterNewLevel.length}`);
    currentFiltered = afterNewLevel;
    
    // Filter 5: Task 4 - shouldCreateEscalation (Duplicate & Regression Prevention)
    console.log('Filter 5: Task 4 - Duplicate & Level Regression Prevention');
    console.log('  → Pre-loading tracking data and building cache...');
    
    // PRE-LOAD: Get tracking sheet data once
    const trackingSheet = _test_getOrCreateTrackingSheet();
    const trackingData = trackingSheet.getDataRange().getValues();
    console.log(`  → Loaded ${trackingData.length - 1} entries from Escalation_Tracking sheet`);
    
    // Build quick-lookup map for max approved levels
    const maxApprovedLevelMap = new Map();
    for (let i = 1; i < trackingData.length; i++) {
      const jiraKey = trackingData[i][0];
      const maxApproved = trackingData[i][3] || 0;
      if (jiraKey) {
        maxApprovedLevelMap.set(jiraKey, maxApproved);
      }
    }
    
    // Build map of open escalations by initiative and level
    const openEscalationsMap = new Map();
    asanaTasks.forEach(task => {
      if (task.completed || !task.JIRA_KEY) return;
      
      const key = `${task.JIRA_KEY}_${task.escalationLevel?.level || 0}`;
      openEscalationsMap.set(key, task);
    });
    
    console.log(`  → Built cache with ${maxApprovedLevelMap.size} max approved levels`);
    console.log(`  → Built cache with ${openEscalationsMap.size} open escalation tasks`);
    console.log('  → Applying Task 4 checks (fast mode)...');
    
    // Now filter using cached data (fast!)
    const afterTask4 = currentFiltered.filter((initiative) => {
      const jiraKey = initiative.data.featureKey;
      const currentLevel = initiative.escalationLevel.level;
      const hasApprovedReestimate = initiative.data.approvedReEstimate > 0;
      
      const result = _test_shouldCreateEscalation(
        jiraKey, 
        currentLevel, 
        hasApprovedReestimate, 
        maxApprovedLevelMap, 
        openEscalationsMap
      );
      
      if (!result.pass) {
        if (result.reason === 'level_regression') {
          testResults.filterReasons.task4_levelRegression++;
        } else if (result.reason === 'duplicate') {
          testResults.filterReasons.task4_duplicatePrevention++;
        } else if (result.reason === 'reestimate_skip_level1') {
          testResults.filterReasons.task4_reestimateSkipLevel1++;
        }
      }
      
      return result.pass;
    });
    
    console.log(`  Before: ${currentFiltered.length} | After: ${afterTask4.length} | Blocked: ${currentFiltered.length - afterTask4.length}`);
    currentFiltered = afterTask4;
    
    // Filter 6: QR-899 Special Rule (skip if level < 3)
    console.log('Filter 6: QR-899 Special Rule (must be level 3+)');
    const afterQR899 = currentFiltered.filter((initiative) => {
      const passes = !(
        initiative.data.initiativeKey === "QR-899" &&
        initiative.escalationLevel.level < 3
      );
      if (!passes) testResults.filterReasons.qr899Special++;
      return passes;
    });
    console.log(`  Before: ${currentFiltered.length} | After: ${afterQR899.length} | Blocked: ${currentFiltered.length - afterQR899.length}`);
    currentFiltered = afterQR899;
    
    console.log('');
    testResults.escalationsPassedFilters = currentFiltered.length;
    testResults.escalationsBlocked = testResults.totalEscalationsFound - testResults.escalationsPassedFilters;
    
    // STEP 5: Build detailed preview for each escalation that would be created
    console.log('━━━ STEP 5: Building Escalation Preview ━━━');
    console.log('');
    
    if (currentFiltered.length === 0) {
      console.log('✓ No escalations passed all filters. Nothing would be created.');
      console.log('');
    } else {
      console.log(`✓ ${currentFiltered.length} escalation(s) would be created:`);
      console.log('');
      
      currentFiltered.forEach((initiative, index) => {
        const detail = _test_buildEscalationDetail(initiative, index + 1, asanaTasksMap, asanaTasks, trackingData);
        testResults.escalationDetails.push(detail);
        _test_printEscalationDetail(detail);
      });
    }
    
    // STEP 6: Summary
    console.log('');
    console.log('════════════════════════════════════════════════════════════════');
    console.log('   TEST SUMMARY');
    console.log('════════════════════════════════════════════════════════════════');
    console.log('');
    console.log(`Total Initiatives Checked:        ${testResults.totalInitiativesChecked}`);
    console.log(`Total Escalations Found (Raw):    ${testResults.totalEscalationsFound}`);
    console.log(`Escalations Passed All Filters:   ${testResults.escalationsPassedFilters}`);
    console.log(`Escalations Blocked:              ${testResults.escalationsBlocked}`);
    console.log('');
    console.log('Blocked By Filter:');
    console.log(`  - Allowed Quarters:             ${testResults.filterReasons.allowedQuarters}`);
    console.log(`  - Allowed Statuses:             ${testResults.filterReasons.allowedStatuses}`);
    console.log(`  - Has PM or EM:                 ${testResults.filterReasons.hasPMorEM}`);
    console.log(`  - New Escalation Level:         ${testResults.filterReasons.newEscalationLevel}`);
    console.log(`  - Task 4 (Level Regression):    ${testResults.filterReasons.task4_levelRegression}`);
    console.log(`  - Task 4 (Duplicate):           ${testResults.filterReasons.task4_duplicatePrevention}`);
    console.log(`  - Task 4 (Reest. Skip Lvl 1):   ${testResults.filterReasons.task4_reestimateSkipLevel1}`);
    console.log(`  - QR-899 Special Rule:          ${testResults.filterReasons.qr899Special}`);
    console.log('');
    console.log('════════════════════════════════════════════════════════════════');
    console.log('   TEST COMPLETE - NO ACTUAL ESCALATIONS WERE CREATED');
    console.log('════════════════════════════════════════════════════════════════');
    console.log('');
    
    return testResults;
    
  } catch (e) {
    console.error('');
    console.error('✗ ERROR during test:');
    console.error(`  Message: ${e.message}`);
    console.error(`  Stack: ${e.stack}`);
    console.error('');
    throw e;
  }
}

/**
 * Quick test for a specific initiative
 * Usage: testSpecificInitiative('QR-1297')
 */
function testSpecificInitiative(jiraKey) {
  console.log('');
  console.log('════════════════════════════════════════════════════════════════');
  console.log(`   TESTING SPECIFIC INITIATIVE: ${jiraKey}`);
  console.log('════════════════════════════════════════════════════════════════');
  console.log('');
  
  try {
    // Get initiative data
    const rawReportData = ReportRaw.getRawReportData();
    const initiative = rawReportData.find(i => i.featureKey === jiraKey);
    
    if (!initiative) {
      console.log(`✗ Initiative ${jiraKey} not found in Report Raw data`);
      return null;
    }
    
    console.log(`✓ Found initiative: ${initiative.feature}`);
    console.log(`  Status: ${initiative.status}`);
    console.log(`  PM: ${initiative.productManager}`);
    console.log(`  EM: ${initiative.engineeringManager}`);
    console.log('');
    
    // Check if escalated
    const escalated = _test_findEscalatedInitiatives([initiative]);
    
    if (escalated.length === 0) {
      console.log('✗ This initiative has not crossed any escalation thresholds');
      console.log('');
      console.log('Current Stats:');
      console.log(`  Hours Spent: ${Math.round(initiative.totalMDs * 8)}h`);
      console.log(`  Estimate: ${initiative.approvedReEstimate || initiative.manualOriginalEstimate}h`);
      const percentage = ((initiative.totalMDs * 8) / (initiative.approvedReEstimate || initiative.manualOriginalEstimate)) * 100;
      console.log(`  Percentage: ${Math.round(percentage)}%`);
      return null;
    }
    
    const escalatedInitiative = escalated[0];
    console.log(`✓ Initiative has crossed escalation threshold`);
    console.log(`  Level: ${escalatedInitiative.escalationLevel.level}`);
    console.log(`  Percentage: ${Math.round(escalatedInitiative.percentageSpent)}%`);
    console.log('');
    
    // Load data for checks
    const asanaTasks = _test_getAsanaEscalationTasks();
    const asanaTasksMap = new Map();
    asanaTasks.forEach((task) => {
      if (!task.JIRA_KEY) return;
      const existingTask = asanaTasksMap.get(task.JIRA_KEY);
      if (!existingTask || task.escalationLevel.level > existingTask.escalationLevel.level) {
        asanaTasksMap.set(task.JIRA_KEY, task);
      }
    });
    
    const trackingSheet = _test_getOrCreateTrackingSheet();
    const trackingData = trackingSheet.getDataRange().getValues();
    
    // Build maps for Task 4 check
    const maxApprovedLevelMap = new Map();
    for (let i = 1; i < trackingData.length; i++) {
      const key = trackingData[i][0];
      const maxApproved = trackingData[i][3] || 0;
      if (key) {
        maxApprovedLevelMap.set(key, maxApproved);
      }
    }
    
    const openEscalationsMap = new Map();
    asanaTasks.forEach(task => {
      if (task.completed || !task.JIRA_KEY) return;
      const key = `${task.JIRA_KEY}_${task.escalationLevel?.level || 0}`;
      openEscalationsMap.set(key, task);
    });
    
    // Check filters
    console.log('Checking Filters:');
    
    // Filter: Allowed Quarters
    const haystack = `${initiative.feature ?? ''} ${initiative.labels ?? ''}`.toLowerCase();
    const allowed = ["permanent", "24q4", "25q1", "25q2", "25q3", "25q4"];
    const passesQuarters = allowed.some(q => haystack.includes(q));
    console.log(`  1. Allowed Quarters:  ${passesQuarters ? '✓ PASS' : '✗ FAIL'}`);
    
    // Filter: Allowed Statuses
    const passesStatus = ["to do", "in progress"].includes(initiative.status.toLowerCase());
    console.log(`  2. Allowed Statuses:  ${passesStatus ? '✓ PASS' : '✗ FAIL'}`);
    
    // Filter: Has PM or EM
    const passesPMEM = initiative.productManager !== "N/A" || initiative.engineeringManager !== "N/A";
    console.log(`  3. Has PM or EM:      ${passesPMEM ? '✓ PASS' : '✗ FAIL'}`);
    
    // Filter: New Escalation Level
    const existingTask = asanaTasksMap.get(jiraKey);
    const passesNewLevel = !existingTask || escalatedInitiative.escalationLevel.level > existingTask.escalationLevel.level;
    console.log(`  4. New Escalation:    ${passesNewLevel ? '✓ PASS' : '✗ FAIL'}${existingTask ? ` (Current: Level ${existingTask.escalationLevel?.level || 0})` : ''}`);
    
    // Filter: Task 4 (using independent implementation)
    const task4Result = _test_shouldCreateEscalation(
      jiraKey,
      escalatedInitiative.escalationLevel.level,
      initiative.approvedReEstimate > 0,
      maxApprovedLevelMap,
      openEscalationsMap
    );
    console.log(`  5. Task 4 Logic:      ${task4Result.pass ? '✓ PASS' : '✗ FAIL'}`);
    console.log(`     - Max Approved: ${task4Result.maxApproved}`);
    console.log(`     - Current Level: ${escalatedInitiative.escalationLevel.level}`);
    if (!task4Result.pass) {
      console.log(`     - Reason: ${task4Result.reason}`);
    }
    
    // Filter: QR-899 Special
    const passesQR899 = !(initiative.initiativeKey === "QR-899" && escalatedInitiative.escalationLevel.level < 3);
    console.log(`  6. QR-899 Special:    ${passesQR899 ? '✓ PASS' : '✗ FAIL'}`);
    
    console.log('');
    
    const wouldCreate = passesQuarters && passesStatus && passesPMEM && passesNewLevel && task4Result.pass && passesQR899;
    
    if (wouldCreate) {
      console.log('✓ RESULT: This escalation WOULD BE CREATED');
      console.log('');
      
      const detail = _test_buildEscalationDetail(escalatedInitiative, 1, asanaTasksMap, asanaTasks, trackingData);
      _test_printEscalationDetail(detail);
    } else {
      console.log('✗ RESULT: This escalation WOULD BE BLOCKED');
    }
    
    console.log('');
    console.log('════════════════════════════════════════════════════════════════');
    
    return { wouldCreate: wouldCreate, escalatedInitiative: escalatedInitiative };
    
  } catch (e) {
    console.error('');
    console.error('✗ ERROR during test:');
    console.error(`  Message: ${e.message}`);
    console.error(`  Stack: ${e.stack}`);
    console.error('');
    throw e;
  }
}

/**
 * QUICK SUMMARY - Fast count without detailed preview
 * Usage: quickEscalationSummary()
 * 
 * This gives you a fast overview in ~1-2 minutes without timing out
 */
function quickEscalationSummary() {
  console.log('');
  console.log('════════════════════════════════════════════════════════════════');
  console.log('   QUICK ESCALATION SUMMARY');
  console.log('   Fast count without detailed preview');
  console.log('════════════════════════════════════════════════════════════════');
  console.log('');
  
  try {
    const startTime = new Date();
    
    // STEP 1: Load data
    console.log('━━━ Loading Data ━━━');
    const rawReportData = ReportRaw.getRawReportData();
    console.log(`✓ Loaded ${rawReportData.length} initiatives`);
    
    const allEscalated = _test_findEscalatedInitiatives(rawReportData);
    console.log(`✓ Found ${allEscalated.length} that crossed thresholds`);
    
    const asanaTasks = _test_getAsanaEscalationTasks();
    console.log(`✓ Loaded ${asanaTasks.length} existing Asana tasks`);
    console.log('');
    
    // STEP 2: Apply filters quickly
    console.log('━━━ Applying Filters ━━━');
    
    let filtered = allEscalated;
    
    // Filter 1: Quarters
    filtered = filtered.filter(i => {
      const haystack = `${i.data.feature ?? ''} ${i.data.labels ?? ''}`.toLowerCase();
      const allowed = ["permanent", "24q4", "25q1", "25q2", "25q3", "25q4"];
      return allowed.some(q => haystack.includes(q));
    });
    console.log(`1. Allowed Quarters:    ${filtered.length} remaining`);
    
    // Filter 2: Status
    filtered = filtered.filter(i => 
      ["to do", "in progress"].includes(i.data.status.toLowerCase())
    );
    console.log(`2. Allowed Statuses:    ${filtered.length} remaining`);
    
    // Filter 3: PM/EM
    filtered = filtered.filter(i => 
      i.data.productManager !== "N/A" || i.data.engineeringManager !== "N/A"
    );
    console.log(`3. Has PM or EM:        ${filtered.length} remaining`);
    
    // Filter 4: New Level
    const asanaTasksMap = new Map();
    asanaTasks.forEach((task) => {
      if (!task.JIRA_KEY) return;
      const existingTask = asanaTasksMap.get(task.JIRA_KEY);
      if (!existingTask || task.escalationLevel.level > existingTask.escalationLevel.level) {
        asanaTasksMap.set(task.JIRA_KEY, task);
      }
    });
    
    filtered = filtered.filter(i => {
      const existingTask = asanaTasksMap.get(i.data.featureKey);
      return !existingTask || i.escalationLevel.level > existingTask.escalationLevel.level;
    });
    console.log(`4. New Escalation:      ${filtered.length} remaining`);
    
    // Filter 5: Task 4 (optimized)
    const trackingSheet = _test_getOrCreateTrackingSheet();
    const trackingData = trackingSheet.getDataRange().getValues();
    const maxApprovedMap = new Map();
    for (let i = 1; i < trackingData.length; i++) {
      if (trackingData[i][0]) {
        maxApprovedMap.set(trackingData[i][0], trackingData[i][3] || 0);
      }
    }
    
    const openEscalationsMap = new Map();
    asanaTasks.forEach(task => {
      if (task.completed || !task.JIRA_KEY) return;
      const key = `${task.JIRA_KEY}_${task.escalationLevel?.level || 0}`;
      openEscalationsMap.set(key, task);
    });
    
    filtered = filtered.filter(i => {
      const jiraKey = i.data.featureKey;
      const level = i.escalationLevel.level;
      const hasReest = i.data.approvedReEstimate > 0;
      
      const result = _test_shouldCreateEscalation(jiraKey, level, hasReest, maxApprovedMap, openEscalationsMap);
      return result.pass;
    });
    console.log(`5. Task 4 Logic:        ${filtered.length} remaining`);
    
    // Filter 6: QR-899
    filtered = filtered.filter(i => 
      !(i.data.initiativeKey === "QR-899" && i.escalationLevel.level < 3)
    );
    console.log(`6. QR-899 Special:      ${filtered.length} remaining`);
    console.log('');
    
    // STEP 3: Summary by level
    console.log('━━━ Final Results ━━━');
    console.log('');
    console.log(`✓ ${filtered.length} escalations would be created`);
    console.log('');
    
    // Group by level
    const byLevel = new Map();
    filtered.forEach(i => {
      const level = i.escalationLevel.level;
      if (!byLevel.has(level)) {
        byLevel.set(level, []);
      }
      byLevel.get(level).push(i);
    });
    
    console.log('Breakdown by Level:');
    for (let level = 1; level <= 8; level++) {
      const initiatives = byLevel.get(level) || [];
      if (initiatives.length > 0) {
        console.log(`  Level ${level}: ${initiatives.length} escalations`);
      }
    }
    console.log('');
    
    // List all initiatives
    console.log('Complete List:');
    filtered.sort((a, b) => b.escalationLevel.level - a.escalationLevel.level);
    filtered.forEach((i, idx) => {
      const maxApproved = maxApprovedMap.get(i.data.featureKey) || 0;
      console.log(`  ${idx + 1}. ${i.data.featureKey} - Level ${i.escalationLevel.level} (${Math.round(i.percentageSpent)}%) - Max Approved: ${maxApproved}`);
      console.log(`     ${i.data.feature.substring(0, 60)}...`);
    });
    
    const endTime = new Date();
    const duration = Math.round((endTime - startTime) / 1000);
    
    console.log('');
    console.log('════════════════════════════════════════════════════════════════');
    console.log(`   SUMMARY COMPLETE (${duration}s)`);
    console.log('════════════════════════════════════════════════════════════════');
    console.log('');
    
    return {
      totalWouldBeCreated: filtered.length,
      byLevel: Object.fromEntries(byLevel),
      initiatives: filtered.map(i => ({
        jiraKey: i.data.featureKey,
        level: i.escalationLevel.level,
        percentage: Math.round(i.percentageSpent),
        title: i.data.feature
      }))
    };EscalationLogic
    
  } catch (e) {
    console.error('');
    console.error('✗ ERROR:');
    console.error(`  Message: ${e.message}`);
    console.error(`  Stack: ${e.stack}`);
    console.error('');
    throw e;
  }
}
