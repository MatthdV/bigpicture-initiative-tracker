/**
 * EscalationLogic.js - Task 4, 6 Implementation
 * 
 * Consolidated logic for:
 * - Task 4A: Duplicate & Level Regression Prevention
 * - Task 6: Auto-Close Superseded Tasks
 * - Tracking & Sync functionality
 * 
 * Note: Task 5 (Previous Re-estimation) moved to PreviousReestimation/UpdateFromDescription.js
 */

function __EscalationLogic() {
  // === CONFIGURATION ===
  const TRACKING_SHEET_NAME = 'Escalation_Tracking';
  const ESCALATION_SECTION_GID = '1209055390087062';
  const DECISION_FIELD_GID = '1209055624644920';
  const DECISION_APPROVED_GID = '1209055624644925';
  const NEW_EST_FIELD_GID = '1209055390087111';
  const ORG_EST_ENG_GID = '1207921702169258';
  const ORG_EST_OTH_GID = '1208169980261768';
  const ESC_LVL_FIELD_GID = '1209055625154805';
  
  // === HELPER FUNCTIONS ===
  
  /**
   * Gets escalation level from burn rate percentage
   * @param {number} burnRate - Burn rate percentage
   * @returns {number} Escalation level (1-8)
   */
  function _getEscalationLevel(burnRate) {
    const escalationLevels = getEscalationLevels();
    for (let i = escalationLevels.length - 1; i >= 0; i--) {
      if (burnRate >= escalationLevels[i].threshold) {
        return escalationLevels[i].level;
      }
    }
    return 0;
  }
  
  /**
   * Gets all open escalation tasks from Asana
   * @returns {Array} Array of TaskDTO objects
   */
  function _getAllOpenEscalationTasks() {
    const { asanaApiToken } = retrieveTokens();
    const asana = AsanaAPI(asanaApiToken);
    const sectionTasks = asana.getSectionTasks(ESCALATION_SECTION_GID);
    const tasks = [];
    
    for (const sectionTask of sectionTasks) {
      const subtasks = asana.getSubtasks(sectionTask.gid);
      tasks.push(...subtasks.map((subtask) => TaskDTO(subtask)));
    }
    
    return tasks;
  }
  
  /**
   * Gets field value from custom fields by GID
   * @param {Array} customFields - Custom fields array
   * @param {string} gid - Field GID
   * @returns {*} Field value or null
   */
  function _getFieldValue(customFields, gid) {
    if (!customFields || !Array.isArray(customFields)) return null;
    const field = customFields.find(cf => cf.gid === gid);
    if (!field) return null;
    
    if (field.enum_value) return field.enum_value;
    if (field.number_value !== undefined && field.number_value !== null) return field.number_value;
    if (field.text_value !== undefined && field.text_value !== null) return field.text_value;
    if (field.people_value) return field.people_value;
    
    return null;
  }
  
  /**
   * Gets or creates the Escalation_Tracking sheet
   * @returns {Sheet} The tracking sheet
   */
  function getOrCreateTrackingSheet() {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = spreadsheet.getSheetByName(TRACKING_SHEET_NAME);
    
    if (!sheet) {
      sheet = spreadsheet.insertSheet(TRACKING_SHEET_NAME);
      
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
  
  // === TASK 4A: DUPLICATE & LEVEL REGRESSION PREVENTION ===
  
  /**
   * Gets the maximum approved escalation level for an initiative
   * @param {string} jiraKey - Initiative Jira key
   * @param {Object} cache - Optional cache object (if provided, uses cache; otherwise falls back to slow path)
   * @returns {number} Max approved level (0 if none)
   */
  function getMaxApprovedLevel(jiraKey, cache = null) {
    // Use cache if provided (fast path)
    if (cache) {
      return EscalationCache.getMaxApprovedLevel(jiraKey);
    }
    
    // Fallback: Check tracking sheet cache first
    const sheet = getOrCreateTrackingSheet();
    const data = sheet.getDataRange().getValues();
    
    for (let i = 1; i < data.length; i++) {
      if (data[i][0] === jiraKey) {
        const maxApproved = data[i][3]; // Column D: Max Approved Level
        if (maxApproved && maxApproved > 0) {
          return maxApproved;
        }
      }
    }
    
    // Fallback: Single Asana query for ALL tasks (both open and completed)
    const { asanaApiToken } = retrieveTokens();
    const asana = AsanaAPI(asanaApiToken);
    const sectionTasks = asana.getSectionTasks(ESCALATION_SECTION_GID);
    
    let maxLevel = 0;
    
    for (const sectionTask of sectionTasks) {
      const subtasks = asana.getSubtasks(sectionTask.gid);
      for (const subtask of subtasks) {
        const taskDto = TaskDTO(subtask);
        if (taskDto.JIRA_KEY !== jiraKey) continue;
        
        const decision = _getFieldValue(subtask.custom_fields, DECISION_FIELD_GID);
        if (decision && decision.gid === DECISION_APPROVED_GID) {
          const taskLevel = taskDto.escalationLevel?.level || 0;
          maxLevel = Math.max(maxLevel, taskLevel);
        }
      }
    }
    
    return maxLevel;
  }
  
  /**
   * Finds existing open escalation task for initiative at given level
   * @param {string} jiraKey - Initiative Jira key
   * @param {number} currentLevel - Escalation level to check
   * @param {Object} cache - Optional cache object (if provided, uses cache; otherwise falls back to slow path)
   * @returns {Object|null} Existing task or null
   */
  function findExistingOpenEscalation(jiraKey, currentLevel, cache = null) {
    // Use cache if provided (fast path)
    if (cache) {
      return EscalationCache.findOpenEscalationAtLevel(jiraKey, currentLevel);
    }
    
    // Fallback: Fetch from Asana
    const allTasks = _getAllOpenEscalationTasks();
    
    for (const task of allTasks) {
      if (task.completed) continue;
      if (task.JIRA_KEY !== jiraKey) continue;
      
      const taskLevel = task.escalationLevel?.level || 0;
      if (taskLevel === currentLevel) {
        return task;
      }
    }
    
    return null;
  }
  
  /**
   * Determines if an escalation should be created
   * @param {string} jiraKey - Initiative Jira key
   * @param {number} currentBurnRate - Current burn rate percentage
   * @param {boolean} hasApprovedReestimate - Whether initiative has approved re-estimate
   * @param {Object} cache - Optional cache object (if provided, uses cache; otherwise falls back to slow path)
   * @returns {boolean} true if escalation should be created
   */
  function shouldCreateEscalation(jiraKey, currentBurnRate, hasApprovedReestimate, cache = null) {
    const currentLevel = _getEscalationLevel(currentBurnRate);
    
    // Check 1: Has this level already been approved?
    const maxApprovedLevel = getMaxApprovedLevel(jiraKey, cache);
    if (currentLevel <= maxApprovedLevel) {
      Logger.log(`[EscalationLogic] ${jiraKey}: Skip - Level ${currentLevel} <= max approved ${maxApprovedLevel}`);
      return false;
    }
    
    // Check 2: Is there already an open task for this level?
    const existingTask = findExistingOpenEscalation(jiraKey, currentLevel, cache);
    if (existingTask) {
      Logger.log(`[EscalationLogic] ${jiraKey}: Skip - Open task exists at Level ${currentLevel}`);
      return false;
    }
    
    // Check 3: Skip Level 1 if re-estimated (wait until 80%)
    if (hasApprovedReestimate && currentLevel === 1) {
      Logger.log(`[EscalationLogic] ${jiraKey}: Skip Level 1 - initiative was re-estimated, waiting for 80%`);
      return false;
    }
    
    Logger.log(`[EscalationLogic] ${jiraKey}: OK to create Level ${currentLevel} escalation`);
    return true;
  }
  
  /**
   * Finds the most recently created escalation task for an initiative
   * Used as fallback when n8n doesn't return the task GID
   * @param {string} jiraKey - Initiative Jira key
   * @param {Object} cache - Optional cache object (if provided, uses cache; otherwise falls back to slow path)
   * @returns {string|null} Task GID or null
   */
  function findMostRecentTaskForInitiative(jiraKey, cache = null) {
    // Use cache if provided (fast path)
    const allTasks = cache ? 
      EscalationCache.getOpenTasksForInitiative(jiraKey) : 
      _getAllOpenEscalationTasks();
    
    let mostRecentTask = null;
    let mostRecentDate = null;
    
    for (const task of allTasks) {
      if (task.JIRA_KEY !== jiraKey) continue;
      if (task.completed) continue;
      
      const createdAt = task.created_at ? new Date(task.created_at) : null;
      if (createdAt && (!mostRecentDate || createdAt > mostRecentDate)) {
        mostRecentDate = createdAt;
        mostRecentTask = task;
      }
    }
    
    return mostRecentTask ? mostRecentTask.gid : null;
  }
  
  // === TASK 6: AUTO-CLOSE SUPERSEDED TASKS ===
  
  /**
   * Closes all open escalation tasks at lower levels when new escalation created
   * @param {string} jiraKey - Initiative Jira key
   * @param {number} newLevel - The new escalation level being created
   * @param {Object} cache - Optional cache object (if provided, uses cache; otherwise falls back to slow path)
   * @returns {number} Count of tasks closed
   */
  function closeSupersededEscalations(jiraKey, newLevel, cache = null) {
    Logger.log(`[EscalationLogic] Closing superseded tasks for ${jiraKey} below Level ${newLevel}`);
    
    const { asanaApiToken } = retrieveTokens();
    const asana = AsanaAPI(asanaApiToken);
    
    // Use cache if provided (fast path - no refetch)
    const allTasks = cache ? 
      EscalationCache.getOpenTasksForInitiative(jiraKey) : 
      _getAllOpenEscalationTasks();
    
    // Find open tasks for this initiative at lower levels
    const tasksToClose = allTasks.filter(task => {
      if (task.completed) return false;
      if (task.JIRA_KEY !== jiraKey) return false;
      
      const taskLevel = task.escalationLevel?.level || 0;
      return taskLevel < newLevel;
    });
    
    let closedCount = 0;
    for (const task of tasksToClose) {
      const taskLevel = task.escalationLevel?.level || 0;
      const comment = `This task is being closed as a duplicate. A higher burnout percentage has been identified for this initiative (Level ${newLevel}), and that task will remain active for tracking.`;
      
      try {
        asana.addTaskComment(task.gid, comment);
        Utilities.sleep(500); // Rate limiting
        asana.updateTask(task.gid, { completed: true });
        Logger.log(`[EscalationLogic] Closed task ${task.gid} (Level ${taskLevel})`);
        closedCount++;
        Utilities.sleep(500); // Rate limiting
      } catch (e) {
        Logger.log(`[EscalationLogic] Error closing task ${task.gid}: ${e.message}`);
      }
    }
    
    Logger.log(`[EscalationLogic] Closed ${closedCount} superseded tasks for ${jiraKey}`);
    return closedCount;
  }
  
  // === TRACKING & SYNC ===
  
  /**
   * Updates tracking for a single initiative
   * @param {string} jiraKey - Initiative Jira key
   * @param {number} level - Escalation level
   * @param {boolean} approved - Whether this escalation was approved
   * @param {number|null} reestimateHours - Re-estimation hours if applicable
   */
  function updateTracking(jiraKey, level, approved, reestimateHours) {
    const sheet = getOrCreateTrackingSheet();
    const data = sheet.getDataRange().getValues();
    
    let rowIndex = -1;
    for (let i = 1; i < data.length; i++) {
      if (data[i][0] === jiraKey) {
        rowIndex = i + 1; // 1-indexed for Sheet
        break;
      }
    }
    
    const now = new Date();
    
    if (rowIndex === -1) {
      // New entry
      sheet.appendRow([
        jiraKey,
        level, // Last Alert Level
        now, // Last Alert Date
        approved ? level : 0, // Max Approved Level
        reestimateHours || '', // Approved Reestimate
        now // Last Sync
      ]);
    } else {
      // Update existing
      sheet.getRange(rowIndex, 2).setValue(level); // Last Alert Level
      sheet.getRange(rowIndex, 3).setValue(now); // Last Alert Date
      if (approved) {
        const currentMax = sheet.getRange(rowIndex, 4).getValue() || 0;
        sheet.getRange(rowIndex, 4).setValue(Math.max(currentMax, level)); // Max Approved Level
        if (reestimateHours) {
          sheet.getRange(rowIndex, 5).setValue(reestimateHours); // Approved Reestimate
        }
      }
      sheet.getRange(rowIndex, 6).setValue(now); // Last Sync
    }
  }
  
  /**
   * Syncs tracking sheet from Asana task data
   */
  function syncTrackingFromAsana() {
    Logger.log('[EscalationLogic] Syncing tracking from Asana...');
    
    const { asanaApiToken } = retrieveTokens();
    const asana = AsanaAPI(asanaApiToken);
    const sectionTasks = asana.getSectionTasks(ESCALATION_SECTION_GID);
    
    const initiativesMap = new Map();
    
    // Process all tasks
    for (const sectionTask of sectionTasks) {
      const subtasks = asana.getSubtasks(sectionTask.gid);
      for (const subtask of subtasks) {
        const taskDto = TaskDTO(subtask);
        if (!taskDto.JIRA_KEY) continue;
        
        const jiraKey = taskDto.JIRA_KEY;
        const taskLevel = taskDto.escalationLevel?.level || 0;
        const decision = _getFieldValue(subtask.custom_fields, DECISION_FIELD_GID);
        const newEst = _getFieldValue(subtask.custom_fields, NEW_EST_FIELD_GID);
        const isApproved = decision && decision.gid === DECISION_APPROVED_GID;
        const createdDate = new Date(subtask.created_at);
        
        if (!initiativesMap.has(jiraKey)) {
          initiativesMap.set(jiraKey, {
            jiraKey: jiraKey,
            lastAlertLevel: 0,
            lastAlertDate: null,
            maxApprovedLevel: 0,
            approvedReestimate: null,
            lastApprovedDate: null
          });
        }
        
        const initiative = initiativesMap.get(jiraKey);
        
        // Update last alert level and date
        if (createdDate > (initiative.lastAlertDate || new Date(0))) {
          initiative.lastAlertLevel = taskLevel;
          initiative.lastAlertDate = createdDate;
        }
        
        // Update max approved level
        if (isApproved && taskLevel > initiative.maxApprovedLevel) {
          initiative.maxApprovedLevel = taskLevel;
          initiative.lastApprovedDate = createdDate;
          if (newEst && newEst > 0) {
            initiative.approvedReestimate = newEst;
          }
        }
      }
    }
    
    // Update tracking sheet
    const sheet = getOrCreateTrackingSheet();
    const now = new Date();
    
    // Clear existing data (keep headers)
    const lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      sheet.deleteRows(2, lastRow - 1);
    }
    
    // Write synced data
    const rows = [];
    for (const initiative of initiativesMap.values()) {
      rows.push([
        initiative.jiraKey,
        initiative.lastAlertLevel,
        initiative.lastAlertDate,
        initiative.maxApprovedLevel,
        initiative.approvedReestimate || '',
        now
      ]);
    }
    
    if (rows.length > 0) {
      sheet.getRange(2, 1, rows.length, 6).setValues(rows);
    }
    
    Logger.log(`[EscalationLogic] Synced ${rows.length} initiatives to tracking sheet`);
  }
  
  // ========================================================================
  // TEST FUNCTIONS
  // ========================================================================
  // 
  // Usage from Apps Script Editor:
  // 
  // To test Task 4A (Duplicate Prevention):
  //   EscalationLogic.testTask4_DuplicatePrevention('QR-1297')
  // 
  // To test Task 5 (Previous Re-estimation):
  //   EscalationLogic.testTask5_PreviousReestimation('QR-1297')  // Dry run
  //   EscalationLogic.testTask5_PreviousReestimation('QR-1297', '1234567890')  // Update task
  // 
  // To test Task 6 (Close Superseded):
  //   EscalationLogic.testTask6_CloseSuperseded('QR-1297', 3)  // Dry run
  //   EscalationLogic.testTask6_CloseSuperseded('QR-1297', 3, true)  // Actually close
  // 
  // To run full workflow test:
  //   EscalationLogic.testFullWorkflow('QR-1297')
  // 
  // ========================================================================
  
  /**
   * TEST 1: Task 4A - Duplicate and Level Regression Prevention
   * @param {string} jiraKey - Initiative Jira key (e.g., "QR-1297")
   * @returns {Object} Test results summary
   */
  function testTask4_DuplicatePrevention(jiraKey) {
    Logger.log('========================================');
    Logger.log('[TEST-Task4A] DUPLICATE PREVENTION TEST');
    Logger.log('========================================');
    
    try {
      if (!jiraKey || typeof jiraKey !== 'string') {
        throw new Error('Invalid jiraKey parameter');
      }
      
      Logger.log(`[TEST-Task4A] Testing initiative: ${jiraKey}`);
      
      // Step 1: Get current escalation info (simulated - we need burn rate from actual data)
      Logger.log(`[TEST-Task4A] Step 1: Getting current escalation info...`);
      
      // Get burn rate and level from the initiative (if accessible via Report.js or similar)
      // For test purposes, we'll simulate with different burn rates
      const testBurnRates = [70, 80, 90, 100];
      
      Logger.log(`[TEST-Task4A] Testing multiple burn rate scenarios...`);
      const scenarios = [];
      
      for (const burnRate of testBurnRates) {
        const level = _getEscalationLevel(burnRate);
        Logger.log(`\n[TEST-Task4A] --- Scenario: ${burnRate}% burn rate (Level ${level}) ---`);
        
        // Step 2: Get max approved level
        Logger.log(`[TEST-Task4A] Step 2: Checking max approved level...`);
        const maxApprovedLevel = getMaxApprovedLevel(jiraKey);
        Logger.log(`[TEST-Task4A] Max Approved Level: ${maxApprovedLevel}`);
        
        // Step 3: Check for existing open escalation at this level
        Logger.log(`[TEST-Task4A] Step 3: Checking for existing open escalation...`);
        const existingTask = findExistingOpenEscalation(jiraKey, level);
        if (existingTask) {
          Logger.log(`[TEST-Task4A] Found existing open task: ${existingTask.gid} at Level ${level}`);
        } else {
          Logger.log(`[TEST-Task4A] No existing open task at Level ${level}`);
        }
        
        // Step 4: Check if escalation should be created
        Logger.log(`[TEST-Task4A] Step 4: Evaluating shouldCreateEscalation()...`);
        // Check tracking sheet for approved re-estimate instead of removed getPreviousReestimation
        const trackingSheet = getOrCreateTrackingSheet();
        const trackingData = trackingSheet.getDataRange().getValues();
        let hasApprovedReestimate = false;
        for (let row = 1; row < trackingData.length; row++) {
          if (trackingData[row][0] === jiraKey && trackingData[row][4]) {
            hasApprovedReestimate = true;
            break;
          }
        }
        const shouldCreate = shouldCreateEscalation(jiraKey, burnRate, hasApprovedReestimate);
        
        const decision = shouldCreate ? '✓ CREATE' : '✗ SKIP';
        Logger.log(`[TEST-Task4A] Decision: ${decision}`);
        
        let reason = '';
        if (!shouldCreate) {
          if (level <= maxApprovedLevel) {
            reason = `Level ${level} already approved (max: ${maxApprovedLevel})`;
          } else if (existingTask) {
            reason = `Open task already exists at Level ${level}`;
          } else if (hasApprovedReestimate && level === 1) {
            reason = `Initiative re-estimated, skipping Level 1`;
          }
        } else {
          reason = `New escalation needed at Level ${level}`;
        }
        Logger.log(`[TEST-Task4A] Reason: ${reason}`);
        
        scenarios.push({
          burnRate,
          level,
          maxApprovedLevel,
          hasExistingTask: !!existingTask,
          shouldCreate,
          reason
        });
      }
      
      // Summary
      Logger.log('\n========================================');
      Logger.log('[TEST-Task4A] SUMMARY');
      Logger.log('========================================');
      Logger.log(`Initiative: ${jiraKey}`);
      Logger.log(`Max Approved Level: ${scenarios[0].maxApprovedLevel}`);
      Logger.log('\nScenario Results:');
      scenarios.forEach(s => {
        Logger.log(`  ${s.burnRate}% → Level ${s.level}: ${s.shouldCreate ? 'CREATE' : 'SKIP'} (${s.reason})`);
      });
      Logger.log('========================================\n');
      
      return {
        success: true,
        jiraKey,
        maxApprovedLevel: scenarios[0].maxApprovedLevel,
        scenarios
      };
      
    } catch (e) {
      Logger.log(`[TEST-Task4A] ERROR: ${e.message}`);
      Logger.log(`[TEST-Task4A] Stack: ${e.stack}`);
      return {
        success: false,
        error: e.message,
        stack: e.stack
      };
    }
  }
  
  /**
   * TEST 4: Task 6 - Auto-Close Superseded Escalations (DRY RUN)
   * @param {string} jiraKey - Initiative Jira key
   * @param {number} newLevel - Hypothetical new escalation level
   * @param {boolean} executeForReal - If true, actually close tasks (default: false)
   * @returns {Object} Test results summary
   */
  function testTask6_CloseSuperseded(jiraKey, newLevel, executeForReal = false) {
    Logger.log('========================================');
    Logger.log('[TEST-Task6] AUTO-CLOSE SUPERSEDED TEST');
    Logger.log('========================================');
    
    try {
      if (!jiraKey || typeof jiraKey !== 'string') {
        throw new Error('Invalid jiraKey parameter');
      }
      
      if (!newLevel || typeof newLevel !== 'number') {
        throw new Error('Invalid newLevel parameter (must be a number)');
      }
      
      Logger.log(`[TEST-Task6] Testing initiative: ${jiraKey}`);
      Logger.log(`[TEST-Task6] Hypothetical new level: ${newLevel}`);
      Logger.log(`[TEST-Task6] Mode: ${executeForReal ? 'EXECUTE FOR REAL' : 'DRY-RUN'}`);
      
      // Step 1: Find all open escalation tasks for this initiative
      Logger.log(`\n[TEST-Task6] Step 1: Finding all open tasks for ${jiraKey}...`);
      const allTasks = _getAllOpenEscalationTasks();
      const initiativeTasks = allTasks.filter(task => {
        return !task.completed && task.JIRA_KEY === jiraKey;
      });
      
      Logger.log(`[TEST-Task6] Found ${initiativeTasks.length} open tasks for this initiative`);
      
      if (initiativeTasks.length === 0) {
        Logger.log(`[TEST-Task6] No open tasks found. Test complete.`);
        Logger.log('========================================\n');
        return {
          success: true,
          jiraKey,
          newLevel,
          openTasks: [],
          tasksToClose: [],
          closedCount: 0,
          executed: false
        };
      }
      
      // Step 2: Log each task with its level
      Logger.log(`\n[TEST-Task6] Step 2: Analyzing task levels...`);
      const taskDetails = [];
      
      initiativeTasks.forEach(task => {
        const taskLevel = task.escalationLevel?.level || 0;
        const willClose = taskLevel < newLevel;
        const status = willClose ? '→ WILL CLOSE' : '→ WILL KEEP OPEN';
        
        Logger.log(`[TEST-Task6]   Task ${task.gid}: Level ${taskLevel} ${status}`);
        Logger.log(`[TEST-Task6]     Name: ${task.name}`);
        
        taskDetails.push({
          gid: task.gid,
          name: task.name,
          level: taskLevel,
          willClose
        });
      });
      
      // Step 3: Identify tasks that would be closed
      const tasksToClose = taskDetails.filter(t => t.willClose);
      Logger.log(`\n[TEST-Task6] Step 3: Tasks marked for closure: ${tasksToClose.length}`);
      
      if (tasksToClose.length === 0) {
        Logger.log(`[TEST-Task6] No tasks would be closed.`);
      } else {
        tasksToClose.forEach(task => {
          Logger.log(`[TEST-Task6]   - ${task.gid} (Level ${task.level}): ${task.name}`);
        });
      }
      
      // Step 4: Execute closure if requested
      let closedCount = 0;
      if (executeForReal && tasksToClose.length > 0) {
        Logger.log(`\n[TEST-Task6] Step 4: EXECUTING CLOSURE...`);
        Logger.log(`[TEST-Task6] WARNING: This will actually close tasks!`);
        
        closedCount = closeSupersededEscalations(jiraKey, newLevel);
        Logger.log(`[TEST-Task6] Closed ${closedCount} tasks.`);
      } else if (tasksToClose.length > 0) {
        Logger.log(`\n[TEST-Task6] Step 4: DRY-RUN - No tasks were actually closed.`);
        Logger.log(`[TEST-Task6] To execute for real, call with third parameter: true`);
      }
      
      // Summary
      Logger.log('\n========================================');
      Logger.log('[TEST-Task6] SUMMARY');
      Logger.log('========================================');
      Logger.log(`Initiative: ${jiraKey}`);
      Logger.log(`Hypothetical New Level: ${newLevel}`);
      Logger.log(`Total Open Tasks: ${initiativeTasks.length}`);
      Logger.log(`Tasks That Would Close: ${tasksToClose.length}`);
      if (executeForReal) {
        Logger.log(`Execution Mode: REAL`);
        Logger.log(`Tasks Actually Closed: ${closedCount}`);
      } else {
        Logger.log(`Execution Mode: DRY-RUN`);
      }
      
      Logger.log('\nTask Breakdown:');
      taskDetails.forEach(task => {
        const marker = task.willClose ? '✗' : '✓';
        Logger.log(`  ${marker} Level ${task.level}: ${task.name.substring(0, 50)}...`);
      });
      Logger.log('========================================\n');
      
      return {
        success: true,
        jiraKey,
        newLevel,
        openTasks: taskDetails,
        tasksToClose: tasksToClose,
        closedCount: executeForReal ? closedCount : 0,
        executed: executeForReal
      };
      
    } catch (e) {
      Logger.log(`[TEST-Task6] ERROR: ${e.message}`);
      Logger.log(`[TEST-Task6] Stack: ${e.stack}`);
      return {
        success: false,
        error: e.message,
        stack: e.stack
      };
    }
  }
  
  /**
   * TEST 5: Full Workflow Test - Runs all tests in sequence
   * @param {string} jiraKey - Initiative Jira key
   * @returns {Object} Comprehensive test results
   */
  function testFullWorkflow(jiraKey) {
    Logger.log('');
    Logger.log('########################################');
    Logger.log('### FULL WORKFLOW TEST                ###');
    Logger.log('########################################');
    Logger.log('');
    Logger.log(`Testing Initiative: ${jiraKey}`);
    Logger.log('');
    
    try {
      if (!jiraKey || typeof jiraKey !== 'string') {
        throw new Error('Invalid jiraKey parameter');
      }
      
      const results = {
        jiraKey,
        timestamp: new Date(),
        tests: {}
      };
      
      // Test 1: Task 4A - Duplicate Prevention
      Logger.log('═══════════════════════════════════════');
      Logger.log('TEST 1: Task 4A - Duplicate Prevention');
      Logger.log('═══════════════════════════════════════');
      const test4A = testTask4_DuplicatePrevention(jiraKey);
      results.tests.task4A = test4A;
      Logger.log(`Status: ${test4A.success ? '✓ PASS' : '✗ FAIL'}`);
      Logger.log('');
      
      // Test 2: Task 5 - Previous Re-estimation (removed - now handled by PreviousReestimation module)
      Logger.log('═══════════════════════════════════════');
      Logger.log('TEST 2: Task 5 - Previous Re-estimation');
      Logger.log('═══════════════════════════════════════');
      Logger.log('Note: Task 5 testing moved to PreviousReestimation module');
      Logger.log('Use PreviousReestimationUpdate.testWithSpecificInitiatives() instead');
      Logger.log('');
      
      // Test 3: Task 6 - Close Superseded (dry run at multiple levels)
      Logger.log('═══════════════════════════════════════');
      Logger.log('TEST 3: Task 6 - Close Superseded');
      Logger.log('═══════════════════════════════════════');
      
      // Test at levels 3, 5, and 8 to see different scenarios
      const test6Results = [];
      const testLevels = [3, 5, 8];
      
      for (const level of testLevels) {
        Logger.log(`\n--- Testing at Level ${level} ---`);
        const test6 = testTask6_CloseSuperseded(jiraKey, level, false);
        test6Results.push(test6);
      }
      
      results.tests.task6 = test6Results;
      const allTask6Pass = test6Results.every(t => t.success);
      Logger.log(`\nStatus: ${allTask6Pass ? '✓ PASS' : '✗ FAIL'}`);
      Logger.log('');
      
      // Final Summary
      Logger.log('########################################');
      Logger.log('### FINAL SUMMARY                     ###');
      Logger.log('########################################');
      Logger.log('');
      Logger.log(`Initiative: ${jiraKey}`);
      Logger.log(`Test Run: ${results.timestamp}`);
      Logger.log('');
      Logger.log('Component Status:');
      Logger.log(`  Task 4A (Duplicate Prevention):  ${test4A.success ? '✓' : '✗'}`);
      Logger.log(`  Task 5 (Previous Re-est):        N/A (moved to PreviousReestimation module)`);
      Logger.log(`  Task 6 (Close Superseded):       ${allTask6Pass ? '✓' : '✗'}`);
      Logger.log('');
      
      // Key findings
      Logger.log('Key Findings:');
      Logger.log(`  • Max Approved Level: ${test4A.maxApprovedLevel || 0}`);
      
      // Open tasks breakdown
      if (test6Results.length > 0 && test6Results[0].openTasks) {
        const openTaskCount = test6Results[0].openTasks.length;
        Logger.log(`  • Open Tasks: ${openTaskCount}`);
        if (openTaskCount > 0) {
          Logger.log(`    Levels: ${test6Results[0].openTasks.map(t => t.level).join(', ')}`);
        }
      }
      
      Logger.log('');
      
      const overallSuccess = test4A.success && allTask6Pass;
      Logger.log(`Overall Result: ${overallSuccess ? '✓ ALL TESTS PASSED' : '✗ SOME TESTS FAILED'}`);
      Logger.log('########################################');
      Logger.log('');
      
      results.overallSuccess = overallSuccess;
      return results;
      
    } catch (e) {
      Logger.log(`[TEST-FULL] ERROR: ${e.message}`);
      Logger.log(`[TEST-FULL] Stack: ${e.stack}`);
      Logger.log('########################################');
      Logger.log('');
      return {
        success: false,
        jiraKey,
        error: e.message,
        stack: e.stack
      };
    }
  }
  
  return {
    shouldCreateEscalation,
    getMaxApprovedLevel,
    findExistingOpenEscalation,
    closeSupersededEscalations,
    syncTrackingFromAsana,
    updateTracking,
    findMostRecentTaskForInitiative,
    // Test functions
    testTask4_DuplicatePrevention,
    testTask6_CloseSuperseded,
    testFullWorkflow
  };
}

// Use globalThis to avoid redeclaration issues in Apps Script
var EscalationLogic = EscalationLogic || __EscalationLogic();

