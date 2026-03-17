/**
 * Extracts the numeric portion from Initiative Key (e.g., "QR-1200" → 1200)
 * @param {string} initiativeKey - The Initiative Key string
 * @returns {number} Extracted number or 0 if not found
 */
function extractInitiativeKeyNumber(initiativeKey) {
  if (!initiativeKey) return 0;
  const match = initiativeKey.match(/QR-(\d+)/);
  return match ? parseInt(match[1], 10) : 0;
}

/**
 * Removes duplicate entries based on composite key (Initiative Key + Feature Key)
 * For QR-1279: Keeps entry with Theme Key (initiativeKey) = 'QR-111'
 * For other duplicates: Prioritizes active statuses (non-Done/Won't do), then most recent
 * @param {ReportRawRowData[]} rawReportData - Data to deduplicate
 * @returns {ReportRawRowData[]} Deduplicated data
 */
function deduplicateReportData(rawReportData) {
  const grouped = new Map();
  let duplicateCount = 0;
  
  // Group by composite key (Initiative Key + Feature Key)
  rawReportData.forEach(row => {
    const key = `${row.initiativeKey}|${row.featureKey}`;
    if (!grouped.has(key)) {
      grouped.set(key, []);
    }
    grouped.get(key).push(row);
  });
  
  const deduplicated = [];
  grouped.forEach((entries, compositeKey) => {
    if (entries.length > 1) {
      duplicateCount++;
      
      // Special handling for QR-1279: Keep entry with Theme Key (initiativeKey) = 'QR-111'
      const isQR1279 = entries.some(e => e.initiativeKey === 'QR-1279' || e.featureKey === 'QR-1279');
      
      let activeEntry;
      if (isQR1279) {
        // For QR-1279, prioritize Theme Key QR-111
        activeEntry = entries.find(e => e.initiativeKey === 'QR-111');
        if (!activeEntry) {
          // Fallback: prefer active status, then most recent
          activeEntry = entries.find(e => {
            const status = (e.status || '').toLowerCase();
            return status !== 'done' && status !== "won't do";
          }) || entries[entries.length - 1];
        }
      } else {
        // For other duplicates: prioritize active status, then most recent
        activeEntry = entries.find(e => {
          const status = (e.status || '').toLowerCase();
          return status !== 'done' && status !== "won't do";
        }) || entries[entries.length - 1];
      }
      
      deduplicated.push(activeEntry);
    } else {
      // No duplicates, keep the single entry
      deduplicated.push(entries[0]);
    }
  });
  
  if (duplicateCount > 0) {
    Logger.log(`Deduplication: Removed ${duplicateCount} duplicate groups`);
  }
  
  return deduplicated;
}

/**
 * Sorts report data with active statuses (To Do, In Progress, Blocked, Parking Lot) mixed together by Initiative Key (descending).
 * Won't Do and Done appear below without Initiative Key sorting.
 * @param {ReportRawRowData[]} rawReportData - The report data to sort
 * @returns {ReportRawRowData[]} Sorted copy of the data (non-mutating)
 */
function sortReportData(rawReportData) {
  const statusPriority = {
    'to do': 1,
    'in progress': 1,
    'blocked': 1,      // Mixed with To Do/In Progress
    'parking lot': 1,  // Mixed with To Do/In Progress
    "won't do": 2,
    'done': 3
  };

  return [...rawReportData].sort((a, b) => {
    const statusA = statusPriority[(a.status || '').toLowerCase().trim()] || 99;
    const statusB = statusPriority[(b.status || '').toLowerCase().trim()] || 99;

    // Sort by priority group first
    if (statusA !== statusB) {
      return statusA - statusB;
    }

    // Only sort by Initiative Key for active statuses (group 1: To Do, In Progress, Blocked, Parking Lot)
    if (statusA === 1) {
      const keyA = extractInitiativeKeyNumber(a.featureKey);
      const keyB = extractInitiativeKeyNumber(b.featureKey);
      return keyB - keyA; // Descending order
    }

    // Other statuses: maintain original order
    return 0;
  });
}

