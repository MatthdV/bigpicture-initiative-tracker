/**
 * Account Checking Script
 * This script displays information about:
 * - The Asana account linked to this Apps Script project
 * - Who appears to have taken actions via the Apps Script automation
 * 
 * Run this function to check account information
 */
function checkAccountInfo() {
  const info = [];
  
  // Get Asana account information
  info.push('═══════════════════════════════════════════════════════');
  info.push('🔍 ASANA ACCOUNT INFORMATION');
  info.push('═══════════════════════════════════════════════════════\n');
  
  try {
    // Retrieve Asana token from user properties
    const asanaApiToken = PropertiesService.getUserProperties().getProperty("ASANA_API_TOKEN");
    
    if (!asanaApiToken || asanaApiToken === '') {
      info.push('❌ No Asana API token found in user properties');
      info.push('   The token is stored per-user in User Properties');
    } else {
      info.push('✅ Asana API token found');
      info.push(`   Token (first 10 chars): ${asanaApiToken.substring(0, 10)}...`);
      
      // Get current user info from Asana API
      try {
        const baseUrl = 'https://app.asana.com/api/1.0/';
        const url = baseUrl + 'users/me?opt_fields=name,email,gid,photo';
        const options = {
          method: 'get',
          headers: {
            Authorization: `Bearer ${asanaApiToken}`,
            'Content-Type': 'application/json; charset=UTF-8'
          }
        };
        
        const response = UrlFetchApp.fetch(url, options);
        const statusCode = response.getResponseCode();
        
        if (statusCode === 200) {
          const userData = JSON.parse(response.getContentText()).data;
          info.push('\n📧 Linked Asana Account Details:');
          info.push(`   Name: ${userData.name || 'N/A'}`);
          info.push(`   Email: ${userData.email || 'N/A'}`);
          info.push(`   GID: ${userData.gid || 'N/A'}`);
          if (userData.photo) {
            info.push(`   Photo: ${userData.photo.image_128x128 || 'N/A'}`);
          }
        } else {
          info.push(`\n⚠️ Failed to fetch Asana user info`);
          info.push(`   Status Code: ${statusCode}`);
          info.push(`   Response: ${response.getContentText().substring(0, 200)}`);
        }
      } catch (error) {
        info.push(`\n❌ Error fetching Asana user info:`);
        info.push(`   ${error.toString()}`);
      }
    }
  } catch (error) {
    info.push(`❌ Error retrieving Asana token:`);
    info.push(`   ${error.toString()}`);
  }
  
  // Get Apps Script execution information
  info.push('\n\n═══════════════════════════════════════════════════════');
  info.push('👤 APPS SCRIPT EXECUTION INFORMATION');
  info.push('═══════════════════════════════════════════════════════\n');
  
  try {
    // Get current user executing the script
    const activeUser = Session.getActiveUser();
    const effectiveUser = Session.getEffectiveUser();
    
    info.push('Current Session:');
    info.push(`   Active User Email: ${activeUser.getEmail()}`);
    info.push(`   Active User (full): ${activeUser.toString()}`);
    
    if (effectiveUser.getEmail() !== activeUser.getEmail()) {
      info.push(`   Effective User Email: ${effectiveUser.getEmail()}`);
      info.push(`   Effective User (full): ${effectiveUser.toString()}`);
      info.push(`   ⚠️ Note: Script is running as a different user (impersonation)`);
    } else {
      info.push(`   ✅ Script is running as the active user`);
    }
    
    // Get script information
    const scriptId = ScriptApp.getScriptId();
    info.push(`\nScript Information:`);
    info.push(`   Script ID: ${scriptId}`);
    
    // Get triggers
    const triggers = ScriptApp.getProjectTriggers();
    info.push(`   Active Triggers: ${triggers.length}`);
    
    if (triggers.length > 0) {
      info.push(`\n   Trigger Details:`);
      triggers.forEach((trigger, index) => {
        const handlerFunction = trigger.getHandlerFunction();
        const triggerSource = trigger.getTriggerSource();
        const eventType = trigger.getEventType();
        info.push(`     ${index + 1}. Function: ${handlerFunction}`);
        info.push(`        Source: ${triggerSource}`);
        info.push(`        Event: ${eventType}`);
      });
    }
    
    // Check token storage
    const userProperties = PropertiesService.getUserProperties();
    const allProps = userProperties.getProperties();
    const hasAsanaToken = allProps.hasOwnProperty('ASANA_API_TOKEN');
    
    info.push(`\nToken Storage:`);
    info.push(`   Asana Token Stored: ${hasAsanaToken ? 'Yes' : 'No'}`);
    info.push(`   Storage Type: User Properties (per-user)`);
    info.push(`   Token Owner: ${activeUser.getEmail()}`);
    info.push(`   ⚠️ Note: Each user has their own token storage`);
    
    // Get spreadsheet information
    try {
      const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
      if (spreadsheet) {
        info.push(`\nSpreadsheet Information:`);
        info.push(`   Name: ${spreadsheet.getName()}`);
        info.push(`   ID: ${spreadsheet.getId()}`);
        info.push(`   URL: ${spreadsheet.getUrl()}`);
        
        // Get spreadsheet owner
        const owner = spreadsheet.getOwner();
        if (owner) {
          info.push(`   Owner: ${owner.getEmail()}`);
        }
        
        // Get editors
        const editors = spreadsheet.getEditors();
        if (editors && editors.length > 0) {
          info.push(`   Editors (${editors.length}):`);
          editors.forEach((editor, index) => {
            info.push(`     ${index + 1}. ${editor.getEmail()}`);
          });
        }
      }
    } catch (spreadsheetError) {
      info.push(`\n⚠️ Could not access spreadsheet information: ${spreadsheetError.toString()}`);
    }
    
  } catch (error) {
    info.push(`\n⚠️ Error getting execution info:`);
    info.push(`   ${error.toString()}`);
  }
  
  // Additional notes
  info.push('\n\n═══════════════════════════════════════════════════════');
  info.push('💡 ADDITIONAL INFORMATION');
  info.push('═══════════════════════════════════════════════════════\n');
  info.push('To view detailed execution history:');
  info.push('   1. Open Apps Script Editor');
  info.push('   2. Go to "Executions" tab (left sidebar)');
  info.push('   3. This shows all function runs, who executed them, and timestamps');
  info.push('   4. Execution logs are retained for 28 days');
  info.push('\nTo view trigger execution logs:');
  info.push('   1. Go to "Executions" tab');
  info.push('   2. Filter by trigger name or function name');
  info.push('   3. Click on any execution to see detailed logs');
  info.push('\nNote: When a trigger runs, it executes as the user who created it.');
  info.push('      Manual executions run as the user who triggered them.');
  
  // Display the information
  const message = info.join('\n');
  
  // Log to Logger
  Logger.log(message);
  
  // Also show in a dialog (if UI is available)
  try {
    const ui = SpreadsheetApp.getUi();
    if (ui) {
      // Split message if too long for dialog
      const maxLength = 20000; // Approximate max for alert dialog
      if (message.length > maxLength) {
        const part1 = message.substring(0, maxLength);
        const part2 = message.substring(maxLength);
        ui.alert('Account Information (Part 1)', part1, ui.ButtonSet.OK);
        ui.alert('Account Information (Part 2)', part2, ui.ButtonSet.OK);
      } else {
        ui.alert('Account Information', message, ui.ButtonSet.OK);
      }
    }
  } catch (uiError) {
    // UI might not be available in some contexts (e.g., time-driven triggers)
    Logger.log('Could not display UI dialog. Check logs for full information.');
  }
  
  return message;
}

