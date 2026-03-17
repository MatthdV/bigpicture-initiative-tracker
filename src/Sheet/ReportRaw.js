function __ReportRaw() {
  const sheet =
    SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Report Raw");

  /**
   * Normalizes numeric input from sheets, returning fallback for NaN/invalid.
   * @param {*} value
   * @param {number} fallback
   * @returns {number}
   */
  function toNumber(value, fallback) {
    const parsed = parseFloat(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  /**
   * Extracts initiative data from spreadsheet rows
   * @returns {ReportRawRowData[]} Array of initiative data objects
   */
  function getRawReportData() {
    // Get all data including header row
    const dataRange = sheet.getDataRange();
    const data = dataRange.getValues();
    const headerIndices = _mapHeaderIndices(data[0]);

    const rows = [];

    for (let i = 1; i < data.length; i++) {
      const row = data[i];

      /** @type {ReportRawRowData} */
      const rowData = {
        strategicObjective: row[headerIndices.strategicObjective],
        initiativeKey: row[headerIndices.initiativeKey],
        initiative: row[headerIndices.initiative],
        status: row[headerIndices.status],
        featureKey: row[headerIndices.featureKey],
        feature: row[headerIndices.feature],
        labels: row[headerIndices.labels],
        assignee: row[headerIndices.assignee],
        engineeringManager: row[headerIndices.engineeringManager],
        productManager: row[headerIndices.productManager],
        manualOriginalEstimate: toNumber(
          row[headerIndices.manualOriginalEstimate] === 0
            ? -1
            : row[headerIndices.manualOriginalEstimate],
          -1
        ),
        approvedReEstimate: toNumber(
          row[headerIndices.approvedReEstimate],
          0
        ),
        totalMDs: toNumber(row[headerIndices.totalMDs], 0),
        q3_2024MDs: toNumber(row[headerIndices.q3_2024MDs], 0),
        q4_2024MDs: toNumber(row[headerIndices.q4_2024MDs], 0),
        q1_2025MDs: toNumber(row[headerIndices.q1_2025MDs], 0),
        q2_2025MDs: toNumber(row[headerIndices.q2_2025MDs], 0),
        q3_2025MDs: toNumber(row[headerIndices.q3_2025MDs], 0),
        q4_2025MDs: toNumber(row[headerIndices.q4_2025MDs], 0),
        q1_2026MDs: toNumber(row[headerIndices.q1_2026MDs], 0),
      };

      rows.push(rowData);
    }
    return rows;
  }

  /**
   * Maps spreadsheet headers to indices
   * @param {string[]} headers - Array of header names
   * @returns {Object} Object mapping header names to column indices
   */
  function _mapHeaderIndices(headers) {
    return {
      strategicObjective: headers.indexOf("Strategic Objective"),
      initiativeKey: headers.indexOf("Initiative Key"),
      initiative: headers.indexOf("Initiative"),
      status: headers.indexOf("Status"),
      featureKey: headers.indexOf("Feature Key"),
      feature: headers.indexOf("Feature"),
      labels: headers.indexOf("Labels"),
      assignee: headers.indexOf("Assignee"),
      engineeringManager: headers.indexOf("Engineering Manager"),
      productManager: headers.indexOf("Product Manager"),
      manualOriginalEstimate: headers.indexOf("Manual Original Estimate"),
      approvedReEstimate: headers.indexOf("Approved Re Estimate"),
      totalMDs: headers.indexOf("Total MDs"),
      q3_2024MDs: headers.indexOf("Q3-2024 MDs"),
      q4_2024MDs: headers.indexOf("Q4-2024 MDs"),
      q1_2025MDs: headers.indexOf("Q1-2025 MDs"),
      q2_2025MDs: headers.indexOf("Q2-2025 MDs"),
      q3_2025MDs: headers.indexOf("Q3-2025 MDs"),
      q4_2025MDs: headers.indexOf("Q4-2025 MDs"),
      q1_2026MDs: headers.indexOf("Q1-2026 MDs"),
    };
  }

  return {
    getRawReportData,
  };
}

const ReportRaw = __ReportRaw();

/**
 * @typedef {Object} ReportRawRowData
 * @property {string} strategicObjective
 * @property {string} initiativeKey
 * @property {string} initiative
 * @property {string} status
 * @property {string} featureKey
 * @property {string} feature
 * @property {string} labels
 * @property {string} assignee
 * @property {string} engineeringManager
 * @property {string} productManager
 * @property {number} manualOriginalEstimate
 * @property {number} approvedReEstimate
 * @property {number} totalMDs
 * @property {number} q3_2024MDs
 * @property {number} q4_2024MDs
 * @property {number} q1_2025MDs
 * @property {number} q2_2025MDs
 * @property {number} q3_2025MDs
 * @property {number} q4_2025MDs
 * @property {number} q1_2026MDs
 */