/**
 * Generates the main report from raw data
 * @param {ReportRawRowData[]} rawReportData - The raw report data
 * @param {number} averageMD - The average MD per quarter
 */
function generateReport(rawReportData, averageMD) {
  // Safety check: ensure rawReportData is valid
  if (!rawReportData || !Array.isArray(rawReportData)) {
    const errorMsg = `generateReport: rawReportData must be a valid array. Received: ${typeof rawReportData}, value: ${rawReportData}`;
    Logger.log(errorMsg);
    throw new Error(errorMsg);
  }
  if (typeof averageMD !== 'number' || isNaN(averageMD)) {
    throw new Error("generateReport: averageMD must be a valid number");
  }

  const safeNumber = (value) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };

  // Task 5: Remove duplicates (prioritize QR-111 for QR-1279, active statuses for others)
  const deduplicatedData = deduplicateReportData(rawReportData);
  
  // Task 3: Sort data - To Do/In Progress mixed by Initiative Key (desc), other statuses below
  const sortedData = sortReportData(deduplicatedData);

  const sheet = spreadSheet.getSheetByName("Main Report");
  clearReportFilter(sheet);
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow > 1) {
    const valuesRange = sheet.getRange(2, 1, lastRow - 1, lastColumn);
    valuesRange.clearContent();
    SpreadsheetApp.flush();
  }

  const rows = [];
  // We start at row 2 for cell formula references
  for (let i = 0; i < sortedData.length; i++) {
    const rawData = sortedData[i];
    const currentRow = i + 2; // Current sheet row (starts at 2)
    const totalMDs = safeNumber(rawData.totalMDs);
    const approvedReEstimate = safeNumber(rawData.approvedReEstimate);
    const manualOriginalEstimate = safeNumber(rawData.manualOriginalEstimate);
    const q1_2026MDs = safeNumber(rawData.q1_2026MDs);
    const q4_2025MDs = safeNumber(rawData.q4_2025MDs);
    const q3_2025MDs = safeNumber(rawData.q3_2025MDs);
    const q2_2025MDs = safeNumber(rawData.q2_2025MDs);
    const q1_2025MDs = safeNumber(rawData.q1_2025MDs);
    const q4_2024MDs = safeNumber(rawData.q4_2024MDs);
    const q3_2024MDs = safeNumber(rawData.q3_2024MDs);

    rows.push([
      rawData.strategicObjective,
      rawData.initiativeKey,
      rawData.initiative,
      rawData.status,
      rawData.featureKey,
      rawData.feature,
      rawData.labels,
      rawData.assignee,
      rawData.engineeringManager,
      rawData.productManager,
      manualOriginalEstimate === -1
        ? ""
        : manualOriginalEstimate, // Column K
      approvedReEstimate, // Column L
      totalMDs * 8, // Column M
      // Column N: Calculated Spending status as percentage (stored as decimal, formatted as %)
      // Logic:
      // - If Approved Re-Estimate (L) is valid/non-zero, use TotalHours / ApprovedRe-Estimate
      // - Else if Original Estimate (K) is valid/non-zero, use TotalHours / ManualOriginalEstimate
      // - Else blank
      // Result is stored as decimal (e.g., 0.8) and formatted as percentage (displays as 80%)
      (() => {
        const totalHours = totalMDs * 8;
        const approvedReEst = approvedReEstimate;
        const originalEst = manualOriginalEstimate;
        
        if (approvedReEst && approvedReEst > 0) {
          return totalHours / approvedReEst;
        } else if (originalEst && originalEst > 0) {
          return totalHours / originalEst;
        }
        return "";
      })(),
      totalMDs * averageMD,
      // Task 4: Reordered quarter columns (newest to oldest)
      // Q1-2026
      q1_2026MDs * 8,         // Column P - Hours
      q1_2026MDs * averageMD, // Column Q - $
      // Q4-2025
      q4_2025MDs * 8,      // Column R (was P)
      q4_2025MDs * averageMD, // Column S (was Q)
      // Q3-2025
      q3_2025MDs * 8,      // Column R (was X)
      q3_2025MDs * averageMD, // Column S (was Y)
      // Q2-2025
      q2_2025MDs * 8,      // Column T (was V)
      q2_2025MDs * averageMD, // Column U (was W)
      // Q1-2025
      q1_2025MDs * 8,      // Column V (was T)
      q1_2025MDs * averageMD, // Column W (was U)
      // Q4-2024
      q4_2024MDs * 8,      // Column X (was R)
      q4_2024MDs * averageMD, // Column Y (was S)
      // Q3-2024
      q3_2024MDs * 8,      // Column Z (was P)
      q3_2024MDs * averageMD, // Column AA (was Q)
      // TODO other dynamic quarters
    ]);
  }

  if (rows.length > 0) {
    // Task 4: Update headers in row 1 to match the reordered quarter columns
    const headerRow = sheet.getRange(1, 1, 1, rows[0].length).getValues()[0];
    
    // Reorder quarter headers (columns P-AA, indices 15-26)
    // Fixed columns A-O (indices 0-14) stay the same
    const fixedHeaders = headerRow.slice(0, 15); // Columns A-O
    
    // Quarter headers in new order (newest to oldest)
    const reorderedQuarterHeaders = [
      'Q1-2026 Hours',    // Column P (index 15)
      'Q1-2026 $',        // Column Q (index 16)
      'Q4-2025 Hours',    // Column R (index 17)
      'Q4-2025 $',        // Column S (index 18)
      'Q3-2025 Hours',   // Column R (index 17)
      'Q3-2025 $',       // Column S (index 18)
      'Q2-2025 Hours',   // Column T (index 19)
      'Q2-2025 $',       // Column U (index 20)
      'Q1-2025 Hours',   // Column V (index 21)
      'Q1-2025 $',       // Column W (index 22)
      'Q4-2024 Hours',   // Column X (index 23)
      'Q4-2024 $',       // Column Y (index 24)
      'Q3-2024 Hours',   // Column Z (index 25)
      'Q3-2024 $'        // Column AA (index 26)
    ];
    
    // Combine fixed headers with reordered quarter headers
    const newHeaders = [...fixedHeaders, ...reorderedQuarterHeaders];
    
    // Update headers in row 1
    sheet.getRange(1, 1, 1, newHeaders.length).setValues([newHeaders]);
    
    // Write data rows starting from row 2
    sheet.getRange(2, 1, rows.length, rows[0].length).setValues(rows);

    // Format Spending Status column (Column N) as percentage with % sign
    // Value is stored as decimal (e.g., 0.8) and formatted as percentage (displays as 80%)
    const spendingStatusColumn = 14; // Column N
    if (spendingStatusColumn <= rows[0].length) {
      const spendingRange = sheet.getRange(2, spendingStatusColumn, rows.length);
      spendingRange.setNumberFormat("0%"); // Formats decimal as percentage (0.8 → 80%)
    }

    // Format all quarterly $ columns to avoid inconsistent formatting
    const quarterlyCurrencyColumns = [17, 19, 21, 23, 25, 27, 29];
    quarterlyCurrencyColumns
      .filter((column) => column <= rows[0].length)
      .forEach((column) => {
        sheet
          .getRange(2, column, rows.length)
          .setNumberFormat("$#,##0.00");
      });

    const firstRow = 2;
    addHyperLinks(sheet, `B${firstRow}:B`, firstRow);
    addHyperLinks(sheet, `E${firstRow}:E`, firstRow);

    SpreadsheetApp.flush();
  }
}

function clearReportFilter(sheet) {
  var filter = sheet.getFilter();
  if (filter) {
    filter.remove();
  }
}
