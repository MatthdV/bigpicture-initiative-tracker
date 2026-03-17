/**
 * UpdateReestimations.js - Batch Update Previous Re-estimation Field
 * 
 * Independent job that updates all open escalation tasks with their
 * previous approved re-estimation values. Runs separately from ticket creation
 * to avoid timing issues and improve reliability.
 */

function __EscalationUpdateReestimations() {
  /**
   * Main job function: Updates all open escalation tasks with previous re-estimation
   * @returns {Object} Summary with success/failure counts and details
   */
  function runUpdateJob() {
    Logger.log('=== TASK 5: Updating Previous Re-estimation on all open tasks ===');
    
    // Build cache for fast lookups
    Logger.log('Building escalation cache...');
    const cache = EscalationCache.build();
    
    // Get all open escalation tasks
    const openTasks = EscalationCache.getAllOpenTasks();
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
    
    let updatedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    const details = [];
    
    // Process each task
    for (const task of openTasks) {
      const jiraKey = task.JIRA_KEY;
      const taskGid = task.gid;
      
      if (!jiraKey || !taskGid) {
        Logger.log(`Skipping task ${taskGid}: Missing JIRA key`);
        skippedCount++;
        continue;
      }
      
      try {
        // Get previous re-estimation value
        const previousReest = EscalationLogic.getPreviousReestimation(jiraKey, cache);
        
        if (!previousReest || previousReest <= 0) {
          Logger.log(`[${jiraKey}] No previous re-estimation found - skipping task ${taskGid}`);
          skippedCount++;
          details.push({
            jiraKey,
            taskGid,
            status: 'skipped',
            reason: 'No previous re-estimation'
          });
          continue;
        }
        
        // Update the task
        const updateSuccess = EscalationLogic.updateTaskWithPreviousReestimation(
          taskGid,
          jiraKey,
          cache
        );
        
        const taskLink = `https://app.asana.com/0/0/${taskGid}`;
        
        if (updateSuccess) {
          updatedCount++;
          Logger.log(`[${jiraKey}] ✓ Updated task ${taskGid} with ${previousReest}h`);
          Logger.log(`  LINK: ${taskLink}`);
          details.push({
            jiraKey,
            taskGid,
            taskLink,
            previousReestimation: previousReest,
            status: 'updated'
          });
        } else {
          failedCount++;
          Logger.log(`[${jiraKey}] ✗ Failed to update task ${taskGid}`);
          details.push({
            jiraKey,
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
        Logger.log(`[${jiraKey}] ERROR updating task ${taskGid}: ${e.message}`);
        details.push({
          jiraKey,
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
    Logger.log(`Skipped (no re-estimation): ${skippedCount}`);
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
  
  return {
    runUpdateJob
  };
}

const EscalationUpdateReestimations = __EscalationUpdateReestimations();

/**
 * Test function - can be run directly from Apps Script editor
 * This is a convenience function for testing the update job
 */
function testUpdatePreviousReestimations() {
  Logger.log('Running test update job...');
  const result = EscalationUpdateReestimations.runUpdateJob();
  Logger.log('Test complete. Result: ' + JSON.stringify(result));
  return result;
}

