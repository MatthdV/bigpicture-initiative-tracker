// Escalation Report Configuration Constants
const ESCALATION_REPORT_SHEET_NAME = "Escalation Report";
const COL_ASANA = 5; // Column E (1-based index for getRange)
const COL_JIRA = 6; // Column F (1-based index for getRange)
const COL_ID = 1; // Column A (1-based index for getRange)
const HEADERS = { ID: "id", JIRA: "Initiative", ASANA: "Task" }; // Header map for flexible lookup

function copySheetData(sourceSpreadSheetId, sourceSheetName, targetSheetName) {
  const sourceSpreadsheet = SpreadsheetApp.openById(sourceSpreadSheetId);
  const sourceSheet = sourceSpreadsheet.getSheetByName(sourceSheetName);
  if (!sourceSheet) {
    console.error(`Source sheet '${sourceSheetName}' was not found`);
    return;
  }

  console.log(`Getting data from source...`);
  const sourceData = sourceSheet.getDataRange().getValues();
  const sourceHeaders = sourceData[0];
  const sourceRows = sourceData.slice(1);

  const targetSpreadsheet = spreadSheet;
  let targetSheet = targetSpreadsheet.getSheetByName(targetSheetName);
  const isNewSheet = !targetSheet;

  if (!targetSheet) {
    console.log(`Inserting sheet '${targetSheetName}'...`);
    targetSheet = targetSpreadsheet.insertSheet(targetSheetName);
  }

  // Get existing target data if sheet isn't new
  let targetHeaders = [];
  let targetRows = [];
  if (!isNewSheet && targetSheet.getLastRow() > 0) {
    const targetData = targetSheet.getDataRange().getValues();
    targetHeaders = targetData[0];
    targetRows = targetData.slice(1);
  }

  // Identify quarter columns and fixed columns
  const isQuarterColumn = (header) => /Q\d+-\d{4} MDs/.test(header);
  const sourceQuarters = sourceHeaders.filter(isQuarterColumn);
  const targetQuarters = targetHeaders.filter(isQuarterColumn);

  // Get all quarters in chronological order
  const allQuarters = [...new Set([...sourceQuarters, ...targetQuarters])].sort(
    (a, b) => {
      const [q1, y1] = a.match(/Q(\d+)-(\d{4})/).slice(1);
      const [q2, y2] = b.match(/Q(\d+)-(\d{4})/).slice(1);
      return parseInt(y1) - parseInt(y2) || parseInt(q1) - parseInt(q2);
    }
  );

  // Create merged headers maintaining original order
  const fixedColumns = sourceHeaders.filter(
    (header) => !isQuarterColumn(header)
  );
  const totalMDsIndex = fixedColumns.indexOf("Total MDs");
  const mergedHeaders = [
    ...fixedColumns.slice(0, totalMDsIndex),
    "Total MDs",
    ...fixedColumns.slice(totalMDsIndex + 1),
    ...allQuarters,
  ];

  // Create map of existing target rows using composite key
  const targetRowMap = new Map();
  targetRows.forEach((row) => {
    const key = `${row[1]}|${row[4]}`; // Initiative Key + Feature Key
    targetRowMap.set(key, row);
  });

  // Build merged rows with preserved data and recalculated Total MDs
  const processedKeys = new Set();

  // First process all source rows
  const mergedRows = sourceRows.map((sourceRow) => {
    const compositeKey = `${sourceRow[1]}|${sourceRow[4]}`;
    processedKeys.add(compositeKey);
    const existingRow = targetRowMap.get(compositeKey) || [];

    // Start with fixed columns from source
    const mergedRow = [
      ...sourceRow.filter((_, i) => !isQuarterColumn(sourceHeaders[i])),
    ];

    // Add all quarters, preserving existing values where available
    const quarterValues = allQuarters.map((quarter) => {
      const sourceIndex = sourceHeaders.indexOf(quarter);
      const targetIndex = targetHeaders.indexOf(quarter);

      if (sourceIndex !== -1) return sourceRow[sourceIndex] || 0;
      if (targetIndex !== -1) return existingRow[targetIndex] || 0;
      return 0; // Default to 0 instead of empty string
    });

    // Calculate Total MDs
    const totalMDs = quarterValues.reduce((sum, val) => {
      const value = parseFloat(val);
      return sum + (isNaN(value) ? 0 : value);
    }, 0);

    // Insert Total MDs at the correct position
    mergedRow.splice(totalMDsIndex, 1, totalMDs);

    // Add quarter values
    mergedRow.push(...quarterValues);

    return mergedRow;
  });

  // Then add historical rows that weren't in source
  const historicalRows = targetRows
    .filter((row) => {
      const compositeKey = `${row[1]}|${row[4]}`;
      return !processedKeys.has(compositeKey);
    })
    .map((historicalRow) => {
      // Start with fixed columns from historical row
      const mergedRow = fixedColumns.map((header) => {
        const targetIndex = targetHeaders.indexOf(header);
        return targetIndex !== -1 ? historicalRow[targetIndex] : "";
      });

      // Add all quarters
      const quarterValues = allQuarters.map((quarter) => {
        const targetIndex = targetHeaders.indexOf(quarter);
        if (targetIndex !== -1) return historicalRow[targetIndex] || 0;
        return 0; // New quarters get 0 for historical rows
      });

      // Calculate Total MDs
      const totalMDs = quarterValues.reduce((sum, val) => {
        const value = parseFloat(val);
        return sum + (isNaN(value) ? 0 : value);
      }, 0);

      // Insert Total MDs at the correct position
      mergedRow.splice(totalMDsIndex, 1, totalMDs);

      // Add quarter values
      mergedRow.push(...quarterValues);

      return mergedRow;
    });

  // Combine all rows
  const allMergedRows = [...mergedRows, ...historicalRows];

  // Combine headers and rows
  const mergedData = [mergedHeaders, ...allMergedRows];

  // Update target sheet
  console.log(`Updating target sheet '${targetSheetName}'...`);
  targetSheet.clear();
  targetSheet
    .getRange(1, 1, mergedData.length, mergedData[0].length)
    .setValues(mergedData);
  console.log(
    `Data merged successfully - preserved ${allQuarters.length} quarters with correct ordering and ${historicalRows.length} historical rows`
  );
}

