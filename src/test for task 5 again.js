/**
 * Debug script for Task 5: Previous Re-estimation Display
 * Targets specific initiatives to verify behavior and attempt updates.
 */
function runTask5DebugForSpecificInitiatives() {
  // The specific initiatives reported as problematic
  const initiatives = [
    { key: 'QR-1403', description: 'GEN-AI as Groupon Channel' },
    { key: 'QR-1355', description: 'Accelerate Product Performance Q4' },
    { key: 'QR-1350', description: 'MBNXT Platform - BAU' }
  ];

  Logger.log('==================================================');
  Logger.log('STARTING TASK 5 DEBUG RUN');
  Logger.log('==================================================');

  // Clear cache to ensure we are testing the actual data retrieval
  if (EscalationLogic.clearReestimationCache) {
    EscalationLogic.clearReestimationCache();
  }

  const results = [];

  for (const item of initiatives) {
    Logger.log(`\n>>> Processing: ${item.key} (${item.description})`);
    
    try {
      // 1. Find the most recent open task to update
      // We use the exposed helper from EscalationLogic to find the right task GID
      const taskGid = EscalationLogic.findMostRecentTaskForInitiative(item.key);
      
      let result;
      let taskLink = 'N/A';

      if (taskGid) {
        taskLink = `https://app.asana.com/0/0/${taskGid}`;
        Logger.log(`Found active task: ${taskLink}`);
        
        // 2. Run the existing Test Task 5 function with the task GID
        // This will attempt to fetch the re-estimation and update the task
        result = EscalationLogic.testTask5_PreviousReestimation(item.key, taskGid);
        
      } else {
        Logger.log(`WARNING: No open escalation task found for ${item.key}. Running dry-run check only.`);
        result = EscalationLogic.testTask5_PreviousReestimation(item.key);
      }

      // 3. Analyze and Log Results
      const previousValue = result.previousReestimation 
        ? `${result.previousReestimation} h` 
        : 'NONE';
      
      const dataSource = result.dataSource || 'Unknown';
      
      let status = 'NO CHANGE';
      if (result.taskUpdateSuccess === true) {
        status = 'UPDATED';
      } else if (result.taskUpdateSuccess === false) {
        status = 'FAILED';
      }

      results.push({
        key: item.key,
        previousValue,
        dataSource,
        status,
        link: taskLink
      });

    } catch (e) {
      Logger.log(`ERROR processing ${item.key}: ${e.message}`);
      results.push({ key: item.key, status: 'ERROR', error: e.message });
    }
  }

  // 4. Final Summary Output
  Logger.log('\n==================================================');
  Logger.log('FINAL SUMMARY REPORT');
  Logger.log('==================================================');
  
  results.forEach(r => {
    Logger.log(`[${r.key}] Re-est: ${r.previousValue} | Source: ${r.dataSource} | Status: ${r.status}`);
    if (r.status === 'UPDATED') {
      Logger.log(`LINK: ${r.link}`); // Explicit link as requested
    } else if (r.status === 'FAILED') {
      Logger.log(`Failed to update task: ${r.link}`);
    }
  });
  Logger.log('==================================================');
}