/**
 * Quick check function - just returns the Asana account email
 * Useful for quick verification
 */
function getAsanaAccountEmail() {
  try {
    const asanaApiToken = PropertiesService.getUserProperties().getProperty("ASANA_API_TOKEN");
    
    if (!asanaApiToken || asanaApiToken === '') {
      return 'No Asana token found';
    }
    
    const baseUrl = 'https://app.asana.com/api/1.0/';
    const url = baseUrl + 'users/me?opt_fields=email';
    const options = {
      method: 'get',
      headers: {
        Authorization: `Bearer ${asanaApiToken}`,
        'Content-Type': 'application/json; charset=UTF-8'
      }
    };
    
    const response = UrlFetchApp.fetch(url, options);
    if (response.getResponseCode() === 200) {
      const userData = JSON.parse(response.getContentText()).data;
      return userData.email || 'Email not available';
    } else {
      return `Error: ${response.getResponseCode()}`;
    }
  } catch (error) {
    return `Error: ${error.toString()}`;
  }
}

/**
 * Get current script execution user
 */
function getCurrentExecutionUser() {
  const activeUser = Session.getActiveUser();
  const effectiveUser = Session.getEffectiveUser();
  
  return {
    activeUser: activeUser.getEmail(),
    effectiveUser: effectiveUser.getEmail(),
    isImpersonating: effectiveUser.getEmail() !== activeUser.getEmail()
  };
}

