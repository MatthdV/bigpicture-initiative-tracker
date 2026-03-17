/**
 * EscalationCache.js - High-Performance Cache for Escalation System
 * 
 * Builds a single comprehensive cache from one Asana fetch, enabling
 * O(1) lookups for all escalation decision logic.
 */

function __EscalationCache() {
  // === CONFIGURATION ===
  const ESCALATION_SECTION_GID = '1209055390087062';
  const DECISION_FIELD_GID = '1209055624644920';
  const DECISION_APPROVED_GID = '1209055624644925';
  const NEW_EST_FIELD_GID = '1209055390087111';
  
  let _cache = null;
  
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
   * @param {Object} task - Task DTO object
   * @returns {boolean} true if approved
   */
  function _isApproved(task) {
    if (!task.custom_fields) return false;
    const decision = _getFieldValue(task.custom_fields, DECISION_FIELD_GID);
    return decision && decision.gid === DECISION_APPROVED_GID;
  }
  
  /**
   * Gets new estimation value from task
   * @param {Object} task - Task DTO object
   * @returns {number} New estimation hours or 0
   */
  function _getNewEstimation(task) {
    if (!task.custom_fields) return 0;
    const newEst = _getFieldValue(task.custom_fields, NEW_EST_FIELD_GID);
    return (newEst && newEst > 0) ? newEst : 0;
  }
  
  /**
   * Builds the master cache from a single Asana fetch
   * @returns {Object} Cache object with indexed lookup structures
   */
  function build() {
    Logger.log('[EscalationCache] Building cache from Asana...');
    const startTime = new Date();
    
    const { asanaApiToken } = retrieveTokens();
    const asana = AsanaAPI(asanaApiToken);
    const sectionTasks = asana.getSectionTasks(ESCALATION_SECTION_GID);
    
    // Single fetch of ALL tasks (open + completed)
    const allTasks = [];
    for (const sectionTask of sectionTasks) {
      const subtasks = asana.getSubtasks(sectionTask.gid);
      // Convert raw subtasks to TaskDTO, preserving custom_fields for approval checks
      for (const subtask of subtasks) {
        const taskDto = TaskDTO(subtask);
        // Preserve raw custom_fields for approval/re-estimation checks
        taskDto.custom_fields = subtask.custom_fields;
        allTasks.push(taskDto);
      }
    }
    
    Logger.log(`[EscalationCache] Fetched ${allTasks.length} total tasks from Asana`);
    
    // Build indexed structures
    _cache = {
      openTasksByJiraKey: new Map(),           // jiraKey -> [tasks]
      openTasksByJiraKeyAndLevel: new Map(),   // "QR-1297|L2" -> task
      maxApprovedLevelByJiraKey: new Map(),    // jiraKey -> number
      previousReestByJiraKey: new Map(),       // jiraKey -> hours
      allOpenTasks: [],                        // for closeSuperseded lookups
      taskMapByGid: new Map()                 // gid -> task (for quick lookups)
    };
    
    // Track most recent approved task per initiative for re-estimation
    const approvedTasksByInitiative = new Map(); // jiraKey -> { task, date }
    
    for (const task of allTasks) {
      if (!task.JIRA_KEY) continue;
      const jiraKey = task.JIRA_KEY;
      const level = task.escalationLevel?.level || 0;
      
      // Store task by GID for quick lookups
      if (task.gid) {
        _cache.taskMapByGid.set(task.gid, task);
      }
      
      // Track open tasks
      if (!task.completed) {
        if (!_cache.openTasksByJiraKey.has(jiraKey)) {
          _cache.openTasksByJiraKey.set(jiraKey, []);
        }
        _cache.openTasksByJiraKey.get(jiraKey).push(task);
        _cache.openTasksByJiraKeyAndLevel.set(`${jiraKey}|L${level}`, task);
        _cache.allOpenTasks.push(task);
      }
      
      // Track max approved level (from completed approved tasks)
      if (_isApproved(task)) {
        const current = _cache.maxApprovedLevelByJiraKey.get(jiraKey) || 0;
        _cache.maxApprovedLevelByJiraKey.set(jiraKey, Math.max(current, level));
        
        // Track previous re-estimation (most recent approved with re-estimation)
        const newEst = _getNewEstimation(task);
        if (newEst > 0) {
          const createdDate = task.created_at ? new Date(task.created_at) : new Date(0);
          const existing = approvedTasksByInitiative.get(jiraKey);
          
          if (!existing || createdDate > existing.date) {
            approvedTasksByInitiative.set(jiraKey, { task, date: createdDate });
            _cache.previousReestByJiraKey.set(jiraKey, newEst);
          }
        }
      }
    }
    
    const buildTime = new Date() - startTime;
    Logger.log(`[EscalationCache] Cache built in ${buildTime}ms: ${allTasks.length} tasks, ${_cache.openTasksByJiraKey.size} initiatives with open tasks`);
    
    return _cache;
  }
  
  /**
   * Gets the maximum approved escalation level for an initiative
   * @param {string} jiraKey - Initiative Jira key
   * @returns {number} Max approved level (0 if none)
   */
  function getMaxApprovedLevel(jiraKey) {
    if (!_cache) {
      Logger.log('[EscalationCache] Warning: Cache not built, returning 0');
      return 0;
    }
    return _cache.maxApprovedLevelByJiraKey.get(jiraKey) || 0;
  }
  
  /**
   * Finds existing open escalation task for initiative at given level
   * @param {string} jiraKey - Initiative Jira key
   * @param {number} level - Escalation level to check
   * @returns {Object|null} Existing task or null
   */
  function findOpenEscalationAtLevel(jiraKey, level) {
    if (!_cache) {
      Logger.log('[EscalationCache] Warning: Cache not built, returning null');
      return null;
    }
    return _cache.openTasksByJiraKeyAndLevel.get(`${jiraKey}|L${level}`) || null;
  }
  
  /**
   * Gets the previous approved re-estimation for an initiative
   * @param {string} jiraKey - Initiative Jira key
   * @returns {number|null} Approved re-estimation hours or null
   */
  function getPreviousReestimation(jiraKey) {
    if (!_cache) {
      Logger.log('[EscalationCache] Warning: Cache not built, returning null');
      return null;
    }
    const value = _cache.previousReestByJiraKey.get(jiraKey);
    return value || null;
  }
  
  /**
   * Gets all open tasks for an initiative
   * @param {string} jiraKey - Initiative Jira key
   * @returns {Array} Array of open tasks
   */
  function getOpenTasksForInitiative(jiraKey) {
    if (!_cache) {
      Logger.log('[EscalationCache] Warning: Cache not built, returning empty array');
      return [];
    }
    return _cache.openTasksByJiraKey.get(jiraKey) || [];
  }
  
  /**
   * Gets all open tasks (for closeSuperseded lookups)
   * @returns {Array} Array of all open tasks
   */
  function getAllOpenTasks() {
    if (!_cache) {
      Logger.log('[EscalationCache] Warning: Cache not built, returning empty array');
      return [];
    }
    return _cache.allOpenTasks;
  }
  
  /**
   * Gets a task by its GID
   * @param {string} gid - Task GID
   * @returns {Object|null} Task or null
   */
  function getTaskByGid(gid) {
    if (!_cache) {
      return null;
    }
    return _cache.taskMapByGid.get(gid) || null;
  }
  
  /**
   * Clears the cache (useful for testing or forced refresh)
   */
  function clear() {
    _cache = null;
    Logger.log('[EscalationCache] Cache cleared');
  }
  
  return {
    build,
    getMaxApprovedLevel,
    findOpenEscalationAtLevel,
    getPreviousReestimation,
    getOpenTasksForInitiative,
    getAllOpenTasks,
    getTaskByGid,
    clear
  };
}

const EscalationCache = __EscalationCache();

