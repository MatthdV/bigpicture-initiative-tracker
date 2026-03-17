/**
 * One-time backfill script to fix corrupted hyperlinks in the Escalation Report sheet.
 *
 * Problem: Old/frozen rows have Column E (Asana) and Column F (Jira) pointing to wrong initiatives.
 * The n8n sync no longer processes these completed/archived tasks, so they are stuck with stale data.
 *
 * Fix Column F: Parse correct Jira key from Column D summary text (no API needed).
 * Fix Column E: Fetch correct ORG_TASK GID from Asana API, rewrite URL.
 *
 * Safe to delete after backfill is confirmed successful.
 * Manual execution only — run fixHistoricalHyperlinksDryRun() first, then fixHistoricalHyperlinks().
 */
function __FixHistoricalHyperlinks() {
  const ASANA_TASK_URL_PREFIX = "https://app.asana.com/1/8437193015852/project/1207921702169255/task/";
  const JIRA_BROWSE_URL = "https://REDACTED_ATLASSIAN_URL";
  const ORG_TASK_FIELD_GID = "1209601556904423";
  const BATCH_SIZE = 10;
  const BATCH_SLEEP_MS = 1000;
  const COL_SUMMARY = 4; // Column D

  /**
   * Extract URL from a cell that may be a HYPERLINK formula or a RichTextValue.
   * Both formats coexist in the sheet (n8n writes formulas, updateEscalationReportHyperlinks writes RichTextValues).
   * @param {string} formula - The formula string from getFormulas() (empty string if not a formula)
   * @param {RichTextValue} richTextValue - The RichTextValue from getRichTextValues()
   * @returns {string|null} The URL or null
   */
  function _extractCurrentUrl(formula, richTextValue) {
    // Try formula first: =HYPERLINK("url", "text")
    if (formula && formula.length > 0) {
      const match = formula.match(/HYPERLINK\("([^"]+)"/i);
      if (match && match[1]) return match[1];
    }
    // Fall back to RichTextValue
    if (richTextValue) {
      const url = richTextValue.getLinkUrl();
      if (url) return url;
    }
    return null;
  }

  /**
   * Extract display text from a cell that may be a HYPERLINK formula or a plain value.
   * @param {string} formula - The formula string
   * @param {string} plainValue - The plain value from getValues()
   * @returns {string} The display text
   */
  function _extractCurrentDisplayText(formula, plainValue) {
    if (formula && formula.length > 0) {
      const match = formula.match(/HYPERLINK\("[^"]+"\s*,\s*"([^"]+)"\)/i);
      if (match && match[1]) return match[1];
    }
    return String(plainValue || "");
  }

  /**
   * Parse the correct Jira initiative key from Column D summary text.
   * Takes the last match of [A-Z]+-\d+ since the initiative key appears at the end.
   * Example: "[25Q4] Case Routing Requirements - QR-1332-32% time burn milestone" → "QR-1332"
   * @param {string} text - The summary text
   * @returns {string|null} The Jira key or null
   */
  function _parseJiraKeyFromSummary(text) {
    if (!text || typeof text !== "string") return null;
    const matches = text.match(/([A-Z]+-\d+)/g);
    if (!matches || matches.length === 0) return null;
    return matches[matches.length - 1];
  }

  /**
   * Extract the trailing numeric GID from an Asana URL.
   * Handles both old format (/0/<project>/<gid>) and new format (/task/<gid>).
   * @param {string} url - The Asana URL
   * @returns {string|null} The GID or null
   */
  function _extractGidFromUrl(url) {
    if (!url || typeof url !== "string") return null;
    const match = url.match(/\/(\d+)\s*$/);
    if (match && match[1]) return match[1];
    return null;
  }

  /**
   * Read all relevant data from the sheet in a single batch read.
   * @param {Sheet} sheet - The Escalation Report sheet
   * @returns {Array} Array of row data objects
   */
  function _buildRowData(sheet) {
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return [];

    const numRows = lastRow - 1;

    // Batch read all needed columns
    const colAValues = sheet.getRange(2, COL_ID, numRows, 1).getValues();
    const colDValues = sheet.getRange(2, COL_SUMMARY, numRows, 1).getValues();

    const colERange = sheet.getRange(2, COL_ASANA, numRows, 1);
    const colEFormulas = colERange.getFormulas();
    const colERichText = colERange.getRichTextValues();
    const colEValues = colERange.getValues();

    const colFRange = sheet.getRange(2, COL_JIRA, numRows, 1);
    const colFFormulas = colFRange.getFormulas();
    const colFRichText = colFRange.getRichTextValues();
    const colFValues = colFRange.getValues();

    const rows = [];
    for (let i = 0; i < numRows; i++) {
      const rawId = String(colAValues[i][0] || "");
      const asanaTaskGid = rawId.startsWith("GID") ? rawId.substring(3) : null;

      rows.push({
        rowNum: i + 2,
        asanaTaskGid: asanaTaskGid,
        summaryText: String(colDValues[i][0] || ""),
        colEFormula: colEFormulas[i][0],
        colERichText: colERichText[i][0],
        colEValue: colEValues[i][0],
        colFFormula: colFFormulas[i][0],
        colFRichText: colFRichText[i][0],
        colFValue: colFValues[i][0],
      });
    }

    return rows;
  }

  /**
   * Fix Column F (Jira hyperlinks) for all rows.
   * Parses the correct Jira key from Column D summary text.
   * No API calls needed.
   */
  function _fixJiraColumn(sheet, rows, isDryRun) {
    Logger.log("--- Pass 1: Fixing Column F (Jira hyperlinks) ---");
    const stats = { fixed: 0, skipped: 0, errors: 0 };

    for (const row of rows) {
      try {
        const parsedKey = _parseJiraKeyFromSummary(row.summaryText);

        // Debug log the parsed key (always, even in dry run)
        Logger.log(
          `[FixHyperlinks] Row ${row.rowNum}: Parsed Jira key '${parsedKey}' from summary: '${row.summaryText.substring(0, 80)}'`
        );

        if (!parsedKey) {
          Logger.log(
            `[FixHyperlinks] Row ${row.rowNum}: No Jira key found in summary, skipping Column F`
          );
          stats.errors++;
          continue;
        }

        // Get current display text for idempotency check
        const currentDisplay = _extractCurrentDisplayText(
          row.colFFormula,
          row.colFValue
        );
        const currentUrl = _extractCurrentUrl(
          row.colFFormula,
          row.colFRichText
        );
        const correctUrl = JIRA_BROWSE_URL + parsedKey;

        if (currentDisplay === parsedKey && currentUrl === correctUrl) {
          stats.skipped++;
          continue;
        }

        if (isDryRun) {
          Logger.log(
            `[FixHyperlinks] Row ${row.rowNum}: [DRY RUN] Column F would change: "${currentDisplay}" -> "${parsedKey}" | URL: "${currentUrl || "none"}" -> "${correctUrl}"`
          );
          stats.fixed++;
          continue;
        }

        // Write the corrected HYPERLINK formula
        sheet
          .getRange(row.rowNum, COL_JIRA)
          .setFormula(
            'HYPERLINK("' + correctUrl + '","' + parsedKey + '")'
          );
        stats.fixed++;
        Logger.log(
          `[FixHyperlinks] Row ${row.rowNum}: Column F updated: "${currentDisplay}" -> "${parsedKey}" | URL: "${currentUrl || "none"}" -> "${correctUrl}"`
        );
      } catch (e) {
        stats.errors++;
        Logger.log(
          `[FixHyperlinks] Row ${row.rowNum}: Column F error: ${e.message}`
        );
      }
    }

    Logger.log(
      `--- Pass 1 complete: ${stats.fixed} fixed, ${stats.skipped} already correct, ${stats.errors} errors ---`
    );
    return stats;
  }

  /**
   * Fix Column E (Asana hyperlinks) for all rows.
   * Calls Asana API to get the correct ORG_TASK GID for each escalation task.
   * Batches API calls in groups of 10 with sleep between batches.
   */
  function _fixAsanaColumn(sheet, rows, isDryRun) {
    Logger.log("--- Pass 2: Fixing Column E (Asana hyperlinks) ---");
    const stats = { fixed: 0, skipped: 0, errors: 0, apiErrors: 0 };
    const failedRows = []; // Track rows that couldn't be auto-fixed

    // Authenticate
    const { asanaApiToken } = retrieveTokens();
    const asana = AsanaAPI(asanaApiToken);

    // Filter to rows with valid Asana task GIDs
    const eligibleRows = rows.filter((r) => r.asanaTaskGid);
    Logger.log(
      `[FixHyperlinks] ${eligibleRows.length} rows have valid Asana task GIDs (out of ${rows.length} total)`
    );

    // Phase 1: Batch API calls to fetch ORG_TASK GIDs
    const orgTaskMap = new Map(); // asanaTaskGid -> orgTaskGid

    for (let start = 0; start < eligibleRows.length; start += BATCH_SIZE) {
      const batch = eligibleRows.slice(start, start + BATCH_SIZE);
      const batchNum = Math.floor(start / BATCH_SIZE) + 1;
      const totalBatches = Math.ceil(eligibleRows.length / BATCH_SIZE);
      Logger.log(
        `[FixHyperlinks] API batch ${batchNum}/${totalBatches} (${batch.length} tasks)`
      );

      for (const row of batch) {
        try {
          const task = asana.getTask(row.asanaTaskGid);
          const orgTaskGid = _getFieldByGid(
            task.custom_fields,
            ORG_TASK_FIELD_GID
          );
          if (orgTaskGid) {
            orgTaskMap.set(row.asanaTaskGid, String(orgTaskGid));
          } else {
            Logger.log(
              `[FixHyperlinks] Row ${row.rowNum}: ORG_TASK field is empty for GID ${row.asanaTaskGid} — requires manual fix`
            );
            failedRows.push({
              rowNum: row.rowNum,
              gid: row.asanaTaskGid,
              reason: "ORG_TASK field empty",
            });
          }
        } catch (e) {
          stats.apiErrors++;
          Logger.log(
            `[FixHyperlinks] Row ${row.rowNum}: Asana API error for GID ${row.asanaTaskGid}: ${e.message} — requires manual fix`
          );
          failedRows.push({
            rowNum: row.rowNum,
            gid: row.asanaTaskGid,
            reason: e.message,
          });
        }
      }

      // Sleep between batches (not after the last one)
      if (start + BATCH_SIZE < eligibleRows.length) {
        Utilities.sleep(BATCH_SLEEP_MS);
      }
    }

    Logger.log(
      `[FixHyperlinks] API phase complete: ${orgTaskMap.size} GIDs resolved, ${failedRows.length} failures`
    );

    // Phase 2: Apply fixes
    for (const row of eligibleRows) {
      try {
        const orgTaskGid = orgTaskMap.get(row.asanaTaskGid);
        if (!orgTaskGid) {
          stats.errors++;
          continue; // Already logged in Phase 1
        }

        // Extract current URL for idempotency check
        const currentUrl = _extractCurrentUrl(
          row.colEFormula,
          row.colERichText
        );
        const currentGid = _extractGidFromUrl(currentUrl);
        const correctUrl = ASANA_TASK_URL_PREFIX + orgTaskGid;

        if (currentGid === orgTaskGid) {
          stats.skipped++;
          continue;
        }

        if (isDryRun) {
          Logger.log(
            `[FixHyperlinks] Row ${row.rowNum}: [DRY RUN] Column E would change URL: "${currentUrl || "none"}" -> "${correctUrl}"`
          );
          stats.fixed++;
          continue;
        }

        // Write the corrected HYPERLINK formula
        sheet
          .getRange(row.rowNum, COL_ASANA)
          .setFormula(
            'HYPERLINK("' + correctUrl + '","ASANA (GIF)")'
          );
        stats.fixed++;
        Logger.log(
          `[FixHyperlinks] Row ${row.rowNum}: Column E updated: URL "${currentUrl || "none"}" -> "${correctUrl}"`
        );
      } catch (e) {
        stats.errors++;
        Logger.log(
          `[FixHyperlinks] Row ${row.rowNum}: Column E write error: ${e.message}`
        );
      }
    }

    // Consolidated error summary
    if (failedRows.length > 0) {
      Logger.log("=== Rows that could NOT be auto-fixed (Column E) ===");
      for (const f of failedRows) {
        Logger.log(
          `  Row ${f.rowNum} | GID ${f.gid} | Reason: ${f.reason}`
        );
      }
      Logger.log(
        `=== ${failedRows.length} row(s) need manual attention ===`
      );
    }

    Logger.log(
      `--- Pass 2 complete: ${stats.fixed} fixed, ${stats.skipped} already correct, ${stats.errors} errors, ${stats.apiErrors} API errors ---`
    );
    return stats;
  }

  /**
   * Execute the full backfill.
   * @param {boolean} isDryRun - If true, log changes without writing to the sheet
   * @returns {Object} Summary of changes
   */
  function _execute(isDryRun) {
    const mode = isDryRun ? "DRY RUN" : "LIVE";
    Logger.log(
      `=== FixHistoricalHyperlinks: Starting backfill (${mode}) ===`
    );

    const sheet = spreadSheet.getSheetByName(ESCALATION_REPORT_SHEET_NAME);
    if (!sheet) {
      Logger.log(
        `[FixHyperlinks] Sheet "${ESCALATION_REPORT_SHEET_NAME}" not found — aborting`
      );
      return null;
    }

    const rows = _buildRowData(sheet);
    if (rows.length === 0) {
      Logger.log("[FixHyperlinks] No data rows found — nothing to do");
      return null;
    }

    Logger.log(`[FixHyperlinks] Processing ${rows.length} data rows`);

    // Pass 1: Fix Jira links (no API)
    const jiraStats = _fixJiraColumn(sheet, rows, isDryRun);

    // Pass 2: Fix Asana links (API calls)
    const asanaStats = _fixAsanaColumn(sheet, rows, isDryRun);

    const summary = {
      totalRows: rows.length,
      jira: jiraStats,
      asana: asanaStats,
    };

    Logger.log(
      `=== FixHistoricalHyperlinks: Backfill complete (${mode}) ===`
    );
    Logger.log(`Summary: ${JSON.stringify(summary)}`);

    return summary;
  }

  function run() {
    return _execute(false);
  }

  function dryRun() {
    return _execute(true);
  }

  return {
    run,
    dryRun,
  };
}

const FixHistoricalHyperlinks = __FixHistoricalHyperlinks();

/**
 * Run the backfill — fixes Column E (Asana) and Column F (Jira) hyperlinks.
 * Execute from Apps Script editor.
 */
function fixHistoricalHyperlinks() {
  FixHistoricalHyperlinks.run();
}

/**
 * Dry run — logs what would change without writing to the sheet.
 * Always run this first to verify the regex parsing and API results.
 */
function fixHistoricalHyperlinksDryRun() {
  FixHistoricalHyperlinks.dryRun();
}