/**
 * Update/Change the Asana API token
 * This function prompts for a new token and verifies it before saving
 * Run this function to change the stored Asana API token
 */
function updateAsanaToken() {
  const ui = SpreadsheetApp.getUi();
  
  // Show current token info
  const currentToken = PropertiesService.getUserProperties().getProperty("ASANA_API_TOKEN");
  let currentAccountInfo = 'No token currently stored';
  
  if (currentToken) {
    try {
      const currentEmail = getAsanaAccountEmail();
      currentAccountInfo = `Current token is linked to: ${currentEmail}`;
    } catch (e) {
      currentAccountInfo = 'Current token exists but could not verify account';
    }
  }
  
  // Prompt for new token
  const result = ui.prompt(
    'Update Asana API Token',
    `Current Status: ${currentAccountInfo}\n\nPlease enter the new Asana API token:`,
    ui.ButtonSet.OK_CANCEL
  );
  
  const button = result.getSelectedButton();
  const newToken = result.getResponseText().trim();
  
  if (button === ui.Button.OK && newToken.length > 0) {
    // Verify the token before saving
    try {
      const baseUrl = 'https://app.asana.com/api/1.0/';
      const url = baseUrl + 'users/me?opt_fields=name,email,gid';
      const options = {
        method: 'get',
        headers: {
          Authorization: `Bearer ${newToken}`,
          'Content-Type': 'application/json; charset=UTF-8'
        }
      };
      
      const response = UrlFetchApp.fetch(url, options);
      const statusCode = response.getResponseCode();
      
      if (statusCode === 200) {
        const userData = JSON.parse(response.getContentText()).data;
        
        // Save the token
        PropertiesService.getUserProperties().setProperty("ASANA_API_TOKEN", newToken);
        
        // Show success message
        const successMsg = `✅ Token updated successfully!\n\n` +
          `New Asana Account:\n` +
          `  Name: ${userData.name || 'N/A'}\n` +
          `  Email: ${userData.email || 'N/A'}\n` +
          `  GID: ${userData.gid || 'N/A'}\n\n` +
          `The token has been saved and is ready to use.`;
        
        ui.alert('Token Updated', successMsg, ui.ButtonSet.OK);
        Logger.log('Asana token updated successfully');
        Logger.log(`New account: ${userData.email} (${userData.name})`);
        
        return {
          success: true,
          account: {
            name: userData.name,
            email: userData.email,
            gid: userData.gid
          }
        };
      } else {
        const errorMsg = `❌ Token verification failed!\n\n` +
          `Status Code: ${statusCode}\n` +
          `Response: ${response.getContentText().substring(0, 200)}\n\n` +
          `Please check that the token is correct and try again.`;
        
        ui.alert('Token Verification Failed', errorMsg, ui.ButtonSet.OK);
        Logger.log(`Token verification failed: ${statusCode}`);
        
        return {
          success: false,
          error: `HTTP ${statusCode}`
        };
      }
    } catch (error) {
      const errorMsg = `❌ Error verifying token!\n\n` +
        `Error: ${error.toString()}\n\n` +
        `Please check that the token is correct and try again.`;
      
      ui.alert('Token Verification Error', errorMsg, ui.ButtonSet.OK);
      Logger.log(`Token verification error: ${error.toString()}`);
      
      return {
        success: false,
        error: error.toString()
      };
    }
  } else if (button === ui.Button.CANCEL) {
    Logger.log('Token update cancelled by user');
    return {
      success: false,
      cancelled: true
    };
  } else {
    ui.alert('Invalid Input', 'Please enter a valid token.', ui.ButtonSet.OK);
    return {
      success: false,
      error: 'No token provided'
    };
  }
}