function getRawReportFromSheet() {
  const rawReportSheet = spreadSheet.getSheetByName("Report Raw");
  const values = rawReportSheet.getDataRange().getValues();

  const rows = values.map((v) => ({
    strategicObjective: v[0].trim(),
    initiativeKey: v[1].trim(),
    initiative: v[2].trim(),
    status: v[3].trim(),
    featureKey: v[4].trim(),
    feature: v[5].trim(),
    labels: v[6].trim() !== "" ? v[6].trim().split(",") : [],
    assignee: v[7].trim(),
    engineeringManager: v[8].trim(),
    productManager: v[9].trim(),
    manualOriginalEstimate: v[10],
    approvedReEstimate: v[11],
    totalMDs: v[12],
    Q3_24MDs: v[13],
    Q4_24MDs: v[14],
    Q1_25MDs: v[15],
    // TODO other dynamic quarters
  }));

  Logger.log(`Extracted ${rows.length} raw report rows`);

  return rows;
}

function addHyperLinks(sheet, rangeDefinition, firstRow) {
  const url = "https://REDACTED_ATLASSIAN_URL";
  const rowOffset = firstRow - 1;

  let richTextValues = [];
  let keys = sheet.getRange(rangeDefinition).getValues();
  keys.forEach((key) => {
    const id = key[0];
    richTextValues.push(
      id !== "" && id !== "N/A"
        ? [
            SpreadsheetApp.newRichTextValue()
              .setText(id)
              .setLinkUrl(`${url}/${id}`)
              .build(),
          ]
        : [SpreadsheetApp.newRichTextValue().setText(id).build()]
    );
  });

  const linksRange = sheet.getRange(
    `${rangeDefinition}${rowOffset + keys.length}`
  );
  linksRange.setFontColor(null);
  linksRange.setFontLine(null);
  linksRange.setBackground(null);

  linksRange.setRichTextValues(richTextValues);
}

