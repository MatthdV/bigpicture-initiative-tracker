function __EscalationInitiatives() {
  /**
   * Checks all initiatives for escalation
   * @param {Object} cache - Optional cache object (if provided, skips Asana fetch and uses cache)
   * @returns {EscalatedInitiative[]} Escalated initiatives
   */
  function checkAllInitiatives(cache = null) {
    const bpInitiatives = ReportRaw.getRawReportData();
    let escalatedInitiatives = findEscalatedInitiatives(bpInitiatives);

    if (!escalatedInitiatives.length) {
      return [];
    }

    // Use cache if provided (fast path - no Asana fetch)
    let asanaTasks = [];
    if (cache) {
      asanaTasks = EscalationCache.getAllOpenTasks();
    } else {
      asanaTasks = _getAsanaEscalationTasks();
    }
    
    const asanaTasksMap = new Map();
    asanaTasks.forEach((task) => {
      if (!task.JIRA_KEY) return;  // Skip tasks without valid JIRA key
      
      const existingTask = asanaTasksMap.get(task.JIRA_KEY);
      if (
        !existingTask ||
        task.escalationLevel.level > existingTask.escalationLevel.level
      ) {
        asanaTasksMap.set(task.JIRA_KEY, task);
      }
    });

    const allowedQuarters = (title, labels) => {
      const haystack = `${title ?? ''} ${labels ?? ''}`.toLowerCase();
      const allowed = ["permanent", "24q4", "25q1", "25q2", "25q3", "25q4", "26q1", "26q2", "26q3", "26q4"];
      return allowed.some(q => haystack.includes(q));
    };

    const allowedStatuses = (status) => {
      return ["to do", "in progress"].includes(status.toLowerCase());
    };

    /**
     * Determines the escalation level for an initiative based on the Asana task
     * @param {EscalationLevel} escalationLevel - The escalation level of the initiative
     * @param {Object} asanaTask - The Asana task
     * @returns boolean
     */
    const newEscalationLevel = (escalationLevel, asanaTask) => {
      if (!asanaTask) return escalationLevel;
      return escalationLevel.level > asanaTask.escalationLevel.level;
    };

    const EIwAllowedQuarters = escalatedInitiatives.filter((initiative) => {
      return allowedQuarters(initiative.data.feature, initiative.data.labels);
    });

    const EIwAllowedStatuses = EIwAllowedQuarters.filter((initiative) => {
      return allowedStatuses(initiative.data.status);
    });

    const newEscalatedInitiative = EIwAllowedStatuses.filter((initiative) => {
      const asanaTask = asanaTasksMap.get(initiative.data.featureKey);
      if (!newEscalationLevel(initiative.escalationLevel, asanaTask)) return false;
      
      // NEW: Task 4 checks - duplicate prevention and level regression
      // Pass cache to shouldCreateEscalation for fast lookups
      return EscalationLogic.shouldCreateEscalation(
        initiative.data.featureKey,
        initiative.percentageSpent,
        initiative.data.approvedReEstimate > 0,
        cache
      );
    });

    // do not create escalation tickets for QR-899 if the escalation level is less than 3 (140% spent)
    escalatedInitiatives = newEscalatedInitiative.filter((initiative) => {
      return !(
        initiative.data.initiativeKey === "QR-899" &&
        initiative.escalationLevel.level < 3
      );
    });

    return escalatedInitiatives;
  }

  /**
   * Checks a single initiative for escalation
   * @param {string} initiativeKey - Jira key of the initiative
   * @returns {EscalatedInitiative} Escalated initiative if found, otherwise null
   */
  function checkInitiative(initiativeKey) {
    const initiatives = ReportRaw.getRawReportData();
    const escalatedInitiatives = findEscalatedInitiatives(
      initiatives.filter(
        (initiative) => initiative.featureKey === initiativeKey
      )
    );

    if (escalatedInitiatives.length > 0) {
      return escalatedInitiatives[0];
    }
    return null;
  }

  /**
   * Identifies initiatives that reached specific thresholds of their estimates
   * @param {ReportRawRowData[]} initiatives - List of all initiatives
   * @returns {EscalatedInitiative[]} Initiatives requiring escalation
   */
  function findEscalatedInitiatives(initiatives) {
    // Get escalation levels from spreadsheet
    const escalationLevels = getEscalationLevels();

    const result = [];

    initiatives.forEach((initiative) => {
      // Skip initiatives that aren't "In Progress"
      // if (initiative.status !== "In Progress") return;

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
   * Creates and sends escalation tickets for initiatives that exceeded thresholds
   * @param {EscalatedInitiative} data - Data containing escalation details
   * @param {Object[]} weeklyTasks - List of weekly tasks
   * @param {boolean} debug - Whether to use debug mode
   */
  function createEscalationTicket(data, weeklyTasks, debug = false) {
    return _N8NFetch(
      "/f379282f-f3bf-4149-9001-48418a2f5cd0",
      "post",
      {
        ...data,
        weeklyTasks,
      },
      debug
    );
  }

  function getOrCreateWeeklyTask(debug = false) {
    return _N8NFetch(
      "/12720b9d-ada6-49bf-9495-dd9b510d71c5",
      "get",
      null,
      debug
    );
  }

  function syncAsanaWithGSheet(debug = false) {
    return _N8NFetch(
      "/b349785f-d7e6-4d38-9282-c71414408bf2",
      "get",
      null,
      debug
    );
  }

  function _getAsanaEscalationTasks() {
    const { asanaApiToken } = retrieveTokens();
    Logger.log(asanaApiToken);
    const asana = AsanaAPI(asanaApiToken);
    const sectionTasks = asana.getSectionTasks("1209055390087062");
    const tasks = [];
    for (const sectionTask of sectionTasks) {
      const subtasks = asana.getSubtasks(sectionTask.gid);
      tasks.push(...subtasks.map((subtask) => TaskDTO(subtask)));
    }
    return tasks;
  }

  function _N8NFetch(path, method = "get", body = null, debug = false) {
    const baseURL = debug
      ? PropertiesService.getScriptProperties().getProperty("debugUrl")
      : PropertiesService.getScriptProperties().getProperty("url");
    const USERNAME =
      PropertiesService.getScriptProperties().getProperty("username");
    const PASSWORD =
      PropertiesService.getScriptProperties().getProperty("password");
    const response = UrlFetchApp.fetch(`${baseURL}${path}`, {
      // @ts-ignore
      method,
      headers: {
        Authorization:
          "Basic " + Utilities.base64Encode(USERNAME + ":" + PASSWORD),
      },
      contentType: "application/json",
      payload: body ? JSON.stringify(body) : null,
    });
    return JSON.parse(response.getContentText());
  }

  return {
    checkAllInitiatives,
    checkInitiative,
    createEscalationTicket,
    getOrCreateWeeklyTask,
    syncAsanaWithGSheet,
  };
}

const EscalationInitiatives = __EscalationInitiatives();