/**
 * Set Asana token directly (for programmatic use)
 * @param {string} token - The Asana API token to set
 * @param {boolean} verify - Whether to verify the token before saving (default: true)
 * @returns {Object} Result object with success status and account info
 */
function setAsanaToken(token, verify = true) {
  if (!token || token.trim().length === 0) {
    return {
      success: false,
      error: 'Token cannot be empty'
    };
  }
  
  const trimmedToken = token.trim();
  
  if (verify) {
    try {
      const baseUrl = 'https://app.asana.com/api/1.0/';
      const url = baseUrl + 'users/me?opt_fields=name,email,gid';
      const options = {
        method: 'get',
        headers: {
          Authorization: `Bearer ${trimmedToken}`,
          'Content-Type': 'application/json; charset=UTF-8'
        }
      };
      
      const response = UrlFetchApp.fetch(url, options);
      const statusCode = response.getResponseCode();
      
      if (statusCode === 200) {
        const userData = JSON.parse(response.getContentText()).data;
        PropertiesService.getUserProperties().setProperty("ASANA_API_TOKEN", trimmedToken);
        
        Logger.log(`Asana token set successfully for: ${userData.email}`);
        
        return {
          success: true,
          account: {
            name: userData.name,
            email: userData.email,
            gid: userData.gid
          }
        };
      } else {
        Logger.log(`Token verification failed: ${statusCode}`);
        return {
          success: false,
          error: `HTTP ${statusCode}`,
          response: response.getContentText()
        };
      }
    } catch (error) {
      Logger.log(`Token verification error: ${error.toString()}`);
      return {
        success: false,
        error: error.toString()
      };
    }
  } else {
    // Save without verification
    PropertiesService.getUserProperties().setProperty("ASANA_API_TOKEN", trimmedToken);
    Logger.log('Asana token set without verification');
    return {
      success: true,
      verified: false
    };
  }
}

/**
 * Reset/Delete the Asana API token
 * This will remove the stored token
 */
function resetAsanaToken() {
  const ui = SpreadsheetApp.getUi();
  
  const currentToken = PropertiesService.getUserProperties().getProperty("ASANA_API_TOKEN");
  
  if (!currentToken) {
    ui.alert('No Token Found', 'There is no Asana token currently stored.', ui.ButtonSet.OK);
    return {
      success: false,
      message: 'No token to reset'
    };
  }
  
  const result = ui.alert(
    'Reset Asana Token',
    'Are you sure you want to delete the stored Asana API token?\n\n' +
    'You will need to set a new token before using Asana API functions.',
    ui.ButtonSet.YES_NO
  );
  
  if (result === ui.Button.YES) {
    PropertiesService.getUserProperties().deleteProperty("ASANA_API_TOKEN");
    ui.alert('Token Reset', 'The Asana API token has been deleted.', ui.ButtonSet.OK);
    Logger.log('Asana token reset successfully');
    return {
      success: true,
      message: 'Token deleted'
    };
  } else {
    Logger.log('Token reset cancelled');
    return {
      success: false,
      cancelled: true
    };
  }
}