/**
 * Updates hyperlink display text in Escalation Report sheet
 * Column E: "ASANA" → "ASANA (GIF)" (idempotent - only updates exact "ASANA")
 * Column F: "JIRA" → initiative key like "QR-XXXX" (idempotent - only updates exact "JIRA")
 * @param {Sheet} sheet - The Escalation Report sheet object
 * @returns {boolean} Success status
 */
function updateEscalationReportHyperlinks(sheet) {
  // Guard clause: Check if sheet has data rows
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    Logger.log("updateEscalationReportHyperlinks: No data rows to process");
    return true; // Not an error, just nothing to do
  }

  try {
    const numRows = lastRow - 1; // Exclude header row
    
    // Read Column E (Asana links) - 1-based index 5
    const asanaRange = sheet.getRange(2, COL_ASANA, numRows, 1);
    const asanaRichTextValues = asanaRange.getRichTextValues();
    
    // Read Column F (Jira links) - 1-based index 6
    const jiraRange = sheet.getRange(2, COL_JIRA, numRows, 1);
    const jiraRichTextValues = jiraRange.getRichTextValues();
    
    let asanaUpdated = false;
    let jiraUpdated = false;
    
    // Process Column E: Update "ASANA" to "ASANA (GIF)"
    const updatedAsanaValues = asanaRichTextValues.map((row) => {
      const richTextValue = row[0];
      if (!richTextValue) {
        return [SpreadsheetApp.newRichTextValue().setText("").build()];
      }
      
      const currentText = richTextValue.getText();
      const url = richTextValue.getLinkUrl();
      
      // Idempotency: Only update if text is exactly "ASANA"
      if (currentText === "ASANA" && url) {
        asanaUpdated = true;
        return [
          SpreadsheetApp.newRichTextValue()
            .setText("ASANA (GIF)")
            .setLinkUrl(url)
            .build()
        ];
      }
      
      // Return unchanged
      return [richTextValue];
    });
    
    // Process Column F: Update "JIRA" to initiative key (e.g., "QR-XXXX")
    const updatedJiraValues = jiraRichTextValues.map((row) => {
      const richTextValue = row[0];
      if (!richTextValue) {
        return [SpreadsheetApp.newRichTextValue().setText("").build()];
      }
      
      const currentText = richTextValue.getText();
      const url = richTextValue.getLinkUrl();
      
      // Idempotency: Only update if text is exactly "JIRA"
      if (currentText === "JIRA" && url) {
        // Safe extraction: Extract initiative key from URL using regex
        const match = url.match(/(QR-\d+)/);
        if (match && match[1]) {
          jiraUpdated = true;
          const initiativeKey = match[1];
          return [
            SpreadsheetApp.newRichTextValue()
              .setText(initiativeKey)
              .setLinkUrl(url)
              .build()
          ];
        }
        // If regex fails, skip this cell (leave as "JIRA")
        Logger.log(`updateEscalationReportHyperlinks: Could not extract initiative key from URL: ${url}`);
      }
      
      // Return unchanged
      return [richTextValue];
    });
    
    // Batch update columns
    if (asanaUpdated) {
      asanaRange.setRichTextValues(updatedAsanaValues);
      Logger.log(`updateEscalationReportHyperlinks: Updated ${updatedAsanaValues.length} Asana links`);
    }
    
    if (jiraUpdated) {
      jiraRange.setRichTextValues(updatedJiraValues);
      Logger.log(`updateEscalationReportHyperlinks: Updated ${updatedJiraValues.length} Jira links`);
    }
    
    return true;
  } catch (error) {
    Logger.log(`updateEscalationReportHyperlinks error: ${error.toString()}`);
    return false;
  }
}

