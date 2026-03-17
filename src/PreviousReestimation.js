/**
 * UpdateFromDescription.js - Parse and Update Previous Re-estimation from Task Description
 * 
 * Independent job that parses "Approved Re-Estimate" value from each escalation task's
 * description field and updates the "Previous Re-estimation (Read only)" custom field.
 * 
 * Description format:
 * Approved Re-Estimate
 * 160
 */

function __PreviousReestimationUpdate() {
  // === CONFIGURATION ===
  const ESCALATION_SECTION_GID = '1209055390087062';
  const PREV_REEST_FIELD_GID = '1212655612716750';
  
  /**
   * Parses the "Approved Re-Estimate" value from task description
   * @param {string} description - Task description text
   * @returns {number|null} Parsed numeric value or null if not found/invalid
   */
  function parseApprovedReestimate(description) {
    if (!description || typeof description !== 'string') {
      return null;
    }
    
    // Pattern: "Approved Re-Estimate" followed by optional whitespace/newline and a number
    // Handles formats like:
    //   Approved Re-Estimate
    //   160
    //   Approved Re-Estimate 160
    //   Approved Re-Estimate: 160
    const regex = /Approved\s+Re-Estimate\s*:?\s*\n?\s*(\d+(?:,\d+)?)/i;
    const match = description.match(regex);
    
    if (!match || !match[1]) {
      return null;
    }
    
    // Remove commas and parse as integer
    const valueStr = match[1].replace(/,/g, '');
    const value = parseInt(valueStr, 10);
    
    // Return null if value is 0 or invalid
    if (isNaN(value) || value <= 0) {
      return null;
    }
    
    return value;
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
    
    // Filter to only open tasks
    return tasks.filter(task => !task.completed);
  }
  
  /**
   * Updates an Asana task with the Previous Re-estimation value
   * @param {string} taskGid - The Asana task GID to update
   * @param {number} value - The re-estimation value in hours
   * @returns {boolean} true if successful
   */
  function _updateTaskField(taskGid, value) {
    try {
      const { asanaApiToken } = retrieveTokens();
      
      const url = `https://app.asana.com/api/1.0/tasks/${taskGid}`;
      const payload = {
        data: {
          custom_fields: {
            [PREV_REEST_FIELD_GID]: value
          }
        }
      };
      
      const response = UrlFetchApp.fetch(url, {
        method: 'put',
        headers: {
          'Authorization': `Bearer ${asanaApiToken}`,
          'Content-Type': 'application/json'
        },
        payload: JSON.stringify(payload)
      });
      
      if (response.getResponseCode() === 200) {
        Utilities.sleep(300); // Rate limiting
        return true;
      } else {
        Logger.log(`[PreviousReestimation] Failed to update task ${taskGid}: ${response.getContentText()}`);
        return false;
      }
    } catch (e) {
      Logger.log(`[PreviousReestimation] Error updating task ${taskGid}: ${e.message}`);
      return false;
    }
  }
  
  /**
   * Main job function: Updates all open escalation tasks with previous re-estimation
   * Parses value from each task's description and updates the custom field
   * @returns {Object} Summary with success/failure counts and details
   */
  function runUpdateJob() {
    Logger.log('=== TASK 5: Updating Previous Re-estimation from Task Descriptions ===');
    
    // Get all open escalation tasks
    const openTasks = _getAllOpenEscalationTasks();
    Logger.log(`Found ${openTasks.length} open escalation tasks to process`);
    
    if (openTasks.length === 0) {
      Logger.log('No open tasks found. Job complete.');
      return {
        total: 0,
        updated: 0,
        skipped: 0,
        failed: 0,
        details: []
      };
    }
    
    const { asanaApiToken } = retrieveTokens();
    const asana = AsanaAPI(asanaApiToken);
    
    let updatedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    const details = [];
    
    // Process each task
    for (const task of openTasks) {
      const jiraKey = task.JIRA_KEY;
      const taskGid = task.gid;
      
      if (!taskGid) {
        Logger.log(`Skipping task: Missing GID`);
        skippedCount++;
        continue;
      }
      
      try {
        // Fetch task with description
        const taskWithDesc = asana.getTaskWithDescription(taskGid);
        const description = taskWithDesc.notes || '';
        
        // Parse the Approved Re-Estimate value
        const approvedReEstimate = parseApprovedReestimate(description);
        
        if (!approvedReEstimate || approvedReEstimate <= 0) {
          Logger.log(`[${jiraKey || taskGid}] No Approved Re-Estimate found in description (or value is 0) - skipping`);
          skippedCount++;
          details.push({
            jiraKey: jiraKey || 'N/A',
            taskGid,
            status: 'skipped',
            reason: 'No Approved Re-Estimate in description or value is 0'
          });
          continue;
        }
        
        // Update the task
        const updateSuccess = _updateTaskField(taskGid, approvedReEstimate);
        
        const taskLink = `https://app.asana.com/0/0/${taskGid}`;
        
        if (updateSuccess) {
          updatedCount++;
          Logger.log(`[${jiraKey || taskGid}] ✓ Updated task ${taskGid} with ${approvedReEstimate}h`);
          Logger.log(`  LINK: ${taskLink}`);
          details.push({
            jiraKey: jiraKey || 'N/A',
            taskGid,
            taskLink,
            previousReestimation: approvedReEstimate,
            status: 'updated'
          });
        } else {
          failedCount++;
          Logger.log(`[${jiraKey || taskGid}] ✗ Failed to update task ${taskGid}`);
          details.push({
            jiraKey: jiraKey || 'N/A',
            taskGid,
            taskLink,
            status: 'failed',
            reason: 'Update API call failed'
          });
        }
        
        // Rate limiting between updates
        Utilities.sleep(300);
        
      } catch (e) {
        failedCount++;
        Logger.log(`[${jiraKey || taskGid}] ERROR processing task ${taskGid}: ${e.message}`);
        details.push({
          jiraKey: jiraKey || 'N/A',
          taskGid,
          status: 'error',
          error: e.message
        });
      }
    }
    
    // Summary
    Logger.log('\n========================================');
    Logger.log('TASK 5 UPDATE JOB SUMMARY');
    Logger.log('========================================');
    Logger.log(`Total tasks processed: ${openTasks.length}`);
    Logger.log(`Successfully updated: ${updatedCount}`);
    Logger.log(`Skipped (no Approved Re-Estimate or value is 0): ${skippedCount}`);
    Logger.log(`Failed: ${failedCount}`);
    Logger.log('========================================\n');
    
    // Log links for all updated tasks
    if (updatedCount > 0) {
      Logger.log('Updated Tasks (with links):');
      details
        .filter(d => d.status === 'updated')
        .forEach(d => {
          Logger.log(`  [${d.jiraKey}] ${d.previousReestimation}h - ${d.taskLink}`);
        });
    }
    
    return {
      total: openTasks.length,
      updated: updatedCount,
      skipped: skippedCount,
      failed: failedCount,
      details: details
    };
  }
  
  /**
   * Test function for specific initiatives (based on working debug script)
   * @param {Array<string>} jiraKeys - Array of JIRA keys to test (optional, defaults to test set)
   * @returns {Object} Test results
   */
  function testWithSpecificInitiatives(jiraKeys = null) {
    const testKeys = jiraKeys || [
      'QR-1403',
      'QR-1355',
      'QR-1350'
    ];
    
    Logger.log('==================================================');
    Logger.log('TESTING TASK 5: Previous Re-estimation from Description');
    Logger.log('==================================================');
    
    const { asanaApiToken } = retrieveTokens();
    const asana = AsanaAPI(asanaApiToken);
    
    const results = [];
    
    for (const jiraKey of testKeys) {
      Logger.log(`\n>>> Processing: ${jiraKey}`);
      
      try {
        // Find the most recent open task for this initiative
        const openTasks = _getAllOpenEscalationTasks();
        const task = openTasks.find(t => t.JIRA_KEY === jiraKey);
        
        if (!task) {
          Logger.log(`WARNING: No open escalation task found for ${jiraKey}`);
          results.push({
            key: jiraKey,
            status: 'NOT_FOUND',
            link: 'N/A'
          });
          continue;
        }
        
        const taskGid = task.gid;
        const taskLink = `https://app.asana.com/0/0/${taskGid}`;
        Logger.log(`Found active task: ${taskLink}`);
        
        // Fetch task with description
        const taskWithDesc = asana.getTaskWithDescription(taskGid);
        const description = taskWithDesc.notes || '';
        
        // Parse the value
        const approvedReEstimate = parseApprovedReestimate(description);
        
        if (!approvedReEstimate || approvedReEstimate <= 0) {
          Logger.log(`No Approved Re-Estimate found (or value is 0)`);
          results.push({
            key: jiraKey,
            status: 'NO_VALUE',
            link: taskLink,
            parsedValue: null
          });
          continue;
        }
        
        Logger.log(`Parsed Approved Re-Estimate: ${approvedReEstimate}h`);
        
        // Update the task
        const updateSuccess = _updateTaskField(taskGid, approvedReEstimate);
        
        if (updateSuccess) {
          Logger.log(`✓ Successfully updated task`);
          results.push({
            key: jiraKey,
            status: 'UPDATED',
            link: taskLink,
            parsedValue: approvedReEstimate
          });
        } else {
          Logger.log(`✗ Failed to update task`);
          results.push({
            key: jiraKey,
            status: 'FAILED',
            link: taskLink,
            parsedValue: approvedReEstimate
          });
        }
        
        Utilities.sleep(300);
        
      } catch (e) {
        Logger.log(`ERROR processing ${jiraKey}: ${e.message}`);
        results.push({
          key: jiraKey,
          status: 'ERROR',
          error: e.message
        });
      }
    }
    
    // Final Summary
    Logger.log('\n==================================================');
    Logger.log('FINAL SUMMARY REPORT');
    Logger.log('==================================================');
    
    results.forEach(r => {
      Logger.log(`[${r.key}] Status: ${r.status}`);
      if (r.status === 'UPDATED') {
        Logger.log(`  Parsed Value: ${r.parsedValue}h`);
        Logger.log(`  LINK: ${r.link}`);
      } else if (r.status === 'FAILED') {
        Logger.log(`  Parsed Value: ${r.parsedValue}h (but update failed)`);
        Logger.log(`  LINK: ${r.link}`);
      } else if (r.link && r.link !== 'N/A') {
        Logger.log(`  LINK: ${r.link}`);
      }
    });
    Logger.log('==================================================');
    
    return results;
  }
  
  return {
    runUpdateJob,
    testWithSpecificInitiatives,
    parseApprovedReestimate
  };
}

const PreviousReestimationUpdate = __PreviousReestimationUpdate();

/**
 * Test function - can be run directly from Apps Script editor
 */
function testUpdatePreviousReestimations() {
  Logger.log('Running test update job...');
  const result = PreviousReestimationUpdate.runUpdateJob();
  Logger.log('Test complete. Result: ' + JSON.stringify(result));
  return result;
}

