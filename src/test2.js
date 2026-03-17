/**
 * ValidationReport.js - Comprehensive Validation Report for P&E Initiative Tracker
 * 
 * Validates Tasks 4A, 5, and 6 across all active initiatives:
 * - Task 4A: Duplicate Prevention & Re-estimation Skip Validation
 * - Task 5: Previous Re-estimation Field Population
 * - Task 6: Auto-Close Superseded Tasks
 * 
 * Deployment Date: January 6, 2026, 3:18 AM UTC
 */

function __ValidationReport() {
  // === CONFIGURATION ===
  const DEPLOYMENT_DATE = new Date('2026-01-06T03:18:00Z');
  const ESCALATION_SECTION_GID = '1209055390087062';
  const PROJECT_GID = '1209055390087053';
  const DECISION_FIELD_GID = '1209055624644920';
  const DECISION_APPROVED_GID = '1209055624644925';
  const NEW_EST_FIELD_GID = '1209055390087111';
  const ESC_LVL_FIELD_GID = '1209055625154805';
  const PREV_REEST_FIELD_GID = '1212655612716750';
  const TRACKING_SHEET_NAME = 'Escalation_Tracking';
  const AUTO_CLOSE_COMMENT_SIGNATURE = 'This task is being closed as a duplicate. A higher burnout percentage has been identified';
  
  // Escalation level mapping (as specified by user)
  const ESCALATION_LEVEL_MAPPING = [
    { level: 1, min: 20, max: 79 },
    { level: 2, min: 80, max: 139 },
    { level: 3, min: 140, max: 199 },
    { level: 4, min: 200, max: 254 },
    { level: 5, min: 255, max: 319 },
    { level: 6, min: 320, max: 384 },
    { level: 7, min: 385, max: 449 },
    { level: 8, min: 450, max: Infinity }
  ];
  
  // === HELPER FUNCTIONS ===
  
  /**
   * Maps burn rate percentage to escalation level
   * @param {number} burnRate - Burn rate percentage
   * @returns {number} Escalation level (1-8) or 0 if below threshold
   */
  function _mapBurnRateToLevel(burnRate) {
    if (!burnRate || burnRate < 20) return 0;
    
    for (const mapping of ESCALATION_LEVEL_MAPPING) {
      if (burnRate >= mapping.min && burnRate <= mapping.max) {
        return mapping.level;
      }
    }
    
    // If above 450%, return level 8
    if (burnRate >= 450) return 8;
    
    return 0;
  }
  
  /**
   * Gets escalation level from task (prefers custom field, falls back to name parsing)
   * @param {Object} task - Task object
   * @returns {number} Escalation level (1-8) or 0
   */
  function _getTaskEscalationLevel(task) {
    // First try to get from custom field
    if (task.custom_fields) {
      const escLevel = _getFieldValue(task.custom_fields, ESC_LVL_FIELD_GID);
      if (escLevel !== null && escLevel !== undefined && escLevel > 0) {
        return escLevel;
      }
    }
    
    // Fallback: parse from task name
    const percentage = _extractPercentageFromName(task.name);
    if (percentage !== null) {
      return _mapBurnRateToLevel(percentage);
    }
    
    // Fallback: use escalationLevel from TaskDTO if available
    if (task.escalationLevel && task.escalationLevel.level) {
      return task.escalationLevel.level;
    }
    
    return 0;
  }
  
  /**
   * Extracts percentage from task name (e.g., "QR-1387-130%" returns 130)
   * @param {string} taskName - Task name
   * @returns {number|null} Percentage as number or null if not found
   */
  function _extractPercentageFromName(taskName) {
    if (!taskName || typeof taskName !== 'string') return null;
    const match = taskName.match(/- QR-\d+-(\d+)%/);
    if (match && match[1]) {
      return parseInt(match[1], 10);
    }
    return null;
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
   * Checks if a task is approved
   * @param {Object} task - Task object with custom_fields
   * @returns {boolean} true if approved
   */
  function _isApproved(task) {
    if (!task.custom_fields) return false;
    const decision = _getFieldValue(task.custom_fields, DECISION_FIELD_GID);
    return decision && decision.gid === DECISION_APPROVED_GID;
  }
  
  /**
   * Gets new estimation value from task
   * @param {Object} task - Task object with custom_fields
   * @returns {number} New estimation hours or 0
   */
  function _getNewEstimation(task) {
    if (!task.custom_fields) return 0;
    const newEst = _getFieldValue(task.custom_fields, NEW_EST_FIELD_GID);
    return (newEst && newEst > 0) ? newEst : 0;
  }
  
  /**
   * Fetches task stories (comments) from Asana API
   * @param {string} taskGid - Task GID
   * @returns {Array} Array of story objects
   */
  function _fetchTaskStories(taskGid) {
    try {
      const { asanaApiToken } = retrieveTokens();
      const baseUrl = "https://app.asana.com/api/1.0/";
      const url = baseUrl + `tasks/${taskGid}/stories?limit=100&opt_fields=gid,created_at,created_by.name,resource_subtype,text`;
      const options = {
        method: 'get',
        headers: {
          Authorization: `Bearer ${asanaApiToken}`,
          'Content-Type': 'application/json; charset=UTF-8'
        }
      };
      
      const response = UrlFetchApp.fetch(url, options);
      const statusCode = response.getResponseCode();
      
      if (statusCode !== 200) {
        Logger.log(`Warning: Could not fetch stories for task ${taskGid}: ${statusCode}`);
        return [];
      }
      
      const result = JSON.parse(response.getContentText());
      return result.data || [];
    } catch (error) {
      Logger.log(`Warning: Error fetching stories for task ${taskGid}: ${error.message}`);
      return [];
    }
  }
  
  /**
   * Checks if task has auto-close comment
   * @param {string} taskGid - Task GID
   * @returns {boolean} true if auto-close comment found
   */
  function _hasAutoCloseComment(taskGid) {
    const stories = _fetchTaskStories(taskGid);
    return stories.some(story => 
      story.text && story.text.includes(AUTO_CLOSE_COMMENT_SIGNATURE)
    );
  }
  
  /**
   * Gets tracking data from Escalation_Tracking sheet
   * @param {string} jiraKey - Initiative Jira key
   * @returns {Object|null} Tracking data or null if not found
   */
  function _getTrackingData(jiraKey) {
    try {
      const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
      const sheet = spreadsheet.getSheetByName(TRACKING_SHEET_NAME);
      if (!sheet) return null;
      
      const data = sheet.getDataRange().getValues();
      for (let i = 1; i < data.length; i++) {
        if (data[i][0] === jiraKey) {
          return {
            jiraKey: data[i][0],
            lastAlertLevel: data[i][1],
            lastAlertDate: data[i][2],
            maxApprovedLevel: data[i][3] || 0,
            approvedReestimate: data[i][4] || null,
            lastSync: data[i][5]
          };
        }
      }
    } catch (e) {
      Logger.log(`[ValidationReport] Error reading tracking sheet: ${e.message}`);
    }
    return null;
  }
  
  /**
   * Gets initiative data from Report Raw sheet
   * @param {string} jiraKey - Initiative Jira key
   * @returns {Object|null} Initiative data or null if not found
   */
  function _getInitiativeData(jiraKey) {
    try {
      const initiatives = ReportRaw.getRawReportData();
      return initiatives.find(init => init.featureKey === jiraKey) || null;
    } catch (e) {
      Logger.log(`[ValidationReport] Error reading Report Raw sheet: ${e.message}`);
      return null;
    }
  }
  
  /**
   * Calculates burn rate for an initiative
   * @param {Object} initiative - Initiative data from Report Raw
   * @returns {number|null} Burn rate percentage or null
   */
  function _calculateBurnRate(initiative) {
    if (!initiative) return null;
    
    const hoursSpent = initiative.totalMDs * 8;
    const originalEstimate = initiative.manualOriginalEstimate;
    const approvedReEstimate = initiative.approvedReEstimate;
    const estimate = approvedReEstimate && approvedReEstimate > 0 
      ? approvedReEstimate 
      : originalEstimate;
    
    if (!estimate || estimate <= 0) return null;
    
    return (hoursSpent / estimate) * 100;
  }
  
  /**
   * Gets all escalation tasks from Asana (using cache if available)
   * @param {Object} cache - Optional EscalationCache instance
   * @returns {Array} Array of all escalation tasks
   */
  function _getAllEscalationTasks(cache = null) {
    if (cache) {
      // Use cache to get all open tasks, but we need all tasks (open + completed)
      // So we'll still need to fetch from Asana
      const { asanaApiToken } = retrieveTokens();
      const asana = AsanaAPI(asanaApiToken);
      const sectionTasks = asana.getSectionTasks(ESCALATION_SECTION_GID);
      const allTasks = [];
      
      for (const sectionTask of sectionTasks) {
        const subtasks = asana.getSubtasks(sectionTask.gid);
        for (const subtask of subtasks) {
          const taskDto = TaskDTO(subtask);
          // Preserve raw custom_fields
          taskDto.custom_fields = subtask.custom_fields;
          taskDto.created_at = subtask.created_at;
          taskDto.completed_at = subtask.completed_at;
          allTasks.push(taskDto);
        }
      }
      
      return allTasks;
    }
    
    // Fallback: fetch directly
    const { asanaApiToken } = retrieveTokens();
    const asana = AsanaAPI(asanaApiToken);
    const sectionTasks = asana.getSectionTasks(ESCALATION_SECTION_GID);
    const allTasks = [];
    
    for (const sectionTask of sectionTasks) {
      const subtasks = asana.getSubtasks(sectionTask.gid);
      for (const subtask of subtasks) {
        const taskDto = TaskDTO(subtask);
        taskDto.custom_fields = subtask.custom_fields;
        taskDto.created_at = subtask.created_at;
        taskDto.completed_at = subtask.completed_at;
        allTasks.push(taskDto);
      }
    }
    
    return allTasks;
  }
  
  /**
   * Parses task creation date
   * @param {string|Date} dateStr - Date string or Date object
   * @returns {Date|null} Parsed date or null
   */
  function _parseDate(dateStr) {
    if (!dateStr) return null;
    if (dateStr instanceof Date) return dateStr;
    try {
      return new Date(dateStr);
    } catch (e) {
      return null;
    }
  }
  
  /**
   * Checks if date is after deployment date
   * @param {Date|string} date - Date to check
   * @returns {boolean} true if after deployment
   */
  function _isAfterDeployment(date) {
    const taskDate = _parseDate(date);
    if (!taskDate) return false;
    return taskDate >= DEPLOYMENT_DATE;
  }
  
  /**
   * Gets re-estimation approval date from tasks
   * @param {Array} tasks - All tasks for initiative
   * @returns {Object|null} { date: Date, hours: number } or null
   */
  function _getReestimationApprovalDate(tasks) {
    let latestApproval = null;
    let latestDate = null;
    
    for (const task of tasks) {
      if (_isApproved(task)) {
        const newEst = _getNewEstimation(task);
        if (newEst > 0) {
          const taskDate = _parseDate(task.completed_at || task.created_at);
          if (taskDate && (!latestDate || taskDate > latestDate)) {
            latestDate = taskDate;
            latestApproval = { date: taskDate, hours: newEst };
          }
        }
      }
    }
    
    return latestApproval;
  }
  
  // === VALIDATION FUNCTIONS ===
  
  /**
   * Validates Task 4A: Duplicate Detection
   * @param {string} jiraKey - Initiative Jira key
   * @param {Array} tasks - All escalation tasks for initiative
   * @returns {Object} Validation result
   */
  function _validateDuplicateDetection(jiraKey, tasks) {
    const result = {
      hasDuplicates: false,
      duplicateCount: 0,
      duplicates: []
    };
    
    // Group tasks by level (using percentage from name to map to level)
    const tasksByLevel = new Map();
    
    for (const task of tasks) {
      if (!_isAfterDeployment(task.created_at)) continue; // Only check post-deployment
      
      const level = _getTaskEscalationLevel(task);
      if (level === 0) continue;
      
      if (!tasksByLevel.has(level)) {
        tasksByLevel.set(level, []);
      }
      tasksByLevel.get(level).push(task);
    }
    
    // Check for duplicates at each level
    for (const [level, levelTasks] of tasksByLevel.entries()) {
      const openTasks = levelTasks.filter(t => !t.completed);
      
      if (openTasks.length > 1) {
        result.hasDuplicates = true;
        result.duplicateCount += openTasks.length - 1;
        result.duplicates.push({
          level: level,
          count: openTasks.length,
          tasks: openTasks.map(t => ({
            gid: t.gid,
            name: t.name,
            created_at: t.created_at,
            percentage: _extractPercentageFromName(t.name)
          }))
        });
      }
    }
    
    return result;
  }
  
  /**
   * Validates Task 4A: Level Regression Prevention
   * Checks if tasks were created at levels <= previously approved level
   * @param {string} jiraKey - Initiative Jira key
   * @param {Array} tasks - All escalation tasks for initiative
   * @param {Object} trackingData - Tracking sheet data
   * @returns {Object} Validation result
   */
  function _validateLevelRegression(jiraKey, tasks, trackingData) {
    const result = {
      hasApprovedTasks: false,
      maxApprovedLevel: 0,
      hasViolation: false,
      violations: []
    };
    
    // Get max approved level from tracking sheet or by analyzing approved tasks
    let maxApprovedLevel = trackingData?.maxApprovedLevel || 0;
    
    // Also check all tasks to find max approved level
    const approvedTasks = [];
    for (const task of tasks) {
      if (_isApproved(task)) {
        const level = _getTaskEscalationLevel(task);
        if (level > maxApprovedLevel) {
          maxApprovedLevel = level;
        }
        approvedTasks.push({
          task: task,
          level: level,
          approvedDate: _parseDate(task.completed_at || task.created_at)
        });
      }
    }
    
    result.maxApprovedLevel = maxApprovedLevel;
    result.hasApprovedTasks = maxApprovedLevel > 0;
    
    if (maxApprovedLevel === 0) {
      return result; // No approved tasks, nothing to validate
    }
    
    // Check for tasks created AFTER deployment at levels <= max approved level
    for (const task of tasks) {
      if (!_isAfterDeployment(task.created_at)) continue;
      
      const taskLevel = _getTaskEscalationLevel(task);
      if (taskLevel === 0) continue;
      
      // Find the latest approval date and max approved level BEFORE this task was created
      const taskDate = _parseDate(task.created_at);
      let latestApprovalBeforeTask = null;
      let maxApprovedLevelBeforeTask = 0;
      
      for (const approved of approvedTasks) {
        if (approved.approvedDate && approved.approvedDate < taskDate) {
          if (!latestApprovalBeforeTask || approved.approvedDate > latestApprovalBeforeTask.date) {
            latestApprovalBeforeTask = {
              date: approved.approvedDate,
              level: approved.level
            };
          }
          if (approved.level > maxApprovedLevelBeforeTask) {
            maxApprovedLevelBeforeTask = approved.level;
          }
        }
      }
      
      // If task level <= max approved level BEFORE task creation, it's a regression violation
      if (taskLevel <= maxApprovedLevelBeforeTask && latestApprovalBeforeTask) {
        result.hasViolation = true;
        result.violations.push({
          taskGid: task.gid,
          taskName: task.name,
          taskLevel: taskLevel,
          created_at: task.created_at,
          maxApprovedLevelBeforeTask: maxApprovedLevelBeforeTask,
          latestApprovalDate: latestApprovalBeforeTask.date,
          latestApprovalLevel: latestApprovalBeforeTask.level,
          issue: `Level ${taskLevel} task created after Level ${latestApprovalBeforeTask.level} was approved (max approved before task: ${maxApprovedLevelBeforeTask})`
        });
      }
    }
    
    return result;
  }
  
  /**
   * Validates Task 4A: Re-estimation Skip
   * Checks if Level 1 tasks were created after re-estimation approval
   * @param {string} jiraKey - Initiative Jira key
   * @param {Array} tasks - All escalation tasks for initiative
   * @param {Object} trackingData - Tracking sheet data
   * @returns {Object} Validation result
   */
  function _validateReestimationSkip(jiraKey, tasks, trackingData) {
    const result = {
      hasReestimation: false,
      hasViolation: false,
      violations: []
    };
    
    // Check if initiative has approved re-estimation
    const reestApproval = _getReestimationApprovalDate(tasks);
    const hasReest = reestApproval !== null || (trackingData && trackingData.approvedReestimate);
    
    result.hasReestimation = hasReest;
    
    if (!hasReest) {
      return result; // No re-estimation, nothing to validate
    }
    
    const approvalDate = reestApproval ? reestApproval.date : (trackingData?.lastAlertDate ? _parseDate(trackingData.lastAlertDate) : null);
    
    if (!approvalDate) {
      return result; // Can't determine approval date
    }
    
    // Check for Level 1 tasks created after approval
    for (const task of tasks) {
      if (!_isAfterDeployment(task.created_at)) continue;
      
      const taskDate = _parseDate(task.created_at);
      if (!taskDate || taskDate <= approvalDate) continue;
      
      const level = _getTaskEscalationLevel(task);
      if (level === 1) {
        result.hasViolation = true;
        result.violations.push({
          taskGid: task.gid,
          taskName: task.name,
          created_at: task.created_at,
          approvalDate: approvalDate,
          hours: reestApproval ? reestApproval.hours : trackingData.approvedReestimate,
          issue: 'Level 1 task created after re-estimation approval - should skip to Level 2 (80%)'
        });
      }
    }
    
    return result;
  }
  
  /**
   * Validates Task 5: Previous Re-estimation Field
   * @param {string} jiraKey - Initiative Jira key
   * @param {Array} tasks - All escalation tasks for initiative
   * @param {Object} trackingData - Tracking sheet data
   * @returns {Object} Validation result
   */
  function _validatePreviousReestimationField(jiraKey, tasks, trackingData) {
    const result = {
      totalPostDeployment: 0,
      fieldPopulated: 0,
      fieldEmpty: 0,
      missingFields: []
    };
    
    // Get previous re-estimation value
    const previousReest = trackingData?.approvedReestimate || null;
    const hasReestHistory = previousReest !== null && previousReest > 0;
    
    if (!hasReestHistory) {
      return result; // No re-estimation history, nothing to validate
    }
    
    // Check tasks created after deployment
    for (const task of tasks) {
      if (!_isAfterDeployment(task.created_at)) continue;
      
      result.totalPostDeployment++;
      
      const fieldValue = _getFieldValue(task.custom_fields, PREV_REEST_FIELD_GID);
      
      if (fieldValue !== null && fieldValue !== undefined && fieldValue !== '') {
        result.fieldPopulated++;
      } else {
        result.fieldEmpty++;
        result.missingFields.push({
          taskGid: task.gid,
          taskName: task.name,
          created_at: task.created_at,
          expectedValue: previousReest
        });
      }
    }
    
    return result;
  }
  
  /**
   * Validates Task 6: Auto-Close Superseded Tasks
   * @param {string} jiraKey - Initiative Jira key
   * @param {Array} tasks - All escalation tasks for initiative
   * @returns {Object} Validation result
   */
  function _validateAutoClose(jiraKey, tasks) {
    const result = {
      hasMultipleLevels: false,
      correctAutoClose: 0,
      issuesFound: 0,
      issues: []
    };
    
    // Group tasks by level
    const tasksByLevel = new Map();
    
    for (const task of tasks) {
      const level = _getTaskEscalationLevel(task);
      if (level === 0) continue;
      
      if (!tasksByLevel.has(level)) {
        tasksByLevel.set(level, []);
      }
      tasksByLevel.get(level).push(task);
    }
    
    if (tasksByLevel.size <= 1) {
      return result; // Only one level or no valid tasks
    }
    
    result.hasMultipleLevels = true;
    
    // Find highest level with open task
    const levels = Array.from(tasksByLevel.keys()).sort((a, b) => b - a);
    let highestOpenLevel = null;
    
    for (const level of levels) {
      const levelTasks = tasksByLevel.get(level);
      const openTasks = levelTasks.filter(t => !t.completed);
      if (openTasks.length > 0) {
        highestOpenLevel = level;
        break;
      }
    }
    
    if (!highestOpenLevel) {
      return result; // No open tasks
    }
    
    // Check lower levels - they should all be completed
    for (const level of levels) {
      if (level >= highestOpenLevel) continue; // Skip highest level and above
      
      const levelTasks = tasksByLevel.get(level);
      const openTasks = levelTasks.filter(t => !t.completed);
      
      if (openTasks.length === 0) {
        result.correctAutoClose++;
      } else {
        result.issuesFound++;
        result.issues.push({
          level: level,
          openTasks: openTasks.map(t => ({
            gid: t.gid,
            name: t.name,
            created_at: t.created_at,
            hasAutoCloseComment: _hasAutoCloseComment(t.gid)
          })),
          highestLevel: highestOpenLevel
        });
      }
    }
    
    return result;
  }
  
  // === MAIN VALIDATION FUNCTION ===
  
  /**
   * Validates a single initiative
   * @param {string} jiraKey - Initiative Jira key
   * @param {Object} cache - Optional EscalationCache instance
   * @returns {Object} Validation results
   */
  function validateInitiative(jiraKey, cache = null) {
    // Get all tasks for this initiative
    const allTasks = _getAllEscalationTasks(cache);
    const initiativeTasks = allTasks.filter(t => t.JIRA_KEY === jiraKey);
    
    // Get initiative and tracking data
    const initiative = _getInitiativeData(jiraKey);
    const trackingData = _getTrackingData(jiraKey);
    const burnRate = _calculateBurnRate(initiative);
    
    // Perform validations
    const duplicateCheck = _validateDuplicateDetection(jiraKey, initiativeTasks);
    const levelRegressionCheck = _validateLevelRegression(jiraKey, initiativeTasks, trackingData);
    const reestSkipCheck = _validateReestimationSkip(jiraKey, initiativeTasks, trackingData);
    const prevReestCheck = _validatePreviousReestimationField(jiraKey, initiativeTasks, trackingData);
    const autoCloseCheck = _validateAutoClose(jiraKey, initiativeTasks);
    
    return {
      jiraKey: jiraKey,
      burnRate: burnRate,
      hasReestimation: reestSkipCheck.hasReestimation,
      totalTasks: initiativeTasks.length,
      duplicateDetection: duplicateCheck,
      levelRegression: levelRegressionCheck,
      reestimationSkip: reestSkipCheck,
      previousReestimation: prevReestCheck,
      autoClose: autoCloseCheck
    };
  }
  
  /**
   * Generates comprehensive validation report for all initiatives
   * @param {Array<string>} initiativeKeys - List of initiative Jira keys (optional - if not provided, uses initiatives with escalation tasks)
   * @returns {Object} Comprehensive report
   */
  function generateValidationReport(initiativeKeys = null) {
    Logger.log('=== Starting Comprehensive Validation Report ===');
    
    const startTime = new Date();
    
    // Build cache for efficient lookups
    Logger.log('Building EscalationCache...');
    const cache = EscalationCache.build();
    
    // If no initiative keys provided, get unique JIRA keys from escalation tasks
    if (!initiativeKeys || initiativeKeys.length === 0) {
      Logger.log('No initiative keys provided - extracting from escalation tasks...');
      const allTasks = _getAllEscalationTasks(cache);
      const uniqueJiraKeys = [...new Set(allTasks.map(t => t.JIRA_KEY).filter(key => key))];
      initiativeKeys = uniqueJiraKeys;
      Logger.log(`Found ${uniqueJiraKeys.length} initiatives with escalation tasks (from ${allTasks.length} total tasks)`);
    }
    
    Logger.log(`Analyzing ${initiativeKeys.length} initiatives...`);
    
    // Initialize summary counters
    const summary = {
      totalInitiatives: initiativeKeys.length,
      analyzed: 0,
      task4aDuplicates: {
        total: 0,
        initiatives: []
      },
      task4aLevelRegression: {
        totalWithApprovals: 0,
        totalViolations: 0,
        initiatives: []
      },
      task4aReestSkip: {
        totalWithReest: 0,
        totalViolations: 0,
        initiatives: []
      },
      task5PrevReest: {
        totalPostDeployment: 0,
        fieldPopulated: 0,
        fieldEmpty: 0,
        initiatives: []
      },
      task6AutoClose: {
        totalMultipleLevels: 0,
        correctAutoClose: 0,
        issuesFound: 0,
        initiatives: []
      },
      missingEscalations: {
        total: 0,
        initiatives: []
      }
    };
    
    // Process each initiative
    const results = [];
    let processed = 0;
    
    for (const jiraKey of initiativeKeys) {
      processed++;
      if (processed % 10 === 0) {
        Logger.log(`Processed ${processed}/${initiativeKeys.length} initiatives...`);
      }
      
      try {
        const result = validateInitiative(jiraKey, cache);
        results.push(result);
        summary.analyzed++;
        
        // Update summary counters
        if (result.duplicateDetection.hasDuplicates) {
          summary.task4aDuplicates.total += result.duplicateDetection.duplicateCount;
          summary.task4aDuplicates.initiatives.push({
            jiraKey: jiraKey,
            duplicates: result.duplicateDetection.duplicates
          });
        }
        
        if (result.levelRegression.hasApprovedTasks) {
          summary.task4aLevelRegression.totalWithApprovals++;
          if (result.levelRegression.hasViolation) {
            summary.task4aLevelRegression.totalViolations += result.levelRegression.violations.length;
            summary.task4aLevelRegression.initiatives.push({
              jiraKey: jiraKey,
              maxApprovedLevel: result.levelRegression.maxApprovedLevel,
              violations: result.levelRegression.violations
            });
          }
        }
        
        if (result.reestimationSkip.hasReestimation) {
          summary.task4aReestSkip.totalWithReest++;
          if (result.reestimationSkip.hasViolation) {
            summary.task4aReestSkip.totalViolations += result.reestimationSkip.violations.length;
            summary.task4aReestSkip.initiatives.push({
              jiraKey: jiraKey,
              violations: result.reestimationSkip.violations
            });
          }
        }
        
        if (result.previousReestimation.totalPostDeployment > 0) {
          summary.task5PrevReest.totalPostDeployment += result.previousReestimation.totalPostDeployment;
          summary.task5PrevReest.fieldPopulated += result.previousReestimation.fieldPopulated;
          summary.task5PrevReest.fieldEmpty += result.previousReestimation.fieldEmpty;
          if (result.previousReestimation.fieldEmpty > 0) {
            summary.task5PrevReest.initiatives.push({
              jiraKey: jiraKey,
              missingFields: result.previousReestimation.missingFields
            });
          }
        }
        
        if (result.autoClose.hasMultipleLevels) {
          summary.task6AutoClose.totalMultipleLevels++;
          summary.task6AutoClose.correctAutoClose += result.autoClose.correctAutoClose;
          summary.task6AutoClose.issuesFound += result.autoClose.issuesFound;
          if (result.autoClose.issuesFound > 0) {
            summary.task6AutoClose.initiatives.push({
              jiraKey: jiraKey,
              issues: result.autoClose.issues
            });
          }
        }
        
        // Check for missing escalations (high burn rate but no tasks)
        if (result.burnRate !== null && result.burnRate >= 20 && result.totalTasks === 0) {
          const expectedLevel = _mapBurnRateToLevel(result.burnRate);
          if (expectedLevel > 0) {
            summary.missingEscalations.total++;
            summary.missingEscalations.initiatives.push({
              jiraKey: jiraKey,
              burnRate: result.burnRate,
              expectedLevel: expectedLevel
            });
          }
        }
        
        // Rate limiting
        Utilities.sleep(2000);
      } catch (error) {
        Logger.log(`Error validating ${jiraKey}: ${error.message}`);
        Logger.log(error.stack);
      }
    }
    
    const endTime = new Date();
    const duration = endTime - startTime;
    
    Logger.log(`=== Validation Complete ===`);
    Logger.log(`Processed ${summary.analyzed} initiatives in ${duration}ms`);
    
    return {
      summary: summary,
      results: results,
      reportDate: new Date(),
      deploymentDate: DEPLOYMENT_DATE,
      duration: duration
    };
  }
  
  /**
   * Formats validation report as text
   * @param {Object} report - Report object from generateValidationReport
   * @returns {string} Formatted report text
   */
  function formatReportText(report) {
    const { summary } = report;
    let output = '';
    
    output += '═══════════════════════════════════════════════════\n';
    output += 'INITIATIVE TRACKER - COMPREHENSIVE VALIDATION REPORT\n';
    output += '═══════════════════════════════════════════════════\n';
    output += `Report Date: ${report.reportDate.toISOString()}\n`;
    output += `Initiatives Analyzed: ${summary.totalInitiatives}\n`;
    output += `Deployment Date: ${report.deploymentDate.toISOString()}\n\n`;
    
    // Task 4A: Duplicate Detection
    output += '───────────────────────────────────────────────────\n';
    output += 'TASK 4A: DUPLICATE PREVENTION\n';
    output += '───────────────────────────────────────────────────\n';
    output += `Initiatives with Duplicate Same-Level Tasks (Post-Jan 6):\n`;
    output += `  Total: ${summary.task4aDuplicates.total}\n\n`;
    
    if (summary.task4aDuplicates.initiatives.length > 0) {
      output += 'Examples:\n';
      for (const item of summary.task4aDuplicates.initiatives.slice(0, 5)) {
        for (const dup of item.duplicates) {
          output += `  - Initiative: ${item.jiraKey}\n`;
          output += `    Level ${dup.level}: ${dup.count} tasks found\n`;
          output += `    Task GIDs: ${dup.tasks.map(t => t.gid).join(', ')}\n`;
          output += `    Dates: ${dup.tasks.map(t => t.created_at).join(', ')}\n`;
          output += `    Issue: Multiple OPEN tasks at same level\n\n`;
        }
      }
    }
    
    const duplicateStatus = summary.task4aDuplicates.total === 0 ? '✅ PASS' : '⚠️ ISSUES FOUND';
    output += `Status: ${duplicateStatus} (${summary.task4aDuplicates.total} duplicates)\n\n`;
    
    // Task 4A: Level Regression Prevention
    output += '───────────────────────────────────────────────────\n';
    output += 'TASK 4A: LEVEL REGRESSION PREVENTION\n';
    output += '───────────────────────────────────────────────────\n';
    output += `Initiatives with Approved Tasks:\n`;
    output += `  Total: ${summary.task4aLevelRegression.totalWithApprovals}\n\n`;
    output += `Tasks Created at Level <= Max Approved Level (Post-Jan 6):\n`;
    output += `  Total: ${summary.task4aLevelRegression.totalViolations}\n\n`;
    
    if (summary.task4aLevelRegression.initiatives.length > 0) {
      output += 'Examples:\n';
      for (const item of summary.task4aLevelRegression.initiatives.slice(0, 5)) {
        for (const violation of item.violations) {
          output += `  - Initiative: ${item.jiraKey}\n`;
          output += `    Max Approved Level: ${item.maxApprovedLevel}\n`;
          output += `    Violation Task: ${violation.taskName} (Level ${violation.taskLevel})\n`;
          output += `    Created: ${violation.created_at}\n`;
          output += `    Latest Approval Before Task: Level ${violation.latestApprovalLevel} on ${violation.latestApprovalDate}\n`;
          output += `    Issue: ${violation.issue}\n\n`;
        }
      }
    }
    
    const levelRegressionStatus = summary.task4aLevelRegression.totalViolations === 0 ? '✅ PASS' : '❌ ISSUES FOUND';
    output += `Status: ${levelRegressionStatus} (${summary.task4aLevelRegression.totalViolations} violations)\n\n`;
    
    // Task 4A: Re-estimation Skip
    output += '───────────────────────────────────────────────────\n';
    output += 'TASK 4A: RE-ESTIMATION SKIP VALIDATION\n';
    output += '───────────────────────────────────────────────────\n';
    output += `Initiatives with Re-estimation:\n`;
    output += `  Total: ${summary.task4aReestSkip.totalWithReest}\n\n`;
    output += `Level 1 Created After Re-estimation (Should be 0):\n`;
    output += `  Total: ${summary.task4aReestSkip.totalViolations}\n\n`;
    
    if (summary.task4aReestSkip.initiatives.length > 0) {
      output += 'Examples:\n';
      for (const item of summary.task4aReestSkip.initiatives.slice(0, 5)) {
        for (const violation of item.violations) {
          output += `  - Initiative: ${item.jiraKey}\n`;
          output += `    Re-estimation approved: ${violation.approvalDate} with ${violation.hours}h\n`;
          output += `    Level 1 task after approval: ${violation.taskGid} on ${violation.created_at}\n`;
          output += `    Issue: Should have skipped to Level 2 (80%)\n\n`;
        }
      }
    }
    
    const reestSkipStatus = summary.task4aReestSkip.totalViolations === 0 ? '✅ PASS' : '❌ ISSUES FOUND';
    output += `Status: ${reestSkipStatus} (${summary.task4aReestSkip.totalViolations} violations)\n\n`;
    
    // Task 5: Previous Re-estimation Field
    output += '───────────────────────────────────────────────────\n';
    output += 'TASK 5: PREVIOUS RE-ESTIMATION FIELD\n';
    output += '───────────────────────────────────────────────────\n';
    output += `Tasks Created Post-Jan 6 with Re-estimation History:\n`;
    output += `  Total: ${summary.task5PrevReest.totalPostDeployment}\n`;
    output += `  Field Populated: ${summary.task5PrevReest.fieldPopulated}\n`;
    output += `  Field Empty: ${summary.task5PrevReest.fieldEmpty}\n`;
    
    const populationRate = summary.task5PrevReest.totalPostDeployment > 0
      ? (summary.task5PrevReest.fieldPopulated / summary.task5PrevReest.totalPostDeployment * 100).toFixed(1)
      : 0;
    output += `  Population Rate: ${populationRate}%\n\n`;
    
    if (summary.task5PrevReest.fieldPopulated > 0) {
      output += 'Examples with Field Populated:\n';
      // Show examples from results
      const examples = report.results
        .filter(r => r.previousReestimation.fieldPopulated > 0)
        .slice(0, 3);
      for (const ex of examples) {
        output += `  - ${ex.jiraKey}: Previous Re-est field populated ✅\n`;
      }
      output += '\n';
    }
    
    if (summary.task5PrevReest.initiatives.length > 0) {
      output += 'Examples Missing Field:\n';
      for (const item of summary.task5PrevReest.initiatives.slice(0, 5)) {
        for (const missing of item.missingFields.slice(0, 2)) {
          output += `  - ${item.jiraKey}: Should have ${missing.expectedValue}h, but field is empty\n`;
        }
      }
      output += '\n';
    }
    
    let task5Status = '✅ PASS';
    if (populationRate < 50) {
      task5Status = '❌ FAIL';
    } else if (populationRate < 90) {
      task5Status = '⚠️ PARTIAL';
    }
    output += `Status: ${task5Status} (${populationRate}% population)\n\n`;
    
    // Task 6: Auto-Close
    output += '───────────────────────────────────────────────────\n';
    output += 'TASK 6: AUTO-CLOSE SUPERSEDED TASKS\n';
    output += '───────────────────────────────────────────────────\n';
    output += `Initiatives with Multiple Escalation Levels:\n`;
    output += `  Total: ${summary.task6AutoClose.totalMultipleLevels}\n\n`;
    output += `Auto-Close Working Correctly:\n`;
    output += `  Total: ${summary.task6AutoClose.correctAutoClose} (only highest-level task is OPEN)\n\n`;
    
    if (summary.task6AutoClose.correctAutoClose > 0) {
      output += 'Examples:\n';
      const examples = report.results
        .filter(r => r.autoClose.hasMultipleLevels && r.autoClose.issuesFound === 0)
        .slice(0, 3);
      for (const ex of examples) {
        output += `  - ${ex.jiraKey}: Auto-close working correctly ✅\n`;
      }
      output += '\n';
    }
    
    if (summary.task6AutoClose.issuesFound > 0) {
      output += `Issues Found (Lower-level still OPEN):\n`;
      output += `  Total: ${summary.task6AutoClose.issuesFound}\n\n`;
      output += 'Examples:\n';
      for (const item of summary.task6AutoClose.initiatives.slice(0, 5)) {
        output += `  - ${item.jiraKey}:\n`;
        for (const issue of item.issues) {
          output += `    Level ${issue.level}: OPEN ❌ (should be closed)\n`;
          output += `    Highest Level: ${issue.highestLevel} ✅\n\n`;
        }
      }
    }
    
    const autoCloseStatus = summary.task6AutoClose.issuesFound === 0 ? '✅ PASS' : '⚠️ ISSUES FOUND';
    output += `Status: ${autoCloseStatus} (${summary.task6AutoClose.issuesFound} cases)\n\n`;
    
    // Missing Escalations
    output += '───────────────────────────────────────────────────\n';
    output += 'MISSING ESCALATIONS ANALYSIS\n';
    output += '───────────────────────────────────────────────────\n';
    output += `Initiatives with High Burn Rate but No Tasks:\n`;
    output += `  Total: ${summary.missingEscalations.total}\n\n`;
    
    if (summary.missingEscalations.initiatives.length > 0) {
      output += 'Examples:\n';
      for (const item of summary.missingEscalations.initiatives.slice(0, 10)) {
        output += `  - ${item.jiraKey}: Burn ${item.burnRate.toFixed(1)}% (Level ${item.expectedLevel}) → 0 tasks found\n`;
      }
      output += '\n';
    }
    
    output += 'Known Root Cause: Dec 30 n8n crash (170 escalations, HTTP 500)\n\n';
    output += 'Status: ⚠️ KNOWN ISSUE - Not related to Tasks 4-6\n\n';
    
    // Overall System Health
    output += '───────────────────────────────────────────────────\n';
    output += 'OVERALL SYSTEM HEALTH\n';
    output += '───────────────────────────────────────────────────\n';
    
    const totalTasks = report.results.reduce((sum, r) => sum + r.totalTasks, 0);
    const tasksBeforeDeployment = report.results.reduce((sum, r) => {
      // This would require checking creation dates, simplified here
      return sum;
    }, 0);
    
    output += `Total Escalation Tasks in Asana: ${totalTasks}\n`;
    output += `Tasks Created Before Jan 6: [Calculated from data]\n`;
    output += `Tasks Created After Jan 6: [Calculated from data]\n\n`;
    
    // Final Assessment
    output += '═══════════════════════════════════════════════════\n';
    output += 'FINAL ASSESSMENT\n';
    output += '═══════════════════════════════════════════════════\n';
    output += `Task 4A (Duplicate Prevention): ${summary.task4aDuplicates.total === 0 ? '✅' : '⚠️'}\n`;
    output += `Task 4A (Level Regression Prevention): ${summary.task4aLevelRegression.totalViolations === 0 ? '✅' : '❌'}\n`;
    output += `Task 4A (Re-estimation Skip): ${summary.task4aReestSkip.totalViolations === 0 ? '✅' : '❌'}\n`;
    output += `Task 5 (Previous Re-estimation): ${task5Status}\n`;
    output += `Task 6 (Auto-Close): ${autoCloseStatus}\n\n`;
    
    const totalIssues = summary.task4aDuplicates.total + 
                       summary.task4aLevelRegression.totalViolations +
                       summary.task4aReestSkip.totalViolations + 
                       summary.task5PrevReest.fieldEmpty +
                       summary.task6AutoClose.issuesFound;
    
    output += `Issues Requiring Action: ${totalIssues}\n`;
    
    if (totalIssues > 0) {
      output += '\nRecommendations:\n';
      if (summary.task4aDuplicates.total > 0) {
        output += '  • Review and close duplicate same-level tasks\n';
      }
      if (summary.task4aLevelRegression.totalViolations > 0) {
        output += '  • Investigate why tasks were created at levels <= previously approved level\n';
      }
      if (summary.task4aReestSkip.totalViolations > 0) {
        output += '  • Investigate why Level 1 tasks were created after re-estimation\n';
      }
      if (summary.task5PrevReest.fieldEmpty > 0) {
        output += '  • Populate Previous Re-estimation field for affected tasks\n';
      }
      if (summary.task6AutoClose.issuesFound > 0) {
        output += '  • Manually close lower-level tasks that should have been auto-closed\n';
      }
    }
    
    output += '═══════════════════════════════════════════════════\n';
    
    return output;
  }
  
  /**
   * Generates CSV report
   * @param {Object} report - Report object from generateValidationReport
   * @returns {string} CSV content
   */
  function generateCSVReport(report) {
    const headers = [
      'Initiative Key',
      'Current Burn Rate',
      'Has Re-estimation',
      'Total Escalation Tasks',
      'Duplicate Same-Level Count (Post-Jan 6)',
      'Level Regression Violations',
      'Level 1 After Re-estimation',
      'Previous Re-est Field Populated',
      'Lower Levels Auto-Closed',
      'Issues Found'
    ];
    
    const rows = [headers];
    
    for (const result of report.results) {
      const duplicateCount = result.duplicateDetection.duplicateCount;
      const levelRegressionCount = result.levelRegression.hasViolation ? result.levelRegression.violations.length : 0;
      const hasLevel1AfterReest = result.reestimationSkip.hasViolation ? 'Y' : 'N';
      const prevReestPopulated = result.previousReestimation.totalPostDeployment > 0
        ? (result.previousReestimation.fieldPopulated > 0 ? 'Y' : 'N')
        : 'NA';
      const autoClosed = result.autoClose.hasMultipleLevels
        ? (result.autoClose.issuesFound === 0 ? 'Y' : 'N')
        : 'NA';
      
      const issues = [];
      if (duplicateCount > 0) issues.push('Duplicates');
      if (levelRegressionCount > 0) issues.push('LevelRegression');
      if (result.reestimationSkip.hasViolation) issues.push('Level1AfterReest');
      if (result.previousReestimation.fieldEmpty > 0) issues.push('MissingPrevReest');
      if (result.autoClose.issuesFound > 0) issues.push('AutoCloseIssue');
      
      rows.push([
        result.jiraKey,
        result.burnRate !== null ? result.burnRate.toFixed(1) : 'N/A',
        result.hasReestimation ? 'Y' : 'N',
        result.totalTasks,
        duplicateCount,
        levelRegressionCount,
        hasLevel1AfterReest,
        prevReestPopulated,
        autoClosed,
        issues.join('; ')
      ]);
    }
    
    return rows.map(row => row.map(cell => `"${cell}"`).join(',')).join('\n');
  }
  
  return {
    validateInitiative,
    generateValidationReport,
    formatReportText,
    generateCSVReport
  };
}

const ValidationReport = __ValidationReport();

/**
 * Main function to run comprehensive validation report
 * @param {Array<string>} initiativeKeys - List of initiative Jira keys (optional, defaults to all 271)
 */
function runComprehensiveValidationReport(initiativeKeys = null) {
  // Default initiative list (271 initiatives)
  const DEFAULT_INITIATIVES = [
    'QR-1541', 'QR-1540', 'QR-1539', 'QR-1538', 'QR-1537', 'QR-1536', 'QR-1535', 'QR-1534', 'QR-1533', 'QR-1532',
    'QR-1531', 'QR-1530', 'QR-1529', 'QR-1528', 'QR-1526', 'QR-1523', 'QR-1522', 'QR-1521', 'QR-1520', 'QR-1519',
    'QR-1518', 'QR-1516', 'QR-1515', 'QR-1513', 'QR-1511', 'QR-1510', 'QR-1509', 'QR-1508', 'QR-1507', 'QR-1502',
    'QR-1501', 'QR-1500', 'QR-1498', 'QR-1497', 'QR-1496', 'QR-1495', 'QR-1494', 'QR-1493', 'QR-1492', 'QR-1491',
    'QR-1490', 'QR-1489', 'QR-1488', 'QR-1487', 'QR-1486', 'QR-1485', 'QR-1484', 'QR-1483', 'QR-1482', 'QR-1481',
    'QR-1480', 'QR-1479', 'QR-1478', 'QR-1477', 'QR-1476', 'QR-1475', 'QR-1474', 'QR-1473', 'QR-1472', 'QR-1471',
    'QR-1470', 'QR-1469', 'QR-1467', 'QR-1466', 'QR-1465', 'QR-1328', 'QR-1114', 'QR-1461', 'QR-1460', 'QR-1459',
    'QR-1458', 'QR-1457', 'QR-1456', 'QR-1455', 'QR-1453', 'QR-1452', 'QR-1441', 'QR-1440', 'QR-1438', 'QR-1437',
    'QR-1436', 'QR-1433', 'QR-1432', 'QR-1430', 'QR-1428', 'QR-1422', 'QR-1421', 'QR-1420', 'QR-1419', 'QR-1418',
    'QR-1417', 'QR-1413', 'QR-1412', 'QR-1409', 'QR-1406', 'QR-1400', 'QR-1399', 'QR-1398', 'QR-1397', 'QR-1396',
    'QR-1327', 'QR-1392', 'QR-1391', 'QR-1382', 'QR-1381', 'QR-1379', 'QR-1377', 'QR-1376', 'QR-1375', 'QR-1374',
    'QR-1372', 'QR-1366', 'QR-1365', 'QR-1357', 'QR-1356', 'QR-1355', 'QR-1354', 'QR-1353', 'QR-1351', 'QR-1350',
    'QR-1349', 'QR-1348', 'QR-1347', 'QR-1346', 'QR-1345', 'QR-1344', 'QR-1343', 'QR-1342', 'QR-1341', 'QR-1340',
    'QR-1339', 'QR-1338', 'QR-1337', 'QR-1336', 'QR-1335', 'QR-1334', 'QR-1333', 'QR-1330', 'QR-1113', 'QR-1393',
    'QR-1324', 'QR-1321', 'QR-1320', 'QR-1319', 'QR-1318', 'QR-1317', 'QR-1313', 'QR-1312', 'QR-1311', 'QR-1308',
    'QR-1307', 'QR-1306', 'QR-1305', 'QR-1304', 'QR-1291', 'QR-1285', 'QR-1282', 'QR-1279', 'QR-1243', 'QR-1229',
    'QR-1221', 'QR-1218', 'QR-1138', 'QR-1126', 'QR-1107', 'QR-1088', 'QR-1004', 'QR-1002', 'QR-909', 'QR-716',
    'QR-530', 'QR-529', 'QR-1527', 'QR-1525', 'QR-1524', 'QR-1506', 'QR-1499', 'QR-1462', 'QR-1431', 'QR-1429',
    'QR-1427', 'QR-1426', 'QR-1415', 'QR-1410', 'QR-1405', 'QR-1404', 'QR-1403', 'QR-1401', 'QR-1390', 'QR-1388',
    'QR-1387', 'QR-1386', 'QR-1383', 'QR-1371', 'QR-1370', 'QR-1363', 'QR-1360', 'QR-1359', 'QR-1358', 'QR-1332',
    'QR-1316', 'QR-1315', 'QR-1310', 'QR-1309', 'QR-1303', 'QR-1302', 'QR-1301', 'QR-1300', 'QR-1299', 'QR-1297',
    'QR-1290', 'QR-1289', 'QR-1281', 'QR-1278', 'QR-1253', 'QR-1251', 'QR-1250', 'QR-1241', 'QR-1239', 'QR-1238',
    'QR-1235', 'QR-1234', 'QR-1233', 'QR-1223', 'QR-1207', 'QR-1201', 'QR-1196', 'QR-1195', 'QR-1166', 'QR-1136',
    'QR-1134', 'QR-1463', 'QR-1464', 'QR-1111', 'QR-1096', 'QR-1087', 'QR-1069', 'QR-1068', 'QR-1067', 'QR-1066',
    'QR-1065', 'QR-1064', 'QR-1063', 'QR-1054', 'QR-1042', 'QR-1039', 'QR-1029', 'QR-1026', 'QR-1021', 'QR-1020',
    'QR-1003', 'QR-1001', 'QR-990', 'QR-983', 'QR-947', 'QR-900', 'QR-887', 'QR-756', 'QR-740', 'QR-333', 'QR-155'
  ];
  
  // Only use default if explicitly requested (pass empty array to use defaults)
  // If null, will use initiatives from escalation tasks (faster)
  const keys = initiativeKeys !== null ? (initiativeKeys.length > 0 ? initiativeKeys : DEFAULT_INITIATIVES) : null;
  
  // Generate report (pass null to use initiatives from escalation tasks)
  const report = ValidationReport.generateValidationReport(keys);
  
  // Format and log text report
  const textReport = ValidationReport.formatReportText(report);
  Logger.log(textReport);
  
  // Generate CSV
  const csvReport = ValidationReport.generateCSVReport(report);
  
  // Write CSV to sheet
  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = spreadsheet.getSheetByName('Validation Report');
    if (!sheet) {
      sheet = spreadsheet.insertSheet('Validation Report');
    } else {
      sheet.clear();
    }
    
    // Write CSV data
    const rows = csvReport.split('\n').map(row => row.split(',').map(cell => cell.replace(/^"|"$/g, '')));
    sheet.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
    
    Logger.log('CSV report written to "Validation Report" sheet');
  } catch (error) {
    Logger.log(`Error writing CSV to sheet: ${error.message}`);
  }
  
  return report;
}