/**
 * Sorts Escalation Report sheet by ID column in descending order (newest first)
 * Uses native sort to preserve formatting, colors, borders, and conditional formatting
 * @param {Sheet} sheet - The Escalation Report sheet object
 * @returns {boolean} Success status
 */
function sortEscalationReport(sheet) {
  // Guard clause: Check if sheet has data rows
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    Logger.log("sortEscalationReport: No data rows to sort");
    return true; // Not an error, just nothing to do
  }

  try {
    const lastColumn = sheet.getLastColumn();
    
    // Header lookup: Read row 1 headers and normalize them
    const headerRange = sheet.getRange(1, 1, 1, lastColumn);
    const headers = headerRange.getValues()[0];
    const normalizedHeaders = headers.map(h => String(h || '').trim().toLowerCase());
    const normalizedIdHeader = HEADERS.ID.trim().toLowerCase();
    
    // Find ID column index (1-based)
    let idColumnIndex = normalizedHeaders.indexOf(normalizedIdHeader);
    
    // Fail-safe: If ID column header not found, log warning and return false
    if (idColumnIndex === -1) {
      Logger.log(`sortEscalationReport: Could not find ID column header "${HEADERS.ID}". Available headers: ${headers.join(", ")}`);
      return false; // Do NOT sort by wrong column
    }
    
    // Convert to 1-based index (indexOf returns 0-based, but we need 1-based for sort)
    idColumnIndex = idColumnIndex + 1;
    
    // Use native sort: Range starting from row 2, excluding headers
    const dataRange = sheet.getRange(2, 1, lastRow - 1, lastColumn);
    dataRange.sort([{column: idColumnIndex, ascending: false}]);
    
    Logger.log(`sortEscalationReport: Sorted ${lastRow - 1} rows by column ${idColumnIndex} (descending)`);
    return true;
  } catch (error) {
    Logger.log(`sortEscalationReport error: ${error.toString()}`);
    return false;
  }
}

/**
 * Main processing function for Escalation Report sheet
 * Updates hyperlinks and sorts data by ID column (newest first)
 * @returns {boolean} Success status
 */
function processEscalationReport() {
  try {
    // Single sheet fetch
    const sheet = spreadSheet.getSheetByName(ESCALATION_REPORT_SHEET_NAME);
    
    // Existence check
    if (!sheet) {
      Logger.log(`processEscalationReport: Sheet "${ESCALATION_REPORT_SHEET_NAME}" not found`);
      return false;
    }
    
    // Single guard clause
    if (sheet.getLastRow() < 2) {
      Logger.log("processEscalationReport: No data rows to process");
      return true; // Not an error, just nothing to do
    }
    
    // Pass sheet object to both functions
    const hyperlinkSuccess = updateEscalationReportHyperlinks(sheet);
    const sortSuccess = sortEscalationReport(sheet);
    
    const overallSuccess = hyperlinkSuccess && sortSuccess;
    
    if (overallSuccess) {
      Logger.log("processEscalationReport: Completed successfully");
    } else {
      Logger.log(`processEscalationReport: Completed with warnings (hyperlink: ${hyperlinkSuccess}, sort: ${sortSuccess})`);
    }
    
    return overallSuccess;
  } catch (error) {
    // Observability: Notify with MEDIUM severity, but don't throw
    Logger.log(`processEscalationReport error: ${error.toString()}`);
    Logger.log(`processEscalationReport stack: ${error.stack}`);
    
    // Observability: Notify AutomationCatalogue if available (don't break if not)
    try {
      if (typeof AUTOMATION_ID !== 'undefined' && typeof AutomationCatalogue !== 'undefined') {
        AutomationCatalogue.notifyJobError(
          AUTOMATION_ID,
          'ProcessEscalationReport',
          error,
          0
        );
      }
    } catch (notifyError) {
      // If AutomationCatalogue fails, just log it (don't break the workflow)
      Logger.log(`processEscalationReport: Failed to notify AutomationCatalogue: ${notifyError.toString()}`);
    }
    
    return false;
  }
}
