/**
 * Temporary script to open the Cache Spreadsheet containing Issues sheet
 * This file can be deleted after use
 */

function openIssuesSheet() {
  const sheetId = '1myl92ZDfQyN_j0D4JcDeY61JZJgwcdgaTw0-eoieixE';
  
  try {
    const spreadsheet = SpreadsheetApp.openById(sheetId);
    const url = spreadsheet.getUrl();
    
    Logger.log('Cache Spreadsheet opened successfully!');
    Logger.log('Spreadsheet Name: ' + spreadsheet.getName());
    Logger.log('Spreadsheet URL: ' + url);
    
    // Check if Issues sheet exists
    const issuesSheet = spreadsheet.getSheetByName('Issues');
    if (issuesSheet) {
      Logger.log('Issues sheet found!');
      Logger.log('Issues sheet rows: ' + issuesSheet.getLastRow());
      Logger.log('Issues sheet columns: ' + issuesSheet.getLastColumn());
    } else {
      Logger.log('Warning: Issues sheet not found in this spreadsheet');
      Logger.log('Available sheets: ' + spreadsheet.getSheets().map(s => s.getName()).join(', '));
    }
    
    // Optionally open the sheet in the browser
    // Note: This will only work if run from the script editor
    // SpreadsheetApp.openById(sheetId);
    
    return spreadsheet;
  } catch (error) {
    Logger.log('Error opening spreadsheet: ' + error.toString());
    Logger.log('Error details: ' + JSON.stringify({
      message: error.message,
      name: error.name,
      stack: error.stack
    }));
    Logger.log('Sheet ID used: ' + sheetId);
    Logger.log('Make sure you have access to this spreadsheet and the ID is correct.');
    throw error;
  }
}
