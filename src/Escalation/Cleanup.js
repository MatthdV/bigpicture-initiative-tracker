function __EscalationCleanup() {
  /**
   * Closes escalation tasks for initiatives with status "Closed" or "Done"
   * Logs all actions for audit trail
   */
  function closeTasksForClosedInitiatives() {
    Logger.log('=== TASK 2: Closing tasks for closed initiatives ===');
    
    const initiatives = ReportRaw.getRawReportData();
    const asanaTasks = _getAsanaEscalationTasks();
    const { asanaApiToken } = retrieveTokens();
    const asana = AsanaAPI(asanaApiToken);

    // Build status lookup map
    const statusMap = new Map();
    initiatives.forEach(i => {
      if (i.featureKey) {
        statusMap.set(i.featureKey, String(i.status || '').toLowerCase());
      }
    });

    // Filter for open tasks with valid JIRA keys
    const openTasks = asanaTasks.filter(task => !task.completed && task.JIRA_KEY);
    
    Logger.log(`Checking ${openTasks.length} open escalation tasks...`);

    const CLOSED_STATUSES = ['done', "won't do"];
    let closedCount = 0;
    
    openTasks.forEach(task => {
      const jiraKey = task.JIRA_KEY;
      const status = statusMap.get(jiraKey);
      
      if (status && CLOSED_STATUSES.includes(status)) {
        const reason = `Initiative ${jiraKey} is ${status}`;
        const comment = "Automation Update: This task has been automatically closed because the linked Jira initiative is now marked as Done or Won't Do.";
        if (_closeTask(asana, task.gid, reason, comment)) {
          closedCount++;
        }
      }
    });
    
    Logger.log(`Task 2 complete: Closed ${closedCount} tasks for closed initiatives`);
    return closedCount;
  }

  /**
   * Extracts percentage from task name (e.g., "QR-1387-130%" returns 130)
   * Pattern: - QR-XXXX-XX%
   * @param {string} taskName - Task name
   * @returns {number|null} Percentage as number or null if not found
   */
  function _extractPercentageFromName(taskName) {
    if (!taskName || typeof taskName !== 'string') return null;
    
    // Pattern: - QR-XXXX-XX% (e.g., "- QR-1387-130%")
    const match = taskName.match(/- QR-\d+-(\d+)%/);
    if (match && match[1]) {
      return parseInt(match[1], 10);
    }
    
    return null;
  }

  /**
   * Closes lower-level escalation tasks when a higher-level escalation exists
   * Keeps only the highest escalation level open per initiative
   * Uses percentage extracted from task name (e.g., "QR-1387-130%")
   */
  function closeSupersededEscalations() {
    Logger.log('=== TASK 3: Closing superseded escalations ===');
    
    const asanaTasks = _getAsanaEscalationTasks();
    const { asanaApiToken } = retrieveTokens();
    const asana = AsanaAPI(asanaApiToken);

    // Group open tasks by JIRA key
    const tasksByInitiative = new Map();
    asanaTasks
      .filter(task => !task.completed && task.JIRA_KEY)
      .forEach(task => {
        if (!tasksByInitiative.has(task.JIRA_KEY)) {
          tasksByInitiative.set(task.JIRA_KEY, []);
        }
        tasksByInitiative.get(task.JIRA_KEY).push(task);
      });

    Logger.log(`Found ${tasksByInitiative.size} initiatives with open escalation tasks`);

    let closedCount = 0;

    // Process each initiative
    tasksByInitiative.forEach((tasks, jiraKey) => {
      if (tasks.length <= 1) return; // No duplicates to close

      // Add percentage to each task for sorting
      const tasksWithPercentage = tasks.map(task => ({
        ...task,
        percentage: _extractPercentageFromName(task.name) || 0
      }));

      // Sort by percentage descending (highest first)
      tasksWithPercentage.sort((a, b) => b.percentage - a.percentage);

      const highestTask = tasksWithPercentage[0];
      const obsoleteTasks = tasksWithPercentage.slice(1);
      
      const highestPercentage = highestTask.percentage || 0;
      Logger.log(`Initiative ${jiraKey}: Keeping task "${highestTask.name}" (${highestPercentage}%), closing ${obsoleteTasks.length} lower tasks`);

      // Construct Asana link (standard format: https://app.asana.com/0/0/{task_gid})
      const activeTaskLink = `https://app.asana.com/0/0/${highestTask.gid}`;

      obsoleteTasks.forEach(task => {
        const obsoletePercentage = task.percentage || 0;
        const reason = `Superseded by higher escalation (${highestPercentage}% > ${obsoletePercentage}%) - keeping "${highestTask.name}"`;
        
        const comment = `This task is being closed as a duplicate. A higher burnout percentage has been identified for this initiative (${highestPercentage}%), and that task will remain active for tracking.\n\nActive Task: ${activeTaskLink}`;
        
        Logger.log(`  → Will close: "${task.name}" (${obsoletePercentage}%)`);
        
        if (_closeTask(asana, task.gid, reason, comment)) {
          closedCount++;
        }
      });
    });

    Logger.log(`Task 3 complete: Closed ${closedCount} superseded escalation tasks`);
    return closedCount;
  }

  /**
   * Helper: Closes a single Asana task with logging, commenting, and rate limiting
   * @param {Object} asana - Asana API instance
   * @param {string} taskGid - Task ID to close
   * @param {string} reason - Log reason
   * @param {string|null} commentText - Optional text to post as comment before closing
   * @private
   */
  function _closeTask(asana, taskGid, reason, commentText = null) {
    try {
      // 1. Post comment if provided
      if (commentText) {
        try {
          asana.addTaskComment(taskGid, commentText);
          Logger.log(`  💬 Added comment to task ${taskGid}`);
          Utilities.sleep(500); // Rate limit for comment
        } catch (commentError) {
          Logger.log(`  ⚠️ Failed to post comment on ${taskGid}: ${commentError.message}`);
          // Continue to close task even if comment fails
        }
      }

      // 2. Close task
      asana.updateTask(taskGid, { completed: true });
      Logger.log(`  ✓ Closed task ${taskGid}: ${reason}`);
      Utilities.sleep(500); // Rate limiting for update
      return true;
    } catch (e) {
      Logger.log(`  ✗ Error closing task ${taskGid}: ${e.message}`);
      return false;
    }
  }

  /**
   * Helper: Fetches all escalation tasks (shared with Initiatives.js)
   * @private
   */
  function _getAsanaEscalationTasks() {
    const { asanaApiToken } = retrieveTokens();
    const asana = AsanaAPI(asanaApiToken);
    const sectionTasks = asana.getSectionTasks("1209055390087062");
    const tasks = [];
    for (const sectionTask of sectionTasks) {
      const subtasks = asana.getSubtasks(sectionTask.gid);
      tasks.push(...subtasks.map((subtask) => TaskDTO(subtask)));
    }
    return tasks;
  }

  return {
    closeTasksForClosedInitiatives,
    closeSupersededEscalations,
  };
}

const EscalationCleanup = __EscalationCleanup();

